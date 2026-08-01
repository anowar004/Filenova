use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_shell::ShellExt;
use serde_json::Value;
use std::path::{Path, PathBuf};
use tokio::fs;
use crate::process_manager::ActiveJobs;

fn emit_progress(app: &AppHandle, job_id: &str, progress: f64, status: &str, current_file: &str, file_progresses: Option<&Vec<f64>>) {
    let mut payload = serde_json::json!({
        "progress": progress,
        "status": status,
        "current_file": current_file
    });
    if let Some(fp) = file_progresses {
        if let Some(obj) = payload.as_object_mut() {
            obj.insert("file_progresses".to_string(), serde_json::json!(fp));
        }
    }
    let _ = app.emit(&format!("progress_{}", job_id), payload);
}

pub async fn spawn_smart_conversion(app: AppHandle, job: Value) -> Result<String, String> {
    let job_id = job.get("id").and_then(|v| v.as_str()).unwrap_or("unknown_job").to_string();
    let files = job.get("files").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    
    if files.is_empty() {
        return Ok(job_id);
    }
    
    // Register job in active jobs map for cancellation
    {
        let active_jobs = app.state::<ActiveJobs>();
        active_jobs.children.lock().unwrap().insert(job_id.clone(), Vec::new());
    }
    
    let smart_cfg = job.get("smartConversion").cloned().unwrap_or(serde_json::json!({
        "enabled": true,
        "targetSize": 3.0,
        "unit": "MB",
        "priority": "balanced"
    }));
    
    let mut target_size_mb = smart_cfg.get("targetSize").and_then(|v| v.as_f64()).unwrap_or(3.0);
    if smart_cfg.get("unit").and_then(|v| v.as_str()).unwrap_or("MB") == "KB" {
        target_size_mb /= 1024.0;
    }
    let target_size_bytes = (target_size_mb * 1024.0 * 1024.0) as u64;
    let target_kb = (target_size_bytes / 1024).max(1);
    
    let default_output_dir = job.get("outputDir").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let output_format = job.get("outputFormat").and_then(|v| v.as_str()).unwrap_or("webp").to_string();
    
    let ext = if output_format == "original" || output_format.is_empty() { "webp".to_string() } else { output_format.clone() };
    let conversion_type = job.get("type").and_then(|v| v.as_str()).unwrap_or("smart").to_string();
    
    let app_clone = app.clone();
    let j_id = job_id.clone();
    let j_clone = job.clone();
    let files_clone = files.clone();
    
    tauri::async_runtime::spawn(async move {
        let start_time = std::time::Instant::now();
        let total_files_count = files_clone.len();
        let mut output_files_completed: Vec<Value> = Vec::new();
        let mut has_errors = false;
        let mut last_error: Option<String> = None;
        let mut file_progresses = vec![0.0; total_files_count];

        for (idx, file_val) in files_clone.iter().enumerate() {
            // Check cancellation
            if !app_clone.state::<ActiveJobs>().children.lock().unwrap().contains_key(&j_id) {
                return;
            }

            let input_path = file_val.get("path").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let _original_file_name = file_val.get("name").and_then(|v| v.as_str()).unwrap_or("file").to_string();
            if input_path.is_empty() { continue; }

            let mut out_dir = default_output_dir.clone();
            if out_dir.is_empty() {
                if let Some(parent) = Path::new(&input_path).parent() {
                    out_dir = parent.to_string_lossy().to_string();
                }
            }

            let file_stem = Path::new(&input_path).file_stem().unwrap_or_default().to_string_lossy();
            let final_out = PathBuf::from(&out_dir).join(format!("{}_smart.{}", file_stem, ext));

            let base_progress = (idx as f64 / total_files_count as f64) * 100.0;
            let file_progress_step = (1.0 / total_files_count as f64) * 100.0;

            file_progresses[idx] = 10.0;
            emit_progress(&app_clone, &j_id, base_progress + (file_progress_step * 0.1), "converting", &input_path, Some(&file_progresses));

            let scale_factors = ["3840x3840>", "2560x2560>", "1920x1920>", "1280x1280>", "960x960>"];
            let mut produced = false;

            for (pass_idx, scale) in scale_factors.iter().enumerate() {
                if !app_clone.state::<ActiveJobs>().children.lock().unwrap().contains_key(&j_id) {
                    let _ = fs::remove_file(&final_out).await;
                    return;
                }

                let pass_progress = base_progress + file_progress_step * (0.2 + (pass_idx as f64 * 0.15));
                file_progresses[idx] = 20.0 + (pass_idx as f64 * 15.0);
                emit_progress(&app_clone, &j_id, pass_progress.min(95.0), "converting", &input_path, Some(&file_progresses));

                let mut magick_cmd = match app_clone.shell().sidecar("magick") {
                    Ok(cmd) => cmd,
                    Err(e) => {
                        has_errors = true;
                        last_error = Some(e.to_string());
                        break;
                    }
                };

                magick_cmd = magick_cmd.arg(&input_path)
                    .arg("-resize").arg(scale);

                if ext.to_lowercase() == "webp" {
                    magick_cmd = magick_cmd
                        .arg("-define").arg(format!("webp:target-size={}", target_size_bytes))
                        .arg("-define").arg("webp:method=6");
                } else if ext.to_lowercase() == "jpg" || ext.to_lowercase() == "jpeg" {
                    magick_cmd = magick_cmd
                        .arg("-define").arg(format!("jpeg:extent={}kb", target_kb));
                } else {
                    magick_cmd = magick_cmd.arg("-quality").arg("80");
                }

                let res = magick_cmd.arg(final_out.to_string_lossy().to_string()).output().await;

                if let Ok(out) = res {
                    if !out.status.success() {
                        let err_str = String::from_utf8_lossy(&out.stderr).to_string();
                        last_error = Some(err_str);
                    }
                }

                if final_out.exists() {
                    let final_size = std::fs::metadata(&final_out).map(|m| m.len()).unwrap_or(0);
                    // If output size is under or within 10% tolerance of target size, or if it's the last scale
                    if final_size > 0 && (final_size <= (target_size_bytes as f64 * 1.10) as u64 || pass_idx == scale_factors.len() - 1) {
                        output_files_completed.push(serde_json::json!({
                            "name": final_out.file_name().unwrap_or_default().to_string_lossy(),
                            "path": final_out.to_string_lossy().to_string(),
                            "size": final_size,
                            "size_bytes": final_size
                        }));
                        produced = true;
                        break;
                    }
                }
            }
            
            file_progresses[idx] = 100.0;
            let current_agg_progress = base_progress + file_progress_step;
            emit_progress(&app_clone, &j_id, current_agg_progress.min(100.0), "converting", &input_path, Some(&file_progresses));

            if !produced {
                has_errors = true;
            }
        }

        let is_cancelled = !app_clone.state::<ActiveJobs>().children.lock().unwrap().contains_key(&j_id);
        if is_cancelled {
            return;
        }

        let duration_ms = start_time.elapsed().as_millis() as i64;
        let final_status = if has_errors && output_files_completed.is_empty() {
            "failed"
        } else if has_errors {
            "partial"
        } else {
            "completed"
        };

        // Record job in SQLite Database History
        let _ = crate::db::insert_history(
            &app_clone,
            &j_id,
            &conversion_type,
            serde_json::json!(files_clone),
            &ext,
            j_clone,
            final_status,
            Some(duration_ms),
            serde_json::json!(output_files_completed),
            last_error,
        );

        // Emit final 100% completion progress event
        let _ = app_clone.emit(&format!("progress_{}", j_id), serde_json::json!({
            "progress": 100.0,
            "status": final_status,
            "target_met": !output_files_completed.is_empty(),
            "output_files": output_files_completed
        }));

        app_clone.state::<ActiveJobs>().children.lock().unwrap().remove(&j_id);
    });

    Ok(job_id)
}
