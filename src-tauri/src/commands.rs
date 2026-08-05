use tauri::AppHandle;
use serde_json::Value;

#[tauri::command]
pub async fn get_system_profile() -> Result<Value, String> {
    use sysinfo::{System, Disks};
    let mut sys = System::new_all();
    sys.refresh_all();
    
    let cpu_model = sys.cpus()
        .first()
        .map(|cpu| cpu.brand().to_string())
        .unwrap_or_else(|| "Unknown CPU".to_string());
    
    let total_ram_bytes = sys.total_memory();
    let used_ram_bytes = sys.used_memory();
    let total_ram_gb = total_ram_bytes as f64 / 1024.0 / 1024.0 / 1024.0;
    let used_ram_gb = used_ram_bytes as f64 / 1024.0 / 1024.0 / 1024.0;

    let os_name = System::name().unwrap_or_else(|| "Unknown OS".to_string());
    let os_version = System::os_version().unwrap_or_else(|| "Unknown Version".to_string());
    let os_arch = System::cpu_arch().unwrap_or_else(|| "Unknown Arch".to_string());

    let disks = Disks::new_with_refreshed_list();
    let mut total_disk_bytes = 0;
    let mut free_disk_bytes = 0;
    for disk in &disks {
        total_disk_bytes += disk.total_space();
        free_disk_bytes += disk.available_space();
    }
    let total_disk_gb = total_disk_bytes as f64 / 1024.0 / 1024.0 / 1024.0;
    let free_disk_gb = free_disk_bytes as f64 / 1024.0 / 1024.0 / 1024.0;

    let mut gpu_name = "System Graphics / Software Rendering".to_string();
    let mut gpu_available = false;
    let mut gpu_badge_text = "N/A".to_string();

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        
        let mut cmd = std::process::Command::new("wmic");
        cmd.args(&["path", "win32_VideoController", "get", "name", "/value"]);
        cmd.creation_flags(CREATE_NO_WINDOW);
        
        if let Ok(output) = cmd.output() {
            let out_str = String::from_utf8_lossy(&output.stdout).replace("\0", "");
            for line in out_str.lines() {
                let line = line.trim();
                if line.starts_with("Name=") {
                    let name = line.trim_start_matches("Name=").trim().to_string();
                    if !name.is_empty() {
                        gpu_name = name;
                        gpu_available = true;
                        gpu_badge_text = "Active".to_string();
                        break; // only take the first GPU
                    }
                }
            }
        }
    }

    let profile = serde_json::json!({
        "cpu": {
            "model": cpu_model,
            "cores": sys.physical_core_count().unwrap_or(0),
            "threads": sys.cpus().len(),
        },
        "ram": {
            "total_gb": total_ram_gb,
            "used_gb": used_ram_gb,
        },
        "os": {
            "name": os_name,
            "version": os_version,
            "arch": os_arch,
        },
        "disk": {
            "total_gb": total_disk_gb,
            "free_gb": free_disk_gb,
        },
        "gpu": {
            "name": gpu_name,
            "available": gpu_available,
            "badge_text": gpu_badge_text
        },
        "runtime": {
            "tauri": "2.2.1",
            "rust": env!("RUSTC_VERSION")
        }
    });
    
    Ok(profile)
}

use std::io::Read;

