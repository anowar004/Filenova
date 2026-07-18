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
    const sysProfileDiv = document.getElementById('about-sys-profile');
    if (sysProfileDiv) {
      sysProfileDiv.innerHTML = `
        <div>CPU: ${profile.cpu?.cores || '?'} Cores / ${profile.cpu?.threads || '?'} Threads</div>
        <div>RAM: ${profile.ram?.total_gb || '?'} GB Total</div>
      `;
    }
  }

  if (config) {
    // Merge config into state where applicable
    if (config.performance?.memory_limit) {
      // Just an example mapping, expand as needed
    }
  }
}

document.addEventListener('DOMContentLoaded', init);
