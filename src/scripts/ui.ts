import { state, subscribe } from './state.js';
import { openFolder, validateInputFiles } from './commands.js';
import { open } from '@tauri-apps/plugin-dialog';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { updateManager, UpdateState } from './updater.js';
import {
  isImageFormat,
  getAlphaSupport,
  supportsDPI,
  supportsMetadata,
  getDisabledResolutions,
  savePersistedImageSettings,
  savePersistedImageSettingsUI,
  ImageResolution,
  ImageSettingsConfig
} from './imageSettings.js';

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

  // Mobile Hamburger Menu
  const hamburgerBtn = document.getElementById('hamburger-btn');
  const sidebarOverlay = document.getElementById('sidebar-overlay');
  const sidebar = document.querySelector('.sidebar');

  const toggleMobileMenu = () => {
    sidebar?.classList.toggle('mobile-open');
    sidebarOverlay?.classList.toggle('active');
  };

  hamburgerBtn?.addEventListener('click', toggleMobileMenu);
  sidebarOverlay?.addEventListener('click', toggleMobileMenu);

  // Sidebar Navigation
  const navItems = document.querySelectorAll('.nav-item');
  navItems.forEach(item => {
    item.addEventListener('click', (e) => {
      const target = (e.currentTarget as HTMLElement).getAttribute('data-target');
      if (target) {
        state.activeNav = target;
        if (sidebar?.classList.contains('mobile-open')) {
          toggleMobileMenu();
        }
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
      const batchCard = document.getElementById('batch-compression-card');
      if (batchCard) {
        batchCard.style.display = val ? '' : 'none';
      }
    }
    if (path === 'conversionType') {
      const mergeContainer = document.getElementById('merge-option-container');
      if (mergeContainer) {
        mergeContainer.style.display = val === 'img-doc' ? 'flex' : 'none';
      }
      const splitContainer = document.getElementById('split-option-container');
      if (splitContainer) {
        splitContainer.style.display = val === 'doc-img' ? 'flex' : 'none';
      }
      
      if (val !== 'img-doc') {
        state.mergeToSingleDocument = false;
        const cb = document.getElementById('merge-files-checkbox') as HTMLInputElement;
        if (cb) cb.checked = false;
      }
      if (val !== 'doc-img') {
        state.splitToMultipleImages = false;
        const cb = document.getElementById('split-files-checkbox') as HTMLInputElement;
        if (cb) cb.checked = false;
      }
      updateDocumentLayoutVisibility();
    }
    if (path === 'outputFormat') {
      updateDocumentLayoutVisibility();
    }
  });

  const isDocumentFormat = (fmt: string) => {
    const f = (fmt || '').toLowerCase().trim();
    return ['pdf', 'docx', 'odt', 'rtf', 'epub', 'xps'].includes(f);
  };

  const updateDocRenameVisibility = () => {
    const docRenameContainer = document.getElementById('doc-rename-container');
    const batchDocRenameContainer = document.getElementById('batch-doc-rename-container');
    const docBadge = document.getElementById('doc-rename-ext-badge');
    const batchBadge = document.getElementById('batch-doc-rename-ext-badge');
    const docNameInput = document.getElementById('document-name-input') as HTMLInputElement | null;
    const batchDocNameInput = document.getElementById('batch-document-name-input') as HTMLInputElement | null;

    const showRename = (state.conversionType === 'img-doc') && Boolean(state.mergeToSingleDocument);
    const extText = '.' + (state.outputFormat || 'pdf').toUpperCase();

    if (docBadge) docBadge.textContent = extText;
    if (batchBadge) batchBadge.textContent = extText;

    if (docNameInput) docNameInput.disabled = !showRename;
    if (batchDocNameInput) batchDocNameInput.disabled = !showRename;

    if (showRename) {
      if (docRenameContainer) {
        docRenameContainer.classList.remove('hidden');
        docRenameContainer.style.display = 'flex';
      }
      if (batchDocRenameContainer) {
        batchDocRenameContainer.classList.remove('hidden');
        batchDocRenameContainer.style.display = 'flex';
      }
    } else {
      if (docRenameContainer) {
        docRenameContainer.classList.add('hidden');
        docRenameContainer.style.display = 'none';
      }
      if (batchDocRenameContainer) {
        batchDocRenameContainer.classList.add('hidden');
        batchDocRenameContainer.style.display = 'none';
      }
    }
  };

  const updateResolutionCap = () => {
    const resSelect = document.getElementById('img-setting-resolution') as HTMLSelectElement | null;
    if (!resSelect) return;

    let srcW = 0;
    let srcH = 0;
    if (state.selectedFiles.length > 0 && state.selectedFiles[0].dimensions) {
      srcW = state.selectedFiles[0].dimensions.width;
      srcH = state.selectedFiles[0].dimensions.height;
    }

    const disabledResolutions = getDisabledResolutions(srcW, srcH);
    Array.from(resSelect.options).forEach((opt) => {
      if (opt.value === 'KEEP_ORIGINAL') {
        opt.disabled = false;
        opt.title = '';
      } else {
        const isDisabled = disabledResolutions.has(opt.value as ImageResolution);
        opt.disabled = isDisabled;
        opt.title = isDisabled ? `Preset dimensions exceed source image (${srcW} × ${srcH} px).` : '';
      }
    });
  };

  const updateDocumentLayoutVisibility = () => {
    const imgCard = document.getElementById('image-settings-card');
    const docCard = document.getElementById('document-layout-card');

    const format = state.outputFormat || '';
    const isImg = isImageFormat(format);
    const isDoc = isDocumentFormat(format);

    if (isImg) {
      imgCard?.classList.remove('hidden');
      docCard?.classList.add('hidden');
    } else if (isDoc) {
      docCard?.classList.remove('hidden');
      imgCard?.classList.add('hidden');
    } else {
      imgCard?.classList.add('hidden');
      docCard?.classList.add('hidden');
    }

    // Per-format option restrictions
    const dpiSelect = document.getElementById('img-setting-dpi') as HTMLSelectElement | null;
    const metadataSelect = document.getElementById('img-setting-metadata') as HTMLSelectElement | null;
    const backgroundSelect = document.getElementById('img-setting-background') as HTMLSelectElement | null;
    const transparentOption = backgroundSelect?.querySelector('option[value="TRANSPARENT"]') as HTMLOptionElement | null;

    if (dpiSelect) {
      const canDpi = supportsDPI(format);
      dpiSelect.disabled = !canDpi;
      dpiSelect.title = canDpi ? '' : `${format.toUpperCase()} does not support DPI metadata.`;
    }

    if (metadataSelect) {
      const canMeta = supportsMetadata(format);
      metadataSelect.disabled = !canMeta;
      metadataSelect.title = canMeta ? '' : `Metadata removal is not applicable for ${format.toUpperCase()}.`;
    }

    if (transparentOption && backgroundSelect) {
      const alphaSupport = getAlphaSupport(format);
      const canTransparent = alphaSupport !== 'none';
      transparentOption.disabled = !canTransparent;
      transparentOption.title = canTransparent ? '' : `Transparent background is not supported by ${format.toUpperCase()}.`;

      if (!canTransparent && state.imageSettings.background === 'TRANSPARENT') {
        state.imageSettings.background = 'AUTO';
        backgroundSelect.value = 'AUTO';
      }
    }

    updateResolutionCap();
    updateDocRenameVisibility();
  };

  const syncImageSettingsUI = () => {
    const s = state.imageSettings;
    const ui = state.imageSettingsUI;

    const card = document.getElementById('image-settings-card');
    const toggle = document.getElementById('image-settings-toggle');
    if (card) {
      card.classList.toggle('open', ui.panelExpanded);
      toggle?.setAttribute('aria-expanded', ui.panelExpanded ? 'true' : 'false');
    }

    const resSelect = document.getElementById('img-setting-resolution') as HTMLSelectElement | null;
    const resizeSelect = document.getElementById('img-setting-resize-mode') as HTMLSelectElement | null;
    const aspectSelect = document.getElementById('img-setting-aspect-ratio') as HTMLSelectElement | null;
    const profileSelect = document.getElementById('img-setting-color-profile') as HTMLSelectElement | null;
    const dpiSelect = document.getElementById('img-setting-dpi') as HTMLSelectElement | null;
    const bgSelect = document.getElementById('img-setting-background') as HTMLSelectElement | null;
    const metaSelect = document.getElementById('img-setting-metadata') as HTMLSelectElement | null;
    const rotSelect = document.getElementById('img-setting-auto-rotation') as HTMLSelectElement | null;

    const customW = document.getElementById('img-custom-w') as HTMLInputElement | null;
    const customH = document.getElementById('img-custom-h') as HTMLInputElement | null;
    const customAspectToggle = document.getElementById('img-custom-aspect-toggle');
    const customContainer = document.getElementById('img-custom-dimensions-container');
    const customNote = document.getElementById('img-custom-override-note');

    if (resSelect) resSelect.value = s.resolution;
    if (resizeSelect) resizeSelect.value = s.resizeMode;
    if (aspectSelect) aspectSelect.value = s.aspectRatio;
    if (profileSelect) profileSelect.value = s.colorProfile;
    if (dpiSelect) dpiSelect.value = s.dpi;
    if (bgSelect) bgSelect.value = s.background;
    if (metaSelect) metaSelect.value = s.metadata;
    if (rotSelect) rotSelect.value = s.autoRotation;

    if (customW && s.customWidth > 0) customW.value = s.customWidth.toString();
    if (customH && s.customHeight > 0) customH.value = s.customHeight.toString();
    if (customAspectToggle) customAspectToggle.classList.toggle('on', s.maintainAspectRatio);

    const isCustom = s.resizeMode === 'CUSTOM';
    if (customContainer) {
      customContainer.classList.toggle('hidden', !isCustom);
    }
    const hasPresetRes = s.resolution !== 'KEEP_ORIGINAL';
    if (customNote) {
      customNote.classList.toggle('hidden', !(isCustom && hasPresetRes));
    }

    if (aspectSelect) {
      if (s.resizeMode === 'KEEP_ORIGINAL') {
        aspectSelect.disabled = true;
        aspectSelect.title = 'Not applicable when Resize Mode is Keep Original.';
      } else if (isCustom && s.maintainAspectRatio) {
        s.aspectRatio = 'PRESERVE';
        aspectSelect.value = 'PRESERVE';
        aspectSelect.disabled = true;
        aspectSelect.title = 'Forced to Preserve when Maintain Aspect Ratio is On.';
      } else {
        aspectSelect.disabled = false;
        aspectSelect.title = '';
      }
    }
  };

  const initImageSettingsListeners = () => {
    const toggle = document.getElementById('image-settings-toggle');
    toggle?.addEventListener('click', () => {
      state.imageSettingsUI.panelExpanded = !state.imageSettingsUI.panelExpanded;
      savePersistedImageSettingsUI(state.imageSettingsUI);
      syncImageSettingsUI();
    });

    const bindSelect = (id: string, prop: keyof ImageSettingsConfig) => {
      const el = document.getElementById(id) as HTMLSelectElement | null;
      el?.addEventListener('change', () => {
        (state.imageSettings[prop] as any) = el.value;
        savePersistedImageSettings(state.imageSettings);
        syncImageSettingsUI();
      });
    };

    bindSelect('img-setting-resolution', 'resolution');
    bindSelect('img-setting-resize-mode', 'resizeMode');
    bindSelect('img-setting-aspect-ratio', 'aspectRatio');
    bindSelect('img-setting-color-profile', 'colorProfile');
    bindSelect('img-setting-dpi', 'dpi');
    bindSelect('img-setting-background', 'background');
    bindSelect('img-setting-metadata', 'metadata');
    bindSelect('img-setting-auto-rotation', 'autoRotation');

    const customW = document.getElementById('img-custom-w') as HTMLInputElement | null;
    const customH = document.getElementById('img-custom-h') as HTMLInputElement | null;
    const aspectToggle = document.getElementById('img-custom-aspect-toggle');

    const updateCustomDimensions = (changed: 'w' | 'h') => {
      let w = parseInt(customW?.value || '0', 10);
      let h = parseInt(customH?.value || '0', 10);

      if (isNaN(w) || w < 1) w = 0;
      if (isNaN(h) || h < 1) h = 0;

      let srcW = 0;
      let srcH = 0;
      if (state.selectedFiles.length > 0 && state.selectedFiles[0].dimensions) {
        srcW = state.selectedFiles[0].dimensions.width;
        srcH = state.selectedFiles[0].dimensions.height;
      }

      if (state.imageSettings.maintainAspectRatio && srcW > 0 && srcH > 0) {
        const ratio = srcW / srcH;
        if (changed === 'w' && w > 0) {
          h = Math.round(w / ratio);
          if (customH) customH.value = h.toString();
        } else if (changed === 'h' && h > 0) {
          w = Math.round(h * ratio);
          if (customW) customW.value = w.toString();
        }
      }

      state.imageSettings.customWidth = w;
      state.imageSettings.customHeight = h;
      savePersistedImageSettings(state.imageSettings);
    };

    customW?.addEventListener('input', () => updateCustomDimensions('w'));
    customH?.addEventListener('input', () => updateCustomDimensions('h'));

    aspectToggle?.addEventListener('click', () => {
      state.imageSettings.maintainAspectRatio = !state.imageSettings.maintainAspectRatio;
      aspectToggle.classList.toggle('on', state.imageSettings.maintainAspectRatio);
      savePersistedImageSettings(state.imageSettings);
      syncImageSettingsUI();
    });
  };

  initImageSettingsListeners();
  syncImageSettingsUI();

  const docPageSize = document.getElementById('doc-page-size') as HTMLSelectElement | null;
  const docOrientation = document.getElementById('doc-orientation') as HTMLSelectElement | null;
  const docMargins = document.getElementById('doc-margins') as HTMLSelectElement | null;
  const docScaling = document.getElementById('doc-scaling') as HTMLSelectElement | null;
  const docAlignment = document.getElementById('doc-alignment') as HTMLSelectElement | null;
  const docAspectRatio = document.getElementById('doc-aspect-ratio') as HTMLSelectElement | null;
  const docPageLayout = document.getElementById('doc-page-layout') as HTMLSelectElement | null;

  docPageSize?.addEventListener('change', () => { if (state.documentLayout) state.documentLayout.pageSize = docPageSize.value; });
  docOrientation?.addEventListener('change', () => { if (state.documentLayout) state.documentLayout.orientation = docOrientation.value; });
  docMargins?.addEventListener('change', () => { if (state.documentLayout) state.documentLayout.margin = docMargins.value; });
  docScaling?.addEventListener('change', () => { if (state.documentLayout) state.documentLayout.scaling = docScaling.value; });
  docAlignment?.addEventListener('change', () => { if (state.documentLayout) state.documentLayout.alignment = docAlignment.value; });
  docAspectRatio?.addEventListener('change', () => { if (state.documentLayout) state.documentLayout.aspectRatio = docAspectRatio.value; });
  docPageLayout?.addEventListener('change', () => { if (state.documentLayout) state.documentLayout.pageLayout = docPageLayout.value; });

  const switchDocAutoOrient = document.getElementById('switch-doc-auto-orientation');
  switchDocAutoOrient?.addEventListener('click', () => {
    const isCurrentlyOn = switchDocAutoOrient.classList.contains('on');
    const newState = !isCurrentlyOn;
    if (newState) switchDocAutoOrient.classList.add('on');
    else switchDocAutoOrient.classList.remove('on');
    if (state.documentLayout) state.documentLayout.autoOrientation = newState;
  });

  const setMergeState = (enabled: boolean) => {
    state.mergeToSingleDocument = enabled;

    const docMergeSwitch = document.getElementById('switch-doc-merge');
    const batchDocMergeSwitch = document.getElementById('switch-batch-doc-merge');
    const mergeCheckbox = document.getElementById('merge-files-checkbox') as HTMLInputElement | null;

    if (enabled) {
      docMergeSwitch?.classList.add('on');
      batchDocMergeSwitch?.classList.add('on');
      if (mergeCheckbox) mergeCheckbox.checked = true;
    } else {
      docMergeSwitch?.classList.remove('on');
      batchDocMergeSwitch?.classList.remove('on');
      if (mergeCheckbox) mergeCheckbox.checked = false;
    }

    updateDocRenameVisibility();
  };

  const docMergeSwitch = document.getElementById('switch-doc-merge');
  docMergeSwitch?.addEventListener('click', () => {
    setMergeState(!docMergeSwitch.classList.contains('on'));
  });

  const docNameInput = document.getElementById('document-name-input') as HTMLInputElement | null;
  const batchDocNameInput = document.getElementById('batch-document-name-input') as HTMLInputElement | null;

  const onDocNameChange = (val: string) => {
    state.mergedFileName = val.trim() || 'Merged_Document';
    if (docNameInput && docNameInput.value !== val) docNameInput.value = val;
    if (batchDocNameInput && batchDocNameInput.value !== val) batchDocNameInput.value = val;
  };

  docNameInput?.addEventListener('input', () => onDocNameChange(docNameInput.value));
  batchDocNameInput?.addEventListener('input', () => onDocNameChange(batchDocNameInput.value));

  const mergeCheckbox = document.getElementById('merge-files-checkbox') as HTMLInputElement;
  mergeCheckbox?.addEventListener('change', (e) => {
    setMergeState((e.target as HTMLInputElement).checked);
  });

  const splitCheckbox = document.getElementById('split-files-checkbox') as HTMLInputElement;
  splitCheckbox?.addEventListener('change', (e) => {
    state.splitToMultipleImages = (e.target as HTMLInputElement).checked;
  });

  const mergeContainer = document.getElementById('merge-option-container');
  if (mergeContainer) {
    mergeContainer.style.display = state.conversionType === 'img-doc' ? 'flex' : 'none';
  }

  const splitContainer = document.getElementById('split-option-container');
  if (splitContainer) {
    splitContainer.style.display = state.conversionType === 'doc-img' ? 'flex' : 'none';
  }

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

        if (type !== 'img-doc') {
          setMergeState(false);
        } else {
          updateDocRenameVisibility();
        }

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
        state.selectedFiles = [...validatedFiles, ...state.selectedFiles];
      } else {
        const newFiles = paths.map(name => ({
          path: name,
          name: name,
          size_bytes: 0,
          detected_format: name.split('.').pop()?.toUpperCase() || '',
          detected_mime: 'application/octet-stream',
          valid: true
        }));
        state.selectedFiles = [...newFiles, ...state.selectedFiles];
      }
      renderSelectedFiles();
      updateConvertBtnState();
    } catch (e) {
      console.error(e);
    }
  };

  const renderSelectedFiles = () => {
    updateEstimatedCompressedSize(state.selectedFiles, state.compression, 'converter-est-val');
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
        const isFailed = file.status === 'failed';

        let progressFillStyle = 'width: 0%; opacity: 0;';
        let progressFillColor = 'rgba(0, 217, 255, 0.15)';
        if (isProcessing) {
          progressFillStyle = `width: ${progressPct}%; opacity: 1;`;
        } else if (isCompleted) {
          progressFillStyle = 'width: 100%; opacity: 1;';
          progressFillColor = 'rgba(34, 197, 94, 0.1)';
        } else if (isFailed) {
          progressFillStyle = 'width: 100%; opacity: 1;';
          progressFillColor = 'rgba(239, 68, 68, 0.08)';
        }

        const fileItemClasses = [
          'file-item',
          hasError ? 'invalid' : '',
          isProcessing ? 'converting' : '',
          isCompleted ? 'file-success' : '',
          isFailed ? 'file-failed' : ''
        ].filter(Boolean).join(' ');

        let rightIndicator = '';
        if (isProcessing) {
          rightIndicator = `
            <div style="display: flex; align-items: center; gap: 6px; position: relative; z-index: 1;">
              <span class="file-progress-text" id="file-pct-${index}">${Math.floor(progressPct)}%</span>
              <svg class="file-spinner" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"></circle></svg>
            </div>`;
        } else if (isCompleted) {
          rightIndicator = `
            <div class="file-status-badge visible" id="file-badge-${index}">
              <div class="badge-success">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
              </div>
            </div>`;
        } else if (isFailed) {
          rightIndicator = `
            <div class="file-status-badge visible" id="file-badge-${index}">
              <div class="badge-failed">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6L6 18M6 6l12 12"></path></svg>
              </div>
            </div>`;
        }

        html += `
          <div class="file-item-wrapper" id="file-wrapper-${index}" style="display: flex; align-items: center; gap: 6px; width: 100%;">
            <div class="${fileItemClasses}" id="file-item-${index}" style="flex: 1; min-width: 0; ${hasError && !isFailed ? 'border-color: var(--error); background: rgba(232, 17, 35, 0.05);' : ''} position: relative; overflow: hidden;">
              <div class="file-progress-fill" id="file-fill-${index}" style="${progressFillStyle} background: ${progressFillColor};"></div>
              <div class="file-info" style="display: flex; flex-direction: column; gap: 4px; position: relative; z-index: 1;">
                <span class="file-name" style="${hasError && !isFailed ? 'color: var(--error); font-weight: 500;' : ''}">${file.name}</span>
                ${hasError && !isFailed ? `<span class="file-error" style="font-size: 11px; color: var(--error);">${errorMsg}</span>` : ''}
              </div>
              <div class="file-actions" style="display: flex; align-items: center; gap: 8px; position: relative; z-index: 1;">
                ${rightIndicator}
              </div>
            </div>
            <button class="remove-file-btn file-clear-outer" data-index="${index}" aria-label="Remove file">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                <path d="M18 6L6 18M6 6l12 12"></path>
              </svg>
            </button>
          </div>
        `;
      });
      html += `</div>`;

      const isConverting = state.selectedFiles.some(f => f.status === 'processing');
      if (!isConverting) {
        html += `<div style="margin-top: 16px; display: flex; gap: 12px; justify-content: center;">
                   <button id="add-more-btn" class="outline-pill">Add More</button>
                   <button id="clear-all-btn" class="outline-pill red" style="color: var(--error); border-color: var(--error);">Clear All</button>
                 </div>`;
      }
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

  const updateFileItemProgress = (index: number, progress: number, status: 'waiting' | 'processing' | 'completed' | 'failed') => {
    const item = document.getElementById(`file-item-${index}`);
    const fill = document.getElementById(`file-fill-${index}`) as HTMLElement | null;
    const pctEl = document.getElementById(`file-pct-${index}`);

    if (!item) return;

    if (status === 'processing') {
      item.classList.add('converting');
      item.classList.remove('file-success', 'file-failed');
      if (fill) {
        fill.style.width = `${progress}%`;
        fill.style.opacity = '1';
        fill.style.background = 'rgba(0, 217, 255, 0.15)';
      }
      if (pctEl) pctEl.textContent = `${Math.floor(progress)}%`;

      const actions = item.querySelector('.file-actions');
      if (actions && !actions.querySelector('.file-spinner')) {
        const removeBtn = actions.querySelector('.remove-file-btn');
        if (removeBtn) removeBtn.remove();
        actions.innerHTML = `
          <div style="display: flex; align-items: center; gap: 6px; position: relative; z-index: 1;">
            <span class="file-progress-text" id="file-pct-${index}">${Math.floor(progress)}%</span>
            <svg class="file-spinner" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"></circle></svg>
          </div>`;
      }
    } else if (status === 'completed') {
      item.classList.remove('converting');
      item.classList.add('file-success');
      if (fill) {
        fill.style.width = '100%';
        fill.style.opacity = '1';
        fill.style.background = 'rgba(34, 197, 94, 0.1)';
      }
      const actions = item.querySelector('.file-actions');
      if (actions) {
        actions.innerHTML = `
          <div class="file-status-badge" id="file-badge-${index}">
            <div class="badge-success">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
            </div>
          </div>`;
        requestAnimationFrame(() => {
          const badge = document.getElementById(`file-badge-${index}`);
          badge?.classList.add('visible');
        });
      }
    } else if (status === 'failed') {
      item.classList.remove('converting');
      item.classList.add('file-failed');
      if (fill) {
        fill.style.width = '100%';
        fill.style.opacity = '1';
        fill.style.background = 'rgba(239, 68, 68, 0.08)';
      }
      const actions = item.querySelector('.file-actions');
      if (actions) {
        actions.innerHTML = `
          <div class="file-status-badge" id="file-badge-${index}">
            <div class="badge-failed">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6L6 18M6 6l12 12"></path></svg>
            </div>
          </div>`;
        requestAnimationFrame(() => {
          const badge = document.getElementById(`file-badge-${index}`);
          badge?.classList.add('visible');
        });
      }
    }
  };

  const updateBatchFileItemProgress = (index: number, progress: number, status: 'waiting' | 'processing' | 'completed' | 'failed') => {
    const item = document.getElementById(`batch-file-item-${index}`);
    const fill = document.getElementById(`batch-file-fill-${index}`) as HTMLElement | null;
    const pctEl = document.getElementById(`batch-file-pct-${index}`);

    if (!item) return;

    if (status === 'processing') {
      item.classList.add('converting');
      item.classList.remove('file-success', 'file-failed');
      if (fill) {
        fill.style.width = `${progress}%`;
        fill.style.opacity = '1';
        fill.style.background = 'rgba(0, 217, 255, 0.15)';
      }
      if (pctEl) pctEl.textContent = `${Math.floor(progress)}%`;

      const actions = item.querySelector('.file-actions');
      if (actions && !actions.querySelector('.file-spinner')) {
        const removeBtn = actions.querySelector('.remove-batch-file-btn');
        if (removeBtn) removeBtn.remove();
        actions.innerHTML = `
          <div style="display: flex; align-items: center; gap: 6px; position: relative; z-index: 1;">
            <span class="file-progress-text" id="batch-file-pct-${index}">${Math.floor(progress)}%</span>
            <svg class="file-spinner" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"></circle></svg>
          </div>`;
      }
    } else if (status === 'completed') {
      item.classList.remove('converting');
      item.classList.add('file-success');
      if (fill) {
        fill.style.width = '100%';
        fill.style.opacity = '1';
        fill.style.background = 'rgba(34, 197, 94, 0.1)';
      }
      const actions = item.querySelector('.file-actions');
      if (actions) {
        actions.innerHTML = `
          <div class="file-status-badge" id="batch-file-badge-${index}">
            <div class="badge-success">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
            </div>
          </div>`;
        requestAnimationFrame(() => {
          const badge = document.getElementById(`batch-file-badge-${index}`);
          badge?.classList.add('visible');
        });
      }
    } else if (status === 'failed') {
      item.classList.remove('converting');
      item.classList.add('file-failed');
      if (fill) {
        fill.style.width = '100%';
        fill.style.opacity = '1';
        fill.style.background = 'rgba(239, 68, 68, 0.08)';
      }
      const actions = item.querySelector('.file-actions');
      if (actions) {
        actions.innerHTML = `
          <div class="file-status-badge" id="batch-file-badge-${index}">
            <div class="badge-failed">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6L6 18M6 6l12 12"></path></svg>
            </div>
          </div>`;
        requestAnimationFrame(() => {
          const badge = document.getElementById(`batch-file-badge-${index}`);
          badge?.classList.add('visible');
        });
      }
    }
  };

  const updateCompressFileItemProgress = (index: number, progress: number, status: 'waiting' | 'processing' | 'completed' | 'failed') => {
    const item = document.getElementById(`compress-file-item-${index}`);
    const fill = document.getElementById(`compress-file-fill-${index}`) as HTMLElement | null;
    const pctEl = document.getElementById(`compress-file-pct-${index}`);

    if (!item) return;

    if (status === 'processing') {
      item.classList.add('converting');
      item.classList.remove('file-success', 'file-failed');
      if (fill) {
        fill.style.width = `${progress}%`;
        fill.style.opacity = '1';
        fill.style.background = 'rgba(0, 217, 255, 0.15)';
      }
      if (pctEl) pctEl.textContent = `${Math.floor(progress)}%`;

      const actions = item.querySelector('.file-actions');
      if (actions && !actions.querySelector('.file-spinner')) {
        const removeBtn = actions.querySelector('.remove-compress-file-btn');
        if (removeBtn) removeBtn.remove();
        actions.innerHTML = `
          <div style="display: flex; align-items: center; gap: 6px; position: relative; z-index: 1;">
            <span class="file-progress-text" id="compress-file-pct-${index}">${Math.floor(progress)}%</span>
            <svg class="file-spinner" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"></circle></svg>
          </div>`;
      }
    } else if (status === 'completed') {
      item.classList.remove('converting');
      item.classList.add('file-success');
      if (fill) {
        fill.style.width = '100%';
        fill.style.opacity = '1';
        fill.style.background = 'rgba(34, 197, 94, 0.1)';
      }
      const actions = item.querySelector('.file-actions');
      if (actions) {
        actions.innerHTML = `
          <div class="file-status-badge" id="compress-file-badge-${index}">
            <div class="badge-success">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
            </div>
          </div>`;
        requestAnimationFrame(() => {
          const badge = document.getElementById(`compress-file-badge-${index}`);
          badge?.classList.add('visible');
        });
      }
    } else if (status === 'failed') {
      item.classList.remove('converting');
      item.classList.add('file-failed');
      if (fill) {
        fill.style.width = '100%';
        fill.style.opacity = '1';
        fill.style.background = 'rgba(239, 68, 68, 0.08)';
      }
      const actions = item.querySelector('.file-actions');
      if (actions) {
        actions.innerHTML = `
          <div class="file-status-badge" id="compress-file-badge-${index}">
            <div class="badge-failed">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6L6 18M6 6l12 12"></path></svg>
            </div>
          </div>`;
        requestAnimationFrame(() => {
          const badge = document.getElementById(`compress-file-badge-${index}`);
          badge?.classList.add('visible');
        });
      }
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

  // Document Layout Toggle
  const docLayoutToggle = document.getElementById('doc-layout-toggle');
  const docLayoutCard = document.getElementById('document-layout-card');
  docLayoutToggle?.addEventListener('click', () => {
    docLayoutCard?.classList.toggle('open');
  });

  // Switches
  const switchSmartConversion = document.getElementById('switch-smart-conversion');
  const smartSettingsContainer = document.getElementById('smart-settings-container');
  const manualCompressionContainer = document.getElementById('manual-compression-container');
  const switchCompressionEnable = document.getElementById('switch-compression-enable');

  const syncCompressionUI = () => {
    // Sync switch states
    switchCompressionEnable?.classList.toggle('on', state.compressionEnabled);
    switchSmartConversion?.classList.toggle('on', state.smartConversion.enabled);

    // Sync container expanded/collapsed/hidden states
    if (state.smartConversion.enabled) {
      smartSettingsContainer?.classList.add('open');
      manualCompressionContainer?.classList.add('hidden');
    } else {
      smartSettingsContainer?.classList.remove('open');
      if (state.compressionEnabled) {
        manualCompressionContainer?.classList.remove('hidden');
        manualCompressionContainer?.classList.remove('dimmed');
      } else {
        manualCompressionContainer?.classList.add('hidden');
      }
    }
  };

  switchSmartConversion?.addEventListener('click', () => {
    state.smartConversion.enabled = !state.smartConversion.enabled;
    if (state.smartConversion.enabled) {
      state.compressionEnabled = false;
    }
    syncCompressionUI();
  });

  switchCompressionEnable?.addEventListener('click', (e) => {
    e.stopPropagation(); // Prevent toggling if inside a collapsible header
    state.compressionEnabled = !state.compressionEnabled;
    if (state.compressionEnabled) {
      state.smartConversion.enabled = false;
    }
    syncCompressionUI();
  });

  // Call sync initially to align with state
  syncCompressionUI();

  const smartTargetSize = document.getElementById('smart-target-size') as HTMLInputElement;
  smartTargetSize?.addEventListener('change', (e) => {
    const val = parseFloat((e.target as HTMLInputElement).value);
    if (!isNaN(val)) state.smartConversion.targetSize = val;
  });

  const smartTargetUnit = document.getElementById('smart-target-unit') as HTMLSelectElement;
  smartTargetUnit?.addEventListener('change', (e) => {
    state.smartConversion.unit = (e.target as HTMLSelectElement).value as 'MB' | 'KB';
  });

  const switchAspect = document.getElementById('switch-aspect');
  switchAspect?.addEventListener('click', () => {
    state.resize.maintainAspect = !state.resize.maintainAspect;
    switchAspect.classList.toggle('on');
    document.getElementById('lock-aspect')?.classList.toggle('locked');
  });

  // Watermark Settings Binding
  const switchWatermark = document.getElementById('switch-watermark');
  switchWatermark?.addEventListener('click', () => {
    state.watermark.enabled = !state.watermark.enabled;
    switchWatermark.classList.toggle('on', state.watermark.enabled);
  });

  const wmText = document.getElementById('watermark-text') as HTMLInputElement;
  wmText?.addEventListener('input', (e) => {
    state.watermark.text = (e.target as HTMLInputElement).value;
  });

  const wmPosition = document.getElementById('watermark-position') as HTMLSelectElement;
  wmPosition?.addEventListener('change', (e) => {
    state.watermark.position = (e.target as HTMLSelectElement).value as any;
  });

  const wmOpacity = document.getElementById('watermark-opacity') as HTMLInputElement;
  wmOpacity?.addEventListener('change', (e) => {
    const val = parseInt((e.target as HTMLInputElement).value);
    if (!isNaN(val)) state.watermark.opacity = val;
  });

  const wmFontSize = document.getElementById('watermark-fontsize') as HTMLInputElement;
  wmFontSize?.addEventListener('change', (e) => {
    const val = parseInt((e.target as HTMLInputElement).value);
    if (!isNaN(val)) state.watermark.fontSize = val;
  });

  const initWatermarkUI = () => {
    if (switchWatermark) {
      switchWatermark.classList.toggle('on', state.watermark.enabled);
    }
    if (wmText) {
      wmText.value = state.watermark.text;
    }
    if (wmPosition) {
      wmPosition.value = state.watermark.position;
    }
    if (wmOpacity) {
      wmOpacity.value = state.watermark.opacity.toString();
    }
    if (wmFontSize) {
      wmFontSize.value = state.watermark.fontSize.toString();
    }
  };

  // Initialize values
  initWatermarkUI();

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
    updateEstimatedCompressedSize(state.selectedFiles, state.compression, 'converter-est-val');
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
  let jobMaxProgress = 0;
  let fileMaxProgresses: number[] = [];

  const formatBytes = (bytes: number): string => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  const updateEstimatedCompressedSize = (
    filesList: any[],
    compressionPct: number,
    elementId: string
  ) => {
    const estEl = document.getElementById(elementId);
    if (!estEl) return;

    const totalBytes = filesList.reduce((acc, f) => acc + (f.size || f.size_bytes || 0), 0);
    if (totalBytes <= 0 || filesList.length === 0) {
      estEl.textContent = '--';
      return;
    }

    const ratio = Math.max(0.10, 0.90 - (compressionPct / 100.0) * 0.76);
    const estBytes = Math.max(1024, totalBytes * ratio);
    const savedPct = Math.round((1 - ratio) * 100);

    estEl.innerHTML = `~${formatBytes(estBytes)} <span style="font-weight: 400; opacity: 0.85; margin-left: 2px;">(Saved ${savedPct}%)</span>`;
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

      const fileProgressVal = fileMaxProgresses[index] || 0;
      if (progress >= 100 || fileProgressVal >= 100) {
        status = 'completed';
      } else if (currentIdx !== -1) {
        if (index < currentIdx) {
          status = 'completed';
        } else if (index === currentIdx) {
          status = 'processing';
        } else if (fileProgressVal > 0) {
          status = 'processing';
        } else {
          status = 'waiting';
        }
      } else {
        const estimatedCompletedCount = Math.floor((progress / 100) * totalCount);
        if (index < estimatedCompletedCount) {
          status = 'completed';
        } else if (index === estimatedCompletedCount || fileProgressVal > 0) {
          status = 'processing';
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
    progressOverlay?.classList.remove('hidden');
    isPaused = false;
    pausedProgressValue = 0;
    jobMaxProgress = 0;
    fileMaxProgresses = filesList.map(() => 0);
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

    const isBatch = filesList.length > 1 || jobType === 'batch' || jobType === 'compression';
    if (isBatch) {
      batchFileProgressContainer?.classList.remove('hidden');
      progressQueuePanel?.classList.remove('hidden');
      if (batchFileProgressBarFill) batchFileProgressBarFill.style.width = '0%';
      if (batchFileProgressPercent) batchFileProgressPercent.textContent = '0%';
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

    jobMaxProgress = 100;
    if (progressBarFill) progressBarFill.style.width = '100%';
    if (progressPercent) progressPercent.textContent = '100%';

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
      // Determine per-file success/failure based on output files
      const successfulOutputs = outputFiles || [];
      state.selectedFiles.forEach((f, idx) => {
        if (status === 'failed' && successfulOutputs.length === 0) {
          // All files failed
          f.status = 'failed';
          f.progress = 100;
        } else if (status === 'partial') {
          // Some succeeded, some failed - match by index
          if (idx < successfulOutputs.length && successfulOutputs[idx]) {
            f.status = 'completed';
            f.progress = 100;
            f.output_path = successfulOutputs[idx].path || finalOutDir;
          } else {
            f.status = 'failed';
            f.progress = 100;
          }
        } else {
          // All succeeded
          f.status = 'completed';
          f.progress = 100;
          f.output_path = successfulOutputs.length === 1 && state.mergeToSingleDocument ? successfulOutputs[0].path : (successfulOutputs[idx] ? successfulOutputs[idx].path : finalOutDir);
        }
        updateFileItemProgress(idx, 100, f.status as 'completed' | 'failed');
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
      } catch (e) { }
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
    } catch (e) { }

    const jobId = 'job_' + Date.now();
    currentJobId = jobId;

    const filesToConvert = state.selectedFiles
      .map((f, index) => ({ ...f, originalIndex: index }))
      .filter(f => f.status !== 'completed');

    if (filesToConvert.length === 0) {
      convertBtn.classList.remove('converting', 'disabled');
      if (ctaText) ctaText.textContent = "Convert Now";
      return;
    }

    const job = {
      id: jobId,
      type: state.conversionType,
      files: filesToConvert,
      outputFormat: state.outputFormat,
      outputDir: outputDir,
      compression: (state.showCompression && state.compressionEnabled) ? state.compression : 0,
      smartConversion: (state.showCompression && state.smartConversion.enabled) ? state.smartConversion : { enabled: false, targetSize: 3, unit: 'MB', priority: 'balanced' },
      resize: state.showAdvanced ? state.resize : { width: null, height: null, maintainAspect: true },
      watermark: state.watermark,
      preserveMetadata: state.showAdvanced ? state.preserveMetadata : false,
      naming: state.showAdvanced ? state.naming : 'suffix',
      namingPattern: state.showAdvanced ? state.namingPattern : '{name}_converted.{ext}',
      mergeToSingleDocument: state.mergeToSingleDocument,
      mergedFileName: state.mergedFileName || 'Merged_Document',
      splitToMultipleImages: state.splitToMultipleImages,
      documentLayout: state.documentLayout,
      imageSettings: state.imageSettings
    };

    const originalFiles = state.selectedFiles;
    initProgressUI(state.conversionType, filesToConvert, state.outputFormat, (state.showCompression && state.compressionEnabled) ? state.compression : 0);

    // Mark only files to convert as waiting at the start
    filesToConvert.forEach(f => {
      const orig = originalFiles[f.originalIndex];
      orig.status = 'waiting';
      orig.progress = 0;
    });
    renderSelectedFiles();

    if (isTauri) {
      currentUnlisten = await listen(`progress_${jobId}`, (event: any) => {
        const p = event.payload;
        let rawPct = typeof p.progress === 'number' ? p.progress : 0;
        if (p.status === 'completed' || p.status === 'failed' || p.status === 'partial' || rawPct >= 100) {
          rawPct = 100;
        }

        let displayProgress = 0;
        if (isPaused) {
          displayProgress = pausedProgressValue;
        } else {
          jobMaxProgress = Math.max(jobMaxProgress, rawPct);
          displayProgress = jobMaxProgress;
          pausedProgressValue = displayProgress;
        }

        if (progressBarFill) progressBarFill.style.width = `${displayProgress}%`;
        if (progressPercent) progressPercent.textContent = `${Math.floor(displayProgress)}%`;

        if (p.current_file) {
          const name = p.current_file.split(/[/\\]/).pop();
          if (progressFilename) progressFilename.textContent = name;
        }

        // --- Per-file progress tracking in the select files area ---
        if (p.status === 'converting' && p.file_progresses && Array.isArray(p.file_progresses)) {
          filesToConvert.forEach((f, mappedIdx) => {
            const originalIdx = f.originalIndex;
            const originalFile = originalFiles[originalIdx];
            const rawFP = p.file_progresses[mappedIdx] || 0;
            const currentMaxFP = Math.max(fileMaxProgresses[mappedIdx] || 0, rawFP);
            fileMaxProgresses[mappedIdx] = currentMaxFP;

            if (currentMaxFP >= 100) {
              if (originalFile.status !== 'completed') {
                originalFile.status = 'completed';
                originalFile.progress = 100;
                updateFileItemProgress(originalIdx, 100, 'completed');
              }
            } else if (currentMaxFP > 0) {
              if (originalFile.status !== 'processing' || (originalFile.progress || 0) < currentMaxFP) {
                originalFile.status = 'processing';
                originalFile.progress = currentMaxFP;
                updateFileItemProgress(originalIdx, currentMaxFP, 'processing');
              }
            }
          });
        } else if (p.status === 'converting' && p.current_file && !p.file_progresses) {
          // Fallback for smart conversion or older versions
          const currentIdx = filesToConvert.findIndex(f => f.path === p.current_file);
          if (currentIdx !== -1) {
            filesToConvert.forEach((f, idx) => {
              const originalIdx = f.originalIndex;
              const originalFile = originalFiles[originalIdx];
              if (idx < currentIdx) {
                fileMaxProgresses[idx] = 100;
                if (originalFile.status !== 'completed') {
                  originalFile.status = 'completed';
                  originalFile.progress = 100;
                  updateFileItemProgress(originalIdx, 100, 'completed');
                }
              } else if (idx === currentIdx) {
                fileMaxProgresses[idx] = Math.max(fileMaxProgresses[idx] || 0, displayProgress);
                originalFile.status = 'processing';
                originalFile.progress = fileMaxProgresses[idx];
                updateFileItemProgress(originalIdx, fileMaxProgresses[idx], 'processing');
              }
            });
          }
        }

        updateSpeedAndEta(displayProgress, totalBytesToProcess);
        updateProgressStages(displayProgress, state.compression > 0, 'converting');

        if (p.status === 'completed' || p.status === 'failed' || p.status === 'partial') {
          if (currentUnlisten) { currentUnlisten(); currentUnlisten = null; }
          const elapsedMs = Date.now() - startTimestamp;
          const outFiles = p.output_files || [];

          if (p.target_met === false && p.closest_size_bytes) {
            const mb = (p.closest_size_bytes / (1024 * 1024)).toFixed(2);
            const warnEl = document.getElementById('smart-warning');
            const warnText = document.getElementById('smart-warning-text');
            if (warnEl && warnText) {
              warnText.textContent = `Closest achievable: ~${mb}MB`;
              warnEl.style.display = 'flex';
              document.getElementById('smart-warning-accept')?.addEventListener('click', () => {
                warnEl.style.display = 'none';
              }, { once: true });
            }
          }

          setTimeout(() => {
            handleConversionComplete(p.status, originalFiles, outputDir, elapsedMs, outFiles);
          }, 300);
        }
      });

      try {
        if (job.smartConversion && job.smartConversion.enabled) {
          await invoke('start_smart_conversion', { job });
        } else {
          await invoke('start_conversion', { job });
        }
      } catch (e) {
        console.error(e);
        alert("Failed to start conversion: " + e);
        if (progressOverlay) progressOverlay.classList.add('hidden');
        convertBtn.classList.remove('converting');
        updateConvertBtnState();
        if (ctaText) ctaText.textContent = "Convert Now";
      }
    } else {
      let progressVal = 0;
      let currentFileIdx = 0;
      const totalFiles = originalFiles.length;
      const eachShare = 100 / totalFiles;

      const interval = setInterval(() => {
        if (isPaused) return;
        progressVal += 25;
        const currentFile = originalFiles[currentFileIdx]?.name || "file";
        const isDone = progressVal >= 100;

        if (progressBarFill) progressBarFill.style.width = `${Math.min(100, progressVal)}%`;
        if (progressPercent) progressPercent.textContent = `${Math.min(100, progressVal)}%`;
        if (progressFilename) progressFilename.textContent = currentFile;

        // Update per-file progress in the file list
        const newFileIdx = Math.min(totalFiles - 1, Math.floor(progressVal / eachShare));
        // Mark completed files
        for (let i = currentFileIdx; i < newFileIdx; i++) {
          originalFiles[i].status = 'completed';
          originalFiles[i].progress = 100;
          updateFileItemProgress(i, 100, 'completed');
        }
        currentFileIdx = newFileIdx;
        if (!isDone) {
          const completedBefore = currentFileIdx * eachShare;
          const filePct = Math.min(100, ((progressVal - completedBefore) / eachShare) * 100);
          originalFiles[currentFileIdx].status = 'processing';
          originalFiles[currentFileIdx].progress = filePct;
          updateFileItemProgress(currentFileIdx, filePct, 'processing');
        }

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

      // Dynamically fetch and display current application version
      try {
        const appVer: string = await invoke('get_app_version');
        const verEl = document.querySelector('.app-version');
        if (verEl) verEl.textContent = `Version ${appVer}`;
      } catch (verErr) {
        console.error("Failed to load app version", verErr);
      }

    } catch (e) {
      console.error("Failed to load about data", e);
    }
  };

  function formatUpdaterBytes(bytes: number): string {
    if (!bytes || bytes <= 0) return '0 MB';
    const mb = bytes / (1024 * 1024);
    return `${mb.toFixed(1)} MB`;
  }

  function formatSpeed(bytesPerSec: number): string {
    if (!bytesPerSec || bytesPerSec <= 0) return '0 MB/s';
    const mbPerSec = bytesPerSec / (1024 * 1024);
    if (mbPerSec < 0.1) {
      const kbPerSec = bytesPerSec / 1024;
      return `${kbPerSec.toFixed(0)} KB/s`;
    }
    return `${mbPerSec.toFixed(1)} MB/s`;
  }

  function initUpdaterUI() {
    const checkBtn = document.getElementById('btn-check-updates') as HTMLButtonElement | null;
    const btnSpinner = checkBtn?.querySelector('.update-btn-spinner') as HTMLElement | null;
    const btnIcon = checkBtn?.querySelector('.update-btn-icon') as HTMLElement | null;
    const btnText = checkBtn?.querySelector('.update-btn-text') as HTMLElement | null;

    const modalUpToDate = document.getElementById('updater-modal-uptodate');
    const modalAvailable = document.getElementById('updater-modal-available');
    const modalProgress = document.getElementById('updater-modal-progress');
    const modalCompleted = document.getElementById('updater-modal-completed');
    const modalError = document.getElementById('updater-modal-error');

    const inlineUpToDate = document.getElementById('inline-update-uptodate');
    const inlineAvailable = document.getElementById('inline-update-available');
    const inlineNewVerTag = document.getElementById('inline-new-ver-tag');
    const btnInlineUpdateNow = document.getElementById('btn-inline-update-now');

    const allModals = [modalUpToDate, modalAvailable, modalProgress, modalCompleted, modalError];

    function hideAllModals() {
      allModals.forEach((m) => m?.classList.remove('active'));
    }

    function hideInlineStatus() {
      if (inlineUpToDate) inlineUpToDate.style.display = 'none';
      if (inlineAvailable) inlineAvailable.style.display = 'none';
    }

    updateManager.subscribe((state: UpdateState) => {
      if (state === 'checking') {
        if (checkBtn) checkBtn.disabled = true;
        if (btnSpinner) btnSpinner.style.display = 'inline-block';
        if (btnIcon) btnIcon.style.display = 'none';
        if (btnText) btnText.textContent = 'Checking...';
        hideInlineStatus();
      } else {
        if (checkBtn) checkBtn.disabled = false;
        if (btnSpinner) btnSpinner.style.display = 'none';
        if (btnIcon) btnIcon.style.display = 'inline-block';
        if (btnText) btnText.textContent = 'Check for Updates';
      }

      hideAllModals();

      switch (state) {
        case 'no_update': {
          const info = updateManager.getUpdateInfo();
          const currentVerEls = document.querySelectorAll('.id-current-ver');
          const latestVerEls = document.querySelectorAll('.id-latest-ver');
          currentVerEls.forEach((el) => (el.textContent = info?.currentVersion || '2.0.0'));
          latestVerEls.forEach((el) => (el.textContent = info?.version || '2.0.0'));
          
          if (inlineUpToDate) inlineUpToDate.style.display = 'inline-flex';
          if (inlineAvailable) inlineAvailable.style.display = 'none';
          modalUpToDate?.classList.add('active');
          break;
        }

        case 'update_available': {
          const info = updateManager.getUpdateInfo();
          if (info) {
            const availTitle = document.getElementById('updater-avail-title');
            const availCurrent = document.getElementById('updater-avail-current');
            const availNew = document.getElementById('updater-avail-new');
            const notesList = document.getElementById('updater-notes-list');
            const sizeTag = document.getElementById('updater-size-tag');

            if (availTitle) availTitle.textContent = `Filenova ${info.version}`;
            if (availCurrent) availCurrent.textContent = info.currentVersion;
            if (availNew) availNew.textContent = info.version;

            if (sizeTag) {
              if (info.downloadSize) {
                sizeTag.textContent = formatUpdaterBytes(info.downloadSize);
                sizeTag.style.display = 'inline-block';
              } else {
                sizeTag.style.display = 'none';
              }
            }

            if (notesList) {
              notesList.innerHTML = '';
              info.releaseNotes.forEach((note) => {
                const li = document.createElement('li');
                li.textContent = note;
                notesList.appendChild(li);
              });
            }

            if (inlineUpToDate) inlineUpToDate.style.display = 'none';
            if (inlineAvailable) inlineAvailable.style.display = 'flex';
            if (inlineNewVerTag) inlineNewVerTag.textContent = `v${info.version}`;

            modalAvailable?.classList.add('active');
          }
          break;
        }

        case 'downloading': {
          const progress = updateManager.getProgressInfo();
          const progressTitle = document.getElementById('updater-progress-title');
          const progressSub = document.getElementById('updater-progress-subtitle');
          const progressBar = document.getElementById('updater-progress-bar');
          const progressBytes = document.getElementById('updater-progress-bytes');
          const progressSpeed = document.getElementById('updater-progress-speed');
          const progressPercent = document.getElementById('updater-progress-percent');

          if (progressTitle) progressTitle.textContent = 'Downloading Update';
          if (progressSub) progressSub.textContent = 'Please wait while the update files are downloaded.';

          if (progressBar) progressBar.style.width = `${progress.percentage}%`;
          if (progressPercent) progressPercent.textContent = `${progress.percentage}%`;
          if (progressBytes) {
            if (progress.totalBytes > 0) {
              progressBytes.textContent = `${formatUpdaterBytes(progress.downloadedBytes)} / ${formatUpdaterBytes(progress.totalBytes)}`;
            } else {
              progressBytes.textContent = formatUpdaterBytes(progress.downloadedBytes);
            }
          }
          if (progressSpeed) progressSpeed.textContent = formatSpeed(progress.speedBytesPerSec);

          modalProgress?.classList.add('active');
          break;
        }

        case 'verifying': {
          const progressTitle = document.getElementById('updater-progress-title');
          const progressSub = document.getElementById('updater-progress-subtitle');
          const progressBar = document.getElementById('updater-progress-bar');

          if (progressTitle) progressTitle.textContent = 'Verifying Update...';
          if (progressSub) progressSub.textContent = 'Verifying package signature and security integrity.';
          if (progressBar) progressBar.style.width = '100%';

          modalProgress?.classList.add('active');
          break;
        }

        case 'installing': {
          const progressTitle = document.getElementById('updater-progress-title');
          const progressSub = document.getElementById('updater-progress-subtitle');

          if (progressTitle) progressTitle.textContent = 'Installing Update...';
          if (progressSub) progressSub.textContent = "Please don't close Filenova.";

          modalProgress?.classList.add('active');
          break;
        }

        case 'completed': {
          modalCompleted?.classList.add('active');
          break;
        }

        case 'error': {
          const err = updateManager.getLastError();
          if (err) {
            const errTitle = document.getElementById('updater-error-title');
            const errMsg = document.getElementById('updater-error-msg');
            const retryBtn = document.getElementById('btn-updater-error-retry');

            if (errTitle) errTitle.textContent = err.title;
            if (errMsg) errMsg.textContent = err.message;
            if (retryBtn) retryBtn.style.display = err.canRetry ? 'inline-block' : 'none';

            modalError?.classList.add('active');
          }
          break;
        }
      }
    });

    // Dismiss modals when clicking backdrop overlay
    allModals.forEach((modal) => {
      modal?.addEventListener('click', (e) => {
        if (e.target === modal) {
          if (updateManager.getState() !== 'downloading' && updateManager.getState() !== 'installing') {
            updateManager.resetToIdle();
            hideAllModals();
          }
        }
      });
    });

    // Dismiss modals on Escape keypress
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (updateManager.getState() !== 'downloading' && updateManager.getState() !== 'installing') {
          updateManager.resetToIdle();
          hideAllModals();
        }
      }
    });

    checkBtn?.addEventListener('click', () => {
      const currentState = updateManager.getState();
      if (currentState === 'checking' || currentState === 'downloading' || currentState === 'installing') {
        return;
      }
      updateManager.resetToIdle();
      hideAllModals();
      updateManager.checkForUpdates();
    });

    document.getElementById('btn-updater-uptodate-ok')?.addEventListener('click', () => {
      updateManager.resetToIdle();
      hideAllModals();
    });

    document.getElementById('btn-updater-later')?.addEventListener('click', () => {
      updateManager.resetToIdle();
      hideAllModals();
    });

    document.getElementById('btn-updater-now')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      hideAllModals();
      updateManager.startUpdate();
    });

    btnInlineUpdateNow?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      hideAllModals();
      updateManager.startUpdate();
    });

    document.getElementById('btn-updater-restart-later')?.addEventListener('click', () => {
      updateManager.resetToIdle();
      hideAllModals();
    });

    document.getElementById('btn-updater-restart-now')?.addEventListener('click', () => {
      updateManager.restartApp();
    });

    document.getElementById('btn-updater-error-close')?.addEventListener('click', () => {
      updateManager.resetToIdle();
      hideAllModals();
    });

    document.getElementById('btn-updater-error-retry')?.addEventListener('click', () => {
      updateManager.resetToIdle();
      hideAllModals();
      updateManager.checkForUpdates();
    });
  }

  // Initialize Update Manager UI bindings
  initUpdaterUI();

  // Load initial version and system info into About section
  loadAboutData();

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



  // --- HISTORY LOGIC ---
  let historyOffset = 0;
  const historyLimit = 10;
  let allHistoryEntries: any[] = [];
  let filteredHistoryEntries: any[] = [];
  let currentHistoryDateStr = '';

  const getDateString = (timestamp: number) => {
    const d = new Date(timestamp);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);

    if (d.toDateString() === today.toDateString()) return 'Today';
    if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
    return d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
  };

  const getRelativeTime = (timestamp: number) => {
    const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
    const elapsed = (timestamp - Date.now()) / 1000;
    if (Math.abs(elapsed) < 60) return rtf.format(Math.round(elapsed), 'second');
    if (Math.abs(elapsed) < 3600) return rtf.format(Math.round(elapsed / 60), 'minute');
    if (Math.abs(elapsed) < 86400) return rtf.format(Math.round(elapsed / 3600), 'hour');
    return rtf.format(Math.round(elapsed / 86400), 'day');
  };

  const loadHistoryData = async (append = false) => {
    try {
      if (!append) {
        historyOffset = 0;
        currentHistoryDateStr = '';
        const historyRes: any = await invoke('get_conversion_history', { limit: 200, offset: 0 });
        allHistoryEntries = historyRes.entries || [];
      }

      const searchInput = document.getElementById('history-search') as HTMLInputElement;
      const query = searchInput?.value.toLowerCase().trim() || '';

      filteredHistoryEntries = allHistoryEntries.filter(e => {
        const inputName = e.input_files && e.input_files[0] ? e.input_files[0].name.toLowerCase() : '';
        const outNameStr = e.output_files && e.output_files[0] ? (e.output_files[0].name || e.output_files[0].path || '').toLowerCase() : '';
        const format = e.output_format ? e.output_format.toLowerCase() : '';
        return inputName.includes(query) || outNameStr.includes(query) || format.includes(query);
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
        if (e.input_files && e.input_files.length > 1) {
          name = `${e.input_files[0].name} (+${e.input_files.length - 1} files)`;
        }

        let outName = '';
        if (e.output_files && e.output_files.length > 0) {
          const firstOut = e.output_files[0];
          const rawName = firstOut.name || (firstOut.path ? firstOut.path.split(/[/\\]/).pop() : '');
          if (e.output_files.length > 1) {
            outName = `${rawName} (+${e.output_files.length - 1} more)`;
          } else {
            outName = rawName;
          }
        }

        let dateObj = isNaN(Number(e.timestamp))
          ? new Date(e.timestamp).getTime()
          : parseInt(e.timestamp) * 1000;
        let relativeTime = getRelativeTime(dateObj);
        let dateStr = getDateString(dateObj);

        if (dateStr !== currentHistoryDateStr) {
          html += `<h3 style="margin: 24px 0 8px; font-size: 13px; font-weight: 600; color: var(--text-secondary); letter-spacing: 0.5px; text-transform: uppercase;">${dateStr}</h3>`;
          currentHistoryDateStr = dateStr;
        }

        let originalSize = 0;
        if (e.input_files) {
          e.input_files.forEach((f: any) => { originalSize += f.size_bytes || f.size || 0; });
        }
        let convertedSize = 0;
        if (e.output_files) {
          e.output_files.forEach((f: any) => { convertedSize += f.size_bytes || f.size || 0; });
        }

        let inExt = e.input_files && e.input_files[0] ? (e.input_files[0].detected_format || e.input_files[0].name.split('.').pop()) : '';
        if (inExt) inExt = inExt.toUpperCase();
        let outExt = e.output_format ? e.output_format.toUpperCase() : '';
        let iconHtml = '';
        let avatarStyle = 'background: rgba(255,255,255,0.03); border: 1px solid var(--border-default);';
        if (e.status === 'completed') {
          iconHtml = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--success)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"></path></svg>`;
          avatarStyle = 'background: rgba(48, 209, 88, 0.1); border: 1px solid rgba(48, 209, 88, 0.25);';
        } else if (e.status === 'failed') {
          iconHtml = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--error)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`;
          avatarStyle = 'background: rgba(229, 72, 77, 0.1); border: 1px solid rgba(229, 72, 77, 0.25);';
        } else {
          iconHtml = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>`;
        }

        let outPath = e.output_files && e.output_files[0] ? e.output_files[0].path : '';

        html += `
          <div class="step-card" style="display: flex; align-items: center; justify-content: space-between; padding: 16px;">
            <div style="display: flex; align-items: center; gap: 16px;">
              <div style="width: 44px; height: 44px; border-radius: 10px; ${avatarStyle} display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                ${iconHtml}
              </div>
              <div style="display: flex; flex-direction: column; gap: 4px;">
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                  <h4 style="margin: 0; font-size: 14.5px; font-weight: 600; color: var(--text-primary); display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <span>${name}</span>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--accent-cyan)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="opacity: 0.85; flex-shrink: 0;">
                      <line x1="5" y1="12" x2="19" y2="12"></line>
                      <polyline points="12 5 19 12 12 19"></polyline>
                    </svg>
                    <span style="color: var(--accent-cyan); font-weight: 600;">${outName || 'Output Generated'}</span>
                  </h4>
                  <span style="font-size: 11px; font-weight: 700; color: var(--accent-cyan); background: rgba(0, 217, 255, 0.1); padding: 2px 8px; border-radius: 12px; border: 1px solid rgba(0, 217, 255, 0.2); margin-left: 2px;">${inExt} → ${outExt}</span>
                </div>
                <div style="display: flex; align-items: center; gap: 12px; font-size: 12.5px; color: var(--text-secondary); flex-wrap: wrap;">
                  <span><span style="opacity: 0.7;">Original</span> <strong style="color: var(--text-primary); font-weight: 600;">${formatBytes(originalSize)}</strong></span>
                  <span style="opacity: 0.5;">•</span>
                  <span><span style="opacity: 0.7;">Converted</span> <strong style="color: var(--text-primary); font-weight: 600;">${formatBytes(convertedSize)}</strong></span>
                  <span style="opacity: 0.5;">•</span>
                  <span>${relativeTime}</span>
                </div>
              </div>
            </div>
            <div style="display: flex; gap: 8px; align-items: center; flex-shrink: 0;">
              <button class="history-action-btn btn-open-output-history" aria-label="Open Output" data-path="${outPath}" title="Open File">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"></path>
                  <circle cx="12" cy="12" r="3"></circle>
                </svg>
              </button>
              <button class="history-action-btn btn-delete-file-history" aria-label="Delete File and History" data-id="${e.id}" data-path="${outPath}" title="Permanently Delete File" style="color: var(--error);">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                </svg>
              </button>
              <button class="history-action-btn btn-clear-history-item" aria-label="Clear History Only" data-id="${e.id}" title="Remove from History" style="margin-left: 8px;">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line>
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
              alert("Failed to open output: " + err);
            }
          }
        });
      });

      document.querySelectorAll('.btn-delete-file-history').forEach(btn => {
        btn.addEventListener('click', async (evt) => {
          const id = (evt.currentTarget as HTMLElement).getAttribute('data-id');
          const path = (evt.currentTarget as HTMLElement).getAttribute('data-path');
          if (id && confirm("Are you sure you want to permanently delete this converted file and remove it from history?")) {
            try {
              await invoke('delete_file_and_history_item', { id, filePath: path || '' });
              loadHistoryData(false);
            } catch (err) {
              console.error('Failed to delete file and history:', err);
              alert("Failed to delete file: " + err);
            }
          }
        });
      });

      document.querySelectorAll('.btn-clear-history-item').forEach(btn => {
        btn.addEventListener('click', async (evt) => {
          const id = (evt.currentTarget as HTMLElement).getAttribute('data-id');
          if (id) {
            try {
              await invoke('delete_conversion_history_item', { id });
              loadHistoryData(false);
            } catch (err) {
              console.error('Failed to clear history item:', err);
              alert("Failed to clear history item: " + err);
            }
          }
        });
      });
    } catch (e) {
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
    updateEstimatedCompressedSize(state.batchFiles, batchCompression, 'batch-est-val');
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

  const updateBatchDocumentLayoutVisibility = () => {
    const compCard = document.getElementById('batch-compression-card');
    const docCard = document.getElementById('batch-document-layout-card');

    if (isDocumentFormat(batchOutputFormat)) {
      compCard?.classList.add('hidden');
      docCard?.classList.remove('hidden');
    } else {
      docCard?.classList.add('hidden');
      compCard?.classList.remove('hidden');
    }
  };

  batchSelFormat?.addEventListener('change', () => {
    batchOutputFormat = batchSelFormat.value;
    updateBatchConvertBtnState();
    updateBatchDocumentLayoutVisibility();
  });

  document.getElementById('batch-doc-layout-toggle')?.addEventListener('click', () => {
    document.getElementById('batch-document-layout-card')?.classList.toggle('open');
  });

  const batchDocPageSize = document.getElementById('batch-doc-page-size') as HTMLSelectElement | null;
  const batchDocOrientation = document.getElementById('batch-doc-orientation') as HTMLSelectElement | null;
  const batchDocMargins = document.getElementById('batch-doc-margins') as HTMLSelectElement | null;
  const batchDocScaling = document.getElementById('batch-doc-scaling') as HTMLSelectElement | null;
  const batchDocAlignment = document.getElementById('batch-doc-alignment') as HTMLSelectElement | null;
  const batchDocAspectRatio = document.getElementById('batch-doc-aspect-ratio') as HTMLSelectElement | null;
  const batchDocPageLayout = document.getElementById('batch-doc-page-layout') as HTMLSelectElement | null;

  batchDocPageSize?.addEventListener('change', () => { if (state.documentLayout) state.documentLayout.pageSize = batchDocPageSize.value; });
  batchDocOrientation?.addEventListener('change', () => { if (state.documentLayout) state.documentLayout.orientation = batchDocOrientation.value; });
  batchDocMargins?.addEventListener('change', () => { if (state.documentLayout) state.documentLayout.margin = batchDocMargins.value; });
  batchDocScaling?.addEventListener('change', () => { if (state.documentLayout) state.documentLayout.scaling = batchDocScaling.value; });
  batchDocAlignment?.addEventListener('change', () => { if (state.documentLayout) state.documentLayout.alignment = batchDocAlignment.value; });
  batchDocAspectRatio?.addEventListener('change', () => { if (state.documentLayout) state.documentLayout.aspectRatio = batchDocAspectRatio.value; });
  batchDocPageLayout?.addEventListener('change', () => { if (state.documentLayout) state.documentLayout.pageLayout = batchDocPageLayout.value; });

  const switchBatchDocAutoOrient = document.getElementById('switch-batch-doc-auto-orientation');
  switchBatchDocAutoOrient?.addEventListener('click', () => {
    const isCurrentlyOn = switchBatchDocAutoOrient.classList.contains('on');
    const newState = !isCurrentlyOn;
    if (newState) switchBatchDocAutoOrient.classList.add('on');
    else switchBatchDocAutoOrient.classList.remove('on');
    if (state.documentLayout) state.documentLayout.autoOrientation = newState;
  });

  const batchDocMergeSwitch = document.getElementById('switch-batch-doc-merge');
  batchDocMergeSwitch?.addEventListener('click', () => {
    setMergeState(!batchDocMergeSwitch.classList.contains('on'));
  });

  const renderBatchFiles = () => {
    updateEstimatedCompressedSize(state.batchFiles, batchCompression, 'batch-est-val');
    if (!batchListContainer) return;
    if (state.batchFiles.length === 0) {
      batchListContainer.innerHTML = `<p style="color: var(--text-secondary); text-align: center;">${t('no_files_batch')}</p>`;
    } else {
      let html = `<div class="selected-files-list" style="display: flex; flex-direction: column; gap: 8px;">`;
      state.batchFiles.forEach((file, index) => {
        html += `
          <div class="file-item" id="batch-file-item-${index}" style="position: relative; overflow: hidden;">
            <div class="file-progress-fill" id="batch-file-fill-${index}" style="width: 0%; opacity: 0; position: absolute; top: 0; left: 0; height: 100%; border-radius: 8px; z-index: 0; transition: width 0.3s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.15s linear; pointer-events: none;"></div>
            <div class="file-info" style="display: flex; flex-direction: column; gap: 2px; position: relative; z-index: 1;">
              <span class="file-name">${file.name}</span>
              <span style="font-size: 11px; color: var(--text-secondary);">${file.detected_format ? file.detected_format : 'Pending'}</span>
            </div>
            <div class="file-actions" style="position: relative; z-index: 1;">
              <button class="icon-btn remove-batch-file-btn" data-index="${index}" aria-label="Remove">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M18 6L6 18M6 6l12 12"></path>
                </svg>
              </button>
            </div>
          </div>
        `;
      });
      html += `</div>`;
      html += `
        <div style="margin-top: 12px; display: flex; justify-content: flex-end;">
          <button id="batch-clear-all-btn" style="background: transparent; border: 1px solid var(--border-default); color: var(--error); font-size: 12px; font-weight: 500; cursor: pointer; display: flex; align-items: center; gap: 6px; padding: 6px 12px; border-radius: 6px; transition: all 0.2s;"
            onmouseover="this.style.background='rgba(239,68,68,0.1)'; this.style.borderColor='var(--error)';"
            onmouseout="this.style.background='transparent'; this.style.borderColor='var(--border-default)';">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="3 6 5 6 21 6"></polyline>
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
            </svg>
            Clear All
          </button>
        </div>
      `;
      batchListContainer.innerHTML = html;

      document.getElementById('batch-clear-all-btn')?.addEventListener('click', () => {
        state.batchFiles = [];
        renderBatchFiles();
        updateBatchConvertBtnState();
      });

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
        state.batchFiles = [...validatedFiles, ...state.batchFiles];
      } else {
        const newFiles = paths.map(name => ({
          path: name,
          name: name,
          size_bytes: 0,
          detected_format: name.split('.').pop()?.toUpperCase() || '',
          detected_mime: 'application/octet-stream',
          valid: true
        }));
        state.batchFiles = [...newFiles, ...state.batchFiles];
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
    } catch (e) { }

    const jobId = 'job_batch_' + Date.now();
    currentJobId = jobId;

    const filesToConvert = state.batchFiles.filter(f => f.status !== 'completed');
    if (filesToConvert.length === 0) {
      batchConvertBtn.classList.remove('converting', 'disabled');
      if (ctaText) ctaText.textContent = "Convert Files";
      return;
    }

    const job = {
      id: jobId,
      type: 'batch',
      files: filesToConvert,
      outputFormat: batchOutputFormat,
      outputDir: outputDir,
      compression: state.showCompression ? batchCompression : 0,
      resize: { width: null, height: null, maintainAspect: true },
      watermark: { enabled: false, text: '', position: 'bottom-right', opacity: 50, fontSize: 24 },
      preserveMetadata: state.showAdvanced ? state.preserveMetadata : false,
      naming: 'suffix',
      namingPattern: '{name}_converted.{ext}',
      mergeToSingleDocument: state.mergeToSingleDocument,
      mergedFileName: state.mergedFileName || 'Merged_Document',
      splitToMultipleImages: state.splitToMultipleImages,
      documentLayout: state.documentLayout
    };

    const originalFiles = filesToConvert;
    initProgressUI('batch', originalFiles, batchOutputFormat, state.showCompression ? batchCompression : 0);

    const isTauri = '__TAURI_INTERNALS__' in window;
    if (isTauri) {
      try {
        state.currentJobId = jobId;
        state.jobStatus = 'converting';

        currentUnlisten = await listen(`progress_${jobId}`, (event: any) => {
          const data = event.payload as any;

          let rawPct = typeof data.progress === 'number' ? data.progress : 0;
          if (data.status === 'completed' || data.status === 'failed' || data.status === 'partial' || rawPct >= 100) {
            rawPct = 100;
          }

          let displayProgress = 0;
          if (isPaused) {
            displayProgress = pausedProgressValue;
          } else {
            jobMaxProgress = Math.max(jobMaxProgress, rawPct);
            displayProgress = jobMaxProgress;
            pausedProgressValue = displayProgress;
          }

          if (progressBarFill) progressBarFill.style.width = `${displayProgress}%`;
          if (progressPercent) progressPercent.textContent = `${Math.round(displayProgress)}%`;

          if (data.status === 'converting') {
            if (progressFilename && data.current_file) {
              const name = data.current_file.split(/[/\\]/).pop() || data.current_file;
              progressFilename.textContent = name;
            }

            const totalFiles = originalFiles.length;
            if (data.file_progresses && Array.isArray(data.file_progresses)) {
              data.file_progresses.forEach((fp: number, idx: number) => {
                if (idx < totalFiles) {
                  const currentMaxFP = Math.max(fileMaxProgresses[idx] || 0, fp);
                  fileMaxProgresses[idx] = currentMaxFP;
                  if (currentMaxFP >= 100) {
                    updateBatchFileItemProgress(idx, 100, 'completed');
                  } else if (currentMaxFP > 0) {
                    updateBatchFileItemProgress(idx, currentMaxFP, 'processing');
                  }
                }
              });
            } else {
              const eachShare = 100 / totalFiles;
              originalFiles.forEach((_, idx) => {
                const fileStart = idx * eachShare;
                const fileEnd = (idx + 1) * eachShare;
                let filePct = 0;
                if (displayProgress >= fileEnd) filePct = 100;
                else if (displayProgress <= fileStart) filePct = 0;
                else filePct = ((displayProgress - fileStart) / eachShare) * 100;
                fileMaxProgresses[idx] = Math.max(fileMaxProgresses[idx] || 0, filePct);
                if (fileMaxProgresses[idx] >= 100) {
                  updateBatchFileItemProgress(idx, 100, 'completed');
                } else if (fileMaxProgresses[idx] > 0) {
                  updateBatchFileItemProgress(idx, fileMaxProgresses[idx], 'processing');
                }
              });
            }

            const completedCount = fileMaxProgresses.filter(fp => fp >= 100).length;
            if (progressCount) progressCount.textContent = `${completedCount}/${totalFiles} files`;

            const currentFileIdx = Math.min(totalFiles - 1, fileMaxProgresses.findIndex(fp => fp < 100));
            const activeIdx = currentFileIdx === -1 ? totalFiles - 1 : currentFileIdx;
            const activeFileProgress = Math.min(100, Math.max(0, fileMaxProgresses[activeIdx] || 0));

            if (batchFileProgressBarFill) batchFileProgressBarFill.style.width = `${activeFileProgress}%`;
            if (batchFileProgressPercent) batchFileProgressPercent.textContent = `${Math.round(activeFileProgress)}%`;

            renderProgressQueue(data.current_file, displayProgress, originalFiles);
            updateSpeedAndEta(displayProgress, totalBytesToProcess);
            updateProgressStages(displayProgress, batchCompression > 0, 'converting');
          } else if (data.status === 'completed' || data.status === 'failed' || data.status === 'cancelled' || data.status === 'partial') {
            originalFiles.forEach((_, idx) => updateBatchFileItemProgress(idx, 100, 'completed'));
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
    } else {
      let progressVal = 0;
      let currentFileIdx = 0;
      const totalFiles = originalFiles.length;
      const eachShare = 100 / totalFiles;

      const interval = setInterval(() => {
        if (isPaused) return;
        progressVal += 20;
        const currentFile = originalFiles[currentFileIdx]?.name || "file";

        if (progressBarFill) progressBarFill.style.width = `${Math.min(100, progressVal)}%`;
        if (progressPercent) progressPercent.textContent = `${Math.min(100, progressVal)}%`;
        if (progressFilename) progressFilename.textContent = currentFile;

        const newFileIdx = Math.min(totalFiles - 1, Math.floor(progressVal / eachShare));
        const activeFileProgress = Math.min(100, Math.max(0, ((progressVal - (newFileIdx * eachShare)) / eachShare) * 100));

        for (let i = 0; i < newFileIdx; i++) {
          updateBatchFileItemProgress(i, 100, 'completed');
        }
        if (progressVal < 100) {
          updateBatchFileItemProgress(newFileIdx, activeFileProgress, 'processing');
        } else {
          for (let i = 0; i < totalFiles; i++) {
            updateBatchFileItemProgress(i, 100, 'completed');
          }
        }

        if (batchFileProgressBarFill) batchFileProgressBarFill.style.width = `${activeFileProgress}%`;
        if (batchFileProgressPercent) batchFileProgressPercent.textContent = `${Math.round(activeFileProgress)}%`;

        if (progressCount) progressCount.textContent = `${newFileIdx}/${totalFiles} files`;

        renderProgressQueue(currentFile, progressVal, originalFiles);
        updateSpeedAndEta(progressVal, totalBytesToProcess);
        updateProgressStages(progressVal, batchCompression > 0, 'converting');

        if (progressVal >= 100) {
          clearInterval(interval);
          if (progressCount) progressCount.textContent = `${totalFiles}/${totalFiles} files`;
          if (batchFileProgressBarFill) batchFileProgressBarFill.style.width = `100%`;
          if (batchFileProgressPercent) batchFileProgressPercent.textContent = `100%`;
          setTimeout(() => {
            handleConversionComplete('completed', originalFiles, outputDir, 2000, []);
          }, 300);
        }
      }, 500);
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
    updateEstimatedCompressedSize(compressFilesList, compressLevel, 'compress-est-val');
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
    updateEstimatedCompressedSize(compressFilesList, compressLevel, 'compress-est-val');
    if (!compressListContainer) return;
    if (compressFilesList.length === 0) {
      compressListContainer.innerHTML = `<p style="color: var(--text-secondary); text-align: center;">${t('no_files_compress')}</p>`;
    } else {
      let html = `<div class="selected-files-list" style="display: flex; flex-direction: column; gap: 8px;">`;
      compressFilesList.forEach((file, index) => {
        html += `
          <div class="file-item" id="compress-file-item-${index}" style="position: relative; overflow: hidden;">
            <div class="file-progress-fill" id="compress-file-fill-${index}" style="width: 0%; opacity: 0; position: absolute; top: 0; left: 0; height: 100%; border-radius: 8px; z-index: 0; transition: width 0.3s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.15s linear; pointer-events: none;"></div>
            <div class="file-info" style="display: flex; flex-direction: column; gap: 2px; position: relative; z-index: 1;">
              <span class="file-name">${file.name}</span>
              <span style="font-size: 11px; color: var(--text-secondary);">${file.detected_format ? file.detected_format : 'Pending'}</span>
            </div>
            <div class="file-actions" style="position: relative; z-index: 1;">
              <button class="icon-btn remove-compress-file-btn" data-index="${index}" aria-label="Remove">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M18 6L6 18M6 6l12 12"></path>
                </svg>
              </button>
            </div>
          </div>
        `;
      });
      html += `</div>`;
      html += `
        <div style="margin-top: 12px; display: flex; justify-content: flex-end;">
          <button id="compress-clear-all-btn" style="background: transparent; border: 1px solid var(--border-default); color: var(--error); font-size: 12px; font-weight: 500; cursor: pointer; display: flex; align-items: center; gap: 6px; padding: 6px 12px; border-radius: 6px; transition: all 0.2s;"
            onmouseover="this.style.background='rgba(239,68,68,0.1)'; this.style.borderColor='var(--error)';"
            onmouseout="this.style.background='transparent'; this.style.borderColor='var(--border-default)';">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="3 6 5 6 21 6"></polyline>
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
            </svg>
            Clear All
          </button>
        </div>
      `;
      compressListContainer.innerHTML = html;

      document.getElementById('compress-clear-all-btn')?.addEventListener('click', () => {
        compressFilesList = [];
        renderCompressFiles();
        updateCompressBtnState();
      });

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
        compressFilesList = [...validatedFiles, ...compressFilesList];
      } else {
        const newFiles = paths.map(name => ({
          path: name,
          name: name,
          size_bytes: 0,
          detected_format: name.split('.').pop()?.toUpperCase() || '',
          detected_mime: 'application/octet-stream',
          valid: true
        }));
        compressFilesList = [...newFiles, ...compressFilesList];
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
    } catch (e) { }

    const jobId = 'job_compress_' + Date.now();
    currentJobId = jobId;

    const filesToConvert = compressFilesList.filter(f => f.status !== 'completed');
    if (filesToConvert.length === 0) {
      compressBtn.classList.remove('converting', 'disabled');
      if (ctaText) ctaText.textContent = "Compress Files";
      return;
    }

    const job = {
      id: jobId,
      type: 'compression',
      files: filesToConvert,
      outputFormat: 'original',
      outputDir: outputDir,
      compression: compressLevel,
      resize: { width: null, height: null, maintainAspect: true },
      watermark: { enabled: false, text: '', position: 'bottom-right', opacity: 50, fontSize: 24 },
      preserveMetadata: state.preserveMetadata,
      naming: 'suffix',
      namingPattern: '{name}_compressed.{ext}'
    };

    const originalFiles = filesToConvert;
    initProgressUI('compression', originalFiles, 'original', compressLevel);

    const isTauri = '__TAURI_INTERNALS__' in window;
    if (isTauri) {
      try {
        state.currentJobId = jobId;
        state.jobStatus = 'converting';

        currentUnlisten = await listen(`progress_${jobId}`, (event: any) => {
          const data = event.payload as any;

          let rawPct = typeof data.progress === 'number' ? data.progress : 0;
          if (data.status === 'completed' || data.status === 'failed' || data.status === 'partial' || rawPct >= 100) {
            rawPct = 100;
          }

          let displayProgress = 0;
          if (isPaused) {
            displayProgress = pausedProgressValue;
          } else {
            jobMaxProgress = Math.max(jobMaxProgress, rawPct);
            displayProgress = jobMaxProgress;
            pausedProgressValue = displayProgress;
          }

          if (progressBarFill) progressBarFill.style.width = `${displayProgress}%`;
          if (progressPercent) progressPercent.textContent = `${Math.round(displayProgress)}%`;

          if (data.status === 'converting') {
            if (progressFilename && data.current_file) {
              const name = data.current_file.split(/[/\\]/).pop() || data.current_file;
              progressFilename.textContent = name;
            }

            const totalFiles = originalFiles.length;
            if (data.file_progresses && Array.isArray(data.file_progresses)) {
              data.file_progresses.forEach((fp: number, idx: number) => {
                if (idx < totalFiles) {
                  const currentMaxFP = Math.max(fileMaxProgresses[idx] || 0, fp);
                  fileMaxProgresses[idx] = currentMaxFP;
                  if (currentMaxFP >= 100) {
                    updateCompressFileItemProgress(idx, 100, 'completed');
                  } else if (currentMaxFP > 0) {
                    updateCompressFileItemProgress(idx, currentMaxFP, 'processing');
                  }
                }
              });
            } else {
              const eachShare = 100 / totalFiles;
              originalFiles.forEach((_, idx) => {
                const fileStart = idx * eachShare;
                const fileEnd = (idx + 1) * eachShare;
                let filePct = 0;
                if (displayProgress >= fileEnd) filePct = 100;
                else if (displayProgress <= fileStart) filePct = 0;
                else filePct = ((displayProgress - fileStart) / eachShare) * 100;
                fileMaxProgresses[idx] = Math.max(fileMaxProgresses[idx] || 0, filePct);
                if (fileMaxProgresses[idx] >= 100) {
                  updateCompressFileItemProgress(idx, 100, 'completed');
                } else if (fileMaxProgresses[idx] > 0) {
                  updateCompressFileItemProgress(idx, fileMaxProgresses[idx], 'processing');
                }
              });
            }

            const completedCount = fileMaxProgresses.filter(fp => fp >= 100).length;
            if (progressCount) progressCount.textContent = `${completedCount}/${totalFiles} files`;

            const currentFileIdx = Math.min(totalFiles - 1, fileMaxProgresses.findIndex(fp => fp < 100));
            const activeIdx = currentFileIdx === -1 ? totalFiles - 1 : currentFileIdx;
            const activeFileProgress = Math.min(100, Math.max(0, fileMaxProgresses[activeIdx] || 0));

            if (batchFileProgressBarFill) batchFileProgressBarFill.style.width = `${activeFileProgress}%`;
            if (batchFileProgressPercent) batchFileProgressPercent.textContent = `${Math.round(activeFileProgress)}%`;

            renderProgressQueue(data.current_file, displayProgress, originalFiles);
            updateSpeedAndEta(displayProgress, totalBytesToProcess);
            updateProgressStages(displayProgress, compressLevel > 0, 'converting');
          } else if (data.status === 'completed' || data.status === 'failed' || data.status === 'cancelled' || data.status === 'partial') {
            originalFiles.forEach((_, idx) => updateCompressFileItemProgress(idx, 100, 'completed'));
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
    } else {
      let progressVal = 0;
      let currentFileIdx = 0;
      const totalFiles = originalFiles.length;
      const eachShare = 100 / totalFiles;

      const interval = setInterval(() => {
        if (isPaused) return;
        progressVal += 20;
        const currentFile = originalFiles[currentFileIdx]?.name || "file";

        if (progressBarFill) progressBarFill.style.width = `${Math.min(100, progressVal)}%`;
        if (progressPercent) progressPercent.textContent = `${Math.min(100, progressVal)}%`;
        if (progressFilename) progressFilename.textContent = currentFile;

        const newFileIdx = Math.min(totalFiles - 1, Math.floor(progressVal / eachShare));
        const activeFileProgress = Math.min(100, Math.max(0, ((progressVal - (newFileIdx * eachShare)) / eachShare) * 100));

        for (let i = 0; i < newFileIdx; i++) {
          updateCompressFileItemProgress(i, 100, 'completed');
        }
        if (progressVal < 100) {
          updateCompressFileItemProgress(newFileIdx, activeFileProgress, 'processing');
        } else {
          for (let i = 0; i < totalFiles; i++) {
            updateCompressFileItemProgress(i, 100, 'completed');
          }
        }

        if (batchFileProgressBarFill) batchFileProgressBarFill.style.width = `${activeFileProgress}%`;
        if (batchFileProgressPercent) batchFileProgressPercent.textContent = `${Math.round(activeFileProgress)}%`;

        if (progressCount) progressCount.textContent = `${newFileIdx}/${totalFiles} files`;

        renderProgressQueue(currentFile, progressVal, originalFiles);
        updateSpeedAndEta(progressVal, totalBytesToProcess);
        updateProgressStages(progressVal, compressLevel > 0, 'converting');

        if (progressVal >= 100) {
          clearInterval(interval);
          if (progressCount) progressCount.textContent = `${totalFiles}/${totalFiles} files`;
          if (batchFileProgressBarFill) batchFileProgressBarFill.style.width = `100%`;
          if (batchFileProgressPercent) batchFileProgressPercent.textContent = `100%`;
          setTimeout(() => {
            handleConversionComplete('completed', originalFiles, outputDir, 2000, []);
          }, 300);
        }
      }, 500);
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
