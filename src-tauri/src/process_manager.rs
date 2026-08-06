use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_shell::{ShellExt, process::{CommandEvent, CommandChild}};
use serde_json::Value;
use std::sync::{Arc, Mutex};
use std::collections::HashMap;

pub struct ActiveJobs {
    pub children: Arc<Mutex<HashMap<String, Vec<CommandChild>>>>,
}

pub async fn spawn_conversion(app: AppHandle, job: Value) -> Result<String, String> {
    let job_id = job.get("id").and_then(|v| v.as_str()).unwrap_or_else(|| "job_unknown").to_string();
    let conversion_type = job.get("type").and_then(|v| v.as_str()).unwrap_or("unknown").to_string();
    let files = job.get("files").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    
    // Quick exit if no files
    if files.is_empty() {
        return Ok(job_id);
    }
    
    // Make sure job is registered in active jobs map on spawn
    {
        let active_jobs = app.state::<ActiveJobs>();
        active_jobs.children.lock().unwrap().insert(job_id.clone(), Vec::new());
    }

    let app_clone = app.clone();
    let j_id = job_id.clone();
    let j_clone = job.clone();
    
    tauri::async_runtime::spawn(async move {
        let total_files = files.len();
        let file_progresses = Arc::new(Mutex::new(vec![0.0; total_files]));
        let max_emitted_progress = Arc::new(Mutex::new(0.0f64));
        let output_files_list = Arc::new(Mutex::new(Vec::new()));
        let has_errors = Arc::new(Mutex::new(false));
        let last_error = Arc::new(Mutex::new(None));
        
        let config = crate::commands::get_config(app_clone.clone()).await.unwrap_or_else(|_| serde_json::json!({}));
        let max_concurrent = config.pointer("/performance/max_concurrent")
            .and_then(|v| v.as_i64())
            .unwrap_or(4) as usize;
        let hw_accel = config.pointer("/performance/hw_accel")
            .and_then(|v| v.as_bool())
            .unwrap_or(true);
            
        let semaphore = Arc::new(tokio::sync::Semaphore::new(max_concurrent));
        let mut tasks = Vec::new();
        
        let start_time = std::time::Instant::now();
        
        let merge_to_single_document = j_clone.get("mergeToSingleDocument").and_then(|v| v.as_bool()).unwrap_or(false);
        let loop_files = if merge_to_single_document && !files.is_empty() {
            vec![files[0].clone()]
        } else {
            files.clone()
        };
        
        for (index, file_val) in loop_files.iter().enumerate() {
            let app_c = app_clone.clone();
            let sem = semaphore.clone();
            let j_id_c = j_id.clone();
            let j_c = j_clone.clone();
            let file_val_c = file_val.clone();
            
            let file_progresses_c = file_progresses.clone();
            let max_emitted_c = max_emitted_progress.clone();
            let output_files_list_c = output_files_list.clone();
            let has_errors_c = has_errors.clone();
            let last_error_c = last_error.clone();
            
            let total_files_f = total_files as f64;
            
            let task = tokio::spawn(async move {
                // Acquire permit from the semaphore to bound concurrency
                let _permit = match sem.acquire().await {
                    Ok(p) => p,
                    Err(_) => return,
                };
                
                // Check cancellation
                {
                    let is_active = app_c.state::<ActiveJobs>().children.lock().unwrap().contains_key(&j_id_c);
                    if !is_active {
                        *has_errors_c.lock().unwrap() = true;
                        *last_error_c.lock().unwrap() = Some("Conversion cancelled by user".to_string());
                        return;
                    }
                }
                
                let input_path = file_val_c.get("path").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let mut output_path = j_c.get("outputDir").and_then(|v| v.as_str()).unwrap_or("").to_string();
                
                if output_path.is_empty() {
                    if let Some(parent) = std::path::Path::new(&input_path).parent() {
                        output_path = parent.to_string_lossy().to_string();
                    }
                }
                
                let ext_raw = j_c.get("outputFormat").and_then(|v| v.as_str()).unwrap_or("out");
                let ext = if ext_raw == "original" {
                    std::path::Path::new(&input_path)
                        .extension()
                        .and_then(|e| e.to_str())
                        .unwrap_or("out")
                } else {
                    ext_raw
                };
                
                // Naming preference logic (Tasks 2.3 & 2.4)
                let naming = j_c.get("naming").and_then(|v| v.as_str()).unwrap_or("original");
                let naming_pattern = j_c.get("namingPattern").and_then(|v| v.as_str()).unwrap_or("{name}_converted.{ext}");
                let merge_to_single_document = j_c.get("mergeToSingleDocument").and_then(|v| v.as_bool()).unwrap_or(false);
                let merged_file_name = j_c.get("mergedFileName").and_then(|v| v.as_str()).unwrap_or("Merged_Document");
                let split_to_multiple_images = j_c.get("splitToMultipleImages").and_then(|v| v.as_bool()).unwrap_or(false);
                let conv_type = j_c.get("type").and_then(|v| v.as_str()).unwrap_or("unknown").to_string();
                let all_files = j_c.get("files").and_then(|v| v.as_array()).cloned().unwrap_or_default();
                
                let file_stem = if merge_to_single_document {
                    let clean_name = merged_file_name.trim();
                    if clean_name.is_empty() {
                        "Merged_Document".to_string()
                    } else {
                        clean_name.to_string()
                    }
                } else {
                    std::path::Path::new(&input_path).file_stem().unwrap_or_default().to_string_lossy().to_string()
                };
                
                let target_filename = match naming {
                    "original" => format!("{}.{}", file_stem, ext),
                    "suffix" => {
                        let sep = naming_pattern
                            .replace("{name}", "")
                            .replace("{ext}", "");
                        format!("{}{}{}", file_stem, sep, ext)
                    }
                    "prefix" => {
                        let sep = naming_pattern
                            .replace("{name}", "")
                            .replace("{ext}", "");
                        format!("{}{}{}", sep, file_stem, ext)
                    }
                    "custom" => {
                        naming_pattern
                            .replace("{name}", &file_stem)
                            .replace("{ext}", ext)
                    }
                    _ => format!("{}_converted.{}", file_stem, ext),
                };
                
                let base_out = std::path::Path::new(&output_path).join(target_filename);
                let final_out = crate::file_manager::generate_unique_output_path(&base_out);
                
                // Extended format to engine mapping
                let input_ext = std::path::Path::new(&input_path)
                    .extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or("")
                    .to_lowercase();
                let is_input_image = matches!(input_ext.as_str(), "jpg" | "jpeg" | "png" | "gif" | "webp" | "bmp" | "tiff" | "svg" | "heic" | "avif");
                
                let converter = match ext.to_lowercase().as_str() {
                    "mp4" | "avi" | "mkv" | "mov" | "webm" | "flv" | "wmv" | "m4v" => Ok("ffmpeg"),
                    "mp3" | "wav" | "flac" | "aac" | "ogg" | "m4a" | "wma" | "opus" | "aiff" | "alac" | "ac3" => Ok("ffmpeg"),
                    "pdf" if is_input_image => Ok("magick"),
                    "pdf" | "docx" | "txt" | "md" | "html" | "odt" | "rtf" | "epub" | "pptx" => Ok("pandoc"),
                    "jpg" | "jpeg" | "png" | "gif" | "webp" | "bmp" | "tiff" | "svg" | "heic" | "ico" | "cur" | "avif" | "psd" | "psb" => Ok("magick"),
                    _ => Err(format!("Unsupported format: .{}", ext)),
                };
                
                let converter = match converter {
                    Ok(c) => c,
                    Err(e) => {
                        *has_errors_c.lock().unwrap() = true;
                        *last_error_c.lock().unwrap() = Some(e);
                        return;
                    }
                };
                
                let cmd_res = app_c.shell().sidecar(converter);
                let mut cmd = match cmd_res {
                    Ok(c) => c,
                    Err(e) => {
                        *has_errors_c.lock().unwrap() = true;
                        *last_error_c.lock().unwrap() = Some(format!("Conversion engine '{}' not found: {}", converter, e));
                        return;
                    }
                };
                
                let compression = j_c.get("compression").and_then(|v| v.as_f64()).unwrap_or(75.0);
                let preserve_metadata = j_c.get("preserveMetadata").and_then(|v| v.as_bool()).unwrap_or(true);
                
                // --- NEW DOCUMENT TO IMAGE PIPELINE ---
                let mut intermediate_pngs = Vec::new();
                if conv_type == "doc-img" {
                    // Update progress to 25% (reading document)
                    {
                        let mut prog_lock = file_progresses_c.lock().unwrap();
                        if merge_to_single_document {
                            for i in 0..total_files_f as usize { prog_lock[i] = f64::max(prog_lock[i], 25.0); }
                        } else { prog_lock[index] = f64::max(prog_lock[index], 25.0); }
                    }
                    
                    let target_width = j_c.get("resize").and_then(|r| r.get("width")).and_then(|w| w.as_u64()).map(|w| w as u32);
                    let is_pdf = input_ext.to_lowercase() == "pdf";
                    
                    let rendered_res = if is_pdf {
                        crate::document_processor::render_pdf_to_images(
                            std::path::Path::new(&input_path),
                            std::path::Path::new(&output_path),
                            &file_stem,
                            &ext,
                            target_width
                        ).await
                    } else {
                        crate::document_processor::convert_doc_to_images(
                            &app_c,
                            std::path::Path::new(&input_path),
                            std::path::Path::new(&output_path),
                            &file_stem
                        ).await
                    };
                    
                    match rendered_res {
                        Ok(pngs) => {
                            intermediate_pngs = pngs;
                            // Progress to 75% (rendering complete, now post-processing)
                            {
                                let mut prog_lock = file_progresses_c.lock().unwrap();
                                if merge_to_single_document {
                                    for i in 0..total_files_f as usize { prog_lock[i] = f64::max(prog_lock[i], 75.0); }
                                } else { prog_lock[index] = f64::max(prog_lock[index], 75.0); }
                            }
                        },
                        Err(e) => {
                            *has_errors_c.lock().unwrap() = true;
                            *last_error_c.lock().unwrap() = Some(format!("Document rendering failed: {}", e));
                            return;
                        }
                    }
                }
                // --- END NEW PIPELINE ---

                
                if converter == "magick" {
                    if !hw_accel {
                        cmd = cmd.env("MAGICK_OCL_DEVICE", "OFF");
                    }
                    cmd = cmd.arg("-monitor");
                    
                    let is_doc_output = matches!(ext.to_lowercase().as_str(), "pdf" | "docx" | "odt" | "rtf" | "epub" | "xps");
                    if is_doc_output {
                        let doc_layout = j_c.get("documentLayout");
                        let watermark = j_c.get("watermark");
                        
                        let mut img_paths = Vec::new();
                        if merge_to_single_document {
                            if !intermediate_pngs.is_empty() {
                                for png in &intermediate_pngs {
                                    img_paths.push(png.to_string_lossy().to_string());
                                }
                            } else {
                                for f in all_files.iter() {
                                    if let Some(p) = f.get("path").and_then(|v| v.as_str()) {
                                        img_paths.push(p.to_string());
                                    }
                                }
                            }
                        } else {
                            if !intermediate_pngs.is_empty() {
                                for png in &intermediate_pngs {
                                    img_paths.push(png.to_string_lossy().to_string());
                                }
                            } else {
                                img_paths.push(input_path.clone());
                            }
                        }

                        let pipeline_args = crate::image_pdf_pipeline::build_pipeline_args(
                            &img_paths,
                            doc_layout,
                            compression,
                            preserve_metadata,
                            watermark,
                        );

                        for arg in pipeline_args {
                            cmd = cmd.arg(arg);
                        }
                    } else {
                        let is_multi_frame_output = matches!(ext.to_lowercase().as_str(), "gif" | "pdf" | "tiff" | "tif" | "ico");
                        let get_input_arg = |path: &str| -> String {
                            let path_ext = std::path::Path::new(path).extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
                            let is_multi_frame_input = matches!(path_ext.as_str(), "ico" | "gif" | "tiff" | "tif" | "webp" | "psd" | "psb" | "heic");
                            if is_multi_frame_input && !is_multi_frame_output && !split_to_multiple_images {
                                format!("{}[0]", path)
                            } else {
                                path.to_string()
                            }
                        };

                        if merge_to_single_document {
                            if !intermediate_pngs.is_empty() {
                                for png in &intermediate_pngs {
                                    cmd = cmd.arg(png.to_string_lossy().to_string());
                                }
                            } else {
                                for f in all_files.iter() {
                                    if let Some(p) = f.get("path").and_then(|v| v.as_str()) {
                                        cmd = cmd.arg(get_input_arg(p));
                                    }
                                }
                            }
                        } else {
                            if !intermediate_pngs.is_empty() {
                                for png in &intermediate_pngs {
                                    cmd = cmd.arg(png.to_string_lossy().to_string());
                                }
                            } else {
                                cmd = cmd.arg(get_input_arg(&input_path));
                            }
                        }
                        
                        if conv_type == "doc-img" && !split_to_multiple_images {
                            cmd = cmd.arg("-append");
                        }
                        
                        let img_settings = j_c.get("imageSettings");
                        let ext_lower = ext.to_lowercase();
                        let supports_alpha = matches!(ext_lower.as_str(), "png" | "webp" | "avif" | "heif" | "heic" | "psd" | "tiff" | "tif" | "tga" | "gif");

                        // Step 1: Auto Rotation
                        if let Some(rot) = img_settings.and_then(|s| s.get("autoRotation")).and_then(|v| v.as_str()) {
                            match rot {
                                "AUTO_EXIF" => { cmd = cmd.arg("-auto-orient"); }
                                "CW_90" => { cmd = cmd.arg("-rotate").arg("90"); }
                                "CW_180" => { cmd = cmd.arg("-rotate").arg("180"); }
                                "CW_270" => { cmd = cmd.arg("-rotate").arg("270"); }
                                _ => {}
                            }
                        } else {
                            cmd = cmd.arg("-auto-orient");
                        }

                        // Step 2: Color Profile
                        if let Some(cp) = img_settings.and_then(|s| s.get("colorProfile")).and_then(|v| v.as_str()) {
                            match cp {
                                "SRGB" => { cmd = cmd.arg("-colorspace").arg("sRGB"); }
                                "ADOBE_RGB" => { cmd = cmd.arg("-colorspace").arg("sRGB"); }
                                "DISPLAY_P3" => { cmd = cmd.arg("-colorspace").arg("sRGB"); }
                                _ => {}
                            }
                        }

                        // Resolve target width and height from resolution preset or custom
                        let mut target_w: i64 = 0;
                        let mut target_h: i64 = 0;

                        let res_mode = img_settings.and_then(|s| s.get("resizeMode")).and_then(|v| v.as_str()).unwrap_or("KEEP_ORIGINAL");
                        let res_preset = img_settings.and_then(|s| s.get("resolution")).and_then(|v| v.as_str()).unwrap_or("KEEP_ORIGINAL");

                        if res_mode == "CUSTOM" {
                            target_w = img_settings.and_then(|s| s.get("customWidth")).and_then(|v| v.as_i64()).unwrap_or(0);
                            target_h = img_settings.and_then(|s| s.get("customHeight")).and_then(|v| v.as_i64()).unwrap_or(0);
                        } else if res_preset != "KEEP_ORIGINAL" {
                            match res_preset {
                                "8K" => { target_w = 7680; target_h = 4320; }
                                "5K" => { target_w = 5120; target_h = 2880; }
                                "4K_UHD" => { target_w = 3840; target_h = 2160; }
                                "2K_QHD" => { target_w = 2560; target_h = 1440; }
                                "FULL_HD" => { target_w = 1920; target_h = 1080; }
                                "HD" => { target_w = 1280; target_h = 720; }
                                "SD" => { target_w = 854; target_h = 480; }
                                "VGA" => { target_w = 640; target_h = 480; }
                                _ => {}
                            }
                        }

                        // Steps 3, 4 & 5: Background Fill, Resize & Aspect Ratio
                        let bg_choice = img_settings.and_then(|s| s.get("background")).and_then(|v| v.as_str()).unwrap_or("AUTO");

                        let bg_color = match bg_choice {
                            "WHITE" => "white",
                            "BLACK" => "black",
                            "TRANSPARENT" => if supports_alpha { "none" } else { "white" },
                            "AUTO" => if supports_alpha { "none" } else { "white" },
                            _ => if supports_alpha { "none" } else { "white" },
                        };

                        // CRITICAL: Declare -background BEFORE -extent or -flatten
                        cmd = cmd.arg("-background").arg(bg_color);

                        let aspect_ratio = img_settings.and_then(|s| s.get("aspectRatio")).and_then(|v| v.as_str()).unwrap_or("PRESERVE");
                        
                        if target_w > 0 || target_h > 0 {
                            let tw = if target_w > 0 { target_w.to_string() } else { "".to_string() };
                            let th = if target_h > 0 { target_h.to_string() } else { "".to_string() };

                            if res_mode == "FILL" || aspect_ratio == "CROP_TO_FIT" {
                                cmd = cmd.arg("-resize").arg(format!("{}x{}^", tw, th))
                                         .arg("-gravity").arg("center")
                                         .arg("-extent").arg(format!("{}x{}", tw, th));
                            } else if aspect_ratio == "STRETCH" {
                                cmd = cmd.arg("-resize").arg(format!("{}x{}!", tw, th));
                            } else {
                                // Fit Inside / Preserve (default)
                                cmd = cmd.arg("-resize").arg(format!("{}x{}", tw, th))
                                         .arg("-gravity").arg("center")
                                         .arg("-extent").arg(format!("{}x{}", tw, th));
                            }
                        } else if let Some(resize) = j_c.get("resize") {
                            // Fallback to legacy resize if present
                            let w = resize.get("width").and_then(|v| v.as_i64());
                            let h = resize.get("height").and_then(|v| v.as_i64());
                            let maintain = resize.get("maintainAspect").and_then(|v| v.as_bool()).unwrap_or(true);
                            match (w, h) {
                                (Some(width), Some(height)) => {
                                    let arg = if maintain { format!("{}x{}", width, height) } else { format!("{}x{}!", width, height) };
                                    cmd = cmd.arg("-resize").arg(arg);
                                }
                                (Some(width), None) => { cmd = cmd.arg("-resize").arg(format!("{}", width)); }
                                (None, Some(height)) => { cmd = cmd.arg("-resize").arg(format!("x{}", height)); }
                                _ => {}
                            }
                        }

                        if !supports_alpha || bg_choice == "WHITE" || bg_choice == "BLACK" {
                            cmd = cmd.arg("-alpha").arg("remove").arg("-alpha").arg("off");
                        }

                        // Step 6: Quality/Compression
                        let q = if compression > 0.0 {
                            (100.0 - (compression * 0.2)).clamp(85.0, 100.0)
                        } else {
                            95.0
                        };
                        cmd = cmd.arg("-quality").arg(format!("{}", q as i32));

                        // Step 7: DPI Metadata
                        let dpi_choice = img_settings.and_then(|s| s.get("dpi")).and_then(|v| v.as_str()).unwrap_or("KEEP_ORIGINAL");
                        if dpi_choice != "KEEP_ORIGINAL" && !matches!(ext_lower.as_str(), "gif" | "ico" | "dds") {
                            cmd = cmd.arg("-density").arg(dpi_choice);
                        }

                        // Step 8: Metadata Strip / Keep
                        let meta_choice = img_settings.and_then(|s| s.get("metadata")).and_then(|v| v.as_str()).unwrap_or("KEEP_ALL");
                        if meta_choice == "REMOVE_ALL" || !preserve_metadata {
                            cmd = cmd.arg("-strip");
                        } else if meta_choice == "REMOVE_GPS" {
                            cmd = cmd.arg("-strip");
                        }
                        
                        if let Some(watermark) = j_c.get("watermark") {
                            if watermark.get("enabled").and_then(|v| v.as_bool()).unwrap_or(false) {
                                let text = watermark.get("text").and_then(|v| v.as_str()).unwrap_or("Filenova");
                                let pos = watermark.get("position").and_then(|v| v.as_str()).unwrap_or("bottom-right");
                                let opacity = watermark.get("opacity").and_then(|v| v.as_f64()).unwrap_or(50.0) / 100.0;
                                let size = watermark.get("fontSize").and_then(|v| v.as_i64()).unwrap_or(24);
                                
                                let gravity = match pos {
                                    "center" => "Center",
                                    "bottom-right" => "SouthEast",
                                    "bottom-left" => "SouthWest",
                                    "top-right" => "NorthEast",
                                    "top-left" => "NorthWest",
                                    _ => "SouthEast"
                                };
                                
                                cmd = cmd.arg("-gravity").arg(gravity)
                                    .arg("-fill").arg(format!("rgba(255,255,255,{})", opacity))
                                    .arg("-pointsize").arg(format!("{}", size))
                                    .arg("-annotate").arg("+10+10").arg(text);
                            }
                        }
                    }
                    
                    cmd = cmd.arg(final_out.to_string_lossy().to_string());
                } else if converter == "ffmpeg" {
                    if hw_accel {
                        cmd = cmd.arg("-hwaccel").arg("auto");
                    }
                    cmd = cmd.arg("-i").arg(&input_path);
                    
                    let is_video = match ext.to_lowercase().as_str() {
                        "mp4" | "avi" | "mkv" | "mov" | "webm" | "flv" | "wmv" | "m4v" => true,
                        _ => false,
                    };
                    
                    let mut vf_filters = Vec::new();
                    
                    if is_video {
                        let crf = 18 + ((compression / 100.0) * 20.0) as i32;
                        cmd = cmd.args(["-crf", &crf.to_string(), "-preset", "medium"]);
                        
                        if let Some(resize) = j_c.get("resize") {
                            let w = resize.get("width").and_then(|v| v.as_i64());
                            let h = resize.get("height").and_then(|v| v.as_i64());
                            let maintain = resize.get("maintainAspect").and_then(|v| v.as_bool()).unwrap_or(true);
                            
                            match (w, h) {
                                (Some(width), Some(height)) => {
                                    let arg = if maintain { format!("scale={}:{}:force_original_aspect_ratio=decrease", width, height) } else { format!("scale={}:{}", width, height) };
                                    vf_filters.push(arg);
                                }
                                (Some(width), None) => { vf_filters.push(format!("scale={}:-2", width)); }
                                (None, Some(height)) => { vf_filters.push(format!("scale=-2:{}", height)); }
                                _ => {}
                            }
                        }
                        
                        if let Some(watermark) = j_c.get("watermark") {
                            if watermark.get("enabled").and_then(|v| v.as_bool()).unwrap_or(false) {
                                let text = watermark.get("text").and_then(|v| v.as_str()).unwrap_or("Filenova");
                                let pos = watermark.get("position").and_then(|v| v.as_str()).unwrap_or("bottom-right");
                                let opacity = watermark.get("opacity").and_then(|v| v.as_f64()).unwrap_or(50.0) / 100.0;
                                let size = watermark.get("fontSize").and_then(|v| v.as_i64()).unwrap_or(24);
                                
                                let x_y = match pos {
                                    "center" => "(w-tw)/2:(h-th)/2",
                                    "bottom-right" => "w-tw-10:h-th-10",
                                    "bottom-left" => "10:h-th-10",
                                    "top-right" => "w-tw-10:10",
                                    "top-left" => "10:10",
                                    _ => "w-tw-10:h-th-10"
                                };
                                
                                #[cfg(target_os = "windows")]
                                let font_opt = if std::path::Path::new("C:/Windows/Fonts/arial.ttf").exists() {
                                    ":fontfile='C:/Windows/Fonts/arial.ttf'".to_string()
                                } else {
                                    "".to_string()
                                };
                                #[cfg(not(target_os = "windows"))]
                                let font_opt = "".to_string();
                                
                                let escaped_text = text
                                    .replace('\\', "\\\\")
                                    .replace('\'', "\\'")
                                    .replace(':', "\\:");
                                let drawtext = format!(
                                    "drawtext=text='{}':fontcolor=white@{:0.2}:fontsize={}{}:x={}:y={}",
                                    escaped_text, opacity, size, font_opt, x_y.split(':').nth(0).unwrap(), x_y.split(':').nth(1).unwrap()
                                );
                                vf_filters.push(drawtext);
                            }
                        }
                        
                        if !vf_filters.is_empty() {
                            cmd = cmd.arg("-vf").arg(vf_filters.join(","));
                        }
                    } else {
                        let bitrate = (320.0 - (compression / 100.0 * 256.0)) as i32;
                        cmd = cmd.args(["-b:a", &format!("{}k", bitrate)]);
                    }
                    
                    if preserve_metadata {
                        cmd = cmd.arg("-map_metadata").arg("0");
                    } else {
                        cmd = cmd.args(["-map_metadata", "-1", "-map_chapters", "-1"]);
                    }
                    
                    cmd = cmd.args(["-y", &final_out.to_string_lossy().to_string()]);
                } else {
                    let input_ext = std::path::Path::new(&input_path)
                        .extension()
                        .and_then(|e| e.to_str())
                        .unwrap_or("")
                        .to_string();
                    if !input_ext.is_empty() {
                        cmd = cmd.arg("-f").arg(&input_ext);
                    }
                    if !ext.is_empty() {
                        cmd = cmd.arg("-t").arg(ext);
                    }
                    cmd = cmd.args([&input_path, "-o", &final_out.to_string_lossy().to_string()]);
                }
                
                // Emit start
                let agg_progress = {
                    let sum: f64 = file_progresses_c.lock().unwrap().iter().sum();
                    let raw_agg = (sum / total_files_f) * 100.0;
                    let mut max_lock = max_emitted_c.lock().unwrap();
                    if raw_agg > *max_lock {
                        *max_lock = raw_agg;
                    }
                    *max_lock
                };
                let _ = app_c.emit(&format!("progress_{}", j_id_c), serde_json::json!({
                    "progress": agg_progress,
                    "status": "converting",
                    "current_file": input_path.clone()
                }));
                
                if let Ok((mut rx, child)) = cmd.spawn() {
                    // Register child
                    {
                        if let Some(children) = app_c.state::<ActiveJobs>().children.lock().unwrap().get_mut(&j_id_c) {
                            children.push(child);
                        }
                    }
                    
                    let mut ffmpeg_parser = crate::parsers::ffmpeg::FfmpegParser::new();
                    let magick_parser = crate::parsers::magick::MagickParser::new();
                    
                    let file_timeout = std::time::Duration::from_secs(600);
                    loop {
                        let result = tokio::time::timeout(file_timeout, rx.recv()).await;
                        match result {
                            Ok(Some(event)) => {
                                let line_text = match event {
                                    CommandEvent::Stderr(line) => Some(String::from_utf8_lossy(&line).to_string()),
                                    CommandEvent::Stdout(line) => Some(String::from_utf8_lossy(&line).to_string()),
                                    CommandEvent::Terminated(_) => break,
                                    _ => None,
                                };

                                if let Some(text) = line_text {
                                    let mut new_pct = None;
                                    let mut speed = None;
                                    let mut eta = None;
                                    
                                    if converter == "ffmpeg" {
                                        let (pct_opt, spd_opt, eta_opt) = ffmpeg_parser.parse_line(&text);
                                        new_pct = pct_opt;
                                        speed = spd_opt;
                                        eta = eta_opt;
                                    } else if converter == "magick" {
                                        new_pct = magick_parser.parse_line(&text);
                                    }
                                    
                                    let mut should_emit = false;
                                    
                                    // Update this file's progress
                                    if let Some(pct) = new_pct {
                                        let clamped_pct = pct.clamp(0.0, 100.0);
                                        let mut prog_lock = file_progresses_c.lock().unwrap();
                                        let current_pct = prog_lock[index];
                                        if clamped_pct > current_pct || clamped_pct == 100.0 {
                                            should_emit = true;
                                            if merge_to_single_document {
                                                for i in 0..total_files_f as usize {
                                                    prog_lock[i] = f64::max(prog_lock[i], clamped_pct);
                                                }
                                            } else {
                                                prog_lock[index] = f64::max(current_pct, clamped_pct);
                                            }
                                        }
                                    }
                                    
                                    if should_emit {
                                        let agg_progress = {
                                            let sum: f64 = file_progresses_c.lock().unwrap().iter().sum();
                                            let raw_agg = (sum / total_files_f) * 100.0;
                                            let mut max_lock = max_emitted_c.lock().unwrap();
                                            if raw_agg > *max_lock {
                                                *max_lock = raw_agg;
                                            }
                                            *max_lock
                                        };
                                        
                                        let fp_array = file_progresses_c.lock().unwrap().clone();
                                        
                                        let _ = app_c.emit(&format!("progress_{}", j_id_c), serde_json::json!({
                                            "progress": agg_progress.clamp(0.0, 100.0),
                                            "status": "converting",
                                            "current_file": input_path.clone(),
                                            "file_progresses": fp_array,
                                            "speed": speed,
                                            "eta": eta
                                        }));
                                    }
                                }
                            }
                            Ok(None) => break,
                            Err(_) => {
                                *has_errors_c.lock().unwrap() = true;
                                *last_error_c.lock().unwrap() = Some("Conversion timed out after 10 minutes".to_string());
                                if let Some(children) = app_c.state::<ActiveJobs>().children.lock().unwrap().get_mut(&j_id_c) {
                                    for child in children.drain(..) {
                                        let _ = child.kill();
                                    }
                                }
                                if final_out.exists() { let _ = std::fs::remove_file(&final_out); }
                                break;
                            }
                        }
                    }
                    
                    // Check cancellation
                    let was_cancelled = {
                        let has_key = app_c.state::<ActiveJobs>().children.lock().unwrap().contains_key(&j_id_c);
                        !has_key
                    };
                    
                    if was_cancelled {
                        if final_out.exists() { let _ = std::fs::remove_file(&final_out); }
                        *has_errors_c.lock().unwrap() = true;
                        *last_error_c.lock().unwrap() = Some("Conversion cancelled by user".to_string());
                        return;
                    }
                    
                    let mut output_files_found = Vec::new();
                    
                    if final_out.exists() {
                        output_files_found.push(final_out.clone());
                    } else if conv_type == "doc-img" && split_to_multiple_images {
                        let stem = final_out.file_stem().unwrap_or_default().to_string_lossy();
                        let ext = final_out.extension().unwrap_or_default().to_string_lossy();
                        let parent = final_out.parent().unwrap_or(std::path::Path::new(""));
                        
                        let mut i = 0;
                        loop {
                            let f = parent.join(format!("{}-{}.{}", stem, i, ext));
                            if f.exists() {
                                output_files_found.push(f);
                                i += 1;
                            } else {
                                break;
                            }
                        }
                    }

                    if !output_files_found.is_empty() {
                        // Mark file complete (100%)
                        let agg_progress = {
                            let mut prog_lock = file_progresses_c.lock().unwrap();
                            if merge_to_single_document {
                                for i in 0..total_files_f as usize {
                                    prog_lock[i] = 100.0;
                                }
                            } else {
                                prog_lock[index] = 100.0;
                            }
                            let sum: f64 = prog_lock.iter().sum();
                            let raw_agg = (sum / total_files_f) * 100.0;
                            let mut max_lock = max_emitted_c.lock().unwrap();
                            if raw_agg > *max_lock {
                                *max_lock = raw_agg;
                            }
                            *max_lock
                        };

                        let fp_array = file_progresses_c.lock().unwrap().clone();
                        
                        let _ = app_c.emit(&format!("progress_{}", j_id_c), serde_json::json!({
                            "progress": agg_progress.clamp(0.0, 100.0),
                            "status": "converting",
                            "current_file": input_path.clone(),
                            "file_progresses": fp_array
                        }));

                        for out_f in output_files_found {
                            output_files_list_c.lock().unwrap().push(serde_json::json!({
                                "path": out_f.to_string_lossy().to_string(),
                                "size": out_f.metadata().map(|m| m.len()).unwrap_or(0)
                            }));
                        }
                    } else {
                        *has_errors_c.lock().unwrap() = true;
                        *last_error_c.lock().unwrap() = Some(format!("Failed to create output file {}", final_out.display()));
                    }
                } else {
                    *has_errors_c.lock().unwrap() = true;
                    *last_error_c.lock().unwrap() = Some(format!("Failed to spawn {}", converter));
                }
                
                // Cleanup intermediate PNGs
                for png in intermediate_pngs {
                    if png.exists() {
                        let _ = std::fs::remove_file(png);
                    }
                }
            });
            
            tasks.push(task);
        }
        
        // Wait for all concurrent tasks to finish
        for t in tasks {
            let _ = t.await;
        }
        
        // Remove from active registry
        {
            app_clone.state::<ActiveJobs>().children.lock().unwrap().remove(&j_id);
        }

        let duration_ms = start_time.elapsed().as_millis() as i64;
        let is_cancelled = last_error.lock().unwrap().as_deref() == Some("Conversion cancelled by user");
        
        let errs = has_errors.lock().unwrap();
        let out_list = output_files_list.lock().unwrap();
        
        let final_status = if is_cancelled {
            "cancelled"
        } else if *errs && out_list.is_empty() {
            "failed"
        } else if *errs {
            "partial"
        } else {
            "completed"
        };
        
        let ext = j_clone.get("outputFormat").and_then(|v| v.as_str()).unwrap_or("out");
        
        let err_msg = last_error.lock().unwrap().clone();
        
        crate::db::insert_history(
            &app_clone,
            &j_id,
            &conversion_type,
            serde_json::json!(files),
            ext,
            j_clone.clone(),
            final_status,
            Some(duration_ms),
            serde_json::json!(*out_list),
            err_msg,
        ).unwrap_or_else(|e| println!("Failed to insert history: {}", e));
        
        {
            let mut max_lock = max_emitted_progress.lock().unwrap();
            *max_lock = 100.0;
        }

        // Final complete emission with output files
        let _ = app_clone.emit(&format!("progress_{}", j_id), serde_json::json!({
            "progress": 100.0,
            "status": final_status,
            "output_files": serde_json::json!(*out_list)
        }));
    });

    Ok(job_id)
}

