use std::path::Path;
use serde_json::Value;
use super::analyzer::analyze_image;
use super::layout::compute_page_layout;
use super::scaling::compute_scaling;
use super::positioning::compute_positioning;

pub fn build_pipeline_args(
    image_paths: &[String],
    doc_layout: Option<&Value>,
    compression: f64,
    preserve_metadata: bool,
    watermark: Option<&Value>,
) -> Vec<String> {
    let mut args = Vec::new();

    for path_str in image_paths {
        let path = Path::new(path_str);
        if !path.exists() {
            continue;
        }

        let meta = analyze_image(path);
        let layout = compute_page_layout(&meta, doc_layout);
        let scaled = compute_scaling(&meta, &layout, doc_layout);
        let _pos = compute_positioning(&layout, &scaled, doc_layout);

        let alignment_setting = doc_layout
            .and_then(|l| l.get("alignment"))
            .and_then(|v| v.as_str())
            .unwrap_or("center");

        let gravity = match alignment_setting.to_lowercase().as_str() {
            "top-left" => "NorthWest",
            "top-right" => "NorthEast",
            "bottom-left" => "SouthWest",
            "bottom-right" => "SouthEast",
            _ => "Center",
        };

        args.push("(".to_string());
        args.push(path_str.to_string());
        args.push("-auto-orient".to_string());
        args.push("-filter".to_string());
        args.push("Lanczos".to_string());
        args.push("-resize".to_string());
        args.push(format!(
            "{}x{}!",
            scaled.render_width_px, scaled.render_height_px
        ));
        args.push("-background".to_string());
        args.push("white".to_string());
        args.push("-gravity".to_string());
        args.push(gravity.to_string());
        args.push("-extent".to_string());
        args.push(format!(
            "{}x{}",
            layout.page_width_px, layout.page_height_px
        ));
        let density = if compression > 90.0 {
            "100"
        } else if compression > 80.0 {
            "150"
        } else if compression > 55.0 {
            "200"
        } else {
            "300"
        };
        args.push("-density".to_string());
        args.push(density.to_string());
        args.push("-page".to_string());
        args.push(format!(
            "{}x{}",
            layout.page_width_px,
            layout.page_height_px
        ));
        args.push(")".to_string());
    }

    if !preserve_metadata {
        args.push("-strip".to_string());
    }

    // Stream Compression & Quality Calibration for PDF Generation
    if compression <= 0.0 {
        // High Quality / Lossless: Use Zip (Flate) compression
        args.push("-compress".to_string());
        args.push("Zip".to_string());
        args.push("-quality".to_string());
        args.push("100".to_string());
    } else {
        // Map compression level (1%..100%) to JPEG stream quality (92..35)
        let q = (92.0 - (compression / 100.0 * 57.0)).clamp(35.0, 95.0);
        args.push("-compress".to_string());
        args.push("JPEG".to_string());
        args.push("-quality".to_string());
        args.push(format!("{}", q as i32));
    }

    if let Some(wm) = watermark {
        if wm.get("enabled").and_then(|v| v.as_bool()).unwrap_or(false) {
            let text = wm.get("text").and_then(|v| v.as_str()).unwrap_or("Filenova");
            let pos = wm.get("position").and_then(|v| v.as_str()).unwrap_or("bottom-right");
            let opacity = wm.get("opacity").and_then(|v| v.as_f64()).unwrap_or(50.0) / 100.0;
            let size = wm.get("fontSize").and_then(|v| v.as_i64()).unwrap_or(24);

            let gravity = match pos {
                "center" => "Center",
                "bottom-right" => "SouthEast",
                "bottom-left" => "SouthWest",
                "top-right" => "NorthEast",
                "top-left" => "NorthWest",
                _ => "SouthEast",
            };

            args.push("-gravity".to_string());
            args.push(gravity.to_string());
            args.push("-fill".to_string());
            args.push(format!("rgba(255,255,255,{})", opacity));
            args.push("-pointsize".to_string());
            args.push(format!("{}", size));
            args.push("-annotate".to_string());
            args.push("+10+10".to_string());
            args.push(text.to_string());
        }
    }

    args
}
