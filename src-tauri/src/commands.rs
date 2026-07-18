#![allow(unused_variables)]

use tauri::AppHandle;
use serde_json::Value;

#[tauri::command]
pub async fn get_system_profile() -> Result<Value, String> {
    use sysinfo::System;
    let mut sys = System::new_all();
    sys.refresh_all();
    
    let profile = serde_json::json!({
        "cpu": {
            "cores": sys.physical_core_count().unwrap_or(0),
            "threads": sys.cpus().len(),
        },
        "ram": {
            "total_gb": sys.total_memory() / 1024 / 1024 / 1024,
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
    if buffer[0..3] == [0xFF, 0xD8, 0xFF] { return "JPEG".to_string(); }
    if buffer[0..8] == [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A] { return "PNG".to_string(); }
    if buffer[0..4] == [0x52, 0x49, 0x46, 0x46] && buffer[8..12] == [0x57, 0x45, 0x42, 0x50] { return "WEBP".to_string(); }
    if buffer[0..4] == [0x25, 0x50, 0x44, 0x46] { return "PDF".to_string(); }
    if buffer[4..8] == [0x66, 0x74, 0x79, 0x70] { return "MP4".to_string(); } // ftyp
    if buffer[0..4] == [0x1A, 0x45, 0xDF, 0xA3] { return "MKV/WEBM".to_string(); }
    
    // Fallback to extension
    if let Some(ext) = std::path::Path::new(path).extension() {
        return ext.to_string_lossy().to_uppercase();
    }
    
    "UNKNOWN".to_string()
}

#[tauri::command]
pub async fn validate_input_files(paths: Vec<String>, conversion_type: String) -> Result<Value, String> {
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
        
        results.push(serde_json::json!({
            "path": p,
            "name": name,
            "size_bytes": size_bytes,
            "valid": valid,
            "detected_format": detected_format,
            "detected_mime": format!("application/{}", detected_format.to_lowercase()),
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
    let job_id = process_manager::spawn_conversion(app, job).await?;
    Ok(serde_json::json!({ "job_id": job_id, "total_files": 1 }))
}

#[tauri::command]
pub async fn cancel_conversion(_job_id: String) -> Result<(), String> {
    // Scaffold: kill processes
    Ok(())
}

use crate::db;

#[tauri::command]
pub async fn get_conversion_history(app: AppHandle, filter: Option<Value>, limit: Option<usize>, offset: Option<usize>) -> Result<Value, String> {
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
pub async fn open_output_folder(_path: Option<String>) -> Result<(), String> {
    // Scaffold: open native folder
    Ok(())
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
            "minimize_to_tray": true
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

    if config_path.exists() {
        if let Ok(contents) = std::fs::read_to_string(&config_path) {
            if let Ok(saved_config) = serde_json::from_str::<Value>(&contents) {
                // Simple merge at top level for scaffolding
                if let (Some(base), Some(saved)) = (config.as_object_mut(), saved_config.as_object()) {
                    for (k, v) in saved {
                        base.insert(k.clone(), v.clone());
                    }
                }
            }
        }
    }
    
    Ok(config)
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
                section_obj.insert(parts[1].to_string(), value);
            }
        }
    } else {
        if let Some(obj) = config.as_object_mut() {
            obj.insert(key, value);
        }
    }
    
    let json_str = serde_json::to_string_pretty(&config).map_err(|e| e.to_string())?;
    std::fs::write(&config_path, json_str).map_err(|e| e.to_string())?;
    
    Ok(())
}

#[tauri::command]
pub async fn get_lifetime_stats(app: AppHandle) -> Result<Value, String> {
    // Basic stats calculation from the database
    let count = db::get_history_count(&app).unwrap_or(0);
    // For now, scaffold other stats based on count or actual data if you aggregate it
    Ok(serde_json::json!({
        "total_files_converted": count,
        "total_formats_used": 15,
        "total_space_saved_bytes": count as i64 * 5 * 1024 * 1024, // fake 5MB per file
        "estimated_cloud_time_saved_seconds": count as i64 * 120, // fake 2 mins per file
    }))
}

#[tauri::command]
pub async fn get_engine_health() -> Result<Value, String> {
    Ok(serde_json::json!({
        "ffmpeg": { "found": true, "version": "7.0.1" },
        "imagemagick": { "found": true, "version": "7.1.1" },
        "pandoc": { "found": true, "version": "3.1.13" }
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
    
    // Use the native open command
    #[cfg(target_os = "windows")]
    let _ = std::process::Command::new("explorer").arg(target_path).spawn();
    
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("open").arg(target_path).spawn();
    
    #[cfg(target_os = "linux")]
    let _ = std::process::Command::new("xdg-open").arg(target_path).spawn();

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

#[tauri::command]
pub async fn check_for_update() -> Result<Value, String> {
    Ok(serde_json::json!({
        "available": true,
        "current_version": "0.1.0",
        "latest_version": "0.2.0",
        "release_notes": [
            "Added new image formats",
            "Improved conversion speed",
            "Fixed bugs in history panel"
        ]
    }))
}
