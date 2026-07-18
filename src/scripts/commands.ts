import { invoke } from '@tauri-apps/api/core';
import { state } from './state.js';

export async function getSystemProfile() {
  try {
    const profile = await invoke('get_system_profile');
    state.systemProfile = profile;
    return profile;
  } catch (e) {
    console.error('Failed to get system profile:', e);
    return null;
  }
}

export async function validateInputFiles(paths: string[], conversionType: string) {
  try {
    const result = await invoke('validate_input_files', { paths, conversionType });
    return result;
  } catch (e) {
    console.error('Validation failed:', e);
    throw e;
  }
}

export async function startConversion(job: any) {
  try {
    const result = await invoke('start_conversion', { job });
    return result;
  } catch (e) {
    console.error('Conversion failed to start:', e);
    throw e;
  }
}

export async function cancelConversion(jobId: string) {
  try {
    await invoke('cancel_conversion', { jobId });
  } catch (e) {
    console.error('Failed to cancel:', e);
  }
}

export async function openFolder(path?: string) {
  try {
    await invoke('open_output_folder', { path });
  } catch (e) {
    console.error('Failed to open folder:', e);
  }
}

export async function getFormatCapabilities() {
  try {
    const formats = await invoke('get_format_capabilities');
    state.formatCapabilities = formats;
    return formats;
  } catch (e) {
    console.error('Failed to get formats:', e);
    return null;
  }
}

export async function getConversionHistory(filter: any, limit: number, offset: number) {
  try {
    return await invoke('get_conversion_history', { filter, limit, offset });
  } catch (e) {
    console.error('Failed to get history:', e);
    return { entries: [], total: 0 };
  }
}

export async function clearConversionHistory() {
  try {
    await invoke('clear_conversion_history');
  } catch (e) {
    console.error('Failed to clear history:', e);
  }
}

export async function getConfig() {
  try {
    return await invoke('get_config');
  } catch (e) {
    console.error('Failed to get config:', e);
    return null;
  }
}

export async function setConfigValue(key: string, value: any) {
  try {
    await invoke('set_config_value', { key, value });
  } catch (e) {
    console.error('Failed to set config:', e);
  }
}
