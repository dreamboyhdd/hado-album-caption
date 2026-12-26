import { contextBridge, ipcRenderer, webUtils } from 'electron';

const api = {
  openAlbumDialog: () => ipcRenderer.invoke('album:open-dialog'),
  loadAlbumFolder: (folderPath: string) => ipcRenderer.invoke('album:load-folder', folderPath),
  getInitialAlbumFolder: () => ipcRenderer.invoke('album:get-initial-folder'),
  getSystemFonts: () => ipcRenderer.invoke('fonts:list'),
  saveImageDirect: (req: {
    filePath: string;
    mimeType: string;
    data: Uint8Array;
    layers?: unknown[];
    adjustments?: unknown;
    transform?: unknown;
    keepEditableBackup?: boolean;
  }) => ipcRenderer.invoke('image:save-direct', req),
  restoreOriginalImage: (filePath: string) => ipcRenderer.invoke('image:restore-original', filePath),
  readImageBytes: (filePath: string, preferBackup: boolean) =>
    ipcRenderer.invoke('image:read-bytes', filePath, preferBackup),
  revealInExplorer: (filePath: string) => ipcRenderer.invoke('shell:reveal', filePath),
  getAlbumHistoryInfo: () => ipcRenderer.invoke('history:get-info'),
  clearAlbumHistory: () => ipcRenderer.invoke('history:clear-album'),
  listWorkspaces: () => ipcRenderer.invoke('workspaces:list'),
  saveWorkspace: (ws: unknown) => ipcRenderer.invoke('workspaces:save', ws),
  removeWorkspace: (id: string) => ipcRenderer.invoke('workspaces:remove', id),
  setWindowTitle: (title: string) => ipcRenderer.send('window:set-title', title),
  confirmCloseReady: (canClose: boolean) => ipcRenderer.send('app:confirm-close-ready', canClose),
  onRequestClose: (cb: () => void) => {
    const handler = () => cb();
    ipcRenderer.on('app:request-close', handler);
    return () => ipcRenderer.removeListener('app:request-close', handler);
  },
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },
  inspectPath: (targetPath: string) => ipcRenderer.invoke('path:inspect', targetPath),
  getUpdateStatus: () => ipcRenderer.invoke('update:get-status'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  downloadUpdate: () => ipcRenderer.invoke('update:download'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  openReleasesPage: () => ipcRenderer.invoke('update:open-releases'),
  onUpdateStatus: (cb: (info: unknown) => void) => {
    const handler = (_e: unknown, info: unknown) => cb(info);
    ipcRenderer.on('update:status', handler);
    return () => ipcRenderer.removeListener('update:status', handler);
  },
};

contextBridge.exposeInMainWorld('electronAPI', api);
