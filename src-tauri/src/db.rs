use rusqlite::{Connection, Result};
use tauri::AppHandle;
use tauri::Manager;
use std::fs;

pub fn get_db_path(app: &AppHandle) -> std::path::PathBuf {
    let app_dir = app.path().app_data_dir().unwrap();
    if !app_dir.exists() {
        fs::create_dir_all(&app_dir).unwrap();
    }
    app_dir.join("filenova_history.db")
}

pub fn init_db(app: &AppHandle) -> Result<()> {
    let db_path = get_db_path(app);
    let conn = Connection::open(&db_path)?;
    
    // Enable WAL mode for performance
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;",
    )?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS conversions (
            id TEXT PRIMARY KEY,
            job_id TEXT NOT NULL,
            timestamp TEXT NOT NULL,
            conversion_type TEXT NOT NULL,
            input_files TEXT NOT NULL,
            output_format TEXT NOT NULL,
            settings TEXT NOT NULL,
            status TEXT NOT NULL,
            duration_ms INTEGER,
            output_files TEXT,
            errors TEXT
        )",
        [],
    )?;
    
    conn.execute("CREATE INDEX IF NOT EXISTS idx_timestamp ON conversions(timestamp DESC)", [])?;
    
    Ok(())
}

pub fn insert_history(
    app: &AppHandle,
    job_id: &str,
    conversion_type: &str,
    input_files: serde_json::Value,
    output_format: &str,
    settings: serde_json::Value,
    status: &str,
    duration_ms: Option<i64>,
    output_files: serde_json::Value,
    errors: Option<String>,
) -> Result<()> {
    let db_path = get_db_path(app);
    let conn = Connection::open(&db_path)?;
    
    let now = std::time::SystemTime::now();
    let since_the_epoch = now.duration_since(std::time::UNIX_EPOCH).unwrap();
    
    // Simple ISO-like fallback or just unix timestamp string since UI can format it
    let timestamp = format!("{}", since_the_epoch.as_secs());
    let id = format!("{}_{}", job_id, since_the_epoch.as_millis());
    
    conn.execute(
        "INSERT INTO conversions (id, job_id, timestamp, conversion_type, input_files, output_format, settings, status, duration_ms, output_files, errors) 
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        rusqlite::params![
            id,
            job_id,
            timestamp,
            conversion_type,
            input_files.to_string(),
            output_format,
            settings.to_string(),
            status,
            duration_ms,
            output_files.to_string(),
            errors
        ],
    )?;
    
    Ok(())
}

use serde_json::Value;

pub fn fetch_history(app: &AppHandle, limit: usize, offset: usize) -> Result<Vec<Value>> {
    let db_path = get_db_path(app);
    let conn = Connection::open(&db_path)?;
    
    let mut stmt = conn.prepare("SELECT * FROM conversions ORDER BY timestamp DESC LIMIT ? OFFSET ?")?;
    let rows = stmt.query_map([limit as i64, offset as i64], |row| {
        let entry = serde_json::json!({
            "id": row.get::<_, String>(0)?,
            "job_id": row.get::<_, String>(1)?,
            "timestamp": row.get::<_, String>(2)?,
            "conversion_type": row.get::<_, String>(3)?,
            "input_files": serde_json::from_str::<Value>(&row.get::<_, String>(4)?).unwrap_or(serde_json::json!([])),
            "output_format": row.get::<_, String>(5)?,
            "settings": serde_json::from_str::<Value>(&row.get::<_, String>(6)?).unwrap_or(serde_json::json!({})),
            "status": row.get::<_, String>(7)?,
            "duration_ms": row.get::<_, Option<i64>>(8)?,
            "output_files": serde_json::from_str::<Value>(&row.get::<_, String>(9)?).unwrap_or(serde_json::json!([])),
            "errors": row.get::<_, Option<String>>(10)?
        });
        Ok(entry)
    })?;
    
    let mut history = Vec::new();
    for row in rows {
        if let Ok(entry) = row {
            history.push(entry);
        }
    }
    
    Ok(history)
}

pub fn get_history_count(app: &AppHandle) -> Result<i64> {
    let db_path = get_db_path(app);
    let conn = Connection::open(&db_path)?;
    
    let count: i64 = conn.query_row("SELECT COUNT(*) FROM conversions", [], |row| row.get(0))?;
    Ok(count)
}

pub fn clear_history(app: &AppHandle) -> Result<()> {
    let db_path = get_db_path(app);
    let conn = Connection::open(&db_path)?;
    conn.execute("DELETE FROM conversions", [])?;
    Ok(())
}
