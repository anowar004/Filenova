use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_shell::ShellExt;
use serde_json::Value;
use std::path::{Path, PathBuf};
use tokio::fs;
use crate::process_manager::ActiveJobs;

fn emit_progress(app: &AppHandle, job_id: &str, progress: f64, status: &str, current_file: &str, file_progresses: Option<&Vec<f64>>, max_emitted: &Arc<Mutex<f64>>) {
    let safe_progress = {
        let mut lock = max_emitted.lock().unwrap();
        let p = progress.clamp(0.0, 100.0);
        if p > *lock {
            *lock = p;
        }
        *lock
    };
    let mut payload = serde_json::json!({
        "progress": safe_progress,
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

fn get_input_arg(path: &str, ext: &str, split_to_multiple_images: bool) -> String {
    let path_ext = Path::new(path).extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
    let is_multi_frame_input = matches!(path_ext.as_str(), "ico" | "gif" | "tiff" | "tif" | "webp" | "psd" | "psb" | "heic" | "pdf");
    let is_multi_frame_output = matches!(ext.to_lowercase().as_str(), "gif" | "pdf" | "tiff" | "tif" | "ico");
    if is_multi_frame_input && !is_multi_frame_output && !split_to_multiple_images {
        format!("{}[0]", path)
    } else {
        path.to_string()
    }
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
    let merge_to_single_document = job.get("mergeToSingleDocument").and_then(|v| v.as_bool()).unwrap_or(false);
    let split_to_multiple_images = job.get("splitToMultipleImages").and_then(|v| v.as_bool()).unwrap_or(false);
    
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
        let max_emitted = Arc::new(Mutex::new(0.0f64));

        if merge_to_single_document {
            let merged_file_name = j_clone.get("mergedFileName").and_then(|v| v.as_str()).unwrap_or("Merged_Document");
            let file_stem = if merged_file_name.trim().is_empty() { "Merged_Document" } else { merged_file_name.trim() };

            let mut out_dir = default_output_dir.clone();
            if out_dir.is_empty() {
                if let Some(first_file) = files_clone.first() {
                    if let Some(path_str) = first_file.get("path").and_then(|v| v.as_str()) {
                        if let Some(parent) = Path::new(path_str).parent() {
                            out_dir = parent.to_string_lossy().to_string();
                        }
                    }
                }
            }

            let base_out = PathBuf::from(&out_dir).join(format!("{}.{}", file_stem, ext));
            let final_out = crate::file_manager::generate_unique_output_path(&base_out);
            let scale_factors = ["3840x3840>", "2560x2560>", "1920x1920>", "1280x1280>", "960x960>"];
            let mut produced = false;

            let target_per_page = target_size_bytes as f64 / total_files_count.max(1) as f64;
            let mut current_pdf_comp = if target_per_page >= 2_500_000.0 {
                0.0
            } else if target_per_page >= 1_000_000.0 {
                20.0
            } else if target_per_page >= 400_000.0 {
                45.0
            } else if target_per_page >= 150_000.0 {
                75.0
            } else {
                92.0
            };

            for (pass_idx, scale) in scale_factors.iter().enumerate() {
                if !app_clone.state::<ActiveJobs>().children.lock().unwrap().contains_key(&j_id) {
                    let _ = fs::remove_file(&final_out).await;
                    return;
                }

                let pass_pct = 20.0 + (pass_idx as f64 * 15.0);
                for i in 0..total_files_count {
                    file_progresses[i] = pass_pct;
                }
                emit_progress(&app_clone, &j_id, pass_pct.min(95.0), "converting", file_stem, Some(&file_progresses), &max_emitted);

                let mut magick_cmd = match app_clone.shell().sidecar("magick") {
                    Ok(cmd) => cmd,
                    Err(e) => {
                        has_errors = true;
                        last_error = Some(e.to_string());
                        break;
                    }
                };

                let is_doc_output = matches!(ext.to_lowercase().as_str(), "pdf" | "docx" | "odt" | "rtf" | "epub" | "xps");
                if is_doc_output {
                    let doc_layout = j_clone.get("documentLayout");
                    let mut img_paths = Vec::new();
                    for f_val in &files_clone {
                        if let Some(p) = f_val.get("path").and_then(|v| v.as_str()) {
                            img_paths.push(p.to_string());
                        }
                    }
                    let pipeline_args = crate::image_pdf_pipeline::build_pipeline_args(
                        &img_paths,
                        doc_layout,
                        current_pdf_comp,
                        true,
                        None,
                    );
                    for arg in pipeline_args {
                        magick_cmd = magick_cmd.arg(arg);
                    }
                } else {
                    for f_val in &files_clone {
                        if let Some(p) = f_val.get("path").and_then(|v| v.as_str()) {
                            let arg = get_input_arg(p, &ext, split_to_multiple_images);
                            magick_cmd = magick_cmd.arg(arg);
                        }
                    }
                    if conversion_type == "doc-img" && !split_to_multiple_images {
                        magick_cmd = magick_cmd.arg("-append");
                    }
                    magick_cmd = magick_cmd.arg("-resize").arg(scale);
                }

                if ext.to_lowercase() == "webp" {
                    magick_cmd = magick_cmd
                        .arg("-define").arg(format!("webp:target-size={}", target_size_bytes))
                        .arg("-define").arg("webp:method=6");
                } else if ext.to_lowercase() == "jpg" || ext.to_lowercase() == "jpeg" {
                    magick_cmd = magick_cmd
                        .arg("-define").arg(format!("jpeg:extent={}kb", target_kb));
                } else if !is_doc_output {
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
                    if final_size > 0 {
                        let is_under_target = final_size <= (target_size_bytes as f64 * 1.08) as u64;
                        let is_close_enough = is_under_target && (
                            final_size >= (target_size_bytes as f64 * 0.65) as u64
                            || current_pdf_comp <= 0.0
                        );

                        if is_close_enough || (is_doc_output && pass_idx >= 1) || pass_idx == scale_factors.len() - 1 {
                            output_files_completed.push(serde_json::json!({
                                "name": final_out.file_name().unwrap_or_default().to_string_lossy(),
                                "path": final_out.to_string_lossy().to_string(),
                                "size": final_size,
                                "size_bytes": final_size
                            }));
                            produced = true;
                            break;
                        } else if !is_under_target {
                            current_pdf_comp = (current_pdf_comp + 20.0).min(98.0);
                        } else {
                            current_pdf_comp = (current_pdf_comp - 20.0).max(0.0);
                        }
                    }
                }
            }

            for i in 0..total_files_count {
                file_progresses[i] = 100.0;
            }
            emit_progress(&app_clone, &j_id, 100.0, "converting", file_stem, Some(&file_progresses), &max_emitted);

            if !produced {
                has_errors = true;
            }
        } else {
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
                let base_out = PathBuf::from(&out_dir).join(format!("{}_smart.{}", file_stem, ext));
                let final_out = crate::file_manager::generate_unique_output_path(&base_out);

                let base_progress = (idx as f64 / total_files_count as f64) * 100.0;
                let file_progress_step = (1.0 / total_files_count as f64) * 100.0;

                file_progresses[idx] = 10.0;
                emit_progress(&app_clone, &j_id, base_progress + (file_progress_step * 0.1), "converting", &input_path, Some(&file_progresses), &max_emitted);

                let scale_factors = ["3840x3840>", "2560x2560>", "1920x1920>", "1280x1280>", "960x960>"];
                let mut produced = false;
                let target_per_page = target_size_bytes as f64;
                let mut current_pdf_comp = if target_per_page >= 2_500_000.0 {
                    0.0
                } else if target_per_page >= 1_000_000.0 {
                    20.0
                } else if target_per_page >= 400_000.0 {
                    45.0
                } else if target_per_page >= 150_000.0 {
                    75.0
                } else {
                    92.0
                };

                for (pass_idx, scale) in scale_factors.iter().enumerate() {
                    if !app_clone.state::<ActiveJobs>().children.lock().unwrap().contains_key(&j_id) {
                        let _ = fs::remove_file(&final_out).await;
                        return;
                    }

                    let pass_progress = base_progress + file_progress_step * (0.2 + (pass_idx as f64 * 0.15));
                    file_progresses[idx] = 20.0 + (pass_idx as f64 * 15.0);
                    emit_progress(&app_clone, &j_id, pass_progress.min(95.0), "converting", &input_path, Some(&file_progresses), &max_emitted);

                    let mut magick_cmd = match app_clone.shell().sidecar("magick") {
                        Ok(cmd) => cmd,
                        Err(e) => {
                            has_errors = true;
                            last_error = Some(e.to_string());
                            break;
                        }
                    };

                    let is_doc_output = matches!(ext.to_lowercase().as_str(), "pdf" | "docx" | "odt" | "rtf" | "epub" | "xps");
                    if is_doc_output {
                        let doc_layout = j_clone.get("documentLayout");
                        let pipeline_args = crate::image_pdf_pipeline::build_pipeline_args(
                            &[input_path.clone()],
                            doc_layout,
                            current_pdf_comp,
                            true,
                            None,
                        );
                        for arg in pipeline_args {
                            magick_cmd = magick_cmd.arg(arg);
                        }
                    } else {
                        let input_arg = get_input_arg(&input_path, &ext, split_to_multiple_images);
                        magick_cmd = magick_cmd.arg(input_arg);
                        magick_cmd = magick_cmd.arg("-resize").arg(scale);
                    }

                    if ext.to_lowercase() == "webp" {
                        magick_cmd = magick_cmd
                            .arg("-define").arg(format!("webp:target-size={}", target_size_bytes))
                            .arg("-define").arg("webp:method=6");
                    } else if ext.to_lowercase() == "jpg" || ext.to_lowercase() == "jpeg" {
                        magick_cmd = magick_cmd
                            .arg("-define").arg(format!("jpeg:extent={}kb", target_kb));
                    } else if !is_doc_output {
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
                        if final_size > 0 {
                            let is_under_target = final_size <= (target_size_bytes as f64 * 1.08) as u64;
                            let is_close_enough = is_under_target && (
                                final_size >= (target_size_bytes as f64 * 0.65) as u64
                                || current_pdf_comp <= 0.0
                            );

                            if is_close_enough || (is_doc_output && pass_idx >= 1) || pass_idx == scale_factors.len() - 1 {
                                output_files_completed.push(serde_json::json!({
                                    "name": final_out.file_name().unwrap_or_default().to_string_lossy(),
                                    "path": final_out.to_string_lossy().to_string(),
                                    "size": final_size,
                                    "size_bytes": final_size
                                }));
                                produced = true;
                                break;
                            } else if !is_under_target {
                                current_pdf_comp = (current_pdf_comp + 20.0).min(98.0);
                            } else {
                                current_pdf_comp = (current_pdf_comp - 20.0).max(0.0);
                            }
                        }
                    } else if split_to_multiple_images {
                        // Check for generated split frame files
                        let mut found_split = Vec::new();
                        let mut total_split_sz = 0u64;
                        if let Ok(mut entries) = fs::read_dir(&out_dir).await {
                            let prefix = format!("{}_smart", file_stem);
                            while let Ok(Some(entry)) = entries.next_entry().await {
                                let name = entry.file_name().to_string_lossy().to_string();
                                if name.starts_with(&prefix) && name.ends_with(&format!(".{}", ext)) {
                                    let meta = entry.metadata().await;
                                    let sz = meta.map(|m| m.len()).unwrap_or(0);
                                    total_split_sz += sz;
                                    found_split.push((name, entry.path().to_string_lossy().to_string(), sz));
                                }
                            }
                        }
                        if !found_split.is_empty() {
                            if total_split_sz <= (target_size_bytes as f64 * 1.10) as u64 || pass_idx == scale_factors.len() - 1 {
                                for (name, path_str, sz) in found_split {
                                    output_files_completed.push(serde_json::json!({
                                        "name": name,
                                        "path": path_str,
                                        "size": sz,
                                        "size_bytes": sz
                                    }));
                                }
                                produced = true;
                                break;
                            }
                        }
                    }
                }
                
                file_progresses[idx] = 100.0;
                let current_agg_progress = base_progress + file_progress_step;
                emit_progress(&app_clone, &j_id, current_agg_progress.min(100.0), "converting", &input_path, Some(&file_progresses), &max_emitted);

                if !produced {
                    has_errors = true;
                }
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
