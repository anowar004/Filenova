/*
 * CODEBASE ANALYSIS FINDINGS
 * Framework:        Vanilla TypeScript (Vite 6)
 * Build:            Vite 6 + Tauri CLI v2
 * CSS:              Vanilla CSS (src/styles/variables.css, layout.css, components.css)
 * State:            Custom Reactive Proxy store at src/scripts/state.ts (export const state)
 * Persistence:      localStorage ('filenova.imageSettings.v1') + sessionStorage ('filenova.imageSettingsUI.v1')
 * Image processing: ImageMagick CLI (magick sidecar) via src-tauri/src/process_manager.rs
 * Pipeline input:   startConversion(job) → Tauri IPC 'start_conversion' → process_manager.rs
 * Sidebar shell:    index.html (.right-panel) & src/scripts/ui.ts
 * Document Layout:  #document-layout-card in index.html & src/scripts/ui.ts
 * Compression:      #compression-card / slider in index.html & src/scripts/ui.ts
 * Format selector:  state.outputFormat / #format-trigger in index.html & ui.ts
 * Dropdown prim.:   Native <select> / custom dropdowns matching Document Layout styling
 * Tooltip:          Custom CSS tooltips with data-tooltip
 * Design tokens:    src/styles/variables.css (--bg-secondary, --border-default, --accent-cyan, --radius-lg)
 * Dark mode:        data-theme="dark" attribute on <html> element
 */

export type ImageResolution = 'KEEP_ORIGINAL' | '8K' | '5K' | '4K_UHD' | '2K_QHD' | 'FULL_HD' | 'HD' | 'SD' | 'VGA';
export type ResizeMode = 'KEEP_ORIGINAL' | 'FIT_INSIDE' | 'FILL' | 'CUSTOM';
export type AspectRatioMode = 'PRESERVE' | 'STRETCH' | 'CROP_TO_FIT';
export type ColorProfile = 'KEEP_ORIGINAL' | 'SRGB' | 'ADOBE_RGB' | 'DISPLAY_P3';
export type DPIValue = 'KEEP_ORIGINAL' | '72' | '96' | '150' | '300' | '600';
export type MetadataMode = 'KEEP_ALL' | 'REMOVE_GPS' | 'REMOVE_ALL';
export type BackgroundFill = 'AUTO' | 'WHITE' | 'BLACK' | 'TRANSPARENT';
export type AutoRotation = 'AUTO_EXIF' | 'NONE' | 'CW_90' | 'CW_180' | 'CW_270';

export interface ImageSettingsConfig {
  resolution: ImageResolution;
  resizeMode: ResizeMode;
  customWidth: number;
  customHeight: number;
  maintainAspectRatio: boolean;
  aspectRatio: AspectRatioMode;
  colorProfile: ColorProfile;
  dpi: DPIValue;
  metadata: MetadataMode;
  background: BackgroundFill;
  autoRotation: AutoRotation;
}

export interface ImageSettingsUIConfig {
  panelExpanded: boolean;
}

export const DEFAULT_IMAGE_SETTINGS: ImageSettingsConfig = {
  resolution: 'KEEP_ORIGINAL',
  resizeMode: 'KEEP_ORIGINAL',
  customWidth: 0,
  customHeight: 0,
  maintainAspectRatio: true,
  aspectRatio: 'PRESERVE',
  colorProfile: 'KEEP_ORIGINAL',
  dpi: 'KEEP_ORIGINAL',
  metadata: 'KEEP_ALL',
  background: 'AUTO',
  autoRotation: 'AUTO_EXIF',
};

export const DEFAULT_IMAGE_SETTINGS_UI: ImageSettingsUIConfig = {
  panelExpanded: false,
};

