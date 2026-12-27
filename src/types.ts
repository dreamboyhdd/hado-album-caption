export type TextAlign = 'left' | 'center' | 'right';

export interface ImageAdjustments {
  exposure: number;    // -100..100
  contrast: number;    // -100..100
  saturation: number;  // -100..100
  temperature: number; // -100..100 (warm + / cool -)
  tint: number;        // -100..100 (magenta + / green -)
  fade: number;        // 0..100 (matte lifted blacks)
  vignette: number;    // 0..100 (edge darkening)
  sepia: number;       // 0..100
  grayscale: number;   // 0..100
}

export interface TextStroke {
  enabled: boolean;
  color: string;
  width: number; // px relative to font size scale (actual px on original image when stored at base scale)
}

export interface TextShadow {
  enabled: boolean;
  color: string;
  opacity: number; // 0..1
  blur: number; // px
  offsetX: number; // px
  offsetY: number; // px
}

export interface TextBackground {
  enabled: boolean;
  color: string;
  opacity: number; // 0..1
  paddingX: number; // px
  paddingY: number; // px
  borderRadius: number; // px
}

export interface TextLayer {
  id: string;
  text: string;
  sourceListIndex?: number; // 0-based non-empty line index in ListTextPanel (if linked)
  sourceListText?: string; // normalized single-line text linked to ListTextPanel
  // Position normalized relative to image dimensions (0..1) representing center of text box
  x: number;
  y: number;
  rotation: number; // degrees
  visible: boolean;
  // Typography
  fontFamily: string;
  fontSizeRatio: number; // fraction of image min(width, height) e.g. 0.055 => ~5.5% of shorter side
  bold: boolean;
  italic: boolean;
  underline: boolean;
  align: TextAlign;
  color: string;
  opacity: number; // 0..1
  lineHeight: number; // multiplier e.g. 1.25
  letterSpacing: number; // px relative to fontSize (ratio * 100 or px at ref 1000px) -> stored as em factor e.g. 0
  // Effects (numeric px values defined relative to fontSize=100 so scaling across images stays proportional!)
  stroke: TextStroke;
  shadow: TextShadow;
  background: TextBackground;
  // Optional wrapping width ratio relative to image width (null = auto fit single/explicit newlines)
  maxWidthRatio: number | null;
}

export type LayerStyleTemplate = Omit<TextLayer, 'id' | 'text' | 'visible'>;

export interface AlbumImageInfo {
  id: string;
  filePath: string;
  fileName: string;
  ext: string;
  sizeBytes: number;
  modifiedMs: number;
}

export type ImageSaveStatus = 'untouched' | 'dirty' | 'saved';

export interface ImageCrop {
  x: number; // 0..1 left edge in rotated image space
  y: number; // 0..1 top edge
  w: number; // 0.05..1 width
  h: number; // 0.05..1 height
}

export interface ImageTransform {
  rotate90: 0 | 90 | 180 | 270;
  straighten: number; // -45..45 degrees
  flipX: boolean;
  flipY: boolean;
  crop: ImageCrop;
}

export interface EditHistoryEntry {
  id: string;
  label: string;
  timestampMs: number;
  kind: 'origin' | 'text' | 'color' | 'crop' | 'save';
  layers: TextLayer[];
  adjustments: ImageAdjustments;
  transform: ImageTransform;
}

export interface ImageEditState {
  layers: TextLayer[];
  adjustments: ImageAdjustments;
  transform: ImageTransform;
  history: EditHistoryEntry[];
  historyIndex: number;
  status: ImageSaveStatus;
  hasSessionBackup: boolean;
  fileVersion: number;
  savedAtMs?: number;
  naturalWidth?: number;
  naturalHeight?: number;
}

export interface AppSettings {
  jpegQuality: number; // 0.6..1.0
  autoSaveOnNavigate: boolean;
  rememberStyleForNext: boolean;
  showSnapGuides: boolean;
  autoFocusNewText: boolean;
  keepEditableBackup: boolean;
  defaultText: string;
  albumRenameMode?: 'prefix' | 'rule';
  albumRenameRule?: import('./utils/batchCode').BatchRuleConfig;
  albumRenameDate?: string; // '' = always today
  usedAlbumPrefixes?: string[];
}

export interface SaveImageRequest {
  filePath: string;
  mimeType: string;
  data: Uint8Array;
  layers?: TextLayer[];
  adjustments?: ImageAdjustments;
  transform?: ImageTransform;
  keepEditableBackup?: boolean;
}

export interface ExportFolderChoice {
  folderPath: string;
  folderName: string;
}

export interface SaveImageCopyRequest {
  targetDir: string;
  fileName: string;
  sourceFilePath: string;
  mimeType?: string;
  data?: Uint8Array;
  layers?: TextLayer[];
  adjustments?: ImageAdjustments;
  transform?: ImageTransform;
  keepEditableBackup?: boolean;
}

export interface SavedEditRecord {
  fileName: string;
  layers: TextLayer[];
  adjustments?: ImageAdjustments;
  transform?: ImageTransform;
  savedAtMs: number;
  hasBackup: boolean;
}

export interface AlbumHistoryInfo {
  fileCount: number;
  totalBytes: number;
}

export interface WorkspaceRecord {
  id: string;
  folderPath: string;
  folderName: string;
  totalImages: number;
  editedCount: number;
  lastIndex: number;
  lastOpenedMs: number;
  previewThumbs: string[]; // up to 4 tiny JPEG data URLs sampled across the album
  listText: string; // saved List Text for this workspace/album
}

