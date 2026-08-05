use serde_json::Value;
use super::layout::PageDimensions;
use super::scaling::ScalingResult;

#[allow(dead_code)]
#[derive(Debug, Clone)]
pub struct PositionResult {
    pub x_offset_px: i32,
    pub y_offset_px: i32,
    pub gravity: String,
}

pub fn compute_positioning(
    page: &PageDimensions,
    scaled: &ScalingResult,
    doc_layout: Option<&Value>,
) -> PositionResult {
    let alignment_setting = doc_layout
        .and_then(|l| l.get("alignment"))
        .and_then(|v| v.as_str())
        .unwrap_or("center");

    let page_w = page.page_width_px as i32;
    let page_h = page.page_height_px as i32;
    let render_w = scaled.render_width_px as i32;
    let render_h = scaled.render_height_px as i32;
    let margin = page.margin_px as i32;

    let (x, y, gravity) = match alignment_setting.to_lowercase().as_str() {
        "top-left" => (margin, margin, "NorthWest"),
        "top-right" => (page_w - margin - render_w, margin, "NorthEast"),
        "bottom-left" => (margin, page_h - margin - render_h, "SouthWest"),
        "bottom-right" => (page_w - margin - render_w, page_h - margin - render_h, "SouthEast"),
        _ => (
            (page_w - render_w) / 2,
            (page_h - render_h) / 2,
            "Center",
        ),
    };

    PositionResult {
        x_offset_px: x,
        y_offset_px: y,
        gravity: gravity.to_string(),
    }
}
