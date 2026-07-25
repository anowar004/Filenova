import { state, subscribe } from './state.js';
import { openFolder, validateInputFiles } from './commands.js';
import { open, message } from '@tauri-apps/plugin-dialog';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

document.addEventListener('DOMContentLoaded', () => {
  // i18n Translation Dictionary
  const i18nStrings: Record<string, string> = {
    "no_history": "No conversion history yet.",
    "no_matching_history": "No matching history entries found.",
    "no_files_batch": "No files queued for batch conversion.",
    "no_files_compress": "No files queued for compression.",
    "confirm_clear_history": "Are you sure you want to clear all history?",
    "default_output_not_set": "Default output directory is not set. Please set it in Settings."
  };
  const t = (key: string): string => i18nStrings[key] || key;

  const isTauri = '__TAURI_INTERNALS__' in window;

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
    const hasInvalidFiles = state.selectedFiles.some(f => !f.valid || f.error);
    if (state.selectedFiles.length > 0 && state.outputFormat && !hasInvalidFiles) {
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
  let appWindow: any = null;
  if (isTauri) {
    try {
      appWindow = getCurrentWindow();
    } catch (err) {
      console.error("Failed to get current window handle:", err);
    }
  }
  const maxIcon = document.getElementById('icon-max');
  const restoreIcon = document.getElementById('icon-restore');

  const updateMaxIcon = async () => {
    if (appWindow) {
      try {
        if (await appWindow.isMaximized()) {
          if (maxIcon) maxIcon.style.display = 'none';
          if (restoreIcon) restoreIcon.style.display = 'block';
        } else {
          if (restoreIcon) restoreIcon.style.display = 'none';
          if (maxIcon) maxIcon.style.display = 'block';
        }
      } catch (err) {
        console.error(err);
      }
    }
  };

  // Check initial state
  updateMaxIcon();

  // Listen for window resize events (like dragging to edge of screen)
  if (appWindow) {
    appWindow.onResized(() => {
      updateMaxIcon();
    });
  }

  document.getElementById('win-min')?.addEventListener('click', () => {
    appWindow?.minimize();
  });

  document.getElementById('win-max')?.addEventListener('click', async () => {
    if (appWindow) {
      try {
        if (await appWindow.isMaximized()) {
          await appWindow.unmaximize();
        } else {
          await appWindow.maximize();
        }
        updateMaxIcon();
      } catch (err) {
        console.error(err);
      }
    }
  });

  document.getElementById('win-close')?.addEventListener('click', () => {
    appWindow?.close();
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
    if (path === 'showCompression') {
      const card = document.getElementById('compression-settings-card');
      if (card) {
        card.style.display = val ? '' : 'none';
      }
    }
    if (path === 'showAdvanced') {
      const card = document.getElementById('advanced-settings-card');
      if (card) {
        card.style.display = val ? '' : 'none';
      }
    }
  });

  // Conversion Type Selection
  const typeCards = document.querySelectorAll('.type-card');
  const formatList = document.getElementById('format-modal-list');
  const formatSearch = document.getElementById('format-modal-search') as HTMLInputElement;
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
      li.setAttribute('role', 'option');
      li.setAttribute('tabindex', '0');
      li.innerHTML = `<span class="fmt-name">${f.ext.toUpperCase()}</span><span class="fmt-desc">${f.desc}</span>`;
      
      const selectFormat = () => {
        state.outputFormat = f.ext;
        if (selectedFormatText) selectedFormatText.textContent = f.ext.toUpperCase();
        document.getElementById('format-modal')?.classList.remove('active');
        updateConvertBtnState();
      };

      li.addEventListener('click', selectFormat);
      li.addEventListener('keydown', (evt) => {
        if (evt.key === 'Enter' || evt.key === ' ') {
          evt.preventDefault();
          selectFormat();
        }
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

  const isFormatCompatible = (detectedFormat: string, conversionType: string): boolean => {
    let fmt = detectedFormat.toUpperCase();
    if (fmt === 'JPEG') fmt = 'JPG';
    if (!fmt || fmt === 'UNKNOWN') return true;
    
    const caps = state.formatCapabilities;
    if (!caps) return true;

    if (conversionType === 'img-img' || conversionType === 'img-doc') {
      const imageFormats = [
        ...(caps['img-img']?.raster || []),
        ...(caps['img-img']?.modern || []),
        ...(caps['img-img']?.raw || []),
        ...(caps['img-img']?.hdr || []),
        ...(caps['img-img']?.vector || []),
        ...(caps['img-img']?.photoshop || []),
        ...(caps['img-img']?.other || [])
      ];
      return imageFormats.includes(fmt) || ['JPG', 'JPEG', 'PNG', 'WEBP', 'GIF', 'BMP', 'TIFF', 'SVG', 'HEIC', 'AVIF'].includes(fmt);
    }
    
    if (conversionType === 'doc-img') {
      const docFormats = caps['img-doc']?.direct || [];
      return docFormats.includes(fmt) || ['PDF', 'DOCX', 'DOC', 'TXT', 'MD', 'HTML', 'RTF', 'EPUB'].includes(fmt);
    }
    
    if (conversionType === 'other') {
      const otherFormats = [
        ...(caps['other']?.video || []),
        ...(caps['other']?.audio || []),
        ...(caps['other']?.archive || [])
      ];
      return otherFormats.includes(fmt) || ['MP4', 'AVI', 'MKV', 'MOV', 'WEBM', 'MP3', 'WAV', 'FLAC', 'AAC', 'ZIP'].includes(fmt);
    }
    
    return true;
  };

  const addFiles = async (paths: string[]) => {
    try {
      const isTauri = '__TAURI_INTERNALS__' in window;
      if (isTauri) {
        const result: any = await validateInputFiles(paths, state.conversionType);
        const validatedFiles = result.files.map((f: any) => {
          const compatible = isFormatCompatible(f.detected_format, state.conversionType);
          return {
            path: f.path,
            name: f.name,
            size_bytes: f.size_bytes,
            detected_format: f.detected_format,
            detected_mime: f.detected_mime,
            valid: f.valid && compatible,
            error: !f.valid ? "Format could not be verified" : (!compatible ? "Incompatible with selected conversion type" : undefined)
          };
        });
        state.selectedFiles = [...state.selectedFiles, ...validatedFiles];
      } else {
        const newFiles = paths.map(name => ({
          path: name,
          name: name,
          size_bytes: 0,
          detected_format: name.split('.').pop()?.toUpperCase() || '',
          detected_mime: 'application/octet-stream',
          valid: true
        }));
        state.selectedFiles = [...state.selectedFiles, ...newFiles];
      }
      renderSelectedFiles();
      updateConvertBtnState();
    } catch (e) {
      console.error(e);
    }
  };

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
        const hasError = !file.valid || file.error;
        const errorMsg = file.error || "Invalid file format";
        const progressPct = file.progress || 0;
        const isProcessing = file.status === 'processing';
        const isCompleted = file.status === 'completed';
        
        let progressStyle = 'width: 0%; opacity: 0;';
        if (isProcessing || isCompleted) {
          progressStyle = `width: ${isCompleted ? 100 : progressPct}%; opacity: 1;`;
        }

        html += `
          <div class="file-item-wrapper" id="file-wrapper-${index}" style="display: flex; align-items: center; gap: 8px; width: 100%;">
            <div class="file-item ${hasError ? 'invalid' : ''}" id="file-item-${index}" style="flex: 1; min-width: 0; ${hasError ? 'border-color: var(--error); background: rgba(232, 17, 35, 0.05);' : ''} position: relative; overflow: hidden;">
              <div class="file-progress-fill" style="${progressStyle} background: rgba(0, 217, 255, 0.15); transition: width 0.3s ease; position: absolute; top: 0; left: 0; height: 100%; border-radius: 8px; z-index: 0;"></div>
              <div class="file-info" style="display: flex; flex-direction: column; gap: 4px; position: relative; z-index: 1;">
                <span class="file-name" style="${hasError ? 'color: var(--error); font-weight: 500;' : ''}">${file.name}</span>
                ${hasError ? `<span class="file-error" style="font-size: 11px; color: var(--error);">${errorMsg}</span>` : ''}
              </div>
              <div class="file-actions" style="display: flex; align-items: center; gap: 8px; position: relative; z-index: 1;">
                <button class="icon-btn remove-file-btn" data-index="${index}" aria-label="Remove" style="background: transparent; border-color: transparent; width: 32px; height: 32px; opacity: 0.7;">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M18 6L6 18M6 6l12 12"></path>
                  </svg>
                </button>
              </div>
            </div>
            <div class="outer-badge-container" id="outer-badge-${index}" style="display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; flex-shrink: 0; opacity: ${isCompleted ? 1 : 0}; transition: opacity 0.3s ease;">
              ${isCompleted ? `
                <div class="completed-badge" style="display: flex; align-items: center; justify-content: center;">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#228B22" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="filter: drop-shadow(0px 2px 4px rgba(34, 139, 34, 0.4));">
                    <path d="M 4 13 Q 7 17 10 20 Q 15 10 21 5"></path>
                  </svg>
                </div>
              ` : ''}
            </div>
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
      document.querySelectorAll('.open-file-folder-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          const path = (e.currentTarget as HTMLElement).getAttribute('data-path');
          if (path) {
             const dir = path.substring(0, Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/')));
             try {
               await invoke('open_path', { path: dir || path });
             } catch (err) {}
          }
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
          await addFiles(selected);
        }
      } else {
        throw new Error("Not running in Tauri");
      }
    } catch (e) {
      console.log('Falling back to web file input:', e);
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = true;
      input.onchange = async (e) => {
        const files = Array.from((e.target as HTMLInputElement).files || []);
        const paths = files.map(f => f.name);
        await addFiles(paths);
      };
      input.click();
    }
  };

  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  dropZone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isTauri) {
      dropZone.classList.add('drag-over');
    }
  });

  dropZone?.addEventListener('dragleave', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isTauri) {
      dropZone.classList.remove('drag-over');
    }
  });

  dropZone?.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isTauri) {
      dropZone.classList.remove('drag-over');
      if (e.dataTransfer?.files) {
        const files = Array.from(e.dataTransfer.files);
        const paths = files.map(f => f.name);
        await addFiles(paths);
      }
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

  const switchPreserveMetadata = document.getElementById('switch-preserve-metadata');
  switchPreserveMetadata?.addEventListener('click', () => {
    state.preserveMetadata = !state.preserveMetadata;
    switchPreserveMetadata.classList.toggle('on', state.preserveMetadata);
  });

  // Format Selection Modal
  const formatTrigger = document.getElementById('format-trigger');
  const formatModal = document.getElementById('format-modal');
  const formatModalClose = document.getElementById('format-modal-close');

  formatTrigger?.addEventListener('click', (e) => {
    e.stopPropagation();
    formatModal?.classList.add('active');
    
    // Clear search and focus
    if (formatSearch) {
      formatSearch.value = '';
    }
    populateFormatList('');
    setTimeout(() => formatSearch?.focus(), 100);
  });

  formatModalClose?.addEventListener('click', () => {
    formatModal?.classList.remove('active');
  });

  formatModal?.addEventListener('click', (e) => {
    if (e.target === formatModal) {
      formatModal.classList.remove('active');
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
  const progressOverlay = document.getElementById('progress-overlay') as HTMLElement | null;
  const progressCard = progressOverlay?.querySelector('.progress-card') as HTMLElement | null;
  const progressBarFill = document.getElementById('progress-bar-fill') as HTMLElement | null;
  const progressPercent = document.getElementById('progress-percent') as HTMLElement | null;
  const progressFilename = document.getElementById('progress-current-filename') as HTMLElement | null;
  const progressCount = document.getElementById('progress-count') as HTMLElement | null;
  
  const progressSrcIcon = document.getElementById('progress-src-icon') as HTMLElement | null;
  const progressDestIcon = document.getElementById('progress-dest-icon') as HTMLElement | null;
  const progressFileFormatDirection = document.getElementById('progress-file-format-direction') as HTMLElement | null;
  const progressStatusTitle = document.getElementById('progress-status-title') as HTMLElement | null;
  const progressSrcSize = document.getElementById('progress-src-size') as HTMLElement | null;
  const progressEstSize = document.getElementById('progress-est-size') as HTMLElement | null;
  const progressEstSizeItem = document.getElementById('progress-est-size-item') as HTMLElement | null;
  const progressSpeed = document.getElementById('progress-speed') as HTMLElement | null;
  const progressElapsed = document.getElementById('progress-elapsed') as HTMLElement | null;
  const progressEta = document.getElementById('progress-eta') as HTMLElement | null;
  
  const batchFileProgressContainer = document.getElementById('batch-file-progress-container') as HTMLElement | null;
  const batchFileProgressPercent = document.getElementById('batch-file-progress-percent') as HTMLElement | null;
  const batchFileProgressBarFill = document.getElementById('batch-file-progress-bar-fill') as HTMLElement | null;
  
  const progressDetailsLayout = document.getElementById('progress-details-layout') as HTMLElement | null;
  const progressQueuePanel = document.getElementById('progress-queue-panel') as HTMLElement | null;
  const progressQueueList = document.getElementById('progress-queue-list') as HTMLElement | null;
  
  const progressCompletionDetails = document.getElementById('progress-completion-details') as HTMLElement | null;
  const completeTime = document.getElementById('complete-time') as HTMLElement | null;
  const completeFiles = document.getElementById('complete-files') as HTMLElement | null;
  const completeSize = document.getElementById('complete-size') as HTMLElement | null;
  const completeCompression = document.getElementById('complete-compression') as HTMLElement | null;
  const completeCompressionRow = document.getElementById('complete-compression-row') as HTMLElement | null;
  
  const progressPauseBtn = document.getElementById('progress-pause-btn') as HTMLElement | null;
  const progressCancelBtn = document.getElementById('progress-cancel-btn') as HTMLElement | null;
  const progressOpenFolderBtn = document.getElementById('progress-open-folder-btn') as HTMLElement | null;
  const progressOpenFileBtn = document.getElementById('progress-open-file-btn') as HTMLElement | null;
  const progressMoreBtn = document.getElementById('progress-more-btn') as HTMLElement | null;
  
  let currentUnlisten: (() => void) | null = null;
  let progressTimer: any = null;
  let startTimestamp = 0;
  let isPaused = false;
  let pausedProgressValue = 0;
  let totalBytesToProcess = 0;
  let currentJobId: string | null = null;
  
  const formatBytes = (bytes: number): string => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  const startTimer = () => {
    if (progressTimer) clearInterval(progressTimer);
    startTimestamp = Date.now();
    
    progressTimer = setInterval(() => {
      if (isPaused) {
        startTimestamp += 1000;
        return;
      }
      const diff = Math.floor((Date.now() - startTimestamp) / 1000);
      const m = Math.floor(diff / 60).toString().padStart(2, '0');
      const s = (diff % 60).toString().padStart(2, '0');
      if (progressElapsed) progressElapsed.textContent = `${m}:${s}`;
    }, 1000);
  };
  
  const stopTimer = () => {
    if (progressTimer) {
      clearInterval(progressTimer);
      progressTimer = null;
    }
  };

  const updateProgressStages = (pct: number, isCompressEnabled: boolean, status: string) => {
    const stages = ['preparing', 'reading', 'optimizing', 'compressing', 'converting', 'verifying', 'saving', 'completed'];
    const isFailed = status === 'failed' || status === 'error' || status === 'partial';
    
    let activeIndex = 0;
    if (status === 'completed' || pct === 100) {
      activeIndex = 7;
    } else if (pct > 93) {
      activeIndex = 6;
    } else if (pct > 85) {
      activeIndex = 5;
    } else if (pct > 55) {
      activeIndex = 4;
    } else if (pct > 35) {
      activeIndex = 3;
    } else if (pct > 15) {
      activeIndex = 2;
    } else if (pct > 0) {
      activeIndex = 1;
    }
    
    stages.forEach((stage, index) => {
      const el = document.querySelector(`.stage-item[data-stage="${stage}"]`) as HTMLElement | null;
      if (!el) return;
      
      const iconContainer = el.querySelector('.stage-status-icon') as HTMLElement | null;
      if (!iconContainer) return;
      
      if (stage === 'compressing' && !isCompressEnabled) {
        el.classList.remove('active', 'completed');
        el.classList.add('waiting');
        iconContainer.innerHTML = '<span class="skipped-dash">-</span>';
        return;
      }
      
      if (isFailed && index === activeIndex) {
        el.classList.remove('waiting', 'active', 'completed');
        el.classList.add('failed');
        el.style.color = 'var(--error)';
        iconContainer.innerHTML = `
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--error)" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
            <line x1="12" y1="9" x2="12" y2="13"/>
            <line x1="12" y1="17" x2="12.01" y2="17"/>
          </svg>`;
      } else if (index < activeIndex || (status === 'completed' && index === 7)) {
        el.classList.remove('waiting', 'active');
        el.classList.add('completed');
        el.style.color = '';
        iconContainer.innerHTML = `
          <svg class="checkmark-tiny" viewBox="0 0 24 24" fill="none" stroke="var(--success)">
            <polyline points="20 6 9 17 4 12"></polyline>
          </svg>`;
      } else if (index === activeIndex && status === 'converting') {
        el.classList.remove('waiting', 'completed');
        el.classList.add('active');
        el.style.color = '';
        iconContainer.innerHTML = `
          <svg class="spinner-tiny" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="10" stroke="var(--accent-cyan)" stroke-width="3" stroke-dasharray="30 10"></circle>
          </svg>`;
      } else {
        el.classList.remove('active', 'completed');
        el.classList.add('waiting');
        el.style.color = '';
        iconContainer.innerHTML = '<span class="dot"></span>';
      }
    });
  };

  const renderProgressQueue = (currentFile: string | null, progress: number, filesList: any[]) => {
    if (!progressQueueList) return;
    progressQueueList.innerHTML = '';
    
    filesList.forEach((file, index) => {
      const totalCount = filesList.length;
      const currentIdx = filesList.findIndex(f => f.path === currentFile);
      
      let status: 'waiting' | 'processing' | 'completed' | 'failed' = 'waiting';
      let statusIcon = '<span class="dot"></span>';
      
      if (currentIdx !== -1) {
        if (index < currentIdx) {
          status = 'completed';
        } else if (index === currentIdx) {
          status = 'processing';
        } else {
          status = 'waiting';
        }
      } else {
        const estimatedCompletedCount = Math.floor((progress / 100) * totalCount);
        if (index < estimatedCompletedCount) {
          status = 'completed';
        } else if (index === estimatedCompletedCount && progress < 100) {
          status = 'processing';
        } else if (progress === 100) {
          status = 'completed';
        } else {
          status = 'waiting';
        }
      }
      
      if (status === 'completed') {
        statusIcon = `
          <svg class="checkmark-tiny" viewBox="0 0 24 24" fill="none" stroke="var(--success)" stroke-width="3">
            <polyline points="20 6 9 17 4 12"></polyline>
          </svg>`;
      } else if (status === 'processing') {
        statusIcon = `
          <svg class="spinner-tiny" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="10" stroke="var(--accent-cyan)" stroke-width="3.5" stroke-dasharray="30 10"></circle>
          </svg>`;
      }
      
      const itemEl = document.createElement('div');
      itemEl.className = `queue-item ${status}`;
      itemEl.innerHTML = `
        <span class="queue-filename" title="${file.name || file.path.split(/[/\\]/).pop()}">${file.name || file.path.split(/[/\\]/).pop()}</span>
        <span class="queue-status-badge">${statusIcon}</span>
      `;
      progressQueueList.appendChild(itemEl);
    });
  };

  const updateSpeedAndEta = (pct: number, totalSize: number) => {
    if (isPaused) return;
    const elapsedSeconds = Math.floor((Date.now() - startTimestamp) / 1000);
    if (elapsedSeconds <= 0 || pct <= 0) return;
    
    const processedBytes = totalSize * (pct / 100);
    const bps = processedBytes / elapsedSeconds;
    
    if (progressSpeed) {
      progressSpeed.textContent = `${formatBytes(bps)}/s`;
    }
    
    if (progressEta) {
      const remainingPct = 100 - pct;
      if (remainingPct <= 0) {
        progressEta.textContent = '0s';
      } else {
        const remainingSeconds = Math.floor(elapsedSeconds * (remainingPct / pct));
        if (remainingSeconds < 60) {
          progressEta.textContent = `${remainingSeconds}s`;
        } else {
          const m = Math.floor(remainingSeconds / 60);
          const s = remainingSeconds % 60;
          progressEta.textContent = `${m}m ${s}s`;
        }
      }
    }
  };

  const triggerConfetti = () => {
    const canvas = document.getElementById('progress-confetti-canvas') as HTMLCanvasElement;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    
    canvas.width = canvas.offsetWidth;
    canvas.height = canvas.offsetHeight;
    
    interface Particle {
      x: number;
      y: number;
      size: number;
      color: string;
      speedX: number;
      speedY: number;
      rotation: number;
      rotationSpeed: number;
    }
    
    const colors = ['#3B82F6', '#06B6D4', '#10B981', '#F59E0B', '#EF4444', '#EC4899', '#8B5CF6'];
    const particles: Particle[] = [];
    const spawnX = canvas.width / 2;
    const spawnY = canvas.height * 0.4;
    
    for (let i = 0; i < 90; i++) {
      const angle = (Math.random() * 360 * Math.PI) / 180;
      const speed = 2 + Math.random() * 8;
      particles.push({
        x: spawnX,
        y: spawnY,
        size: 4 + Math.random() * 6,
        color: colors[Math.floor(Math.random() * colors.length)],
        speedX: Math.cos(angle) * speed,
        speedY: Math.sin(angle) * speed - 1.5,
        rotation: Math.random() * 360,
        rotationSpeed: (Math.random() - 0.5) * 8
      });
    }
    
    const update = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      let active = false;
      particles.forEach(p => {
        p.x += p.speedX;
        p.y += p.speedY;
        p.speedY += 0.15;
        p.speedX *= 0.98;
        p.rotation += p.rotationSpeed;
        
        if (p.y < canvas.height && p.x > 0 && p.x < canvas.width) {
          active = true;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate((p.rotation * Math.PI) / 180);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
          ctx.restore();
        }
      });
      
      if (active) {
        requestAnimationFrame(update);
      }
    };
    
    update();
  };

  const initProgressUI = (jobType: string, filesList: any[], outputFormat: string, compressionVal: number) => {
    isPaused = false;
    pausedProgressValue = 0;
    progressCard?.classList.remove('paused', 'failed-state');
    
    progressPauseBtn?.classList.remove('hidden');
    const pauseText = progressPauseBtn?.querySelector('.btn-text');
    if (pauseText) pauseText.textContent = 'Pause';
    const pauseIcon = progressPauseBtn?.querySelector('.btn-icon');
    if (pauseIcon) {
      pauseIcon.innerHTML = `
        <rect x="5" y="4" width="4" height="16" rx="1" />
        <rect x="15" y="4" width="4" height="16" rx="1" />
      `;
    }
    
    progressCancelBtn?.classList.remove('hidden');
    progressOpenFolderBtn?.classList.add('hidden');
    progressOpenFileBtn?.classList.add('hidden');
    progressMoreBtn?.classList.add('hidden');
    progressCompletionDetails?.classList.add('hidden');
    
    if (progressStatusTitle) progressStatusTitle.textContent = jobType === 'compression' ? 'Compressing Files...' : 'Converting Files...';
    progressFilename?.parentElement?.classList.remove('hidden');
    progressBarFill?.parentElement?.parentElement?.classList.remove('hidden');
    if (progressPercent) progressPercent.textContent = '0%';
    if (progressBarFill) progressBarFill.style.width = '0%';
    
    document.querySelectorAll('.progress-metadata-grid').forEach(el => el.classList.remove('hidden'));
    if (progressDetailsLayout) progressDetailsLayout.classList.remove('hidden');
    
    totalBytesToProcess = filesList.reduce((acc, f) => acc + (f.size_bytes || f.size || 0), 0);
    if (progressSrcSize) progressSrcSize.textContent = formatBytes(totalBytesToProcess);
    
    if (progressEstSizeItem && progressEstSize) {
      if (compressionVal > 0) {
        progressEstSizeItem.classList.remove('hidden');
        const ratio = (100 - compressionVal) / 100 * 0.75 + 0.1;
        progressEstSize.textContent = `~ ${formatBytes(totalBytesToProcess * ratio)}`;
      } else {
        progressEstSizeItem.classList.add('hidden');
      }
    }
    
    startTimestamp = Date.now();
    startTimer();
    
    if (progressSpeed) progressSpeed.textContent = '--';
    if (progressEta) progressEta.textContent = '--';
    
    let srcExt = '---';
    if (filesList.length > 0) {
      const f = filesList[0];
      const p = f.path || '';
      srcExt = p.substring(p.lastIndexOf('.') + 1).toUpperCase() || f.detected_format || '---';
    }
    let destExt = outputFormat.toUpperCase() || '---';
    if (jobType === 'compression') {
      destExt = srcExt;
    }
    
    if (progressSrcIcon) progressSrcIcon.textContent = srcExt;
    if (progressDestIcon) progressDestIcon.textContent = destExt;
    if (progressFileFormatDirection) progressFileFormatDirection.textContent = `${srcExt} → ${destExt}`;
    
    const isBatch = filesList.length > 1 || jobType === 'batch';
    if (isBatch) {
      batchFileProgressContainer?.classList.remove('hidden');
      progressQueuePanel?.classList.remove('hidden');
      if (progressCount) progressCount.textContent = `0/${filesList.length} files`;
      renderProgressQueue(null, 0, filesList);
    } else {
      batchFileProgressContainer?.classList.add('hidden');
      progressQueuePanel?.classList.add('hidden');
      if (progressCount) progressCount.textContent = `1/1 file`;
    }
    
    updateProgressStages(0, compressionVal > 0, 'converting');
  };

  const handleConversionComplete = (status: string, filesList: any[], outputDir: string, elapsedMs: number, outputFiles: any[]) => {
    stopTimer();
    state.currentJobId = null;
    state.jobStatus = 'idle';
    
    // Restore button converting states
    const singleBtn = document.getElementById('convert-btn');
    if (singleBtn) {
      singleBtn.classList.remove('converting');
      const textEl = singleBtn.querySelector('.cta-text');
      if (textEl) textEl.textContent = 'Convert Now';
    }
    const batchBtn = document.getElementById('batch-convert-btn');
    if (batchBtn) {
      batchBtn.classList.remove('converting');
      const textEl = batchBtn.querySelector('.cta-text');
      if (textEl) textEl.textContent = 'Convert Files';
    }
    const cmpBtn = document.getElementById('compress-btn');
    if (cmpBtn) {
      cmpBtn.classList.remove('converting');
      const textEl = cmpBtn.querySelector('.cta-text');
      if (textEl) textEl.textContent = 'Compress Files';
    }
    
    if (status === 'cancelled') {
      progressOverlay?.classList.add('hidden');
      return;
    }
    
    const isSuccess = status === 'completed';
    
    updateProgressStages(100, state.compression > 0, status);
    
    if (progressStatusTitle) progressStatusTitle.textContent = isSuccess ? 'Conversion Complete' : 'Conversion Completed with Errors';
    if (!isSuccess) {
      progressCard?.classList.add('failed-state');
    }
    
    progressFilename?.parentElement?.classList.add('hidden');
    progressBarFill?.parentElement?.parentElement?.classList.add('hidden');
    batchFileProgressContainer?.classList.add('hidden');
    document.querySelectorAll('.progress-metadata-grid').forEach(el => el.classList.add('hidden'));
    if (progressDetailsLayout) progressDetailsLayout.classList.add('hidden');
    
    progressCompletionDetails?.classList.remove('hidden');
    
    const durationSec = (elapsedMs / 1000).toFixed(1);
    if (completeTime) completeTime.textContent = `${durationSec}s`;
    
    const processedFilesCount = filesList.length;
    if (completeFiles) completeFiles.textContent = `${processedFilesCount} ${processedFilesCount === 1 ? 'file' : 'files'}`;
    
    const outTotalSize = outputFiles.reduce((acc, f) => acc + (f.size || 0), 0);
    if (completeSize) completeSize.textContent = outTotalSize > 0 ? formatBytes(outTotalSize) : '--';
    
    if (completeCompressionRow && completeCompression) {
      if (outTotalSize > 0 && totalBytesToProcess > outTotalSize) {
        completeCompressionRow.classList.remove('hidden');
        const savingsPct = Math.round(((totalBytesToProcess - outTotalSize) / totalBytesToProcess) * 100);
        completeCompression.textContent = `Saved ${savingsPct}%`;
      } else {
        completeCompressionRow.classList.add('hidden');
      }
    }
    
    progressPauseBtn?.classList.add('hidden');
    progressCancelBtn?.classList.add('hidden');
    
    let finalOutDir = outputDir;
    if (!finalOutDir && filesList.length > 0) {
      const firstPath = filesList[0].path;
      finalOutDir = firstPath.substring(0, Math.max(firstPath.lastIndexOf('\\'), firstPath.lastIndexOf('/')));
    }
    
    if (progressOpenFolderBtn) {
      progressOpenFolderBtn.classList.remove('hidden');
      progressOpenFolderBtn.onclick = () => {
        if (finalOutDir) {
          invoke('open_path', { path: finalOutDir });
        }
      };
    }
    
    if (progressOpenFileBtn) {
      if (filesList.length === 1 && outputFiles.length > 0) {
        progressOpenFileBtn.classList.remove('hidden');
        progressOpenFileBtn.onclick = () => {
          invoke('open_path', { path: outputFiles[0].path });
        };
      } else {
        progressOpenFileBtn.classList.add('hidden');
      }
    }
    
    if (progressMoreBtn) {
      progressMoreBtn.classList.remove('hidden');
      progressMoreBtn.onclick = () => {
        progressOverlay?.classList.add('hidden');
      };
    }
    
    if (isSuccess) {
      triggerConfetti();
    }
    
    if (filesList === state.selectedFiles) {
      state.selectedFiles.forEach((f, idx) => {
          f.status = 'completed';
          f.progress = 100;
          f.output_path = outputFiles && outputFiles[idx] ? outputFiles[idx].path : finalOutDir;
          const item = document.getElementById(`file-item-${idx}`);
          if (item) {
              const fill = item.querySelector('.file-progress-fill') as HTMLElement;
              if (fill) { fill.style.width = '100%'; fill.style.opacity = '1'; }
              const wrapper = document.getElementById(`outer-badge-${idx}`);
              if (wrapper && !wrapper.querySelector('.completed-badge')) {
                   wrapper.innerHTML = `
                      <div class="completed-badge" style="display: flex; align-items: center; justify-content: center;">
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#228B22" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="filter: drop-shadow(0px 2px 4px rgba(34, 139, 34, 0.4));"><path d="M 4 13 Q 7 17 10 20 Q 15 10 21 5"></path></svg>
                      </div>
                   `;
                   wrapper.style.opacity = '1';
              }
          }
      });
    } else if (filesList === state.batchFiles) {
      state.batchFiles = [];
      renderBatchFiles();
      updateBatchConvertBtnState();
    } else {
      compressFilesList = [];
      renderCompressFiles();
      updateCompressBtnState();
    }
    
    loadHistoryData();
    loadAboutData();
  };

  progressPauseBtn?.addEventListener('click', () => {
    isPaused = !isPaused;
    if (isPaused) {
      progressCard?.classList.add('paused');
      const text = progressPauseBtn.querySelector('.btn-text');
      if (text) text.textContent = 'Resume';
      const icon = progressPauseBtn.querySelector('.btn-icon');
      if (icon) {
        icon.innerHTML = `
          <polygon points="5 3 19 12 5 21 5 3" />
        `;
      }
      if (progressSpeed) progressSpeed.textContent = 'Paused';
      if (progressEta) progressEta.textContent = '--';
    } else {
      progressCard?.classList.remove('paused');
      const text = progressPauseBtn.querySelector('.btn-text');
      if (text) text.textContent = 'Pause';
      const icon = progressPauseBtn.querySelector('.btn-icon');
      if (icon) {
        icon.innerHTML = `
          <rect x="5" y="4" width="4" height="16" rx="1" />
          <rect x="15" y="4" width="4" height="16" rx="1" />
        `;
      }
    }
  });

  // Wire Cancel and UI Reset
  progressCancelBtn?.addEventListener('click', async () => {
    if (currentJobId) {
      try {
        await invoke('cancel_conversion', { jobId: currentJobId });
      } catch (e) {}
    }
    stopTimer();
    progressOverlay?.classList.add('hidden');
  });

  const convertBtn = document.getElementById('convert-btn');
  convertBtn?.addEventListener('click', async () => {
    if (convertBtn.classList.contains('disabled')) return;
    
    // Set converting state
    convertBtn.classList.add('converting', 'disabled');
    const ctaText = convertBtn.querySelector('.cta-text');
    if (ctaText) ctaText.textContent = "Converting...";
    
    let outputDir = "";
    try {
        const conf: any = await invoke('get_config');
        outputDir = conf.general?.output_dir || "";
    } catch(e) {}
    
    const jobId = 'job_' + Date.now();
    currentJobId = jobId;
    
    const job = {
        id: jobId,
        type: state.conversionType,
        files: state.selectedFiles,
        outputFormat: state.outputFormat,
        outputDir: outputDir,
        compression: state.compression,
        resize: state.resize,
        watermark: state.watermark,
        preserveMetadata: state.preserveMetadata,
        naming: state.naming,
        namingPattern: state.namingPattern
    };
    
    const originalFiles = state.selectedFiles;
    initProgressUI(state.conversionType, originalFiles, state.outputFormat, state.compression);
    
    if (isTauri) {
      currentUnlisten = await listen(`progress_${jobId}`, (event: any) => {
          const p = event.payload;
          let displayProgress = p.progress;
          if (isPaused) { displayProgress = pausedProgressValue; }
          else { pausedProgressValue = p.progress; }
          
          if (progressBarFill) progressBarFill.style.width = `${displayProgress}%`;
          if (progressPercent) progressPercent.textContent = `${Math.floor(displayProgress)}%`;
          
          if (p.current_file) {
              const name = p.current_file.split(/[/\\]/).pop();
              if (progressFilename) progressFilename.textContent = name;
          }
          
          updateSpeedAndEta(displayProgress, totalBytesToProcess);
          updateProgressStages(displayProgress, state.compression > 0, 'converting');
          
          if (p.status === 'completed' || p.status === 'failed' || p.status === 'partial') {
              if (currentUnlisten) { currentUnlisten(); currentUnlisten = null; }
              const elapsedMs = Date.now() - startTimestamp;
              const outFiles = p.output_files || [];
              setTimeout(() => {
                handleConversionComplete(p.status, originalFiles, outputDir, elapsedMs, outFiles);
              }, 300);
          }
      });
      
      try {
          await invoke('start_conversion', { job });
      } catch(e) {
          console.error(e);
          alert("Failed to start conversion: " + e);
          if (progressOverlay) progressOverlay.classList.add('hidden');
          convertBtn.classList.remove('converting');
          updateConvertBtnState();
          if (ctaText) ctaText.textContent = "Convert Now";
      }
    } else {
      let progressVal = 0;
      const interval = setInterval(() => {
        if (isPaused) return;
        progressVal += 25;
        const currentFile = originalFiles[0]?.name || "file";
        const isDone = progressVal >= 100;
        
        if (progressBarFill) progressBarFill.style.width = `${Math.min(100, progressVal)}%`;
        if (progressPercent) progressPercent.textContent = `${Math.min(100, progressVal)}%`;
        if (progressFilename) progressFilename.textContent = currentFile;

        updateProgressStages(progressVal, state.compression > 0, isDone ? 'completed' : 'converting');
        
        if (isDone) {
          clearInterval(interval);
          const elapsedMs = Date.now() - startTimestamp;
          const dummyOutFiles = originalFiles.map(f => {
            const stem = f.name.substring(0, f.name.lastIndexOf('.')) || f.name;
            const ext = state.outputFormat || 'png';
            return { path: `${stem}_converted.${ext}`, size: f.size_bytes || 102400 };
          });
          setTimeout(() => {
            handleConversionComplete('completed', originalFiles, '', elapsedMs, dummyOutFiles);
          }, 300);
        }
      }, 250);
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
        state.outputDir = selected;
        const display = document.getElementById('setting-outdir-display');
        if (display) display.textContent = selected;
        const clearBtn = document.getElementById('btn-clear-outdir');
        if (clearBtn) clearBtn.style.display = 'inline-block';
      }
    } catch (e) {
      console.error(e);
    }
  });

  document.getElementById('btn-clear-outdir')?.addEventListener('click', async () => {
    try {
      await invoke('set_config_value', { key: 'general.output_dir', value: '' });
      state.outputDir = '';
      const display = document.getElementById('setting-outdir-display');
      if (display) display.textContent = 'Not set (defaults to source folder)';
      const clearBtn = document.getElementById('btn-clear-outdir');
      if (clearBtn) clearBtn.style.display = 'none';
    } catch (e) {
      console.error(e);
    }
  });

  const loadSettingsData = async () => {
    try {
      const conf: any = await invoke('get_config');
      const outDir = conf.general?.output_dir;
      state.outputDir = outDir || "";
      const display = document.getElementById('setting-outdir-display');
      if (display) {
        display.textContent = outDir ? outDir : 'Not set (defaults to source folder)';
      }
      const clearBtn = document.getElementById('btn-clear-outdir');
      if (clearBtn) {
        clearBtn.style.display = outDir ? 'inline-block' : 'none';
      }

      const launchAtLogin = conf.general?.launch_at_login ?? false;
      const launchSwitch = document.getElementById('switch-launch-login');
      if (launchSwitch) {
        launchSwitch.classList.toggle('on', launchAtLogin);
      }

      const hwAccel = conf.performance?.hw_accel ?? true;
      const hwSwitch = document.getElementById('switch-hw-accel');
      if (hwSwitch) {
        hwSwitch.classList.toggle('on', hwAccel);
      }

      const maxConcurrent = conf.performance?.max_concurrent ?? 4;
      const concurrentSel = document.getElementById('sel-concurrent') as HTMLSelectElement;
      if (concurrentSel) {
        concurrentSel.value = maxConcurrent.toString();
      }

      const showCompression = conf.general?.show_compression ?? true;
      state.showCompression = showCompression;
      const compSwitch = document.getElementById('switch-show-compression');
      if (compSwitch) {
        compSwitch.classList.toggle('on', showCompression);
      }

      const showAdvanced = conf.general?.show_advanced ?? true;
      state.showAdvanced = showAdvanced;
      const advSwitch = document.getElementById('switch-show-advanced');
      if (advSwitch) {
        advSwitch.classList.toggle('on', showAdvanced);
      }
    } catch (e) {
      console.error(e);
    }
  };

  document.getElementById('switch-launch-login')?.addEventListener('click', async (e) => {
    const sw = e.currentTarget as HTMLElement;
    const currentOn = sw.classList.contains('on');
    const targetVal = !currentOn;
    sw.classList.toggle('on', targetVal);
    await invoke('set_config_value', { key: 'general.launch_at_login', value: targetVal });
  });

  document.getElementById('switch-hw-accel')?.addEventListener('click', async (e) => {
    const sw = e.currentTarget as HTMLElement;
    const currentOn = sw.classList.contains('on');
    const targetVal = !currentOn;
    sw.classList.toggle('on', targetVal);
    await invoke('set_config_value', { key: 'performance.hw_accel', value: targetVal });
  });

  document.getElementById('sel-concurrent')?.addEventListener('change', async (e) => {
    const sel = e.currentTarget as HTMLSelectElement;
    const targetVal = parseInt(sel.value) || 4;
    await invoke('set_config_value', { key: 'performance.max_concurrent', value: targetVal });
  });

  document.getElementById('switch-show-compression')?.addEventListener('click', async (e) => {
    const sw = e.currentTarget as HTMLElement;
    const currentOn = sw.classList.contains('on');
    const targetVal = !currentOn;
    sw.classList.toggle('on', targetVal);
    state.showCompression = targetVal;
    await invoke('set_config_value', { key: 'general.show_compression', value: targetVal });
  });

  document.getElementById('switch-show-advanced')?.addEventListener('click', async (e) => {
    const sw = e.currentTarget as HTMLElement;
    const currentOn = sw.classList.contains('on');
    const targetVal = !currentOn;
    sw.classList.toggle('on', targetVal);
    state.showAdvanced = targetVal;
    await invoke('set_config_value', { key: 'general.show_advanced', value: targetVal });
  });


  // --- ABOUT SECTION LOGIC ---
  const loadAboutData = async () => {
    try {
      const [sysProfile, stats, health] = await Promise.all([
        invoke('get_system_profile'),
        invoke('get_lifetime_stats'),
        invoke('get_engine_health')
      ]);

      const p = sysProfile as any;
      document.getElementById('sys-cpu-model')!.textContent = p?.cpu?.model ?? 'Unknown CPU';
      document.getElementById('sys-cpu-threads')!.textContent = p?.cpu?.threads ? `${p.cpu.threads} threads available` : 'Unknown threads';
      document.getElementById('sys-gpu-name')!.textContent = p?.gpu?.name || 'Unknown GPU';
      document.getElementById('sys-gpu-sub')!.textContent = p?.gpu?.available ? 'Hardware acceleration active' : 'No hardware acceleration detected';
      
      const gpuBadge = document.getElementById('sys-gpu-badge');
      if (gpuBadge) {
        if (p?.gpu?.available) {
          gpuBadge.className = 'sys-card-badge green';
          gpuBadge.textContent = p.gpu.badge_text || 'Active';
          gpuBadge.style.display = 'inline-block';
        } else {
          gpuBadge.style.display = 'none';
        }
      }

      const ramUsedGb = p?.ram?.used_gb ?? (p?.ram?.total_gb ? p.ram.total_gb / 2 : 0);
      const ramTotalGb = p?.ram?.total_gb ?? 0;
      document.getElementById('sys-ram-used')!.textContent = `${ramUsedGb.toFixed(1)} GB`;
      document.getElementById('sys-ram-total')!.textContent = `${ramTotalGb.toFixed(1)} GB`;
      
      const ramPercent = ramTotalGb > 0 ? (ramUsedGb / ramTotalGb) * 100 : 0;
      document.getElementById('sys-ram-bar')!.style.width = `${ramPercent.toFixed(1)}%`;

      const diskFreeGb = p?.disk?.free_gb ?? 0;
      const diskTotalGb = p?.disk?.total_gb ?? 0;
      const diskUsedGb = diskTotalGb - diskFreeGb;
      document.getElementById('sys-disk-free')!.textContent = `${diskFreeGb.toFixed(1)} GB free`;
      document.getElementById('sys-disk-total')!.textContent = `${diskTotalGb.toFixed(1)} GB`;
      
      const diskPercent = diskTotalGb > 0 ? (diskUsedGb / diskTotalGb) * 100 : 0;
      document.getElementById('sys-disk-bar')!.style.width = `${diskPercent.toFixed(1)}%`;

      document.getElementById('sys-os-name')!.textContent = p?.os?.name ?? 'Unknown OS';
      document.getElementById('sys-os-sub')!.textContent = `${p?.os?.version ?? ''} — ${p?.os?.arch ?? ''}`;
      document.getElementById('sys-runtime-tauri')!.textContent = `Tauri v${p?.runtime?.tauri ?? '2.2.1'}`;
      document.getElementById('sys-runtime-sub')!.textContent = `WebView2 — Rust ${p?.runtime?.rust ?? 'Unknown'}`;
      
      const h = health as any;
      let allReady = true;
      ['ffmpeg', 'magick', 'pandoc'].forEach(e => {
        const d = h[e === 'magick' ? 'imagemagick' : e];
        if (!d.found) {
          allReady = false;
        }
        
        const versionEl = document.getElementById(`engine-${e}-version`);
        if (versionEl) versionEl.textContent = d.found ? `v${d.version}` : 'Not Found';
        
        const dot = document.getElementById(`engine-${e}-dot`);
        const statusText = document.getElementById(`engine-${e}-status`);
        if (d.found) {
          if (dot) {
            dot.className = 'status-dot green';
            dot.style.background = '';
          }
          if (statusText) statusText.textContent = 'Active';
        } else {
          if (dot) {
            dot.className = 'status-dot';
            dot.style.background = 'var(--error)';
          }
          if (statusText) statusText.textContent = 'Missing';
        }
      });

      const statusPill = document.getElementById('health-status-pill');
      const healthIcon = document.getElementById('health-check-icon');
      if (statusPill) {
        const label = statusPill.querySelector('.status-label') as HTMLElement;
        if (allReady) {
          statusPill.className = 'health-status-pill ready';
          if (label) label.textContent = 'Ready';
          if (healthIcon) {
            healthIcon.setAttribute('stroke', 'var(--accent-cyan)');
            healthIcon.style.color = 'var(--accent-cyan)';
            healthIcon.classList.add('active');
            healthIcon.classList.remove('error');
          }
        } else {
          statusPill.className = 'health-status-pill issue';
          if (label) label.textContent = 'Issue Found';
          if (healthIcon) {
            healthIcon.setAttribute('stroke', 'var(--error)');
            healthIcon.style.color = 'var(--error)';
            healthIcon.classList.add('error');
            healthIcon.classList.remove('active');
          }
        }
      }

      const s = stats as any;
      const statFiles = document.getElementById('statFiles');
      if (statFiles) statFiles.setAttribute('data-target', s.total_files_converted);
      
      const statFormats = document.getElementById('statFormats');
      if (statFormats) statFormats.setAttribute('data-target', s.total_formats_used);
      
      const statSaved = document.getElementById('statSaved');
      if (statSaved) statSaved.setAttribute('data-target-gb', (s.total_space_saved_bytes / 1024 / 1024 / 1024).toFixed(1));
      
      const statTime = document.getElementById('statTime');
      if (statTime) statTime.setAttribute('data-target-hr', (s.estimated_cloud_time_saved_seconds / 3600).toFixed(1));
      
    } catch (e) {
      console.error("Failed to load about data", e);
    }
  };

  document.getElementById('btn-check-updates')?.addEventListener('click', async () => {
    try {
      const btn = document.getElementById('btn-check-updates') as HTMLButtonElement;
      btn.disabled = true;
      btn.textContent = 'Checking...';
      
      const update: any = await invoke('check_for_update');
      
      btn.disabled = false;
      btn.textContent = 'Check for Updates';
      
      if (update.available) {
        await message(
          `A new version (${update.latest_version}) is available!\n\nRelease notes:\n${update.release_notes.join('\n')}`,
          { title: 'Update Available', kind: 'info' }
        );
      } else {
        await message(
          `You are running the latest version (${update.current_version}).`,
          { title: 'Up to Date', kind: 'info' }
        );
      }
    } catch (e) {
      console.error(e);
      const btn = document.getElementById('btn-check-updates') as HTMLButtonElement;
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Check for Updates';
      }
      await message(`Failed to check for updates: ${e}`, { title: 'Update Error', kind: 'error' });
    }
  });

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

          const fEl = document.getElementById('statFiles');
          if (fEl) animateCounter(fEl, parseInt(fEl.getAttribute('data-target') || '0'));
          
          const fmtEl = document.getElementById('statFormats');
          if (fmtEl) animateCounter(fmtEl, parseInt(fmtEl.getAttribute('data-target') || '0'));
          
          const sEl = document.getElementById('statSaved');
          if (sEl) animateCounter(sEl, parseFloat(sEl.getAttribute('data-target-gb') || '0'), true, 'GB');
          
          const tEl = document.getElementById('statTime');
          if (tEl) animateCounter(tEl, parseFloat(tEl.getAttribute('data-target-hr') || '0'), true, 'hrs');
          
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
  document.getElementById('dev-linkedin-link')?.addEventListener('click', async (e) => {
    e.preventDefault();
    try {
      await invoke('open_path', { path: 'https://www.linkedin.com/in/anowar-hossain-6766aa1b5' });
    } catch (err) {
      console.error("Failed to open LinkedIn link", err);
    }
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
  let historyOffset = 0;
  const historyLimit = 10;
  let allHistoryEntries: any[] = [];
  let filteredHistoryEntries: any[] = [];

  const loadHistoryData = async (append = false) => {
    try {
      if (!append) {
        historyOffset = 0;
        const historyRes: any = await invoke('get_conversion_history', { limit: 200, offset: 0 });
        allHistoryEntries = historyRes.entries || [];
      }

      const searchInput = document.getElementById('history-search') as HTMLInputElement;
      const query = searchInput?.value.toLowerCase() || '';

      filteredHistoryEntries = allHistoryEntries.filter(e => {
        const name = e.input_files && e.input_files[0] ? e.input_files[0].name.toLowerCase() : '';
        const format = e.output_format ? e.output_format.toLowerCase() : '';
        return name.includes(query) || format.includes(query);
      });

      const historyList = document.querySelector('.history-list');
      if (!historyList) return;

      const pageEntries = filteredHistoryEntries.slice(historyOffset, historyOffset + historyLimit);

      if (!append && pageEntries.length === 0) {
        historyList.innerHTML = `<p style="color: var(--text-secondary); text-align: center;">${t('no_matching_history')}</p>`;
        document.getElementById('btn-history-load-more')?.remove();
        return;
      }

      let html = '';
      pageEntries.forEach((e: any) => {
        let name = e.input_files && e.input_files[0] ? e.input_files[0].name : 'Unknown File';
        let date = isNaN(Number(e.timestamp)) 
          ? new Date(e.timestamp).toLocaleString()
          : new Date(parseInt(e.timestamp) * 1000).toLocaleString();
        
        let iconHtml = '';
        if (e.status === 'completed') {
           iconHtml = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--success)" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`;
        } else if (e.status === 'failed') {
           iconHtml = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--error)" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>`;
        } else {
           iconHtml = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path></svg>`;
        }
        
        let outPath = e.output_files && e.output_files[0] ? e.output_files[0].path : '';
        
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
              <button class="icon-btn btn-open-output-history" aria-label="Open Output" data-path="${outPath}">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                </svg>
              </button>
            </div>
          </div>
        `;
      });

      if (append) {
        historyList.innerHTML += html;
      } else {
        historyList.innerHTML = html;
      }

      document.getElementById('btn-history-load-more')?.remove();

      historyOffset += pageEntries.length;

      if (filteredHistoryEntries.length > historyOffset) {
        const remaining = filteredHistoryEntries.length - historyOffset;
        const loadMoreBtnHtml = `
          <button id="btn-history-load-more" class="outline-pill" style="margin: 16px auto; display: block;">
            Load More (${remaining} remaining)
          </button>
        `;
        historyList.insertAdjacentHTML('afterend', loadMoreBtnHtml);
        document.getElementById('btn-history-load-more')?.addEventListener('click', () => {
          loadHistoryData(true);
        });
      }

      document.querySelectorAll('.btn-open-output-history').forEach(btn => {
        btn.addEventListener('click', async (evt) => {
          const path = (evt.currentTarget as HTMLElement).getAttribute('data-path');
          if (path) {
            try {
              await invoke('open_path', { path });
            } catch (err) {
              console.error('Failed to open output:', err);
            }
          }
        });
      });
    } catch(e) {
      console.error(e);
    }
  };

  document.getElementById('history-search')?.addEventListener('input', () => {
    loadHistoryData(false);
  });
  
  document.getElementById('clear-history-btn')?.addEventListener('click', async () => {
    if (confirm(t("confirm_clear_history"))) {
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
        alert(t("default_output_not_set"));
      }
    } catch (e) {
      console.error(e);
    }
  });
  // --- BATCH CONVERSION PANEL LOGIC ---
  const batchDropZone = document.getElementById('batch-drop-zone');
  const batchListContainer = document.getElementById('batch-list-container');
  const batchSelFormat = document.getElementById('batch-sel-format') as HTMLSelectElement;
  const batchCompressionSlider = document.getElementById('batch-compression-slider') as HTMLInputElement;
  const batchCompressionVal = document.getElementById('batch-compression-val');
  const batchConvertBtn = document.getElementById('batch-convert-btn');

  let batchCompression = 75;
  let batchOutputFormat = '';

  batchCompressionSlider?.addEventListener('input', (e) => {
    const val = parseInt((e.target as HTMLInputElement).value);
    batchCompression = val;
    if (batchCompressionVal) batchCompressionVal.textContent = `${val}%`;
    batchCompressionSlider.style.background = `linear-gradient(90deg, #00D9FF ${val}%, #1C2C42 ${val}%)`;
  });

  const updateBatchConvertBtnState = () => {
    if (state.batchFiles.length > 0 && batchOutputFormat && batchConvertBtn) {
      batchConvertBtn.classList.remove('disabled');
      const textEl = batchConvertBtn.querySelector('.cta-text');
      if (textEl) {
        textEl.textContent = `Convert ${state.batchFiles.length} Files`;
      } else {
        batchConvertBtn.textContent = `Convert ${state.batchFiles.length} Files`;
      }
    } else if (batchConvertBtn) {
      batchConvertBtn.classList.add('disabled');
      const textEl = batchConvertBtn.querySelector('.cta-text');
      if (textEl) {
        textEl.textContent = 'Convert Files';
      } else {
        batchConvertBtn.textContent = 'Convert Files';
      }
    }
  };

  batchSelFormat?.addEventListener('change', () => {
    batchOutputFormat = batchSelFormat.value;
    updateBatchConvertBtnState();
  });

  const renderBatchFiles = () => {
    if (!batchListContainer) return;
    if (state.batchFiles.length === 0) {
      batchListContainer.innerHTML = `<p style="color: var(--text-secondary); text-align: center;">${t('no_files_batch')}</p>`;
    } else {
      let html = `<div class="selected-files-list" style="max-height: 300px; overflow-y: auto; display: flex; flex-direction: column; gap: 8px;">`;
      state.batchFiles.forEach((file, index) => {
        html += `
          <div class="file-item">
            <div class="file-info" style="display: flex; flex-direction: column; gap: 2px;">
              <span class="file-name">${file.name}</span>
              <span style="font-size: 11px; color: var(--text-secondary);">${file.detected_format ? file.detected_format : 'Pending'}</span>
            </div>
            <button class="icon-btn remove-batch-file-btn" data-index="${index}" aria-label="Remove">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M18 6L6 18M6 6l12 12"></path>
              </svg>
            </button>
          </div>
        `;
      });
      html += `</div>`;
      batchListContainer.innerHTML = html;

      document.querySelectorAll('.remove-batch-file-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const idx = parseInt((e.currentTarget as HTMLElement).getAttribute('data-index') || '0');
          state.batchFiles.splice(idx, 1);
          renderBatchFiles();
          updateBatchConvertBtnState();
        });
      });
    }
  };

  const addBatchFiles = async (paths: string[]) => {
    try {
      const isTauri = '__TAURI_INTERNALS__' in window;
      if (isTauri) {
        const result: any = await validateInputFiles(paths, 'batch');
        const validatedFiles = result.files.map((f: any) => ({
          path: f.path,
          name: f.name,
          size_bytes: f.size_bytes,
          detected_format: f.detected_format,
          detected_mime: f.detected_mime,
          valid: f.valid
        }));
        state.batchFiles = [...state.batchFiles, ...validatedFiles];
      } else {
        const newFiles = paths.map(name => ({
          path: name,
          name: name,
          size_bytes: 0,
          detected_format: name.split('.').pop()?.toUpperCase() || '',
          detected_mime: 'application/octet-stream',
          valid: true
        }));
        state.batchFiles = [...state.batchFiles, ...newFiles];
      }
      renderBatchFiles();
      updateBatchConvertBtnState();
    } catch (e) {
      console.error(e);
    }
  };

  batchDropZone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isTauri) {
      batchDropZone.classList.add('drag-over');
    }
  });

  batchDropZone?.addEventListener('dragleave', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isTauri) {
      batchDropZone.classList.remove('drag-over');
    }
  });

  batchDropZone?.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isTauri) {
      batchDropZone.classList.remove('drag-over');
      if (e.dataTransfer?.files) {
        const files = Array.from(e.dataTransfer.files);
        const paths = files.map(f => f.name);
        await addBatchFiles(paths);
      }
    }
  });

  batchDropZone?.addEventListener('click', async () => {
    try {
      const isTauri = '__TAURI_INTERNALS__' in window;
      if (isTauri) {
        const selected = await open({ multiple: true });
        if (Array.isArray(selected)) {
          await addBatchFiles(selected);
        }
      }
    } catch (e) {
      console.error(e);
    }
  });

  batchConvertBtn?.addEventListener('click', async () => {
    if (batchConvertBtn.classList.contains('disabled')) return;
    
    // Set converting state
    batchConvertBtn.classList.add('converting', 'disabled');
    const ctaText = batchConvertBtn.querySelector('.cta-text');
    if (ctaText) ctaText.textContent = "Converting...";
    
    let outputDir = "";
    try {
        const conf: any = await invoke('get_config');
        outputDir = conf.general?.output_dir || "";
    } catch(e) {}
    
    const jobId = 'job_batch_' + Date.now();
    currentJobId = jobId;
    
    const job = {
        id: jobId,
        type: 'batch',
        files: state.batchFiles,
        outputFormat: batchOutputFormat,
        outputDir: outputDir,
        compression: batchCompression,
        resize: { width: null, height: null, maintainAspect: true },
        watermark: { enabled: false, text: '', position: 'bottom-right', opacity: 50, fontSize: 24 },
        preserveMetadata: state.preserveMetadata,
        naming: 'suffix',
        namingPattern: '{name}_converted.{ext}'
    };
    
    const originalFiles = state.batchFiles;
    initProgressUI('batch', originalFiles, batchOutputFormat, batchCompression);
    
    try {
        state.currentJobId = jobId;
        state.jobStatus = 'converting';
        
        currentUnlisten = await listen(`progress_${jobId}`, (event: any) => {
            const data = event.payload as any;
            
            let displayProgress = data.progress;
            if (isPaused) {
              displayProgress = pausedProgressValue;
            } else {
              pausedProgressValue = data.progress;
            }
            
            if (progressBarFill) progressBarFill.style.width = `${displayProgress}%`;
            if (progressPercent) progressPercent.textContent = `${Math.round(displayProgress)}%`;
            
            if (data.status === 'converting') {
                if (progressFilename && data.current_file) {
                    const name = data.current_file.split(/[/\\]/).pop() || data.current_file;
                    progressFilename.textContent = name;
                }
                
                const completed = Math.floor((displayProgress / 100) * originalFiles.length);
                if (progressCount) progressCount.textContent = `${completed}/${originalFiles.length} files`;
                
                // Mini progress calculation for current converting file
                const eachShare = 100 / originalFiles.length;
                const fileIndex = Math.min(originalFiles.length - 1, Math.floor(displayProgress / eachShare));
                const completedBefore = fileIndex * eachShare;
                const currentFileProgress = Math.min(100, Math.max(0, ((displayProgress - completedBefore) / eachShare) * 100));
                
                if (batchFileProgressBarFill) batchFileProgressBarFill.style.width = `${currentFileProgress}%`;
                if (batchFileProgressPercent) batchFileProgressPercent.textContent = `${Math.round(currentFileProgress)}%`;
                
                renderProgressQueue(data.current_file, displayProgress, originalFiles);
                updateSpeedAndEta(displayProgress, totalBytesToProcess);
                updateProgressStages(displayProgress, batchCompression > 0, 'converting');
            } else if (data.status === 'completed' || data.status === 'failed' || data.status === 'cancelled' || data.status === 'partial') {
                if (currentUnlisten) {
                    currentUnlisten();
                    currentUnlisten = null;
                }
                
                const elapsedMs = Date.now() - startTimestamp;
                const outFiles = data.output_files || [];
                setTimeout(() => {
                  handleConversionComplete(data.status, originalFiles, outputDir, elapsedMs, outFiles);
                }, 300);
            }
        });
        
        await invoke('start_conversion', { job });
        
    } catch (e) {
        console.error(e);
        if (progressOverlay) progressOverlay.classList.add('hidden');
        batchConvertBtn.classList.remove('converting');
        updateBatchConvertBtnState();
        if (ctaText) ctaText.textContent = "Convert Files";
    }
  });

  // --- COMPRESSION PANEL LOGIC ---
  const compressDropZone = document.getElementById('compress-drop-zone');
  const compressListContainer = document.getElementById('compress-list-container');
  const compressLevelSlider = document.getElementById('compress-level-slider') as HTMLInputElement;
  const compressLevelVal = document.getElementById('compress-level-val');
  const compressBtn = document.getElementById('compress-btn');

  let compressFilesList: any[] = [];
  let compressLevel = 50;

  compressLevelSlider?.addEventListener('input', (e) => {
    const val = parseInt((e.target as HTMLInputElement).value);
    compressLevel = val;
    if (compressLevelVal) compressLevelVal.textContent = `${val}%`;
    compressLevelSlider.style.background = `linear-gradient(90deg, #00D9FF ${val}%, #1C2C42 ${val}%)`;
  });

  const updateCompressBtnState = () => {
    if (compressFilesList.length > 0 && compressBtn) {
      compressBtn.classList.remove('disabled');
      const textEl = compressBtn.querySelector('.cta-text');
      if (textEl) {
        textEl.textContent = `Compress ${compressFilesList.length} Files`;
      } else {
        compressBtn.textContent = `Compress ${compressFilesList.length} Files`;
      }
    } else if (compressBtn) {
      compressBtn.classList.add('disabled');
      const textEl = compressBtn.querySelector('.cta-text');
      if (textEl) {
        textEl.textContent = 'Compress Files';
      } else {
        compressBtn.textContent = 'Compress Files';
      }
    }
  };

  const renderCompressFiles = () => {
    if (!compressListContainer) return;
    if (compressFilesList.length === 0) {
      compressListContainer.innerHTML = `<p style="color: var(--text-secondary); text-align: center;">${t('no_files_compress')}</p>`;
    } else {
      let html = `<div class="selected-files-list" style="max-height: 300px; overflow-y: auto; display: flex; flex-direction: column; gap: 8px;">`;
      compressFilesList.forEach((file, index) => {
        html += `
          <div class="file-item">
            <div class="file-info" style="display: flex; flex-direction: column; gap: 2px;">
              <span class="file-name">${file.name}</span>
              <span style="font-size: 11px; color: var(--text-secondary);">${file.detected_format ? file.detected_format : 'Pending'}</span>
            </div>
            <button class="icon-btn remove-compress-file-btn" data-index="${index}" aria-label="Remove">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M18 6L6 18M6 6l12 12"></path>
              </svg>
            </button>
          </div>
        `;
      });
      html += `</div>`;
      compressListContainer.innerHTML = html;

      document.querySelectorAll('.remove-compress-file-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const idx = parseInt((e.currentTarget as HTMLElement).getAttribute('data-index') || '0');
          compressFilesList.splice(idx, 1);
          renderCompressFiles();
          updateCompressBtnState();
        });
      });
    }
  };

  const addCompressFiles = async (paths: string[]) => {
    try {
      const isTauri = '__TAURI_INTERNALS__' in window;
      if (isTauri) {
        const result: any = await validateInputFiles(paths, 'compression');
        const validatedFiles = result.files.map((f: any) => ({
          path: f.path,
          name: f.name,
          size_bytes: f.size_bytes,
          detected_format: f.detected_format,
          detected_mime: f.detected_mime,
          valid: f.valid
        }));
        compressFilesList = [...compressFilesList, ...validatedFiles];
      } else {
        const newFiles = paths.map(name => ({
          path: name,
          name: name,
          size_bytes: 0,
          detected_format: name.split('.').pop()?.toUpperCase() || '',
          detected_mime: 'application/octet-stream',
          valid: true
        }));
        compressFilesList = [...compressFilesList, ...newFiles];
      }
      renderCompressFiles();
      updateCompressBtnState();
    } catch (e) {
      console.error(e);
    }
  };

  compressDropZone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isTauri) {
      compressDropZone.classList.add('drag-over');
    }
  });

  compressDropZone?.addEventListener('dragleave', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isTauri) {
      compressDropZone.classList.remove('drag-over');
    }
  });

  compressDropZone?.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isTauri) {
      compressDropZone.classList.remove('drag-over');
      if (e.dataTransfer?.files) {
        const files = Array.from(e.dataTransfer.files);
        const paths = files.map(f => f.name);
        await addCompressFiles(paths);
      }
    }
  });

  compressDropZone?.addEventListener('click', async () => {
    try {
      const isTauri = '__TAURI_INTERNALS__' in window;
      if (isTauri) {
        const selected = await open({ multiple: true });
        if (Array.isArray(selected)) {
          await addCompressFiles(selected);
        }
      }
    } catch (e) {
      console.error(e);
    }
  });

  compressBtn?.addEventListener('click', async () => {
    if (compressBtn.classList.contains('disabled')) return;
    
    // Set converting state
    compressBtn.classList.add('converting', 'disabled');
    const ctaText = compressBtn.querySelector('.cta-text');
    if (ctaText) ctaText.textContent = "Converting...";
    
    let outputDir = "";
    try {
        const conf: any = await invoke('get_config');
        outputDir = conf.general?.output_dir || "";
    } catch(e) {}
    
    const jobId = 'job_compress_' + Date.now();
    currentJobId = jobId;
    
    const job = {
        id: jobId,
        type: 'compression',
        files: compressFilesList,
        outputFormat: 'original',
        outputDir: outputDir,
        compression: compressLevel,
        resize: { width: null, height: null, maintainAspect: true },
        watermark: { enabled: false, text: '', position: 'bottom-right', opacity: 50, fontSize: 24 },
        preserveMetadata: state.preserveMetadata,
        naming: 'suffix',
        namingPattern: '{name}_compressed.{ext}'
    };
    
    const originalFiles = compressFilesList;
    initProgressUI('compression', originalFiles, 'original', compressLevel);
    
    try {
        state.currentJobId = jobId;
        state.jobStatus = 'converting';
        
        currentUnlisten = await listen(`progress_${jobId}`, (event: any) => {
            const data = event.payload as any;
            
            let displayProgress = data.progress;
            if (isPaused) {
              displayProgress = pausedProgressValue;
            } else {
              pausedProgressValue = data.progress;
            }
            
            if (progressBarFill) progressBarFill.style.width = `${displayProgress}%`;
            if (progressPercent) progressPercent.textContent = `${Math.round(displayProgress)}%`;
            
            if (data.status === 'converting') {
                if (progressFilename && data.current_file) {
                    const name = data.current_file.split(/[/\\]/).pop() || data.current_file;
                    progressFilename.textContent = name;
                }
                
                const completed = Math.floor((displayProgress / 100) * originalFiles.length);
                if (progressCount) progressCount.textContent = `${completed}/${originalFiles.length} files`;
                
                // Mini progress calculation for current converting file
                const eachShare = 100 / originalFiles.length;
                const fileIndex = Math.min(originalFiles.length - 1, Math.floor(displayProgress / eachShare));
                const completedBefore = fileIndex * eachShare;
                const currentFileProgress = Math.min(100, Math.max(0, ((displayProgress - completedBefore) / eachShare) * 100));
                
                if (batchFileProgressBarFill) batchFileProgressBarFill.style.width = `${currentFileProgress}%`;
                if (batchFileProgressPercent) batchFileProgressPercent.textContent = `${Math.round(currentFileProgress)}%`;
                
                renderProgressQueue(data.current_file, displayProgress, originalFiles);
                updateSpeedAndEta(displayProgress, totalBytesToProcess);
                updateProgressStages(displayProgress, compressLevel > 0, 'converting');
            } else if (data.status === 'completed' || data.status === 'failed' || data.status === 'cancelled' || data.status === 'partial') {
                if (currentUnlisten) {
                    currentUnlisten();
                    currentUnlisten = null;
                }
                
                const elapsedMs = Date.now() - startTimestamp;
                const outFiles = data.output_files || [];
                setTimeout(() => {
                  handleConversionComplete(data.status, originalFiles, outputDir, elapsedMs, outFiles);
                }, 300);
            }
        });
        
        await invoke('start_conversion', { job });
        
    } catch (e) {
        console.error(e);
        if (progressOverlay) progressOverlay.classList.add('hidden');
        compressBtn.classList.remove('converting');
        updateCompressBtnState();
        if (ctaText) ctaText.textContent = "Compress Files";
    }
  });

  // --- KEYBOARD SHORTCUTS LOGIC ---
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey) {
      switch (e.key.toLowerCase()) {
        case 'h':
          e.preventDefault();
          state.activeNav = 'history';
          break;
        case 'b':
          e.preventDefault();
          state.activeNav = 'batch';
          break;
        case 'c':
          e.preventDefault();
          state.activeNav = 'compression';
          break;
        case 's':
          e.preventDefault();
          state.activeNav = 'settings';
          break;
        case 'a':
          e.preventDefault();
          state.activeNav = 'about';
          break;
      }
    } else if (e.ctrlKey) {
      if (e.key.toLowerCase() === 'o') {
        e.preventDefault();
        const activeDropZone = state.activeNav === 'batch' 
          ? batchDropZone 
          : (state.activeNav === 'compression' ? compressDropZone : document.getElementById('drop-zone'));
        activeDropZone?.click();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (state.activeNav === 'converter') {
          const convertBtn = document.getElementById('convert-btn');
          if (convertBtn && !convertBtn.classList.contains('disabled')) {
            convertBtn.click();
          }
        } else if (state.activeNav === 'batch') {
          if (batchConvertBtn && !batchConvertBtn.classList.contains('disabled')) {
            batchConvertBtn.click();
          }
        } else if (state.activeNav === 'compression') {
          if (compressBtn && !compressBtn.classList.contains('disabled')) {
            compressBtn.click();
          }
        }
      }
    }
  });

  if (isTauri) {
    appWindow.onDragDropEvent((evt: any) => {
      if (evt.payload.type === 'drop') {
        const paths = evt.payload.paths;
        if (state.activeNav === 'converter') {
          addFiles(paths);
        } else if (state.activeNav === 'batch') {
          addBatchFiles(paths);
        } else if (state.activeNav === 'compression') {
          addCompressFiles(paths);
        }
        dropZone?.classList.remove('drag-over');
        const batchDrop = document.getElementById('batch-drop-zone');
        const compressDrop = document.getElementById('compress-drop-zone');
        batchDrop?.classList.remove('drag-over');
        compressDrop?.classList.remove('drag-over');
      } else if (evt.payload.type === 'enter' || evt.payload.type === 'over') {
        if (state.activeNav === 'converter') {
          dropZone?.classList.add('drag-over');
        } else if (state.activeNav === 'batch') {
          const batchDrop = document.getElementById('batch-drop-zone');
          batchDrop?.classList.add('drag-over');
        } else if (state.activeNav === 'compression') {
          const compressDrop = document.getElementById('compress-drop-zone');
          compressDrop?.classList.add('drag-over');
        }
      } else {
        dropZone?.classList.remove('drag-over');
        const batchDrop = document.getElementById('batch-drop-zone');
        const compressDrop = document.getElementById('compress-drop-zone');
        batchDrop?.classList.remove('drag-over');
        compressDrop?.classList.remove('drag-over');
      }
    });
  }

  subscribe((val, path) => {
    if (path === 'activeNav') {
      if (val === 'about') loadAboutData();
      if (val === 'history') loadHistoryData();
      if (val === 'settings') loadSettingsData();
    }
  });

  // Load initial config for UI visibility settings
  const loadInitialUIConfig = async () => {
    try {
      const conf: any = await invoke('get_config');
      state.showCompression = conf.general?.show_compression ?? true;
      state.showAdvanced = conf.general?.show_advanced ?? true;
    } catch (e) {
      console.error("Failed to load initial UI config:", e);
    }
  };
  loadInitialUIConfig();
});
