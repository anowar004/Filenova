
import { ImageSettingsConfig, ImageSettingsUIConfig, loadPersistedImageSettings, loadPersistedImageSettingsUI } from './imageSettings.js';

export interface SelectedFile {
  path: string;
  name: string;
  size_bytes: number;
  detected_format: string;
  detected_mime: string;
  valid: boolean;
  error?: string;
  estimated_output_size?: number;
  dimensions?: { width: number; height: number };
  duration_seconds?: number;
  page_count?: number;
  progress?: number;
  status?: 'waiting' | 'processing' | 'completed' | 'failed';
  output_path?: string;
}

export interface DocumentLayoutConfig {
  pageSize: string;
  orientation: string;
  autoOrientation: boolean;
  margin: string;
  scaling: string;
  alignment: string;
  aspectRatio: string;
  pageLayout: string;
}

export interface AppState {
  theme: 'dark' | 'light';
  activeNav: string;
  conversionType: 'img-img' | 'img-doc' | 'doc-img' | 'other';
  selectedFiles: SelectedFile[];
  batchFiles: SelectedFile[];
  outputFormat: string;
  outputDir: string;
  
  compression: number;
  compressionEnabled: boolean;
  resize: { width: number | null; height: number | null; maintainAspect: boolean };
  quality: 'low' | 'medium' | 'high' | 'custom';
  customQuality: number;
  pages: 'all' | 'first' | { from: number; to: number };
  naming: 'original' | 'suffix' | 'prefix' | 'custom';
  namingPattern: string;
  watermark: {
    enabled: boolean;
    text: string;
    position: 'center' | 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';
    opacity: number;
    fontSize: number;
  };
  preserveMetadata: boolean;
  mergeToSingleDocument: boolean;
  mergedFileName: string;
  splitToMultipleImages: boolean;

  documentLayout: DocumentLayoutConfig;
  imageSettings: ImageSettingsConfig;
  imageSettingsUI: ImageSettingsUIConfig;
  
  smartConversion: {
    enabled: boolean;
    targetSize: number;
    unit: 'MB' | 'KB';
    priority: 'smaller' | 'balanced' | 'best';
  };
  
  currentJobId: string | null;
  jobStatus: 'idle' | 'converting' | 'paused' | 'complete' | 'error';
  progress: any | null;
  results: any | null;
  
  systemProfile: any | null;
  formatCapabilities: any | null;
  
  advancedOpen: boolean;
  dropdownOpen: boolean;
  showCompression: boolean;
  showAdvanced: boolean;
}

const initialState: AppState = {
  theme: 'dark',
  activeNav: 'converter',
  conversionType: 'img-img',
  selectedFiles: [],
  batchFiles: [],
  outputFormat: '',
  outputDir: '',
  
  compression: 75,
  compressionEnabled: true,
  resize: { width: null, height: null, maintainAspect: true },
  quality: 'high',
  customQuality: 80,
  pages: 'all',
  naming: 'original',
  namingPattern: '{name}_converted.{ext}',
  watermark: {
    enabled: false,
    text: 'Filenova',
    position: 'bottom-right',
    opacity: 50,
    fontSize: 24
  },
  preserveMetadata: true,
  mergeToSingleDocument: false,
  mergedFileName: 'Merged_Document',
  splitToMultipleImages: false,

  documentLayout: {
    pageSize: 'a4',
    orientation: 'portrait',
    autoOrientation: false,
    margin: 'narrow',
    scaling: 'fit',
    alignment: 'center',
    aspectRatio: 'preserve',
    pageLayout: 'single'
  },
  imageSettings: loadPersistedImageSettings(),
  imageSettingsUI: loadPersistedImageSettingsUI(),
  
  smartConversion: {
    enabled: false,
    targetSize: 3,
    unit: 'MB',
    priority: 'best'
  },
  
  currentJobId: null,
  jobStatus: 'idle',
  progress: null,
  results: null,
  
  systemProfile: null,
  formatCapabilities: null,
  
  advancedOpen: false,
  dropdownOpen: false,
  showCompression: true,
  showAdvanced: true
};

type Listener = (value: any, path: string) => void;
const listeners: Set<Listener> = new Set();

export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function notify(path: string, value: any) {
  listeners.forEach(fn => fn(value, path));
}

function createReactiveProxy<T extends object>(obj: T, path: string = ''): T {
  return new Proxy(obj, {
    get(target, prop, receiver) {
      const val = Reflect.get(target, prop, receiver);
      if (typeof val === 'object' && val !== null) {
        return createReactiveProxy(val, path ? `${path}.${String(prop)}` : String(prop));
      }
      return val;
    },
    set(target, prop, value, receiver) {
      const oldVal = Reflect.get(target, prop, receiver);
      if (oldVal !== value) {
        const success = Reflect.set(target, prop, value, receiver);
        const fullPath = path ? `${path}.${String(prop)}` : String(prop);
        notify(fullPath, value);
        return success;
      }
      return true;
    }
  });
}

export const state = createReactiveProxy<AppState>({ ...initialState });
