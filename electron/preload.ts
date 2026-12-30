import { contextBridge, ipcRenderer, webUtils } from 'electron';

const api = {
  openAlbumDialog: () => ipcRenderer.invoke('album:open-dialog'),
  loadAlbumFolder: (folderPath: string) => ipcRenderer.invoke('album:load-folder', folderPath),
  addImagesToAlbum: (filePaths: string[]) => ipcRenderer.invoke('album:add-images', filePaths),
  reorderImages: (items: Array<{ id: string; filePath: string; newFileName: string }>) =>
    ipcRenderer.invoke('album:reorder-images', items),
  openGalleryWindow: () => ipcRenderer.invoke('gallery:open-window'),
  sendGallerySync: (msg: unknown) => ipcRenderer.send('gallery:sync', msg),
  onGallerySync: (cb: (msg: unknown) => void) => {
    const handler = (_e: unknown, msg: unknown) => cb(msg);
    ipcRenderer.on('gallery:sync', handler);
    return () => ipcRenderer.removeListener('gallery:sync', handler);
  },
  openVideoWindow: () => ipcRenderer.invoke('video:open-window'),
  sendVideoSync: (msg: unknown) => ipcRenderer.send('video:sync', msg),
  onVideoSync: (cb: (msg: unknown) => void) => {
    const handler = (_e: unknown, msg: unknown) => cb(msg);
    ipcRenderer.on('video:sync', handler);
    return () => ipcRenderer.removeListener('video:sync', handler);
  },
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
  chooseExportFolder: () => ipcRenderer.invoke('dialog:choose-export-folder'),
  saveImageCopy: (req: {
    targetDir: string;
    fileName: string;
    sourceFilePath: string;
    mimeType?: string;
    data?: Uint8Array;
    layers?: unknown[];
    adjustments?: unknown;
    transform?: unknown;
    keepEditableBackup?: boolean;
  }) => ipcRenderer.invoke('image:save-copy', req),
  deleteImageFile: (filePath: string) => ipcRenderer.invoke('image:delete-file', filePath),
  restoreOriginalImage: (filePath: string) => ipcRenderer.invoke('image:restore-original', filePath),
  readImageBytes: (filePath: string, preferBackup: boolean) =>
    ipcRenderer.invoke('image:read-bytes', filePath, preferBackup),
  revealInExplorer: (filePath: string) => ipcRenderer.invoke('shell:reveal', filePath),
  getAlbumHistoryInfo: () => ipcRenderer.invoke('history:get-info'),
  clearAlbumHistory: () => ipcRenderer.invoke('history:clear-album'),
  listWorkspaces: () => ipcRenderer.invoke('workspaces:list'),
  saveWorkspace: (ws: unknown) => ipcRenderer.invoke('workspaces:save', ws),
  removeWorkspace: (id: string) => ipcRenderer.invoke('workspaces:remove', id),
  getWorkspaceNotices: () => ipcRenderer.invoke('workspaces:get-notices'),
  saveAlbumDrafts: (folderPath: string, items: Record<string, unknown>) =>
    ipcRenderer.invoke('drafts:save', folderPath, items),
  clearAlbumDrafts: (folderPath: string) => ipcRenderer.invoke('drafts:clear', folderPath),
  loadDurableSettings: () => ipcRenderer.invoke('settings:load'),
  saveDurableSettings: (payload: Record<string, unknown>) =>
    ipcRenderer.invoke('settings:save', payload),
  openLogsFolder: () => ipcRenderer.invoke('logs:open-folder'),
  writeLog: (level: 'INFO' | 'WARN' | 'ERROR', scope: string, message: string) =>
    ipcRenderer.send('logs:write', level, scope, message),
  chooseLogoImage: () => ipcRenderer.invoke('dialog:choose-logo-image'),
  exportBackup: (settingsBundle?: Record<string, unknown>) =>
    ipcRenderer.invoke('backup:export', settingsBundle),
  importBackup: () => ipcRenderer.invoke('backup:import'),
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
