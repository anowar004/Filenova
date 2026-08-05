use serde_json::Value;
use super::analyzer::ImageMetadata;
use super::layout::PageDimensions;

#[allow(dead_code)]
#[derive(Debug, Clone)]
pub struct ScalingResult {
    pub render_width_px: u32,
    pub render_height_px: u32,
    pub scale_factor: f64,
}

pub fn compute_scaling(
    meta: &ImageMetadata,
    page: &PageDimensions,
    doc_layout: Option<&Value>,
) -> ScalingResult {
    let scaling_setting = doc_layout
        .and_then(|l| l.get("scaling"))
        .and_then(|v| v.as_str())
        .unwrap_or("fit");

    let aspect_setting = doc_layout
        .and_then(|l| l.get("aspectRatio"))
        .and_then(|v| v.as_str())
        .unwrap_or("preserve");

    let avail_w = page.avail_width_px as f64;
    let avail_h = page.avail_height_px as f64;

    let img_w = meta.effective_width as f64;
    let img_h = meta.effective_height as f64;

    let scale_x = avail_w / img_w;
    let scale_y = avail_h / img_h;
    let scale_fit = scale_x.min(scale_y);

    if aspect_setting.to_lowercase() == "stretch" {
        return ScalingResult {
            render_width_px: page.avail_width_px.max(1),
            render_height_px: page.avail_height_px.max(1),
            scale_factor: scale_fit,
        };
    }

    let scale = match scaling_setting.to_lowercase().as_str() {
        "fill" => scale_x.max(scale_y),
        "original" => 1.0f64.min(scale_fit),
        _ => {
            // "fit" (Default Professional Scaling)
            if img_w < 1000.0 && img_h < 1000.0 && scale_fit > 2.5 {
                // Small images (e.g. < 1000px): cap enlargement at ~2.25x to maintain sharpness
                2.25f64.min(scale_fit)
            } else {
                // Medium & High-res: expand/fit to occupy 100% of printable width/height
                scale_fit
            }
        }
    };

    let render_w = (img_w * scale).round() as u32;
    let render_h = (img_h * scale).round() as u32;

    ScalingResult {
        render_width_px: render_w.max(1),
        render_height_px: render_h.max(1),
        scale_factor: scale,
    }
}
