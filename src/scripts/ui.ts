import { state, subscribe } from './state.js';
import { openFolder } from './commands.js';
import { open } from '@tauri-apps/plugin-dialog';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

document.addEventListener('DOMContentLoaded', () => {
  // Formats Dictionary
  const supportedFormats: Record<string, { ext: string, desc: string }[]> = {
    'img-img': [
      { ext: 'png', desc: 'Portable Network Graphics' },
      { ext: 'jpg', desc: 'JPEG Image' },
      { ext: 'jpeg', desc: 'JPEG Image' },
      { ext: 'webp', desc: 'WebP Image' },
      { ext: 'avif', desc: 'AV1 Image' },
      { ext: 'gif', desc: 'Graphics Interchange Format' },
      { ext: 'bmp', desc: 'Bitmap Image' },
      { ext: 'tiff', desc: 'Tagged Image File' },
      { ext: 'cr2', desc: 'Canon Raw' },
      { ext: 'cr3', desc: 'Canon Raw 3' },
      { ext: 'nef', desc: 'Nikon Electronic Format' },
      { ext: 'arw', desc: 'Sony Alpha Raw' },
      { ext: 'dng', desc: 'Digital Negative' },
      { ext: 'raf', desc: 'Fuji Raw' },
      { ext: 'orf', desc: 'Olympus Raw' },
      { ext: 'pef', desc: 'Pentax Electronic File' },
      { ext: 'rw2', desc: 'Panasonic Raw' },
      { ext: 'srw', desc: 'Samsung Raw' }
    ],
    'img-doc': [
      { ext: 'pdf', desc: 'Portable Document Format' },
      { ext: 'docx', desc: 'Microsoft Word Document' }
    ],
    'doc-img': [
      { ext: 'png', desc: 'Portable Network Graphics' },
      { ext: 'jpg', desc: 'JPEG Image' },
      { ext: 'webp', desc: 'WebP Image' }
    ],
    'other': [
      { ext: 'mp4', desc: 'MPEG-4 Video' },
      { ext: 'mp3', desc: 'MP3 Audio' },
      { ext: 'webm', desc: 'WebM Video' },
      { ext: 'wav', desc: 'WAVE Audio' },
      { ext: 'zip', desc: 'ZIP Archive' }
    ]
  };

  const updateConvertBtnState = () => {
    const btn = document.getElementById('convert-btn');
    if (state.selectedFiles.length > 0 && state.outputFormat) {
      btn?.classList.remove('disabled');
    } else {
      btn?.classList.add('disabled');
    }
  };
  // Theme Toggle
  const themeBtn = document.getElementById('theme-toggle');
  themeBtn?.addEventListener('click', () => {
    const next = state.theme === 'dark' ? 'light' : 'dark';
    state.theme = next;
    document.documentElement.setAttribute('data-theme', next);
  });

  // Window Controls
  const appWindow = getCurrentWindow();
  const maxIcon = document.getElementById('icon-max');
  const restoreIcon = document.getElementById('icon-restore');

  const updateMaxIcon = async () => {
    if (await appWindow.isMaximized()) {
      if (maxIcon) maxIcon.style.display = 'none';
      if (restoreIcon) restoreIcon.style.display = 'block';
    } else {
      if (restoreIcon) restoreIcon.style.display = 'none';
      if (maxIcon) maxIcon.style.display = 'block';
    }
  };

  // Check initial state
  updateMaxIcon();

  // Listen for window resize events (like dragging to edge of screen)
  appWindow.onResized(() => {
    updateMaxIcon();
  });

  document.getElementById('win-min')?.addEventListener('click', () => {
    appWindow.minimize();
  });

  document.getElementById('win-max')?.addEventListener('click', async () => {
    if (await appWindow.isMaximized()) {
      await appWindow.unmaximize();
    } else {
      await appWindow.maximize();
    }
    updateMaxIcon();
  });

  document.getElementById('win-close')?.addEventListener('click', () => {
    appWindow.close();
  });

  // Open Folder
  const openFolderBtn = document.getElementById('open-folder-btn');
  openFolderBtn?.addEventListener('click', () => {
    openFolder();
  });

  // Sidebar Navigation
  const navItems = document.querySelectorAll('.nav-item');
  navItems.forEach(item => {
    item.addEventListener('click', (e) => {
      const target = (e.currentTarget as HTMLElement).getAttribute('data-target');
      if (target) {
        state.activeNav = target;
      }
    });
  });

  // Reactive State Listeners
  subscribe((val, path) => {
    if (path === 'activeNav') {
      navItems.forEach(n => {
        if (n.getAttribute('data-target') === val) {
          n.classList.add('active');
        } else {
          n.classList.remove('active');
        }
      });
      document.querySelectorAll('.view-panel').forEach(p => p.classList.remove('active'));
      const panel = document.getElementById(`panel-${val}`);
      if (panel) panel.classList.add('active');
    }
  });

  // Conversion Type Selection
  const typeCards = document.querySelectorAll('.type-card');
  const formatList = document.getElementById('format-list');
  const formatSearch = document.getElementById('format-search') as HTMLInputElement;
  const selectedFormatText = document.getElementById('selected-format-text');

  const populateFormatList = (filterText: string = '') => {
    if (!formatList) return;
    const type = state.conversionType as keyof typeof supportedFormats;
    const formats = supportedFormats[type] || [];

    const filtered = formats.filter(f => f.ext.includes(filterText.toLowerCase()) || f.desc.toLowerCase().includes(filterText.toLowerCase()));

    formatList.innerHTML = '';
    filtered.forEach(f => {
      const li = document.createElement('li');
      li.className = 'format-item';
      li.innerHTML = `<span class="fmt-name">${f.ext.toUpperCase()}</span><span class="fmt-desc">${f.desc}</span>`;
      li.addEventListener('click', () => {
        state.outputFormat = f.ext;
        if (selectedFormatText) selectedFormatText.textContent = f.ext.toUpperCase();
        state.dropdownOpen = false;
        document.getElementById('format-trigger')?.classList.remove('open');
        document.getElementById('format-menu')?.classList.remove('open');
        updateConvertBtnState();
      });
      formatList.appendChild(li);
    });
  };

  typeCards.forEach(card => {
    card.addEventListener('click', (e) => {
      const type = (e.currentTarget as HTMLElement).getAttribute('data-type') as any;
      if (type) {
        state.conversionType = type;
        typeCards.forEach(c => c.classList.remove('selected'));
        card.classList.add('selected');

        state.outputFormat = '';
        if (selectedFormatText) selectedFormatText.textContent = 'Select output format';
        if (formatSearch) formatSearch.value = '';
        populateFormatList();
        updateConvertBtnState();
      }
    });
  });

  populateFormatList();

  formatSearch?.addEventListener('input', (e) => {
    populateFormatList((e.target as HTMLInputElement).value);
  });

  // Drop Zone
  const dropZone = document.getElementById('drop-zone');

  const renderSelectedFiles = () => {
    if (!dropZone) return;
    if (state.selectedFiles.length === 0) {
      dropZone.innerHTML = `
        <div class="drop-icon">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
            <polyline points="17 8 12 3 7 8"></polyline>
            <line x1="12" y1="3" x2="12" y2="15"></line>
          </svg>
        </div>
        <h4>Drag & Drop your files here</h4>
        <span class="drop-or">or</span>
        <button id="browse-btn" class="outline-pill">Select Files</button>
        <p class="drop-hint">Supports: JPG, PNG, RAW, PDF, DOC, DOCX, WEBP and more...</p>
      `;
      document.getElementById('browse-btn')?.addEventListener('click', handleBrowse);
    } else {
      let html = `<div class="selected-files-list">`;
      state.selectedFiles.forEach((file, index) => {
        html += `
          <div class="file-item">
            <div class="file-info">
              <span class="file-name">${file.name}</span>
            </div>
            <button class="icon-btn remove-file-btn" data-index="${index}" aria-label="Remove">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M18 6L6 18M6 6l12 12"></path>
              </svg>
            </button>
          </div>
        `;
      });
      html += `</div>`;
      html += `<div style="margin-top: 16px; display: flex; gap: 12px; justify-content: center;">
                 <button id="add-more-btn" class="outline-pill">Add More</button>
                 <button id="clear-all-btn" class="outline-pill red" style="color: var(--error); border-color: var(--error);">Clear All</button>
               </div>`;
      dropZone.innerHTML = html;

      document.getElementById('add-more-btn')?.addEventListener('click', handleBrowse);
      document.getElementById('clear-all-btn')?.addEventListener('click', () => {
        state.selectedFiles = [];
        renderSelectedFiles();
        updateConvertBtnState();
      });
      document.querySelectorAll('.remove-file-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const idx = parseInt((e.currentTarget as HTMLElement).getAttribute('data-index') || '0');
          state.selectedFiles.splice(idx, 1);
          renderSelectedFiles();
          updateConvertBtnState();
        });
      });
    }
  };

  const handleBrowse = async () => {
    try {
      const isTauri = '__TAURI_INTERNALS__' in window;
      if (isTauri) {
        const selected = await open({ multiple: true });
        if (Array.isArray(selected)) {
          const newFiles = selected.map(p => ({
            path: p,
            name: p.split(/[/\\]/).pop() || p,
            size_bytes: 0,
            detected_format: '',
            detected_mime: '',
            valid: true
          }));
          state.selectedFiles = [...state.selectedFiles, ...newFiles];
          renderSelectedFiles();
          updateConvertBtnState();
        }
      } else {
        throw new Error("Not running in Tauri");
      }
    } catch (e) {
      console.log('Falling back to web file input:', e);
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = true;
      input.onchange = (e) => {
        const files = Array.from((e.target as HTMLInputElement).files || []);
        const newFiles = files.map(f => ({
          path: f.name,
          name: f.name,
          size_bytes: f.size,
          detected_format: '',
          detected_mime: f.type,
          valid: true
        }));
        state.selectedFiles = [...state.selectedFiles, ...newFiles];
        renderSelectedFiles();
        updateConvertBtnState();
      };
      input.click();
    }
  };

  dropZone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('drag-over');
  });

  dropZone?.addEventListener('dragleave', () => {
    dropZone.classList.remove('drag-over');
  });

  dropZone?.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('drag-over');
    if (e.dataTransfer?.files) {
      const files = Array.from(e.dataTransfer.files);
      const newFiles = files.map(f => ({
        path: f.name,
        name: f.name,
        size_bytes: f.size,
        detected_format: '',
        detected_mime: f.type,
        valid: true
      }));
      state.selectedFiles = [...state.selectedFiles, ...newFiles];
      renderSelectedFiles();
      updateConvertBtnState();
    }
  });

  // Initial binding
  document.getElementById('browse-btn')?.addEventListener('click', handleBrowse);

  // Advanced Settings Toggle
  const advancedToggle = document.getElementById('advanced-toggle');
  const advancedCard = document.getElementById('advanced-settings-card');
  advancedToggle?.addEventListener('click', () => {
    const isOpen = state.advancedOpen;
    state.advancedOpen = !isOpen;
    if (!isOpen) {
      advancedCard?.classList.add('open');
    } else {
      advancedCard?.classList.remove('open');
    }
  });

  // Switches
  const switchAspect = document.getElementById('switch-aspect');
  switchAspect?.addEventListener('click', () => {
    state.resize.maintainAspect = !state.resize.maintainAspect;
    switchAspect.classList.toggle('on');
    document.getElementById('lock-aspect')?.classList.toggle('locked');
  });

  const switchWatermark = document.getElementById('switch-watermark');
  switchWatermark?.addEventListener('click', () => {
    state.watermark.enabled = !state.watermark.enabled;
    switchWatermark.classList.toggle('on');
  });

  // Format Dropdown
  const formatTrigger = document.getElementById('format-trigger');
  const formatMenu = document.getElementById('format-menu');
  formatTrigger?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = state.dropdownOpen;
    state.dropdownOpen = !isOpen;
    if (!isOpen) {
      formatTrigger.classList.add('open');
      formatMenu?.classList.add('open');
    } else {
      formatTrigger.classList.remove('open');
      formatMenu?.classList.remove('open');
    }
  });

  document.addEventListener('click', (e) => {
    if (state.dropdownOpen && !formatMenu?.contains(e.target as Node) && !formatTrigger?.contains(e.target as Node)) {
      state.dropdownOpen = false;
      formatTrigger?.classList.remove('open');
      formatMenu?.classList.remove('open');
    }
  });

  // Compression Slider
  const slider = document.getElementById('compression-slider') as HTMLInputElement;
  const sliderVal = document.getElementById('compression-val');
  slider?.addEventListener('input', (e) => {
    const val = parseInt((e.target as HTMLInputElement).value);
    state.compression = val;
    if (sliderVal) sliderVal.textContent = `${val}%`;

    // Update track gradient
    slider.style.background = `linear-gradient(90deg, #00D9FF ${val}%, #1C2C42 ${val}%)`;
  });

  // --- CONVERSION LOGIC ---
  const convertBtn = document.getElementById('convert-btn');
  const progressOverlay = document.getElementById('progress-overlay');
  const progressBarFill = document.getElementById('progress-bar-fill');
  const progressPercent = document.getElementById('progress-percent');
  const progressFilename = document.getElementById('progress-filename');
  const progressCount = document.getElementById('progress-count');
  
  let currentUnlisten: (() => void) | null = null;
  
  convertBtn?.addEventListener('click', async () => {
    if (convertBtn.classList.contains('disabled')) return;
    
    // Check if we need output dir from settings
    let outputDir = "";
    try {
        const conf: any = await invoke('get_config');
        outputDir = conf.general?.output_dir || "";
    } catch(e) {}
    
    const jobId = 'job_' + Date.now();
    const job = {
        id: jobId,
        type: state.conversionType,
        files: state.selectedFiles,
        outputFormat: state.outputFormat,
        outputDir: outputDir,
        compression: state.compression,
        resize: state.resize,
        watermark: state.watermark
    };
    
    // Show overlay
    if (progressOverlay) progressOverlay.classList.remove('hidden');
    if (progressBarFill) progressBarFill.style.width = '0%';
    if (progressPercent) progressPercent.textContent = '0%';
    if (progressCount) progressCount.textContent = `0/${state.selectedFiles.length} files`;
    
    // Subscribe to progress
    currentUnlisten = await listen(`progress_${jobId}`, (event: any) => {
        const p = event.payload;
        if (progressBarFill) progressBarFill.style.width = `${p.progress}%`;
        if (progressPercent) progressPercent.textContent = `${Math.floor(p.progress)}%`;
        
        if (p.current_file) {
            const name = p.current_file.split(/[/\\]/).pop();
            if (progressFilename) progressFilename.textContent = name;
        }
        
        if (p.status === 'completed' || p.status === 'failed' || p.status === 'partial') {
            if (progressFilename) {
                progressFilename.textContent = p.status === 'completed' ? 'All files converted successfully!' : 'Conversion finished with some errors.';
            }
            
            const openFolderBtn = document.getElementById('progress-open-folder-btn');
            if (openFolderBtn) {
                let finalOutDir = outputDir;
                if (!finalOutDir && state.selectedFiles.length > 0) {
                    const firstPath = state.selectedFiles[0].path;
                    finalOutDir = firstPath.substring(0, Math.max(firstPath.lastIndexOf('\\'), firstPath.lastIndexOf('/')));
                }
                
                openFolderBtn.classList.remove('hidden');
                openFolderBtn.onclick = () => {
                    if (finalOutDir) {
                        invoke('open_path', { path: finalOutDir });
                    }
                };
            }

            // We do not auto-hide the overlay on completion anymore so the user can click "Open Folder" or "Close".
            if (currentUnlisten) {
                currentUnlisten();
                currentUnlisten = null;
            }
            // clear files
            state.selectedFiles = [];
            const clearBtn = document.getElementById('clear-all-btn');
            if (clearBtn) clearBtn.click();
        }
    });
    
    try {
        await invoke('start_conversion', { job });
    } catch(e) {
        console.error(e);
        alert("Failed to start conversion");
        if (progressOverlay) progressOverlay.classList.add('hidden');
    }
  });

  document.getElementById('progress-cancel-btn')?.addEventListener('click', async () => {
     if (progressOverlay) progressOverlay.classList.add('hidden');
     const openFolderBtn = document.getElementById('progress-open-folder-btn');
     if (openFolderBtn) openFolderBtn.classList.add('hidden');
  });

  document.getElementById('btn-change-outdir')?.addEventListener('click', async () => {
    try {
      const selected = await open({ directory: true, multiple: false });
      if (selected && typeof selected === 'string') {
        await invoke('set_config_value', { key: 'general.output_dir', value: selected });
        const display = document.getElementById('setting-outdir-display');
        if (display) display.textContent = selected;
      }
    } catch (e) {
      console.error(e);
    }
  });

  const loadSettingsData = async () => {
    try {
      const conf: any = await invoke('get_config');
      const outDir = conf.general?.output_dir;
      const display = document.getElementById('setting-outdir-display');
      if (display) {
        display.textContent = outDir ? outDir : 'Not set (defaults to source folder)';
      }
    } catch (e) { }
  };


  // --- ABOUT SECTION LOGIC ---
  const loadAboutData = async () => {
    try {
      const [sysProfile, stats, health] = await Promise.all([
        invoke('get_system_profile'),
        invoke('get_lifetime_stats'),
        invoke('get_engine_health')
      ]);

      const p = sysProfile as any;
      document.getElementById('sys-cpu-model')!.textContent = p.cpu.model;
      document.getElementById('sys-cpu-threads')!.textContent = `${p.cpu.threads} threads available`;
      document.getElementById('sys-gpu-name')!.textContent = p.gpu?.name || 'Unknown GPU';
      document.getElementById('sys-gpu-sub')!.textContent = p.gpu?.available ? 'Hardware acceleration active' : 'No hardware acceleration detected';
      
      const gpuBadge = document.getElementById('sys-gpu-badge');
      if (p.gpu?.available) {
        gpuBadge!.className = 'sys-card-badge green';
        gpuBadge!.textContent = p.gpu.badge_text;
      }

      document.getElementById('sys-ram-used')!.textContent = `${(p.ram.total_gb/2).toFixed(1)} GB`; // Stub for now
      document.getElementById('sys-ram-total')!.textContent = `${p.ram.total_gb.toFixed(1)} GB`;
      document.getElementById('sys-ram-bar')!.style.width = `50%`;

      document.getElementById('sys-disk-free')!.textContent = `120.0 GB`;
      document.getElementById('sys-disk-total')!.textContent = `500.0 GB`;
      document.getElementById('sys-disk-bar')!.style.width = `75%`;

      document.getElementById('sys-os-name')!.textContent = 'Windows 11';
      document.getElementById('sys-os-sub')!.textContent = `10.0.22631 — x86_64`;
      document.getElementById('sys-runtime-tauri')!.textContent = `Tauri v2.0.0`;
      document.getElementById('sys-runtime-sub')!.textContent = `WebView2 — Rust 1.80.0`;
      
      const h = health as any;
      ['ffmpeg', 'magick', 'pandoc'].forEach(e => {
        const d = h[e === 'magick' ? 'imagemagick' : e];
        document.getElementById(`engine-${e}-version`)!.textContent = d.found ? `v${d.version}` : 'Not Found';
        const dot = document.getElementById(`engine-${e}-dot`);
        const statusText = document.getElementById(`engine-${e}-status`);
        if (d.found) {
          dot!.className = 'status-dot green';
          statusText!.textContent = 'Active';
        } else {
          dot!.className = 'status-dot';
          dot!.style.background = 'var(--error)';
          statusText!.textContent = 'Missing';
        }
      });

      const s = stats as any;
      document.getElementById('statFiles')!.setAttribute('data-target', s.total_files_converted);
      document.getElementById('statFormats')!.setAttribute('data-target', s.total_formats_used);
      document.getElementById('statSaved')!.setAttribute('data-target-gb', (s.total_space_saved_bytes / 1024 / 1024 / 1024).toFixed(1));
      document.getElementById('statTime')!.setAttribute('data-target-hr', (s.estimated_cloud_time_saved_seconds / 3600).toFixed(1));
      
    } catch (e) {
      console.error("Failed to load about data", e);
    }
  };

  const accordions = document.querySelectorAll('.license-header');
  accordions.forEach(acc => {
    acc.addEventListener('click', async () => {
      const isExpanded = acc.getAttribute('aria-expanded') === 'true';
      
      accordions.forEach(a => {
        a.setAttribute('aria-expanded', 'false');
        (a.nextElementSibling as HTMLElement).style.height = '0';
      });

      if (!isExpanded) {
        acc.setAttribute('aria-expanded', 'true');
        const body = acc.nextElementSibling as HTMLElement;
        const inner = body.querySelector('.license-body-inner') as HTMLElement;
        const name = acc.querySelector('.license-name')!.textContent!.toLowerCase();
        
        if (inner.textContent === 'Loading...') {
          try {
            const resp = await fetch(`/licenses/${name}.txt`);
            inner.textContent = await resp.text();
          } catch (e) {
            inner.textContent = "License text unavailable.";
          }
        }
        body.style.height = `${inner.scrollHeight}px`;
      }
    });
  });

  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('visible');
        
        if (entry.target.classList.contains('stat-grid')) {
          const animateCounter = (el: HTMLElement, target: number, isFloat = false, suffix = '') => {
            let start = 0;
            const duration = 1500;
            const startTime = performance.now();
            
            const step = (now: number) => {
              const elapsed = now - startTime;
              const progress = Math.min(elapsed / duration, 1);
              const easeOut = 1 - Math.pow(1 - progress, 3);
              const current = start + (target - start) * easeOut;
              
              if (isFloat) {
                el.textContent = `${current.toFixed(1)} ${suffix}`;
              } else {
                el.textContent = `${Math.floor(current)} ${suffix}`;
              }
              
              if (progress < 1) requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
          };

          const fEl = document.getElementById('statFiles')!;
          animateCounter(fEl, parseInt(fEl.getAttribute('data-target') || '0'));
          
          const fmtEl = document.getElementById('statFormats')!;
          animateCounter(fmtEl, parseInt(fmtEl.getAttribute('data-target') || '0'));
          
          const sEl = document.getElementById('statSaved')!;
          animateCounter(sEl, parseFloat(sEl.getAttribute('data-target-gb') || '0'), true, 'GB');
          
          const tEl = document.getElementById('statTime')!;
          animateCounter(tEl, parseFloat(tEl.getAttribute('data-target-hr') || '0'), true, 'hrs');
          
          observer.unobserve(entry.target);
        }
      }
    });
  }, { threshold: 0.2 });

  document.querySelectorAll('.scroll-trigger').forEach(el => observer.observe(el));

  document.getElementById('btn-open-logs')?.addEventListener('click', () => {
    invoke('open_path', { path: '{app_data_dir}/logs' });
  });
  document.getElementById('btn-open-config')?.addEventListener('click', () => {
    invoke('open_path', { path: '{app_data_dir}' });
  });
  document.getElementById('btn-reset-settings')?.addEventListener('click', async () => {
    if (confirm("Are you sure you want to reset all settings?")) {
      await invoke('reset_config');
      alert("Settings reset. Please restart the app.");
    }
  });
  
  const updateModalOverlay = document.getElementById('update-modal-overlay');
  document.getElementById('btn-check-updates')?.addEventListener('click', async () => {
    try {
      const btn = document.getElementById('btn-check-updates')!;
      const originalText = btn.innerHTML;
      btn.innerHTML = 'Checking...';
      
      const update = await invoke('check_for_update') as any;
      btn.innerHTML = originalText;
      
      if (update.available) {
        document.getElementById('modal-latest-version')!.textContent = `v${update.latest_version}`;
        document.getElementById('modal-current-version')!.textContent = `v${update.current_version}`;
        const list = document.getElementById('changelogList')!;
        list.innerHTML = '';
        update.release_notes.forEach((note: string) => {
          const li = document.createElement('li');
          li.textContent = note;
          list.appendChild(li);
        });
        updateModalOverlay?.classList.add('active');
      } else {
        alert("You are up to date!");
      }
    } catch (e) {
      alert("Failed to check for updates");
    }
  });
  
  document.getElementById('modalClose')?.addEventListener('click', () => updateModalOverlay?.classList.remove('active'));
  document.getElementById('btn-later')?.addEventListener('click', () => updateModalOverlay?.classList.remove('active'));

  // --- HISTORY LOGIC ---
  const loadHistoryData = async () => {
    try {
      const historyRes: any = await invoke('get_conversion_history', { limit: 20, offset: 0 });
      const entries = historyRes.entries;
      const historyList = document.querySelector('.history-list');
      if (!historyList) return;
      
      if (entries.length === 0) {
        historyList.innerHTML = `<p style="color: var(--text-secondary); text-align: center;">No conversion history yet.</p>`;
        return;
      }
      
      let html = '';
      entries.forEach((e: any) => {
        let name = e.input_files && e.input_files[0] ? e.input_files[0].name : 'Unknown File';
        let date = new Date(parseInt(e.timestamp) * 1000).toLocaleString();
        
        let iconHtml = '';
        if (e.status === 'completed') {
           iconHtml = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--success)" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`;
        } else if (e.status === 'failed') {
           iconHtml = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--error)" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>`;
        } else {
           iconHtml = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path></svg>`;
        }
        
        let outPath = e.output_files && e.output_files[0] ? e.output_files[0].path : '';
        // Escape backslashes for inline onclick
        outPath = outPath.replace(/\\/g, '\\\\');
        
        html += `
          <div class="step-card" style="display: flex; align-items: center; justify-content: space-between; padding: 16px;">
            <div style="display: flex; align-items: center; gap: 16px;">
              <div style="width: 40px; height: 40px; border-radius: 8px; background: var(--bg-tertiary); display: flex; align-items: center; justify-content: center; border: 1px solid var(--border-default);">
                ${iconHtml}
              </div>
              <div>
                <h4 style="margin: 0; font-size: 14px;">${name} <span style="color: var(--text-secondary); margin-left: 8px;">→ ${e.output_format.toUpperCase()}</span></h4>
                <span style="font-size: 12px; color: var(--text-secondary);">${date} • ${e.status}</span>
              </div>
            </div>
            <div>
              <button class="icon-btn" aria-label="Open Output" onclick="window.__TAURI_INTERNALS__.invoke('open_path', { path: '${outPath}' })">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                </svg>
              </button>
            </div>
          </div>
        `;
      });
      historyList.innerHTML = html;
    } catch(e) {
      console.error(e);
    }
  };
  
  document.querySelector('#panel-history .outline-btn')?.addEventListener('click', async () => {
    if (confirm("Are you sure you want to clear all history?")) {
      await invoke('clear_conversion_history');
      loadHistoryData();
    }
  });

  document.getElementById('open-folder-btn')?.addEventListener('click', async () => {
    try {
      const conf: any = await invoke('get_config');
      const outDir = conf.general?.output_dir;
      if (outDir) {
        invoke('open_path', { path: outDir });
      } else {
        alert("Default output directory is not set. Please set it in Settings.");
      }
    } catch (e) {
      console.error(e);
    }
  });


  subscribe((val, path) => {
    if (path === 'activeNav') {
      if (val === 'about') loadAboutData();
      if (val === 'history') loadHistoryData();
      if (val === 'settings') loadSettingsData();
    }
  });
});
