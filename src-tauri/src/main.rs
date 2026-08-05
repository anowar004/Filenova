#![cfg_attr(
    all(not(debug_assertions), target_os = "windows"),
    windows_subsystem = "windows"
)]

use tauri::Manager;

mod commands;
mod db;
mod file_manager;
mod process_manager;
mod parsers;
mod smart_conversion;
mod document_processor;
mod image_pdf_pipeline;

fn main() {
    tauri::Builder::default()
        .manage(process_manager::ActiveJobs {
            children: std::sync::Arc::new(std::sync::Mutex::new(std::collections::HashMap::new())),
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            // Initialize database on startup
            let app_handle = app.handle();
            let conn = db::init_db(app_handle).expect("Failed to initialize database");
            app.manage(db::DbState { conn: std::sync::Mutex::new(conn) });
            
            // Clean up old temp files
            file_manager::cleanup_temp_files(app_handle).ok();
            
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_system_profile,
            commands::validate_input_files,
            commands::start_conversion,
            commands::start_smart_conversion,
            commands::cancel_conversion,
            commands::get_conversion_history,
            commands::open_output_folder,
            commands::get_format_capabilities,
            commands::clear_conversion_history,
            commands::get_config,
            commands::set_config_value,
            commands::get_lifetime_stats,
            commands::get_engine_health,
            commands::open_path,
            commands::reset_config,
            commands::check_for_update,
            commands::restart_app,
            commands::get_app_version,
            commands::delete_conversion_history_item,
            commands::delete_file_and_history_item
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