export interface SaveImageResult {
  ok: boolean;
  modifiedMs?: number;
  sizeBytes?: number;
  hasSessionBackup?: boolean;
  error?: string;
}

export interface ReorderImagesItem {
  id: string;
  filePath: string;
  newFileName: string;
}

export interface ReorderImagesResult {
  ok: boolean;
  renamed: Array<{
    id: string;
    oldFilePath: string;
    newFilePath: string;
    newFileName: string;
  }>;
  error?: string;
}

export interface GalleryItemSnapshot {
  id: string;
  filePath: string;
  fileName: string;
  ext: string;
  sizeBytes: number;
  status: 'untouched' | 'dirty' | 'saved';
  fileVersion: number;
  thumbUrl: string;
  rotate90?: 0 | 90 | 180 | 270;
  hasText?: boolean;
  hasBatchText?: boolean;
}

export interface VideoPhotoSyncSnapshot {
  id: string;
  fileName: string;
  imageUrl: string;
  backupUrl: string;
  hasText: boolean;
  isDirty: boolean;
  layers: TextLayer[];
  adjustments: ImageAdjustments;
  transform: ImageTransform;
  preferBackup: boolean;
}

export type VideoSyncMessage =
  | { type: 'video:request-state' }
  | {
      type: 'video:state';
      workspaceKey: string;
      folderName: string;
      photos: VideoPhotoSyncSnapshot[];
    };

export type GallerySyncMessage =
  | { type: 'gallery:request-state' }
  | {
      type: 'gallery:state';
      folderName: string;
      items: GalleryItemSnapshot[];
      currentId: string | null;
      fonts?: string[];
      albumRenameMode?: 'prefix' | 'rule';
      albumRenameRule?: import('./utils/batchCode').BatchRuleConfig;
      albumRenameDate?: string;
    }
  | {
      type: 'gallery:apply-order';
      orderedIds: string[];
      addPrefix: boolean;
      separator: '_' | '-' | ' ';
    }
  | { type: 'gallery:select-image'; imageId: string }
  | { type: 'gallery:rotate-image'; imageId: string; delta: 90 | -90 }
  | { type: 'gallery:batch-apply'; payload: unknown }
  | { type: 'gallery:batch-delete'; payload: unknown }
  | { type: 'gallery:applied'; ok: boolean; message: string };

export interface AlbumLoadResult {
  folderPath: string;
  folderName: string;
  images: AlbumImageInfo[];
  savedEdits?: Record<string, SavedEditRecord>; // keyed by lowercase fileName
}

export type UpdateState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error'
  | 'dev';

export interface UpdateStatusInfo {
  state: UpdateState;
  currentVersion: string;
  availableVersion?: string;
  progressPercent?: number;
  bytesPerSecond?: number;
  transferredBytes?: number;
  totalBytes?: number;
  message?: string;
  releaseNotes?: string;
  manual?: boolean;
}

export interface ElectronAPI {
  openAlbumDialog: () => Promise<AlbumLoadResult | null>;
  loadAlbumFolder: (folderPath: string) => Promise<AlbumLoadResult | null>;
  addImagesToAlbum: (filePaths: string[]) => Promise<AlbumImageInfo[]>;
  addBrowserFilesToAlbum?: (files: File[]) => Promise<AlbumImageInfo[]>;
  reorderImages: (items: ReorderImagesItem[]) => Promise<ReorderImagesResult>;
  openGalleryWindow: () => Promise<void>;
  sendGallerySync: (msg: GallerySyncMessage) => void;
  onGallerySync: (cb: (msg: GallerySyncMessage) => void) => () => void;
  openVideoWindow: () => Promise<void>;
  sendVideoSync: (msg: VideoSyncMessage) => void;
  onVideoSync: (cb: (msg: VideoSyncMessage) => void) => () => void;
  getInitialAlbumFolder: () => Promise<string | null>;
  getSystemFonts: () => Promise<string[]>;
  saveImageDirect: (req: SaveImageRequest) => Promise<SaveImageResult>;
  chooseExportFolder: () => Promise<ExportFolderChoice | null>;
  saveImageCopy: (req: SaveImageCopyRequest) => Promise<SaveImageResult>;
  deleteImageFile: (filePath: string) => Promise<{ ok: boolean; error?: string }>;
  restoreOriginalImage: (filePath: string) => Promise<SaveImageResult>;
  readImageBytes: (filePath: string, preferBackup: boolean) => Promise<{ bytes: Uint8Array; mimeType: string } | null>;
  revealInExplorer: (filePath: string) => Promise<void>;
  getAlbumHistoryInfo: () => Promise<AlbumHistoryInfo>;
  clearAlbumHistory: () => Promise<{ ok: boolean }>;
  listWorkspaces: () => Promise<WorkspaceRecord[]>;
  saveWorkspace: (ws: WorkspaceRecord) => Promise<void>;
  removeWorkspace: (id: string) => Promise<void>;
  setWindowTitle: (title: string) => void;
  confirmCloseReady: (canClose: boolean) => void;
  onRequestClose: (cb: () => void) => () => void;
  getPathForFile: (file: File) => string;
  inspectPath: (targetPath: string) => Promise<{ exists: boolean; isDirectory: boolean; folderPath: string; fileName?: string }>;
  getUpdateStatus: () => Promise<UpdateStatusInfo>;
  checkForUpdates: () => Promise<UpdateStatusInfo>;
  downloadUpdate: () => Promise<{ ok: boolean; error?: string }>;
  installUpdate: () => Promise<void>;
  openReleasesPage: () => Promise<void>;
  onUpdateStatus: (cb: (info: UpdateStatusInfo) => void) => () => void;
}

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}
