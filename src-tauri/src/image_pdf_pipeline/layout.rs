use serde_json::Value;
use super::analyzer::ImageMetadata;

#[allow(dead_code)]
#[derive(Debug, Clone)]
pub struct PageDimensions {
    pub page_width_pt: f64,
    pub page_height_pt: f64,
    pub page_width_px: u32,
    pub page_height_px: u32,
    pub margin_pt: f64,
    pub margin_px: u32,
    pub avail_width_pt: f64,
    pub avail_height_pt: f64,
    pub avail_width_px: u32,
    pub avail_height_px: u32,
    pub is_landscape: bool,
}

pub fn compute_page_layout(meta: &ImageMetadata, doc_layout: Option<&Value>) -> PageDimensions {
    let page_size_str = doc_layout
        .and_then(|l| l.get("pageSize"))
        .and_then(|v| v.as_str())
        .unwrap_or("a4");

    let orientation_str = doc_layout
        .and_then(|l| l.get("orientation"))
        .and_then(|v| v.as_str())
        .unwrap_or("portrait");

    let auto_orient = doc_layout
        .and_then(|l| l.get("autoOrientation"))
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    let margin_str = doc_layout
        .and_then(|l| l.get("margin"))
        .and_then(|v| v.as_str())
        .unwrap_or("narrow");

    // 300 DPI Rendering standard: 1 pt = 300/72 px = 4.1666667 px
    let pt_to_px: f64 = 300.0 / 72.0;

    // Base dimensions in PDF points (72 points per inch)
    let (base_w_pt, base_h_pt): (f64, f64) = match page_size_str.to_lowercase().as_str() {
        "letter" => (612.0f64, 792.0f64),
        "legal" => (612.0f64, 1008.0f64),
        "a5" => (419.53f64, 595.28f64),
        _ => (595.28f64, 841.89f64), // A4 default (210 x 297 mm)
    };

    let is_landscape = if auto_orient || orientation_str.to_lowercase() == "auto" {
        meta.effective_width > meta.effective_height
    } else {
        orientation_str.to_lowercase() == "landscape"
    };

    let (page_w_pt, page_h_pt): (f64, f64) = if is_landscape {
        (base_w_pt.max(base_h_pt), base_w_pt.min(base_h_pt))
    } else {
        (base_w_pt.min(base_h_pt), base_w_pt.max(base_h_pt))
    };

    let margin_pt: f64 = match margin_str.to_lowercase().as_str() {
        "none" => 0.0f64,
        "narrow" => 28.3465f64, // 10 mm
        "wide" => 85.0394f64,   // 30 mm
        _ => 56.6929f64,        // normal: 20 mm
    };

    let avail_w_pt: f64 = (page_w_pt - 2.0 * margin_pt).max(1.0);
    let avail_h_pt: f64 = (page_h_pt - 2.0 * margin_pt).max(1.0);

    let page_width_px = (page_w_pt * pt_to_px).round() as u32;
    let page_height_px = (page_h_pt * pt_to_px).round() as u32;
    let margin_px = (margin_pt * pt_to_px).round() as u32;
    let avail_width_px = (avail_w_pt * pt_to_px).round() as u32;
    let avail_height_px = (avail_h_pt * pt_to_px).round() as u32;

    PageDimensions {
        page_width_pt: page_w_pt,
        page_height_pt: page_h_pt,
        page_width_px,
        page_height_px,
        margin_pt,
        margin_px,
        avail_width_pt: avail_w_pt,
        avail_height_pt: avail_h_pt,
        avail_width_px,
        avail_height_px,
        is_landscape,
    }
}