fn detect_format(path: &str) -> String {
    let mut f = match std::fs::File::open(path) {
        Ok(file) => file,
        Err(_) => return "UNKNOWN".to_string(),
    };
    let mut buffer = [0; 12];
    if f.read(&mut buffer).is_err() {
        return "UNKNOWN".to_string();
    }
    
    // Magic byte signatures
    if buffer[0..3] == [0xFF, 0xD8, 0xFF] { return "JPG".to_string(); }
    if buffer[0..8] == [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A] { return "PNG".to_string(); }
    if buffer[0..4] == [0x52, 0x49, 0x46, 0x46] && buffer[8..12] == [0x57, 0x45, 0x42, 0x50] { return "WEBP".to_string(); }
    if buffer[0..3] == [0x47, 0x49, 0x46] { return "GIF".to_string(); }
    if buffer[0..2] == [0x42, 0x4D] { return "BMP".to_string(); }
    if buffer[0..4] == [0x49, 0x49, 0x2A, 0x00] || buffer[0..4] == [0x4D, 0x4D, 0x00, 0x2A] { return "TIFF".to_string(); }
    if buffer[0..4] == [0x25, 0x50, 0x44, 0x46] { return "PDF".to_string(); }
    if buffer[4..8] == [0x66, 0x74, 0x79, 0x70] { return "MP4".to_string(); }
    if buffer[0..4] == [0x1A, 0x45, 0xDF, 0xA3] { return "MKV/WEBM".to_string(); }
    
    // Fallback to extension
    if let Some(ext) = std::path::Path::new(path).extension() {
        let ext_str = ext.to_string_lossy().to_uppercase();
        if ext_str == "JPEG" { return "JPG".to_string(); }
        return ext_str;
    }
    
    "UNKNOWN".to_string()
}

#[tauri::command]
pub async fn validate_input_files(paths: Vec<String>, _conversion_type: String) -> Result<Value, String> {
    let mut results = Vec::new();
    let mut warnings = Vec::new();
    
    for p in paths {
        let path = std::path::Path::new(&p);
        let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
        let size_bytes = path.metadata().map(|m| m.len()).unwrap_or(0);
        let detected_format = detect_format(&p);
        
        let valid = detected_format != "UNKNOWN";
        if !valid {
            warnings.push(format!("File {} format could not be verified.", name));
        }
        
        let detected_mime = mime_guess::from_path(&p)
            .first_or_octet_stream()
            .to_string();

        results.push(serde_json::json!({
            "path": p,
            "name": name,
            "size_bytes": size_bytes,
            "valid": valid,
            "detected_format": detected_format,
            "detected_mime": detected_mime,
            "estimated_output_size": size_bytes / 2, // Scaffold estimate
        }));
    }
    
    Ok(serde_json::json!({
        "files": results,
        "warnings": warnings
    }))
}

use crate::process_manager;

#[tauri::command]
pub async fn start_conversion(app: AppHandle, job: Value) -> Result<Value, String> {
    let files_count = job.get("files")
        .and_then(|v| v.as_array())
        .map(|arr| arr.len())
        .unwrap_or(0);
    let job_id = process_manager::spawn_conversion(app, job).await?;
    Ok(serde_json::json!({ "job_id": job_id, "total_files": files_count }))
}

#[tauri::command]
pub async fn start_smart_conversion(app: AppHandle, job: Value) -> Result<Value, String> {
    let files_count = job.get("files")
        .and_then(|v| v.as_array())
        .map(|arr| arr.len())
        .unwrap_or(0);
    let job_id = crate::smart_conversion::spawn_smart_conversion(app, job).await?;
    Ok(serde_json::json!({ "job_id": job_id, "total_files": files_count }))
}

#[tauri::command]
pub async fn cancel_conversion(app: AppHandle, job_id: String) -> Result<(), String> {
    use tauri::Emitter;
    use tauri::Manager;
    
    // Emit immediate cancellation status to update UI feedback loop
    let _ = app.emit(&format!("progress_{}", job_id), serde_json::json!({
        "progress": 100.0,
        "status": "cancelled"
    }));

    let state = app.state::<crate::process_manager::ActiveJobs>();
    let mut children_map = state.children.lock().unwrap();
    if let Some(children) = children_map.remove(&job_id) {
        for child in children {
            let _ = child.kill();
        }
    }
    
    Ok(())
}

use crate::db;