#[allow(dead_code)]
pub fn get_document_layout_args(
    doc_layout: Option<&Value>,
    input_image_dims: Option<(u32, u32)>,
) -> Vec<String> {
    let page_size_setting = doc_layout.and_then(|l| l.get("pageSize")).and_then(|v| v.as_str()).unwrap_or("auto");
    let orientation_setting = doc_layout.and_then(|l| l.get("orientation")).and_then(|v| v.as_str()).unwrap_or("auto");
    let margin_setting = doc_layout.and_then(|l| l.get("margin")).and_then(|v| v.as_str()).unwrap_or("normal");
    let scaling_setting = doc_layout.and_then(|l| l.get("scaling")).and_then(|v| v.as_str()).unwrap_or("fit");
    let alignment_setting = doc_layout.and_then(|l| l.get("alignment")).and_then(|v| v.as_str()).unwrap_or("center");
    let aspect_ratio_setting = doc_layout.and_then(|l| l.get("aspectRatio")).and_then(|v| v.as_str()).unwrap_or("preserve");

    // 300 DPI High Resolution Density (72 points = 1 inch = 300 pixels)
    let dpi = 300.0f64;
    let pt_to_px = dpi / 72.0f64; // ~4.16667

    let (base_w_pt, base_h_pt) = match page_size_setting.to_lowercase().as_str() {
        "letter" => (612.0f64, 792.0f64),
        "legal" => (612.0f64, 1008.0f64),
        "a5" => (419.53f64, 595.28f64),
        _ => (595.28f64, 841.89f64), // A4 default
    };

    let is_landscape = match orientation_setting.to_lowercase().as_str() {
        "landscape" => true,
        "portrait" => false,
        _ => {
            if let Some((img_w, img_h)) = input_image_dims {
                img_w > img_h
            } else {
                false
            }
        }
    };

    let (page_w_pt, page_h_pt) = if is_landscape {
        (base_w_pt.max(base_h_pt), base_w_pt.min(base_h_pt))
    } else {
        (base_w_pt.min(base_h_pt), base_w_pt.max(base_h_pt))
    };

    let margin_pt = match margin_setting.to_lowercase().as_str() {
        "none" => 0.0f64,
        "narrow" => 28.35f64, // 10 mm
        "wide" => 85.04f64,   // 30 mm
        _ => 56.69f64,        // normal: 20 mm
    };

    let avail_w_pt = (page_w_pt - 2.0 * margin_pt).max(1.0);
    let avail_h_pt = (page_h_pt - 2.0 * margin_pt).max(1.0);

    // High resolution 300 DPI pixel dimensions
    let avail_w_px = (avail_w_pt * pt_to_px).round() as u32;
    let avail_h_px = (avail_h_pt * pt_to_px).round() as u32;
    let page_w_px = (page_w_pt * pt_to_px).round() as u32;
    let page_h_px = (page_h_pt * pt_to_px).round() as u32;

    let gravity = match alignment_setting.to_lowercase().as_str() {
        "top-left" => "NorthWest",
        "top-right" => "NorthEast",
        "bottom-left" => "SouthWest",
        "bottom-right" => "SouthEast",
        _ => "Center",
    };

    let resize_arg = if aspect_ratio_setting.to_lowercase() == "stretch" {
        format!("{}x{}!", avail_w_px, avail_h_px)
    } else {
        match scaling_setting.to_lowercase().as_str() {
            "fill" => format!("{}x{}^", avail_w_px, avail_h_px),
            "original" => "".to_string(),
            _ => format!("{}x{}", avail_w_px, avail_h_px),
        }
    };

    let extent_str = format!("{}x{}", page_w_px, page_h_px);
    let page_str = format!("{}x{}", page_w_pt.round() as u32, page_h_pt.round() as u32);

    let mut args = Vec::new();
    args.push("-density".to_string());
    args.push("300".to_string());
    args.push("-filter".to_string());
    args.push("Lanczos".to_string());
    if !resize_arg.is_empty() {
        args.push("-resize".to_string());
        args.push(resize_arg);
    }
    args.push("-gravity".to_string());
    args.push(gravity.to_string());
    args.push("-background".to_string());
    args.push("white".to_string());
    args.push("-extent".to_string());
    args.push(extent_str);
    args.push("-page".to_string());
    args.push(page_str);

    args
}
