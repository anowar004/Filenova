import { state } from './state.js';
import { getSystemProfile, getFormatCapabilities, getConfig } from './commands.js';
import './ui.js';

// Initialization logic
async function init() {
  console.log("Filenova initializing...");
  
  // Set initial theme
  document.documentElement.setAttribute('data-theme', state.theme);
  
  // Fetch core capabilities from Rust backend
  const [profile, formats, config] = await Promise.all([
    getSystemProfile(),
    getFormatCapabilities(),
    getConfig()
  ]);
  
  console.log("Capabilities loaded:", { profile, formats, config });
  
  if (profile) {
    state.systemProfile = profile;
  }
  
  if (formats) {
    state.formatCapabilities = formats;
  }

  if (config) {
    // Merge config into state where applicable
    const c = config as any;
    if (c.general?.output_dir !== undefined) {
      state.outputDir = c.general.output_dir;
    }
  }
}

document.addEventListener('DOMContentLoaded', init);