#[tauri::command]
pub async fn get_conversion_history(app: AppHandle, _filter: Option<Value>, limit: Option<usize>, offset: Option<usize>) -> Result<Value, String> {
    let lim = limit.unwrap_or(20);
    let off = offset.unwrap_or(0);
    
    let entries = db::fetch_history(&app, lim, off).unwrap_or_default();
    let total = db::get_history_count(&app).unwrap_or(0);
    
    Ok(serde_json::json!({ "entries": entries, "total": total }))
}

#[tauri::command]
pub async fn clear_conversion_history(app: AppHandle) -> Result<(), String> {
    db::clear_history(&app).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn open_output_folder(app: AppHandle, path: Option<String>) -> Result<(), String> {
    let target = match path {
        Some(p) if !p.is_empty() => p,
        _ => {
            // Read output dir from config
            let config = get_config(app.clone()).await.unwrap_or_else(|_| serde_json::json!({}));
            let output_dir = config.pointer("/general/output_dir")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            
            if output_dir.is_empty() {
                app.path().document_dir()
                    .map(|p| p.to_string_lossy().to_string())
                    .unwrap_or_else(|_| "{app_data_dir}".to_string())
            } else {
                output_dir.to_string()
            }
        }
    };
    open_path(app, target).await
}

#[tauri::command]
pub async fn get_format_capabilities() -> Result<Value, String> {
    Ok(serde_json::json!({
        "img-img": {
            "raster": ["JPEG", "PNG", "WEBP", "GIF", "BMP", "TIFF", "ICO", "CUR"],
            "modern": ["AVIF", "HEIC", "HEIF"],
            "raw": ["CR2", "CR3", "NEF", "ARW", "DNG", "ORF", "RAF", "RW2"],
            "hdr": ["EXR", "HDR", "RGBE"],
            "vector": ["SVG"],
            "photoshop": ["PSD", "PSB"],
            "other": ["TGA", "PNM", "XPM", "PCX"]
        },
        "img-doc": {
            "direct": ["PDF", "DOCX", "PPTX", "HTML", "TXT"]
        },
        "doc-img": {
            "direct": ["PNG", "JPEG", "WEBP"]
        },
        "other": {
            "video": ["MP4", "AVI", "MKV", "MOV", "WEBM", "FLV", "WMV", "TS", "M4V", "OGV", "3GP"],
            "audio": ["MP3", "WAV", "FLAC", "AAC", "OGG", "WMA", "M4A", "OPUS", "AIFF", "ALAC", "AC3"],
            "archive": ["ZIP", "TAR", "GZ", "7Z", "RAR", "BZ2", "XZ"]
        }
    }))
}



use tauri::Manager;

fn get_config_path(app: &AppHandle) -> std::path::PathBuf {
    let mut path = app.path().app_data_dir().unwrap_or_default();
    path.push("config.json");
    path
}

#[tauri::command]
pub async fn get_config(app: AppHandle) -> Result<Value, String> {
    let config_path = get_config_path(&app);
    
    // Default config
    let mut config = serde_json::json!({
        "general": {
            "output_dir": "",
            "launch_at_login": false,
            "minimize_to_tray": true,
            "show_compression": true,
            "show_advanced": true
        },
        "performance": {
            "hw_accel": true,
            "max_concurrent": 4,
            "memory_limit": "2GB",
            "threads": "Auto"
        },
        "advanced": {
            "delete_temp": true,
            "log_level": "Info"
        }
    });

    fn deep_merge(base: &mut Value, overrides: &Value) {
        match (base, overrides) {
            (Value::Object(base_obj), Value::Object(overrides_obj)) => {
                for (k, v) in overrides_obj {
                    if v.is_object() {
                        let entry = base_obj.entry(k).or_insert(Value::Object(serde_json::Map::new()));
                        deep_merge(entry, v);
                    } else {
                        base_obj.insert(k.clone(), v.clone());
                    }
                }
            }
            (base, overrides) => *base = overrides.clone(),
        }
    }

    if config_path.exists() {
        if let Ok(contents) = std::fs::read_to_string(&config_path) {
            if let Ok(saved_config) = serde_json::from_str::<Value>(&contents) {
                deep_merge(&mut config, &saved_config);
            }
        }
    }
    
    Ok(config)
}

#[cfg(target_os = "windows")]
fn set_launch_at_login_os(enable: bool) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    
    let exe_path = std::env::current_exe()
        .map_err(|e| e.to_string())?
        .to_string_lossy()
        .to_string();
    
    if enable {
        let mut cmd = std::process::Command::new("reg");
        cmd.creation_flags(CREATE_NO_WINDOW);
        let status = cmd
            .args(&[
                "add",
                "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
                "/v",
                "Filenova",
                "/t",
                "REG_SZ",
                "/d",
                &exe_path,
                "/f",
            ])
            .status()
            .map_err(|e| e.to_string())?;
        if !status.success() {
            return Err("Failed to add registry run key".to_string());
        }
    } else {
        let mut cmd = std::process::Command::new("reg");
        cmd.creation_flags(CREATE_NO_WINDOW);
        let _ = cmd
            .args(&[
                "delete",
                "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
                "/v",
                "Filenova",
                "/f",
            ])
            .status();
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn set_launch_at_login_os(enable: bool) -> Result<(), String> {
    Ok(())
}

#[tauri::command]
pub async fn set_config_value(app: AppHandle, key: String, value: Value) -> Result<(), String> {
    let config_path = get_config_path(&app);
    
    // Ensure directory exists
    if let Some(parent) = config_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    
    // Read existing
    let mut config = match std::fs::read_to_string(&config_path) {
        Ok(c) => serde_json::from_str::<Value>(&c).unwrap_or_else(|_| serde_json::json!({})),
        Err(_) => serde_json::json!({})
    };
    
    // Set value (assumes key is e.g. "general.output_dir" or just a top level key for simplicity)
    let parts: Vec<&str> = key.split('.').collect();
    if parts.len() == 2 {
        if let Some(obj) = config.as_object_mut() {
            let section = obj.entry(parts[0]).or_insert(serde_json::json!({}));
            if let Some(section_obj) = section.as_object_mut() {
                section_obj.insert(parts[1].to_string(), value.clone());
            }
        }
    } else {
        if let Some(obj) = config.as_object_mut() {
            obj.insert(key.clone(), value.clone());
        }
    }
    
    let json_str = serde_json::to_string_pretty(&config).map_err(|e| e.to_string())?;
    std::fs::write(&config_path, json_str).map_err(|e| e.to_string())?;
    
    // Trigger OS-level auto-launch if modifying launch_at_login
    if key == "general.launch_at_login" {
        if let Some(enable) = value.as_bool() {
            let _ = set_launch_at_login_os(enable);
        }
    }
    
    Ok(())
}

#[tauri::command]
pub async fn get_lifetime_stats(app: AppHandle) -> Result<Value, String> {
    db::fetch_lifetime_stats(&app).map_err(|e| e.to_string())
}

async fn check_binary_health(app: &AppHandle, name: &str, version_args: &[&str], version_prefix_re: &str) -> Value {
    use tauri_plugin_shell::ShellExt;
    let shell = app.shell();
    let cmd = match shell.sidecar(name) {
        Ok(c) => c,
        Err(_) => return serde_json::json!({ "found": false, "version": "Not Found" }),
    };
    
    match cmd.args(version_args).output().await {
        Ok(output) if output.status.success() => {
            let stdout_str = String::from_utf8_lossy(&output.stdout);
            let stderr_str = String::from_utf8_lossy(&output.stderr);
            let combined = format!("{}{}", stdout_str, stderr_str);
            let re = regex::Regex::new(version_prefix_re).unwrap();
            let version = re.captures(&combined)
                .and_then(|caps| caps.get(1))
                .map(|m| m.as_str().to_string())
                .unwrap_or_else(|| "Unknown".to_string());
            serde_json::json!({ "found": true, "version": version })
        }
        Ok(output) => {
            let stderr_str = String::from_utf8_lossy(&output.stderr);
            serde_json::json!({ "found": false, "version": format!("Exit code error: {}", stderr_str) })
        }
        Err(e) => serde_json::json!({ "found": false, "version": format!("Failed to run: {}", e) }),
    }
}

#[tauri::command]
pub async fn get_engine_health(app: AppHandle) -> Result<Value, String> {
    let ffmpeg_status = check_binary_health(&app, "ffmpeg", &["-version"], r"ffmpeg version\s*(\S+)").await;
    let magick_status = check_binary_health(&app, "magick", &["-version"], r"ImageMagick\s*(\S+)").await;
    let pandoc_status = check_binary_health(&app, "pandoc", &["--version"], r"pandoc\s*(\S+)").await;
    let typst_status = check_binary_health(&app, "typst", &["--version"], r"typst\s*(\S+)").await;

    Ok(serde_json::json!({
        "ffmpeg": ffmpeg_status,
        "imagemagick": magick_status,
        "pandoc": pandoc_status,
        "typst": typst_status
    }))
}

#[tauri::command]
pub async fn open_path(app: AppHandle, path: String) -> Result<(), String> {
    let mut target_path = path.clone();
    if path == "{app_data_dir}" || path == "{app_data_dir}/logs" {
        if let Ok(app_dir) = app.path().app_data_dir() {
            target_path = app_dir.to_string_lossy().to_string();
            if path.contains("/logs") {
                target_path = format!("{}/logs", target_path);
                let _ = std::fs::create_dir_all(&target_path);
            }
        }
    }
    
    let path_is_dir = std::path::Path::new(&target_path).is_dir();

    // Use the native open command
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        
        if path_is_dir {
            let mut cmd = std::process::Command::new("explorer");
            cmd.creation_flags(CREATE_NO_WINDOW);
            let _ = cmd.arg(&target_path).spawn();
        } else {
            let mut cmd = std::process::Command::new("explorer");
            cmd.creation_flags(CREATE_NO_WINDOW);
            let _ = cmd
                .arg("/select,")
                .arg(&target_path)
                .spawn();
        }
    }
    
    #[cfg(target_os = "macos")]
    {
        if path_is_dir {
            let _ = std::process::Command::new("open").arg(&target_path).spawn();
        } else {
            let _ = std::process::Command::new("open")
                .arg("-R")
                .arg(&target_path)
                .spawn();
        }
    }
    
    #[cfg(target_os = "linux")]
    {
        let open_path = if path_is_dir {
            target_path.clone()
        } else {
            std::path::Path::new(&target_path)
                .parent()
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or(target_path.clone())
        };
        let _ = std::process::Command::new("xdg-open").arg(open_path).spawn();
    }

    Ok(())
}

#[tauri::command]
pub async fn reset_config(app: AppHandle) -> Result<(), String> {
    let config_path = get_config_path(&app);
    if config_path.exists() {
        let _ = std::fs::remove_file(config_path);
    }
    Ok(())
}

async fn fetch_latest_release_via_curl() -> Result<Value, String> {
    let url = "https://api.github.com/repos/WelcomeAnowar/Converter/releases/latest";
    
    // Try curl first
    let mut std_curl = std::process::Command::new("curl");
    std_curl.args(&["-s", "-H", "User-Agent: Filenova-App", url]);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        std_curl.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    let mut cmd = tokio::process::Command::from(std_curl);
    let output = cmd.output().await;
    
    if let Ok(out) = output {
        if out.status.success() {
            let resp_str = String::from_utf8_lossy(&out.stdout);
            if let Ok(release_val) = serde_json::from_str::<Value>(&resp_str) {
                return Ok(release_val);
            }
        }
    }
    
    // Fallback: try PowerShell Invoke-WebRequest on Windows
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let mut std_ps = std::process::Command::new("powershell");
        std_ps.creation_flags(0x08000000);
        std_ps.args(&[
            "-NoProfile",
            "-Command",
            &format!("(Invoke-WebRequest -Uri '{}' -Headers @{{'User-Agent'='Filenova-App'}}).Content", url)
        ]);
        
        let mut ps_cmd = tokio::process::Command::from(std_ps);
        let ps_output = ps_cmd.output().await;
        
        if let Ok(out) = ps_output {
            if out.status.success() {
                let resp_str = String::from_utf8_lossy(&out.stdout);
                if let Ok(release_val) = serde_json::from_str::<Value>(&resp_str) {
                    return Ok(release_val);
                }
            }
        }
    }
    
    Err("Could not fetch release info (curl not found)".to_string())
}

