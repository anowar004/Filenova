use tauri::{AppHandle, Emitter};
use tauri_plugin_shell::{ShellExt, process::CommandEvent};
use serde_json::Value;

pub async fn spawn_conversion(app: AppHandle, job: Value) -> Result<String, String> {
    let job_id = job.get("id").and_then(|v| v.as_str()).unwrap_or_else(|| "job_unknown").to_string();
    let conversion_type = job.get("type").and_then(|v| v.as_str()).unwrap_or("unknown").to_string();
    let files = job.get("files").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    
    // Quick exit if no files
    if files.is_empty() {
        return Ok(job_id);
    }
    
    // We spawn a detached task to run the conversions sequentially for now
    let app_clone = app.clone();
    let j_id = job_id.clone();
    let j_clone = job.clone();
    
    tauri::async_runtime::spawn(async move {
        let total_files = files.len() as f64;
        let mut completed_files = 0.0;
        let mut output_files_list = Vec::new();
        let mut has_errors = false;
        let mut last_error = None;
        let start_time = std::time::Instant::now();
        
        for file_val in &files {
            let input_path = file_val.get("path").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let mut output_path = j_clone.get("outputDir").and_then(|v| v.as_str()).unwrap_or("").to_string();
            
            // If outputDir is empty, default to input's parent dir
            if output_path.is_empty() {
                if let Some(parent) = std::path::Path::new(&input_path).parent() {
                    output_path = parent.to_string_lossy().to_string();
                }
            }
            
            let ext = j_clone.get("outputFormat").and_then(|v| v.as_str()).unwrap_or("out");
            let file_name = std::path::Path::new(&input_path).file_stem().unwrap_or_default().to_string_lossy();
            let final_out = std::path::Path::new(&output_path).join(format!("{}_converted.{}", file_name, ext));
            
            // Choose binary based on format
            let converter = match ext.to_lowercase().as_str() {
                "pdf" | "docx" | "txt" => "pandoc",
                "mp4" | "mp3" | "avi" => "ffmpeg",
                _ => "magick"
            };
            
            let mut cmd = app_clone.shell().sidecar(converter).unwrap();
            
            if converter == "magick" {
                cmd = cmd.arg("convert").arg(&input_path);
                if let Some(comp) = j_clone.get("compression").and_then(|v| v.as_i64()) {
                    let q = 100 - comp;
                    cmd = cmd.arg("-quality").arg(q.to_string());
                }
                cmd = cmd.arg(final_out.to_string_lossy().to_string());
            } else if converter == "ffmpeg" {
                cmd = cmd.args(["-i", &input_path, "-y", &final_out.to_string_lossy().to_string()]);
            } else {
                // pandoc
                cmd = cmd.args([&input_path, "-o", &final_out.to_string_lossy().to_string()]);
            }
            
            // Emit start for this file
            let _ = app_clone.emit(&format!("progress_{}", j_id), serde_json::json!({
                "progress": (completed_files / total_files) * 100.0,
                "status": "converting",
                "current_file": input_path
            }));
            
            // Execute and stream
            if let Ok((mut rx, _child)) = cmd.spawn() {
                while let Some(event) = rx.recv().await {
                    if let CommandEvent::Stderr(line) = event {
                        let text = String::from_utf8_lossy(&line);
                        // Stub parsing, just emit
                        let _ = app_clone.emit(&format!("progress_{}", j_id), serde_json::json!({
                            "progress": (completed_files / total_files) * 100.0,
                            "status": "converting",
                            "log": text.to_string()
                        }));
                    }
                }
                // Check if final_out exists
                if final_out.exists() {
                    output_files_list.push(serde_json::json!({
                        "path": final_out.to_string_lossy().to_string(),
                        "size": final_out.metadata().map(|m| m.len()).unwrap_or(0)
                    }));
                } else {
                    has_errors = true;
                    last_error = Some(format!("Failed to create output file {}", final_out.display()));
                }
            } else {
                has_errors = true;
                last_error = Some(format!("Failed to spawn {}", converter));
            }
            
            completed_files += 1.0;
        }
        
        let duration_ms = start_time.elapsed().as_millis() as i64;
        let final_status = if has_errors && output_files_list.is_empty() { "failed" } else if has_errors { "partial" } else { "completed" };
        
        let ext = j_clone.get("outputFormat").and_then(|v| v.as_str()).unwrap_or("out");
        crate::db::insert_history(
            &app_clone,
            &j_id,
            &conversion_type,
            serde_json::json!(files),
            ext,
            j_clone.clone(),
            final_status,
            Some(duration_ms),
            serde_json::json!(output_files_list),
            last_error,
        ).unwrap_or_else(|e| println!("Failed to insert history: {}", e));
        
        // Final complete emission
        let _ = app_clone.emit(&format!("progress_{}", j_id), serde_json::json!({
            "progress": 100.0,
            "status": final_status
        }));
    });

    Ok(job_id)
}
