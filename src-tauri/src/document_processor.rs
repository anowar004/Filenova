use std::path::{Path, PathBuf};
use tauri::AppHandle;
use tauri_plugin_shell::ShellExt;

/// Convert a PDF to images using Windows Native PDF APIs
pub async fn render_pdf_to_images(
    input_pdf: &Path,
    output_dir: &Path,
    file_stem: &str,
    ext: &str,
    target_width: Option<u32>,
) -> Result<Vec<PathBuf>, String> {
    let input_pdf = input_pdf.to_path_buf();
    let output_dir = output_dir.to_path_buf();
    let file_stem = file_stem.to_string();
    let ext = ext.to_string();
    
    tokio::task::spawn_blocking(move || {
        render_pdf_to_images_sync(&input_pdf, &output_dir, &file_stem, &ext, target_width)
    }).await.map_err(|e| e.to_string())?
}

fn render_pdf_to_images_sync(
    input_pdf: &Path,
    output_dir: &Path,
    file_stem: &str,
    _ext: &str,
    target_width: Option<u32>,
) -> Result<Vec<PathBuf>, String> {
    use windows::core::HSTRING;
    use windows::Data::Pdf::*;
    use windows::Storage::*;
    use windows::Storage::Streams::*;
    
    unsafe {
        let _ = windows::Win32::System::Com::CoInitializeEx(None, windows::Win32::System::Com::COINIT_MULTITHREADED);
    }
    
    let result = futures::executor::block_on(async {
        let file_path = HSTRING::from(input_pdf.to_string_lossy().to_string());
        let file = StorageFile::GetFileFromPathAsync(&file_path)
            .map_err(|e| format!("Failed to open PDF file: {}", e))?
            .await
            .map_err(|e| format!("Failed to await PDF file: {}", e))?;
            
        let pdf_doc = PdfDocument::LoadFromFileAsync(&file)
            .map_err(|e| format!("Failed to load PDF document: {}", e))?
            .await
            .map_err(|e| format!("Failed to await PDF document: {}", e))?;
            
        let page_count = pdf_doc.PageCount().map_err(|e| e.to_string())?;
        if page_count == 0 {
            return Err("PDF has no pages".to_string());
        }
        
        let mut out_paths = Vec::new();
        
        for i in 0..page_count {
            let page = pdf_doc.GetPage(i).map_err(|e| e.to_string())?;
            let stream = InMemoryRandomAccessStream::new().map_err(|e| e.to_string())?;
            
            let options = PdfPageRenderOptions::new().map_err(|e| e.to_string())?;
            if let Some(w) = target_width {
                options.SetDestinationWidth(w).map_err(|e| e.to_string())?;
            }
            let bg = windows::UI::Color { A: 255, R: 255, G: 255, B: 255 };
            options.SetBackgroundColor(bg).map_err(|e| e.to_string())?;
            
            page.RenderWithOptionsToStreamAsync(&stream, &options)
                .map_err(|e| e.to_string())?
                .await
                .map_err(|e| e.to_string())?;
            
            let size = stream.Size().map_err(|e| e.to_string())? as usize;
            let mut buf = vec![0u8; size];
            
            let input_stream = stream.GetInputStreamAt(0).map_err(|e| e.to_string())?;
            let reader = DataReader::CreateDataReader(&input_stream).map_err(|e| e.to_string())?;
            reader.LoadAsync(size as u32).map_err(|e| e.to_string())?.await.map_err(|e| e.to_string())?;
            reader.ReadBytes(&mut buf).map_err(|e| e.to_string())?;
            
            let page_filename = format!("{}-{}.png", file_stem, i);
            let out_path = output_dir.join(&page_filename);
            
            std::fs::write(&out_path, &buf).map_err(|e| format!("Failed to write page image: {}", e))?;
            out_paths.push(out_path);
        }
        
        Ok(out_paths)
    });
    
    result
}

pub async fn convert_doc_to_images(
    app: &AppHandle,
    input_doc: &Path,
    output_dir: &Path,
    file_stem: &str,
) -> Result<Vec<PathBuf>, String> {
    let tmp_typ = output_dir.join(format!("{}.typ", file_stem));
    
    let pandoc_cmd = app.shell().sidecar("pandoc").map_err(|e| e.to_string())?
        .arg(input_doc.to_string_lossy().to_string())
        .arg("-t")
        .arg("typst")
        .arg("-o")
        .arg(tmp_typ.to_string_lossy().to_string());
        
    let output = pandoc_cmd.output().await.map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err(format!("Pandoc failed: {}", String::from_utf8_lossy(&output.stderr)));
    }
    
    if !tmp_typ.exists() {
        return Err("Pandoc succeeded but no .typ file was generated.".to_string());
    }
    
    let out_pattern = output_dir.join(format!("{}-{{p}}.png", file_stem));
    let typst_cmd = app.shell().sidecar("typst").map_err(|e| e.to_string())?
        .arg("compile")
        .arg(tmp_typ.to_string_lossy().to_string())
        .arg(out_pattern.to_string_lossy().to_string());
        
    let output2 = typst_cmd.output().await.map_err(|e| e.to_string())?;
    if !output2.status.success() {
        let _ = std::fs::remove_file(&tmp_typ);
        return Err(format!("Typst failed: {}", String::from_utf8_lossy(&output2.stderr)));
    }
    
    let _ = std::fs::remove_file(&tmp_typ);
    
    let mut out_paths = Vec::new();
    let mut i = 1;
    loop {
        let page_file = output_dir.join(format!("{}-{}.png", file_stem, i));
        if page_file.exists() {
            out_paths.push(page_file);
            i += 1;
        } else {
            break;
        }
    }
    
    if out_paths.is_empty() {
        return Err("Typst generated no images.".to_string());
    }
    
    Ok(out_paths)
}