fn parse_semver(version: &str) -> Vec<u32> {
    version
        .trim_start_matches('v')
        .split('.')
        .filter_map(|part| part.parse::<u32>().ok())
        .collect()
}

fn is_newer_version(latest: &str, current: &str) -> bool {
    let latest_parts = parse_semver(latest);
    let current_parts = parse_semver(current);
    latest_parts > current_parts
}

#[tauri::command]
pub async fn check_for_update() -> Result<Value, String> {
    let current_version = env!("CARGO_PKG_VERSION");
    
    let release = match fetch_latest_release_via_curl().await {
        Ok(val) => val,
        Err(e) => {
            return Ok(serde_json::json!({
                "available": false,
                "current_version": current_version,
                "latest_version": current_version,
                "release_notes": [format!("Could not check for updates: {}", e)]
            }));
        }
    };
    
    let latest_version = release.get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or(current_version)
        .trim_start_matches('v')
        .to_string();
        
    let body = release.get("body")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .split('\n')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect::<Vec<String>>();
        
    let available = is_newer_version(&latest_version, current_version);
    
    Ok(serde_json::json!({
        "available": available,
        "current_version": current_version,
        "latest_version": latest_version,
        "release_notes": body
    }))
}

#[tauri::command]
pub fn restart_app(app: tauri::AppHandle) {
    app.restart();
}

