use std::path::Path;

#[allow(dead_code)]
#[derive(Debug, Clone)]
pub struct ImageMetadata {
    pub width: u32,
    pub height: u32,
    pub effective_width: u32,
    pub effective_height: u32,
    pub exif_orientation: u32,
    pub format: String,
    pub has_alpha: bool,
    pub is_jpeg: bool,
}

pub fn analyze_image(path: &Path) -> ImageMetadata {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();

    let is_jpeg = matches!(ext.as_str(), "jpg" | "jpeg");

    // Try reading true pixel dimensions using image::image_dimensions
    let (width, height, has_alpha) = match image::image_dimensions(path) {
        Ok((w, h)) => (w, h, ext == "png" || ext == "webp" || ext == "gif"),
        Err(_) => (1920, 1080, false),
    };

    // Extract EXIF orientation if JPEG/TIFF
    let exif_orientation = if is_jpeg || ext == "tiff" || ext == "tif" {
        read_exif_orientation(path).unwrap_or(1)
    } else {
        1
    };

    // Swap effective width & height if EXIF orientation is 90°/270° (5, 6, 7, 8)
    let (effective_width, effective_height) = if matches!(exif_orientation, 5 | 6 | 7 | 8) {
        (height, width)
    } else {
        (width, height)
    };

    ImageMetadata {
        width,
        height,
        effective_width: effective_width.max(1),
        effective_height: effective_height.max(1),
        exif_orientation,
        format: ext,
        has_alpha,
        is_jpeg,
    }
}

fn read_exif_orientation(path: &Path) -> Option<u32> {
    let file = std::fs::File::open(path).ok()?;
    let mut bufreader = std::io::BufReader::new(file);
    let exifreader = exif::Reader::new();
    let exif = exifreader.read_from_container(&mut bufreader).ok()?;
    let field = exif.get_field(exif::Tag::Orientation, exif::In::PRIMARY)?;
    field.value.get_uint(0)
}
