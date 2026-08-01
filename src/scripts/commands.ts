import { invoke } from '@tauri-apps/api/core';
import { state } from './state.js';

export interface SystemProfile {
  cpu?: { cores: number; threads: number; model: string };
  ram?: { total_gb: number; used_gb: number };
  os?: { name: string; version: string; arch: string };
  disk?: { total_gb: number; free_gb: number };
  gpu?: { name: string; available: boolean; badge_text: string };
  runtime?: { tauri: string; rust: string };
}

export interface ValidatedFile {
  path: string;
  name: string;
  size_bytes: number;
  detected_format: string;
  detected_mime: string;
  valid: boolean;
  error?: string;
}

export interface ValidationResult {
  files: ValidatedFile[];
  warnings: string[];
}

export interface EngineStatus {
  found: boolean;
  version: string;
}

export interface EngineHealth {
  ffmpeg: EngineStatus;
  imagemagick: EngineStatus;
  pandoc: EngineStatus;
}

export interface LifetimeStats {
  total_files_converted: number;
  total_formats_used: number;
  total_space_saved_bytes: number;
  estimated_cloud_time_saved_seconds: number;
}

export interface UpdateInfo {
  available: boolean;
  current_version: string;
  latest_version: string;
  download_url: string;
  release_notes: string;
}

export async function getSystemProfile(): Promise<SystemProfile | null> {
  try {
    const profile = await invoke<SystemProfile>('get_system_profile');
    state.systemProfile = profile;
    return profile;
  } catch (e) {
    console.error('Failed to get system profile:', e);
    return null;
  }
}

export async function validateInputFiles(paths: string[], conversionType: string): Promise<ValidationResult> {
  try {
    const result = await invoke<ValidationResult>('validate_input_files', { paths, conversionType });
    return result;
  } catch (e) {
    console.error('Validation failed:', e);
    throw e;
  }
}

export async function startConversion(job: any): Promise<any> {
  try {
    const result = await invoke<any>('start_conversion', { job });
    return result;
  } catch (e) {
    console.error('Conversion failed to start:', e);
    throw e;
  }
}

export async function startSmartConversion(job: any, settings: any): Promise<any> {
  try {
    const result = await invoke<any>('start_smart_conversion', { job, settings });
    return result;
  } catch (e) {
    console.error('Smart Conversion failed to start:', e);
    throw e;
  }
}

export async function cancelConversion(jobId: string): Promise<void> {
  try {
    await invoke('cancel_conversion', { jobId });
  } catch (e) {
    console.error('Failed to cancel:', e);
  }
}

export async function openFolder(path?: string): Promise<void> {
  try {
    await invoke('open_output_folder', { path });
  } catch (e) {
    console.error('Failed to open folder:', e);
  }
}

export async function getFormatCapabilities(): Promise<any> {
  try {
    const formats = await invoke<any>('get_format_capabilities');
    state.formatCapabilities = formats;
    return formats;
  } catch (e) {
    console.error('Failed to get formats:', e);
    return null;
  }
}

export async function getConversionHistory(filter: any, limit: number, offset: number): Promise<any> {
  try {
    return await invoke<any>('get_conversion_history', { filter, limit, offset });
  } catch (e) {
    console.error('Failed to get history:', e);
    return { entries: [], total: 0 };
  }
}

export async function clearConversionHistory(): Promise<void> {
  try {
    await invoke('clear_conversion_history');
  } catch (e) {
    console.error('Failed to clear history:', e);
  }
}

export async function getConfig(): Promise<any> {
  try {
    return await invoke<any>('get_config');
  } catch (e) {
    console.error('Failed to get config:', e);
    return null;
  }
}

export async function setConfigValue(key: string, value: any): Promise<void> {
  try {
    await invoke('set_config_value', { key, value });
  } catch (e) {
    console.error('Failed to set config:', e);
  }
}

export async function getLifetimeStats(): Promise<LifetimeStats | null> {
  try {
    return await invoke<LifetimeStats>('get_lifetime_stats');
  } catch (e) {
    console.error('Failed to get lifetime stats:', e);
    return null;
  }
}

export async function getEngineHealth(): Promise<EngineHealth | null> {
  try {
    return await invoke<EngineHealth>('get_engine_health');
  } catch (e) {
    console.error('Failed to get engine health:', e);
    return null;
  }
}

export async function openPath(path: string): Promise<void> {
  try {
    await invoke('open_path', { path });
  } catch (e) {
    console.error('Failed to open path:', e);
  }
}

export async function resetConfig(): Promise<any> {
  try {
    return await invoke<any>('reset_config');
  } catch (e) {
    console.error('Failed to reset config:', e);
    return null;
  }
}

export async function checkForUpdate(): Promise<UpdateInfo | null> {
  try {
    return await invoke<UpdateInfo>('check_for_update');
  } catch (e) {
    console.error('Failed to check for update:', e);
    return null;
  }
}
