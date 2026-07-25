# Filenova

Filenova is a fast, secure, open-source local file conversion desktop application built with Tauri, Rust, and Vanilla TypeScript.

## Features

- **Local Processing:** All conversions run locally on your machine using optimized sidecars (FFmpeg, ImageMagick, Pandoc). No cloud uploads, maximum privacy.
- **Multithreaded Parallel Execution:** Utilizes bounded parallel pipelines based on user preferences.
- **Rich Format Capabilities:**
  - **Images:** JPEG, PNG, GIF, WEBP, BMP, TIFF, SVG, HEIC, AVIF, PSD.
  - **Video:** MP4, AVI, MKV, MOV, WEBM, FLV, WMV.
  - **Audio:** MP3, WAV, FLAC, AAC, OGG, WMA.
  - **Documents:** PDF, DOCX, TXT, MD, HTML, ODT, RTF, EPUB.
- **Formatting Tools:** Direct integration for image resizing, custom watermarks (opacity/position/font-size), and quality compression tuning.
- **System Profile & Health Checker:** Deep specs introspection (real RAM, Disk, CPU specs) and status validation of all sidecar engines.

## Development Setup

### Prerequisites

Ensure you have the following installed on your system:
- **Rust (rustc & cargo):** Version 1.75+ recommended.
- **Node.js & npm:** For frontend compilation.
- **External Sidecars:** Sidecars (FFmpeg, ImageMagick, Pandoc) compiled and registered in `src-tauri/binaries/` directory.

### Commands

1. Install web dependencies:
   ```bash
   npm install
   ```

2. Run the application in development mode:
   ```bash
   npm run tauri dev
   ```

3. Build the production application bundle:
   ```bash
   npm run tauri build
   
   ```