export const RESOLUTION_PRESETS: Record<ImageResolution, { width: number; height: number; label: string }> = {
  KEEP_ORIGINAL: { width: 0, height: 0, label: 'Keep Original' },
  '8K': { width: 7680, height: 4320, label: '8K (7680 × 4320 px)' },
  '5K': { width: 5120, height: 2880, label: '5K (5120 × 2880 px)' },
  '4K_UHD': { width: 3840, height: 2160, label: '4K UHD (3840 × 2160 px)' },
  '2K_QHD': { width: 2560, height: 1440, label: '2K QHD (2560 × 1440 px)' },
  FULL_HD: { width: 1920, height: 1080, label: 'Full HD (1920 × 1080 px)' },
  HD: { width: 1280, height: 720, label: 'HD (1280 × 720 px)' },
  SD: { width: 854, height: 480, label: 'SD (854 × 480 px)' },
  VGA: { width: 640, height: 480, label: 'VGA (640 × 480 px)' },
};

const IMAGE_OUTPUT_FORMATS = new Set([
  'png', 'jpg', 'jpeg', 'webp', 'avif', 'bmp', 'ico', 'tiff', 'tif',
  'gif', 'heif', 'heic', 'dds', 'tga', 'psd'
]);

export function isImageFormat(format: string): boolean {
  if (!format) return false;
  return IMAGE_OUTPUT_FORMATS.has(format.toLowerCase().trim());
}

export function getAlphaSupport(format: string): 'full' | 'limited' | 'none' {
  const fmt = (format || '').toLowerCase().trim();
  if (['png', 'webp', 'avif', 'heif', 'heic', 'psd', 'tiff', 'tif', 'tga'].includes(fmt)) {
    return 'full';
  }
  if (fmt === 'gif') {
    return 'limited';
  }
  return 'none';
}

export function supportsDPI(format: string): boolean {
  const fmt = (format || '').toLowerCase().trim();
  return !['gif', 'ico', 'dds'].includes(fmt);
}

export function supportsMetadata(format: string): boolean {
  const fmt = (format || '').toLowerCase().trim();
  return !['gif', 'bmp'].includes(fmt);
}

export function supportsColorProfileEmbed(format: string): boolean {
  const fmt = (format || '').toLowerCase().trim();
  return !['gif', 'bmp', 'ico', 'dds', 'tga'].includes(fmt);
}

export function getDisabledResolutions(srcWidth: number, srcHeight: number): Set<ImageResolution> {
  const disabled = new Set<ImageResolution>();
  if (!srcWidth || !srcHeight) return disabled;

  for (const [key, preset] of Object.entries(RESOLUTION_PRESETS)) {
    if (key === 'KEEP_ORIGINAL') continue;
    if (preset.width > srcWidth || preset.height > srcHeight) {
      disabled.add(key as ImageResolution);
    }
  }

  return disabled;
}

export function loadPersistedImageSettings(): ImageSettingsConfig {
  try {
    const raw = localStorage.getItem('filenova.imageSettings.v1');
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_IMAGE_SETTINGS, ...parsed };
    }
  } catch (e) {
    console.warn('Failed to parse persisted image settings:', e);
  }
  return { ...DEFAULT_IMAGE_SETTINGS };
}

export function savePersistedImageSettings(settings: ImageSettingsConfig): void {
  try {
    localStorage.setItem('filenova.imageSettings.v1', JSON.stringify(settings));
  } catch (e) {
    console.warn('Failed to save image settings:', e);
  }
}

export function loadPersistedImageSettingsUI(): ImageSettingsUIConfig {
  try {
    const raw = sessionStorage.getItem('filenova.imageSettingsUI.v1');
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_IMAGE_SETTINGS_UI, ...parsed };
    }
  } catch (e) {
    console.warn('Failed to parse persisted image settings UI:', e);
  }
  return { ...DEFAULT_IMAGE_SETTINGS_UI };
}

export function savePersistedImageSettingsUI(ui: ImageSettingsUIConfig): void {
  try {
    sessionStorage.setItem('filenova.imageSettingsUI.v1', JSON.stringify(ui));
  } catch (e) {
    console.warn('Failed to save image settings UI:', e);
  }
}
