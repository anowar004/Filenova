import { check, Update } from '@tauri-apps/plugin-updater';
import { invoke } from '@tauri-apps/api/core';
import { getVersion } from '@tauri-apps/api/app';

export type UpdateState =
  | 'idle'
  | 'checking'
  | 'no_update'
  | 'update_available'
  | 'downloading'
  | 'verifying'
  | 'installing'
  | 'completed'
  | 'error';

export interface ProgressInfo {
  downloadedBytes: number;
  totalBytes: number;
  percentage: number;
  speedBytesPerSec: number;
}

export interface ErrorDetails {
  title: string;
  message: string;
  canRetry: boolean;
}

export interface UpdateInfo {
  version: string;
  currentVersion: string;
  releaseNotes: string[];
  downloadSize?: number;
}

type StateListener = (state: UpdateState, payload?: any) => void;

class UpdateManager {
  private state: UpdateState = 'idle';
  private currentUpdate: Update | null = null;
  private updateInfo: UpdateInfo | null = null;
  private listeners: StateListener[] = [];
  private progressInfo: ProgressInfo = {
    downloadedBytes: 0,
    totalBytes: 0,
    percentage: 0,
    speedBytesPerSec: 0,
  };
  private lastError: ErrorDetails | null = null;

  public getState(): UpdateState {
    return this.state;
  }

  public getUpdateInfo(): UpdateInfo | null {
    return this.updateInfo;
  }

  public getProgressInfo(): ProgressInfo {
    return { ...this.progressInfo };
  }

  public getLastError(): ErrorDetails | null {
    return this.lastError;
  }

  public subscribe(listener: StateListener): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private setState(newState: UpdateState, payload?: any) {
    this.state = newState;
    this.listeners.forEach((l) => l(newState, payload));
  }

  public async checkForUpdates(): Promise<void> {
    if (this.state === 'checking' || this.state === 'downloading' || this.state === 'installing') {
      return;
    }

    this.setState('checking');
    this.lastError = null;

    let appVersion = '2.0.4';
    try {
      appVersion = await getVersion();
    } catch {
      // fallback if not running in Tauri
    }

    try {
      if (!navigator.onLine) {
        this.lastError = {
          title: 'Unable to connect',
          message: 'Please check your internet connection.',
          canRetry: true,
        };
        this.setState('error', this.lastError);
        return;
      }

      const update = await check();

      if (update && update.available) {
        this.currentUpdate = update;

        let notes: string[] = [];
        if (update.body) {
          notes = update.body
            .split('\n')
            .map((line) => line.trim())
            .filter((line) => line.length > 0);
        }

        this.updateInfo = {
          version: update.version,
          currentVersion: update.currentVersion || appVersion,
          releaseNotes: notes.length > 0 ? notes : ['General stability and performance improvements.'],
          downloadSize: undefined,
        };

        this.setState('update_available', this.updateInfo);
      } else {
        this.currentUpdate = null;
        this.updateInfo = {
          version: appVersion,
          currentVersion: appVersion,
          releaseNotes: [],
        };
        this.setState('no_update');
      }
    } catch (err: any) {
      console.error('Update check failed:', err);
      const errStr = String(err?.message || err || '');

      if (
        errStr.includes('404') ||
        errStr.includes('Release not found')
      ) {
        this.currentUpdate = null;
        this.updateInfo = {
          version: appVersion,
          currentVersion: appVersion,
          releaseNotes: [],
        };
        this.setState('no_update');
        return;
      }

      if (errStr.includes('offline') || errStr.includes('Failed to fetch') || errStr.includes('NetworkError') || !navigator.onLine) {
        this.lastError = {
          title: 'Unable to connect',
          message: 'Please check your internet connection.',
          canRetry: true,
        };
      } else {
        this.lastError = {
          title: 'Unable to check for updates',
          message: errStr || 'An error occurred while checking for updates. Please try again later.',
          canRetry: true,
        };
      }

      this.setState('error', this.lastError);
    }
  }

  public async startUpdate(): Promise<void> {
    if (!this.currentUpdate) {
      await this.checkForUpdates();
      if (!this.currentUpdate) {
        return;
      }
    }

    this.setState('downloading');
    this.progressInfo = {
      downloadedBytes: 0,
      totalBytes: 0,
      percentage: 0,
      speedBytesPerSec: 0,
    };

    let downloaded = 0;
    let contentLength = 0;
    let lastTime = Date.now();
    let lastDownloaded = 0;

    try {
      await this.currentUpdate.downloadAndInstall((event) => {
        const now = Date.now();

        switch (event.event) {
          case 'Started':
            contentLength = event.data.contentLength ?? 0;
            if (contentLength > 0 && this.updateInfo) {
              this.updateInfo.downloadSize = contentLength;
            }
            this.progressInfo.totalBytes = contentLength;
            this.progressInfo.downloadedBytes = 0;
            this.progressInfo.percentage = 0;
            this.setState('downloading', this.progressInfo);
            break;

          case 'Progress':
            downloaded += event.data.chunkLength;
            this.progressInfo.downloadedBytes = downloaded;

            if (contentLength > 0) {
              this.progressInfo.percentage = Math.min(100, Math.round((downloaded / contentLength) * 100));
            }

            const timeDiff = (now - lastTime) / 1000;
            if (timeDiff >= 0.5) {
              const bytesDiff = downloaded - lastDownloaded;
              this.progressInfo.speedBytesPerSec = Math.round(bytesDiff / timeDiff);
              lastTime = now;
              lastDownloaded = downloaded;
            }

            this.setState('downloading', this.progressInfo);
            break;

          case 'Finished':
            this.progressInfo.percentage = 100;
            this.setState('verifying');
            break;
        }
      });

      this.setState('verifying');
      await new Promise((r) => setTimeout(r, 600));
      this.setState('installing');
      await new Promise((r) => setTimeout(r, 600));
      this.setState('completed');
    } catch (err: any) {
      console.error('Update download/install failed:', err);
      const errStr = String(err?.message || err || '');

      if (errStr.includes('signature') || errStr.includes('verify') || errStr.includes('pubkey') || errStr.includes('invalid signature')) {
        this.lastError = {
          title: 'Security verification failed',
          message: 'The downloaded update cannot be trusted. Installation cancelled.',
          canRetry: false,
        };
      } else {
        this.lastError = {
          title: 'Download failed',
          message: 'Failed to download or install the update. Please try again.',
          canRetry: true,
        };
      }

      this.setState('error', this.lastError);
    }
  }

  public async restartApp(): Promise<void> {
    try {
      await invoke('restart_app');
    } catch (e) {
      console.error('Restart failed via command:', e);
      window.location.reload();
    }
  }

  public resetToIdle(): void {
    this.state = 'idle';
    this.currentUpdate = null;
    this.updateInfo = null;
    this.lastError = null;
    this.setState('idle');
  }
}

export const updateManager = new UpdateManager();
