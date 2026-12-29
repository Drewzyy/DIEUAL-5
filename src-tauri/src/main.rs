#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
mod auto;
mod bridge;

static LAST_HASH: AtomicU64 = AtomicU64::new(0);

fn ocr_bin() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    Ok(exe.parent().ok_or("no exe dir")?.join("cp-ocr"))
}

/// True when macOS Screen Recording is granted (so screencapture can see other apps' windows).
#[cfg(target_os = "macos")]
fn screen_recording_ok() -> bool { core_graphics::access::ScreenCaptureAccess::default().preflight() }
#[cfg(not(target_os = "macos"))]
fn screen_recording_ok() -> bool { true }

/// mode: "region" (you drag a box) or "screen" (every display, no prompt).
/// only_if_changed: skip OCR when nothing has changed since last time (watch mode).
/// Screenshots are deleted immediately after reading and never written anywhere else. Returns OCR
/// lines, "UNCHANGED", "NO_SCREEN_PERMISSION" (Screen Recording is off), or Err("cancelled").
#[tauri::command]
async fn capture_text(mode: String, only_if_changed: bool) -> Result<String, String> {
    if mode != "region" && mode != "screen" { return Err("invalid capture mode".into()); }
    // Without Screen Recording, screencapture silently blanks every other app's window, so a
    // whole-screen read would come back empty with no hint of why. Say so instead.
    if mode == "screen" && !screen_recording_ok() { return Ok("NO_SCREEN_PERMISSION".into()); }
    static SEQ: AtomicU64 = AtomicU64::new(0);
    let seq = SEQ.fetch_add(1, Ordering::SeqCst);
    // One temp path per possible display; screencapture writes one file per display for screen mode.
    let n = if mode == "screen" { 8 } else { 1 };
    let paths: Vec<PathBuf> = (0..n).map(|i| std::env::temp_dir().join(format!("cp-{}-{}-{}-{}.png", std::process::id(), mode, seq, i))).collect();
    // Deletes every screenshot on all exit paths (including early returns and errors).
    struct Cleanup(Vec<PathBuf>);
    impl Drop for Cleanup { fn drop(&mut self) { for p in &self.0 { let _ = std::fs::remove_file(p); } } }
    let _cleanup = Cleanup(paths.clone());
    let mut c = Command::new("/usr/sbin/screencapture");
    c.arg("-x");
    if mode == "region" { c.arg("-i"); } // region: one interactive shot. screen: all displays.
    for p in &paths { c.arg(p); }
    c.status().map_err(|e| format!("screencapture failed: {e}"))?;
    // Only the displays that were actually written exist; a cancelled region shot writes nothing.
    let shots: Vec<PathBuf> = paths.into_iter().filter(|p| p.exists()).collect();
    if shots.is_empty() { return Err("cancelled".into()); }
    let mut h = DefaultHasher::new();
    for p in &shots { std::fs::read(p).map_err(|e| e.to_string())?.hash(&mut h); }
    let hv = h.finish();
    if only_if_changed && LAST_HASH.swap(hv, Ordering::SeqCst) == hv { return Ok("UNCHANGED".into()); }
    LAST_HASH.store(hv, Ordering::SeqCst);
    let mut text = String::new();
    for p in &shots {
        let out = Command::new(ocr_bin()?).arg(p).output().map_err(|e| format!("text reader failed: {e}"))?;
        if !out.status.success() { return Err(String::from_utf8_lossy(&out.stderr).into()); }
        if !text.is_empty() { text.push('\n'); }
        text.push_str(&String::from_utf8_lossy(&out.stdout));
    }
    Ok(text)
}

#[tauri::command]
fn read_text(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

/// Writes a text file, creating folders. With backup=true an existing file is copied to name.bak-<unix time> first.
#[tauri::command]
fn write_text(path: String, content: String, backup: bool) -> Result<String, String> {
    let p = PathBuf::from(&path);
    if let Some(d) = p.parent() { std::fs::create_dir_all(d).map_err(|e| e.to_string())?; }
    let mut bak = String::new();
    if backup && p.exists() {
        let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        bak = format!("{path}.bak-{t}");
        std::fs::copy(&p, &bak).map_err(|e| format!("backup failed, nothing written: {e}"))?;
    }
    let tmp = format!("{path}.cp-tmp");
    std::fs::write(&tmp, content).map_err(|e| e.to_string())?;
    if let Err(e) = std::fs::rename(&tmp, &p) {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("save failed (file open in Excel?): {e}"));
    }
    Ok(bak)
}

#[tauri::command]
fn read_b64(path: String) -> Result<String, String> {
    use base64::Engine;
    std::fs::read(&path).map(|b| base64::engine::general_purpose::STANDARD.encode(b)).map_err(|e| e.to_string())
}

/// Writes binary content to a NEW file only (never overwrites).
#[tauri::command]
fn write_b64(path: String, data: String) -> Result<(), String> {
    use base64::Engine;
    if PathBuf::from(&path).exists() { return Err("file already exists, not overwritten".into()); }
    let b = base64::engine::general_purpose::STANDARD.decode(data).map_err(|e| e.to_string())?;
    std::fs::write(&path, b).map_err(|e| e.to_string())
}

/// Copy the bundled extension to app_data_dir/extension when the version marker differs. Flat dir only.
fn sync_extension(app: &tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;
    let ver = env!("CARGO_PKG_VERSION");
    let src = app.path().resource_dir().map_err(|e| e.to_string())?.join("extension");
    let dst = app.path().app_data_dir().map_err(|e| e.to_string())?.join("extension");
    let marker = dst.join(".cp-version");
    if std::fs::read_to_string(&marker).map(|s| s.trim() == ver).unwrap_or(false) { return Ok(()); }
    std::fs::create_dir_all(&dst).map_err(|e| e.to_string())?;
    for ent in std::fs::read_dir(&src).map_err(|e| e.to_string())? {
        let p = ent.map_err(|e| e.to_string())?.path();
        let name = match p.file_name() { Some(n) if n != ".cp-version" => n.to_owned(), _ => continue };
        if p.is_file() { std::fs::copy(&p, dst.join(name)).map_err(|e| e.to_string())?; }
    }
    std::fs::write(&marker, ver).map_err(|e| e.to_string())
}

#[tauri::command]
fn ext_dir(app: tauri::AppHandle) -> Result<String, String> {
    use tauri::Manager;
    let d = app.path().app_data_dir().map_err(|e| e.to_string())?.join("extension");
    Ok(d.to_string_lossy().into_owned())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_http::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _sc, ev| {
                    use tauri_plugin_global_shortcut::ShortcutState;
                    if ev.state() != ShortcutState::Pressed { return; }
                    auto::halt(app, "hotkey");
                })
                .build(),
        )
        .setup(|app| {
            bridge::start();
            if let Err(e) = sync_extension(app.handle()) { eprintln!("extension sync failed: {e}"); }
            use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut};
            let sc = Shortcut::new(Some(Modifiers::SUPER | Modifiers::SHIFT), Code::Period);
            auto::HOTKEY_OK.store(app.global_shortcut().register(sc).is_ok(), Ordering::SeqCst);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![capture_text, read_text, write_text, read_b64, write_b64,
            auto::auto_click, auto::auto_scroll, auto::auto_type, auto::auto_set, auto::auto_status, auto::request_accessibility, auto::overlay, auto::cursor_pos,
            bridge::bridge_info, bridge::bridge_take, bridge::bridge_set_plan, bridge::bridge_clear_plan, ext_dir])
        .run(tauri::generate_context!())
        .expect("error while running ChartPilot");
}
