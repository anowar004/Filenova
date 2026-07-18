use std::fs;
use std::path::{Path, PathBuf};
use tauri::AppHandle;
use tauri::Manager;

pub fn get_temp_dir(app: &AppHandle, job_id: &str) -> PathBuf {
    let temp = app.path().app_local_data_dir().unwrap().join("temp").join(job_id);
    fs::create_dir_all(&temp).ok();
    temp
}

pub fn cleanup_temp_files(app: &AppHandle) -> std::io::Result<()> {
    let temp_dir = app.path().app_local_data_dir().unwrap().join("temp");
    if temp_dir.exists() {
        fs::remove_dir_all(temp_dir)?;
    }
    Ok(())
}

pub fn generate_unique_output_path(base_path: &Path) -> PathBuf {
    let mut path = base_path.to_path_buf();
    if !path.exists() {
        return path;
    }

    let file_stem = path.file_stem().unwrap_or_default().to_string_lossy().into_owned();
    let extension = path.extension().unwrap_or_default().to_string_lossy().into_owned();
    let parent = path.parent().unwrap_or_else(|| Path::new("")).to_path_buf();

    let mut counter = 2;
    loop {
        let new_name = if extension.is_empty() {
            format!("{}_{}", file_stem, counter)
        } else {
            format!("{}_{}.{}", file_stem, counter, extension)
        };
        
        path = parent.join(new_name);
        if !path.exists() {
            break;
        }
        counter += 1;
    }
    
    path
}