#[tauri::command]
pub fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn test_detect_format() {
        let temp_dir = std::env::temp_dir();
        
        // Test magic bytes for PNG
        let png_path = temp_dir.join("test_file_magic.png");
        {
            let mut f = std::fs::File::create(&png_path).unwrap();
            f.write_all(&[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]).unwrap();
        }
        assert_eq!(detect_format(png_path.to_str().unwrap()), "PNG");
        std::fs::remove_file(&png_path).ok();

        // Test fallback to extension when magic bytes don't match
        let ext_path = temp_dir.join("test_file_fallback.txt");
        {
            let mut f = std::fs::File::create(&ext_path).unwrap();
            f.write_all(b"hello world").unwrap();
        }
        assert_eq!(detect_format(ext_path.to_str().unwrap()), "TXT");
        std::fs::remove_file(&ext_path).ok();
        
        // Test unknown file
        assert_eq!(detect_format("non_existent_file_at_all.xyz"), "UNKNOWN");
    }
}

#[tauri::command]
pub async fn delete_conversion_history_item(app: AppHandle, id: String) -> Result<(), String> {
    crate::db::delete_history_item(&app, &id).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn delete_file_and_history_item(app: AppHandle, id: String, file_path: String) -> Result<(), String> {
    // Delete file if it exists
    let path = std::path::Path::new(&file_path);
    if path.exists() {
        if let Err(e) = std::fs::remove_file(path) {
            return Err(format!("Failed to delete file: {}", e));
        }
    }
    // Delete history
    crate::db::delete_history_item(&app, &id).map_err(|e| e.to_string())?;
    Ok(())
}

