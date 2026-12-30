import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpCircle,
  ChevronLeft,
  CheckCircle2,
  Download,
  FolderOutput,
  FolderSearch,
  HelpCircle,
  Maximize2,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Redo2,
  Save,
  SaveAll,
  Settings,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AlbumImageInfo,
  AlbumLoadResult,
  AppSettings,
  EditHistoryEntry,
  ExportPresetOptions,
  GalleryItemSnapshot,
  ImageAdjustments,
  ImageCrop,
  ImageEditState,
  ImageTransform,
  LayerStyleTemplate,
  TextLayer,
  UpdateStatusInfo,
  WorkspaceRecord,
} from './types';
import {
  clamp,
  cloneLayers,
  createLayerId,
  createTextLayerFromTemplate,
  DEFAULT_SETTINGS,
  DEFAULT_STYLE_TEMPLATE,
  extractStyleTemplate,
  isTypingTarget,
  QUICK_STYLE_PRESETS,
  RECOMMENDED_VI_FONTS,
  StylePreset,
} from './utils/defaults';
import { buildAlbumImageUrl, renderAndEncodeImage } from './utils/canvasRenderer';
import {
  DEFAULT_ADJUSTMENTS,
  isDefaultAdjustments,
  normalizeAdjustments,
  PHOTO_COLOR_PRESETS,
} from './utils/colorPresets';
import {
  computeCropForAspectRatio,
  CROP_ASPECT_PRESETS,
  DEFAULT_TRANSFORM,
  getRotatedDimensions,
  isDefaultTransform,
  normalizeTransform,
} from './utils/imageTransform';
import { generateWorkspaceThumbs } from './utils/thumbGenerator';
import { isWebPreviewMode } from './utils/webFallback';
import { CanvasStage } from './components/CanvasStage';
import { InspectorPanel } from './components/InspectorPanel';
import { ListTextPanel } from './components/ListTextPanel';
import { Filmstrip, FilmstripFilter } from './components/Filmstrip';
import { WorkspaceHub } from './components/WorkspaceHub';
import { DeleteImageModal, SettingsModal, ShortcutsModal, UnsavedDialog } from './components/Modals';
import { ExportModal } from './components/ExportModal';
import { OnboardingModal } from './components/OnboardingModal';
import { QuickSetupModal } from './components/QuickSetupModal';
import { useAutoDraft } from './hooks/useAutoDraft';
import { useWorkspaceSync } from './hooks/useWorkspaceSync';
import { GallerySorter } from './components/GallerySorter';
import { AlbumRenameApplyConfig, AlbumRenameModal } from './components/AlbumRenameModal';
import { ApplyStyleModal, ApplyStyleOptions } from './components/ApplyStyleModal';
import { BatchTextModal } from './components/BatchTextModal';
import {
  BatchRuleConfig,
  BatchTextApplyPayload,
  BatchTextDeletePayload,
  buildBatchTextLayer,
  buildRuleFileName,
  BUILTIN_BATCH_RULES,
  generateBatchCode,
  getAlbumPrefixCode,
  getTodayDateStr,
  isBatchLayerId,
} from './utils/batchCode';
import { VideoMaker } from './components/VideoMaker';
import { VideoPhotoSource } from './utils/videoEngine';
import {
  buildCanonicalFileName,
  ensureUniqueFileNames,
  isCanonicalFileName,
  PrefixSeparator,
} from './utils/galleryOrder';

const STORAGE_SETTINGS_KEY = 'acs:settings:v1';
const STORAGE_STYLE_KEY = 'acs:default-style:v1';
const STORAGE_LIST_TEXT_KEY = 'acs:list-text:v1';
const STORAGE_LAYOUT_KEY = 'acs:layout:v1';
const STORAGE_PRESETS_KEY = 'hado:text-presets:v2';
const MAX_HISTORY = 50;

function loadStylePresets(): StylePreset[] {
  try {
    const raw = localStorage.getItem(STORAGE_PRESETS_KEY);
    if (!raw) return QUICK_STYLE_PRESETS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    return QUICK_STYLE_PRESETS;
  } catch {
    return QUICK_STYLE_PRESETS;
  }
}

function makeHistoryEntry(
  label: string,
  kind: EditHistoryEntry['kind'],
  layers: TextLayer[],
  adjustments: ImageAdjustments,
  transform: ImageTransform = DEFAULT_TRANSFORM,
  timestampMs = Date.now()
): EditHistoryEntry {
  return {
    id: `h-${timestampMs.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    label,
    timestampMs,
    kind,
    layers: cloneLayers(layers),
    adjustments: { ...adjustments },
    transform: { ...transform, crop: { ...transform.crop } },
  };
}

function stateSignature(
  layers: TextLayer[],
  adjustments: ImageAdjustments,
  transform: ImageTransform
): string {
  return JSON.stringify({ layers, adjustments, transform });
}

function shortTextSnippet(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '(trống)';
  return clean.length > 20 ? `${clean.slice(0, 20)}…` : clean;
}

interface PanelLayout {
  leftWidth: number;
  rightWidth: number;
  listInputHeight: number;
  layerPaneHeight: number;
  filmstripHeight: number;
}

const DEFAULT_LAYOUT: PanelLayout = {
  leftWidth: 244,
  rightWidth: 282,
  listInputHeight: 132,
  layerPaneHeight: 138,
  filmstripHeight: 68,
};

function loadLayout(): PanelLayout {
  try {
    const raw = localStorage.getItem(STORAGE_LAYOUT_KEY);
    if (!raw) return DEFAULT_LAYOUT;
    const p = JSON.parse(raw);
    return {
      leftWidth: clamp(Number(p.leftWidth) || DEFAULT_LAYOUT.leftWidth, 180, 560),
      rightWidth: clamp(Number(p.rightWidth) || DEFAULT_LAYOUT.rightWidth, 220, 560),
      listInputHeight: clamp(Number(p.listInputHeight) || DEFAULT_LAYOUT.listInputHeight, 82, 460),
      layerPaneHeight: clamp(Number(p.layerPaneHeight) || DEFAULT_LAYOUT.layerPaneHeight, 88, 380),
      filmstripHeight: clamp(Number(p.filmstripHeight) || DEFAULT_LAYOUT.filmstripHeight, 52, 260),
    };
  } catch {
    return DEFAULT_LAYOUT;
  }
}

interface StatusNotice {
  kind: 'idle' | 'success' | 'error' | 'info';
  text: string;
}

function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadDefaultStyle(): LayerStyleTemplate {
  try {
    const raw = localStorage.getItem(STORAGE_STYLE_KEY);
    if (!raw) return DEFAULT_STYLE_TEMPLATE;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_STYLE_TEMPLATE,
      ...parsed,
      stroke: { ...DEFAULT_STYLE_TEMPLATE.stroke, ...(parsed.stroke ?? {}) },
      shadow: { ...DEFAULT_STYLE_TEMPLATE.shadow, ...(parsed.shadow ?? {}) },
      background: { ...DEFAULT_STYLE_TEMPLATE.background, ...(parsed.background ?? {}) },
    };
  } catch {
    return DEFAULT_STYLE_TEMPLATE;
  }
}

function createEmptyEditState(): ImageEditState {
  const adj = { ...DEFAULT_ADJUSTMENTS };
  const tr = { ...DEFAULT_TRANSFORM, crop: { ...DEFAULT_TRANSFORM.crop } };
  return {
    layers: [],
    adjustments: adj,
    transform: tr,
    history: [makeHistoryEntry('Ảnh gốc ban đầu', 'origin', [], adj, tr)],
    historyIndex: 0,
    status: 'untouched',
    hasSessionBackup: false,
    fileVersion: 1,
  };
}

function layersSignature(layers: TextLayer[]): string {
  return JSON.stringify(layers);
}

export default function App() {
  const [album, setAlbum] = useState<AlbumLoadResult | null>(null);
  const [editStates, setEditStates] = useState<Record<string, ImageEditState>>({});
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [isInlineEditing, setIsInlineEditing] = useState<boolean>(false);
  const [filter, setFilter] = useState<FilmstripFilter>('all');
  const [zoom, setZoom] = useState<number>(1); // 1 = 100% Fit to view (always preserves aspect ratio)
  const [fonts, setFonts] = useState<string[]>(RECOMMENDED_VI_FONTS);
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const [defaultStyle, setDefaultStyle] = useState<LayerStyleTemplate>(loadDefaultStyle);
  const [stylePresets, setStylePresets] = useState<StylePreset[]>(loadStylePresets);
  const [lastUsedStyle, setLastUsedStyle] = useState<LayerStyleTemplate | null>(null);
  const [lastUsedColor, setLastUsedColor] = useState<ImageAdjustments | null>(null);
  const [clipboardLayer, setClipboardLayer] = useState<TextLayer | null>(null);

  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [showShortcuts, setShowShortcuts] = useState<boolean>(false);
  const [showGallery, setShowGallery] = useState<boolean>(false);
  const [showBatchModal, setShowBatchModal] = useState<boolean>(false);
  const [showExportModal, setShowExportModal] = useState<boolean>(false);
  const [showOnboarding, setShowOnboarding] = useState<boolean>(false);
  const [showQuickSetup, setShowQuickSetup] = useState<boolean>(false);
  const [missingWorkspace, setMissingWorkspace] = useState<WorkspaceRecord | null>(null);
  const [initialHasDrafts, setInitialHasDrafts] = useState<boolean>(false);
  const [albumCorruptFiles, setAlbumCorruptFiles] = useState<string[]>([]);
  const durableSettingsLoadedRef = useRef<boolean>(false);
  const [showRenameModal, setShowRenameModal] = useState<boolean>(false);
  const [showApplyStyleModal, setShowApplyStyleModal] = useState<boolean>(false);
  const [showVideoMaker, setShowVideoMaker] = useState<boolean>(false);
  const [isApplyingOrder, setIsApplyingOrder] = useState<boolean>(false);
  const [deleteImageIdx, setDeleteImageIdx] = useState<number | null>(null);
  const [showListPanel, setShowListPanel] = useState<boolean>(true);
  const [showInspector, setShowInspector] = useState<boolean>(true);
  const [inspectorTab, setInspectorTab] = useState<'text' | 'crop' | 'color' | 'history'>('text');
  const [cropAspectId, setCropAspectId] = useState<string>('free');
  const [filmstripCollapsed, setFilmstripCollapsed] = useState<boolean>(false);
  const [layout, setLayout] = useState<PanelLayout>(loadLayout);
  const [resizingSide, setResizingSide] = useState<'left' | 'right' | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceRecord[]>([]);
  const [currentThumbs, setCurrentThumbs] = useState<string[]>([]);
  const [rawListText, setRawListText] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_LIST_TEXT_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [pendingAction, setPendingAction] = useState<
    | null
    | { type: 'close' }
    | { type: 'open-dialog' }
    | { type: 'go-home' }
    | { type: 'install-update' }
    | { type: 'load-folder'; folderPath: string; targetFileName?: string }
  >(null);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatusInfo>({
    state: 'idle',
    currentVersion: __APP_VERSION__,
  });
  const [statusNotice, setStatusNotice] = useState<StatusNotice>({
    kind: 'idle',
    text: 'Sẵn sàng',
  });

  const textInputRef = useRef<HTMLTextAreaElement | null>(null);
  const statusTimerRef = useRef<number | null>(null);
  const editStatesRef = useRef(editStates);
  editStatesRef.current = editStates;
  const albumRef = useRef(album);
  albumRef.current = album;
  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const isSavingRef = useRef(isSaving);
  isSavingRef.current = isSaving;

  const pushToast = useCallback((kind: 'success' | 'error' | 'info', text: string) => {
    setStatusNotice({ kind, text });
    if (statusTimerRef.current) window.clearTimeout(statusTimerRef.current);
    const delay = kind === 'error' ? 7000 : 3800;
    statusTimerRef.current = window.setTimeout(() => {
      statusTimerRef.current = null;
      setStatusNotice({ kind: 'idle', text: 'Sẵn sàng' });
    }, delay);
  }, []);

  useEffect(() => {
    return () => {
      if (statusTimerRef.current) window.clearTimeout(statusTimerRef.current);
    };
  }, []);

  // Load installed Windows fonts, saved workspaces & auto-open album if launched with folder path
  useEffect(() => {
    window.electronAPI?.getSystemFonts().then((list) => {
      if (Array.isArray(list) && list.length > 0) {
        setFonts(list);
      }
    }).catch(() => {});

    window.electronAPI?.loadDurableSettings?.().then((bundle) => {
      if (bundle && typeof bundle === 'object') {
        if (bundle.settings && typeof bundle.settings === 'object') {
          const loaded = { ...DEFAULT_SETTINGS, ...(bundle.settings as Partial<AppSettings>) };
          setSettings(loaded);
          if (!loaded.onboardingSeen) {
            setShowOnboarding(true);
          }
        } else if (!settingsRef.current.onboardingSeen) {
          setShowOnboarding(true);
        }
        if (Array.isArray(bundle.stylePresets) && bundle.stylePresets.length > 0) {
          setStylePresets(bundle.stylePresets as StylePreset[]);
        }
      }
      durableSettingsLoadedRef.current = true;
    }).catch(() => {
      durableSettingsLoadedRef.current = true;
    });

    window.electronAPI?.listWorkspaces?.().then((list) => {
      if (Array.isArray(list)) setWorkspaces(list);
      window.electronAPI?.getWorkspaceNotices?.().then((notices) => {
        if (Array.isArray(notices) && notices.length > 0) {
          notices.forEach((n) => {
            pushToast(n.type === 'recovered' ? 'info' : 'error', n.message);
          });
        }
      }).catch(() => {});
    }).catch(() => {});

    window.electronAPI?.getInitialAlbumFolder?.().then((folderPath) => {
      if (folderPath) {
        window.electronAPI.loadAlbumFolder(folderPath).then((res) => {
          if (res && res.images.length > 0) {
            applyAlbumResult(res);
          }
        }).catch(() => {});
      }
    }).catch(() => {});

    window.electronAPI?.getUpdateStatus?.().then((st) => {
      if (st) setUpdateStatus(st);
    }).catch(() => {});
    const unsubscribeUpdate = window.electronAPI?.onUpdateStatus?.((info) => {
      setUpdateStatus(info);
      if (info.state === 'downloaded') {
        pushToast('success', `Đã tải xong bản cập nhật v${info.availableVersion}. Bấm nút cập nhật ở thanh dưới để khởi động lại.`);
      } else if (info.manual) {
        if (info.state === 'not-available') {
          pushToast('info', info.message ?? `Đang dùng phiên bản mới nhất (v${info.currentVersion}).`);
        } else if (info.state === 'error') {
          pushToast('error', info.message ?? 'Không kiểm tra được bản cập nhật.');
        } else if (info.state === 'dev') {
          pushToast('info', info.message ?? 'Chế độ phát triển không tự cập nhật.');
        }
      }
    });
    return () => {
      unsubscribeUpdate?.();
    };
  }, []);

  // Persist settings & default style (both localStorage fallback & durable settings.json)
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore
    }
    if (!durableSettingsLoadedRef.current) return;
    const t = window.setTimeout(() => {
      window.electronAPI?.saveDurableSettings?.({
        settings,
        stylePresets,
      }).catch(() => {});
    }, 300);
    return () => window.clearTimeout(t);
  }, [settings, stylePresets]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_STYLE_KEY, JSON.stringify(defaultStyle));
    } catch {
      // ignore
    }
  }, [defaultStyle]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_LIST_TEXT_KEY, rawListText);
    } catch {
      // ignore
    }
  }, [rawListText]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_LAYOUT_KEY, JSON.stringify(layout));
    } catch {
      // ignore
    }
  }, [layout]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PRESETS_KEY, JSON.stringify(stylePresets));
    } catch {
      // ignore
    }
  }, [stylePresets]);

  const startSideResize = useCallback(
    (side: 'left' | 'right', e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startX = e.clientX;
      const startW = side === 'left' ? layout.leftWidth : layout.rightWidth;
      setResizingSide(side);
      document.body.classList.add('is-resizing-col');

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        const maxW = Math.min(560, Math.round(window.innerWidth * 0.44));
        if (side === 'left') {
          const nextW = clamp(Math.round(startW + dx), 180, Math.max(260, maxW));
          setLayout((prev) => ({ ...prev, leftWidth: nextW }));
        } else {
          const nextW = clamp(Math.round(startW - dx), 220, Math.max(280, maxW));
          setLayout((prev) => ({ ...prev, rightWidth: nextW }));
        }
      };

      const onUp = () => {
        setResizingSide(null);
        document.body.classList.remove('is-resizing-col');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [layout.leftWidth, layout.rightWidth]
  );

  // Helper: flatten newlines & extra spaces so wrapped canvas captions stay linked to 1 List Text row
  const normalizeSingleLine = (s: string) => s.replace(/\s+/g, ' ').trim();

  // Single source of truth: ONLY main text layers (never batch/brand!) match List Text checkmarks.
  // Normalized to single-line so pressing Enter to wrap inside canvas/inspector keeps the green check!
  const usedTextMap = useMemo(() => {
    const map = new Map<string, number>();
    const list = album?.images ?? [];
    list.forEach((img, idx) => {
      const st = editStates[img.id];
      if (!st) return;
      st.layers.forEach((l) => {
        if (isBatchLayerId(l.id)) return;
        const norm = normalizeSingleLine(l.text);
        if (norm && !map.has(norm)) {
          map.set(norm, idx);
        }
        if (l.sourceListText) {
          const srcNorm = normalizeSingleLine(l.sourceListText);
          if (srcNorm && !map.has(srcNorm)) {
            map.set(srcNorm, idx);
          }
        }
      });
    });
    return map;
  }, [album, editStates]);

  const images = album?.images ?? [];
  const currentImage: AlbumImageInfo | null = images[currentIndex] ?? null;
  const currentEditState: ImageEditState | null = currentImage
    ? editStates[currentImage.id] ?? createEmptyEditState()
    : null;
  const currentLayers = currentEditState?.layers ?? [];
  const currentAdjustments = currentEditState?.adjustments ?? DEFAULT_ADJUSTMENTS;
  const currentTransform = currentEditState?.transform ?? DEFAULT_TRANSFORM;
  const cropAspectRatio = useMemo(() => {
    const preset = CROP_ASPECT_PRESETS.find((p) => p.id === cropAspectId);
    if (!preset || preset.ratio === null) return null;
    if (preset.ratio === -1) {
      const nw = currentEditState?.naturalWidth;
      const nh = currentEditState?.naturalHeight;
      if (!nw || !nh) return null;
      const { rotW, rotH } = getRotatedDimensions(nw, nh, currentTransform);
      return rotW / rotH;
    }
    return preset.ratio;
  }, [cropAspectId, currentEditState?.naturalWidth, currentEditState?.naturalHeight, currentTransform]);
  const currentThumbUrl = currentImage
    ? buildAlbumImageUrl(
        currentImage.filePath,
        currentEditState?.fileVersion ?? 1,
        Boolean(currentEditState?.hasSessionBackup)
      )
    : null;
  const selectedLayer = selectedLayerId
    ? currentLayers.find((l) => l.id === selectedLayerId) ?? null
    : null;

  const dirtyIndices = useMemo(() => {
    const list: number[] = [];
    images.forEach((img, idx) => {
      if (editStates[img.id]?.status === 'dirty') {
        list.push(idx);
      }
    });
    return list;
  }, [images, editStates]);

  const savedCount = useMemo(() => {
    return images.reduce((n, img) => n + (editStates[img.id]?.status === 'saved' ? 1 : 0), 0);
  }, [images, editStates]);

  const filteredIndices = useMemo(() => {
    const out: number[] = [];
    images.forEach((img, idx) => {
      const st = editStates[img.id]?.status ?? 'untouched';
      if (filter === 'all' || filter === st) {
        out.push(idx);
      }
    });
    return out;
  }, [images, editStates, filter]);

  // Update OS window title
  useEffect(() => {
    if (!album || !currentImage) {
      window.electronAPI?.setWindowTitle('Hado Album Caption');
      return;
    }
    const dirtyFlag = currentEditState?.status === 'dirty' ? ' •' : '';
    window.electronAPI?.setWindowTitle(
      `${currentImage.fileName}${dirtyFlag} (${currentIndex + 1}/${album.images.length}) — ${album.folderName} — Hado Album Caption`
    );
  }, [album, currentImage, currentIndex, currentEditState?.status]);

  // Persist current workspace snapshot (extracted hook: sends thumbs only when changed)
  useWorkspaceSync({
    album,
    savedCount,
    currentIndex,
    currentThumbs,
    rawListText,
    onUpdateWorkspaces: setWorkspaces,
  });

  // Auto-Draft crash recovery (extracted hook: persists dirty edits outside image files)
  useAutoDraft(album, editStates, initialHasDrafts);

  // Intercept window close if unsaved changes exist
  useEffect(() => {
    if (!window.electronAPI?.onRequestClose) return;
    return window.electronAPI.onRequestClose(() => {
      const hasDirty = (albumRef.current?.images ?? []).some(
        (img) => editStatesRef.current[img.id]?.status === 'dirty'
      );
      if (hasDirty) {
        setPendingAction({ type: 'close' });
      } else {
        window.electronAPI.confirmCloseReady(true);
      }
    });
  }, []);

  const ensureEditState = useCallback((id: string): ImageEditState => {
    return editStatesRef.current[id] ?? createEmptyEditState();
  }, []);

  const commitLayersWithHistory = useCallback(
    (
      imgId: string,
      nextLayers: TextLayer[],
      explicitBefore?: TextLayer[],
      label = 'Chỉnh sửa chữ',
      kind: EditHistoryEntry['kind'] = 'text',
      overrideAdj?: ImageAdjustments,
      overrideTransform?: ImageTransform
    ) => {
      setEditStates((prev) => {
        const cur = prev[imgId] ?? createEmptyEditState();
        const clonedNext = cloneLayers(nextLayers);
        const nextAdj = overrideAdj ? { ...overrideAdj } : { ...cur.adjustments };
        const nextTransform = overrideTransform
          ? normalizeTransform(overrideTransform)
          : normalizeTransform(cur.transform);
        const topEntry = cur.history[cur.historyIndex];
        const beforeLayers = explicitBefore ? cloneLayers(explicitBefore) : topEntry?.layers ?? [];
        const beforeAdj = topEntry?.adjustments ?? cur.adjustments;
        const beforeTransform = topEntry?.transform ?? cur.transform;

        if (
          stateSignature(beforeLayers, beforeAdj, beforeTransform) ===
          stateSignature(clonedNext, nextAdj, nextTransform)
        ) {
          return prev;
        }

        const trimmed = cur.history.slice(0, cur.historyIndex + 1);
        const entry = makeHistoryEntry(label, kind, clonedNext, nextAdj, nextTransform);
        trimmed.push(entry);

        const capped =
          trimmed.length > MAX_HISTORY
            ? [trimmed[0], ...trimmed.slice(trimmed.length - (MAX_HISTORY - 1))]
            : trimmed;

        const isClean =
          clonedNext.length === 0 &&
          isDefaultAdjustments(nextAdj) &&
          isDefaultTransform(nextTransform) &&
          !cur.hasSessionBackup;

        return {
          ...prev,
          [imgId]: {
            ...cur,
            layers: clonedNext,
            adjustments: nextAdj,
            transform: nextTransform,
            history: capped,
            historyIndex: capped.length - 1,
            status: isClean ? 'untouched' : 'dirty',
          },
        };
      });
    },
    []
  );

  const rawListTextRef = useRef(rawListText);
  rawListTextRef.current = rawListText;

  // Sync a single linked layer's text edit back to its exact List Text line (flattened to 1 line!)
  const syncListLineFromLayer = useCallback((oldLayer: TextLayer, newText: string) => {
    if (isBatchLayerId(oldLayer.id)) return;
    const flatNew = normalizeSingleLine(newText);
    const flatOld = normalizeSingleLine(oldLayer.text);
    const flatSrc = oldLayer.sourceListText ? normalizeSingleLine(oldLayer.sourceListText) : '';
    if (!flatNew || flatNew === flatOld) return;

    const currentRaw = rawListTextRef.current;
    if (!currentRaw.trim()) return;
    const rawLines = currentRaw.split(/\r?\n/);
    let nonEmptyIdx = 0;
    let targetRawIdx = -1;

    for (let i = 0; i < rawLines.length; i++) {
      const norm = normalizeSingleLine(rawLines[i]);
      if (!norm) continue;
      if (
        oldLayer.sourceListIndex !== undefined &&
        nonEmptyIdx === oldLayer.sourceListIndex &&
        (norm === flatOld || norm === flatSrc)
      ) {
        targetRawIdx = i;
        break;
      }
      if (targetRawIdx < 0 && (norm === flatOld || (flatSrc && norm === flatSrc))) {
        targetRawIdx = i;
      }
      nonEmptyIdx += 1;
    }

    if (targetRawIdx >= 0 && rawLines[targetRawIdx].trim() !== flatNew) {
      rawLines[targetRawIdx] = flatNew;
      setRawListText(rawLines.join('\n'));
    }
  }, []);

  // Two-way link: editing a line in List Text updates linked layer(s) on canvas/inspector immediately!
  const handleRawListTextChangeLinked = useCallback((nextRaw: string) => {
    const prevRaw = rawListTextRef.current;
    setRawListText(nextRaw);

    const oldNonEmpty = prevRaw
      .split(/\r?\n/)
      .map((s) => normalizeSingleLine(s))
      .filter(Boolean);
    const newNonEmpty = nextRaw
      .split(/\r?\n/)
      .map((s) => normalizeSingleLine(s))
      .filter(Boolean);

    if (oldNonEmpty.length === 0 || oldNonEmpty.length !== newNonEmpty.length) return;

    const changes: Array<{ idx: number; oldText: string; newText: string }> = [];
    for (let i = 0; i < oldNonEmpty.length; i++) {
      if (oldNonEmpty[i] !== newNonEmpty[i]) {
        changes.push({ idx: i, oldText: oldNonEmpty[i], newText: newNonEmpty[i] });
      }
    }
    if (changes.length === 0) return;

    setEditStates((prev) => {
      let mutated = false;
      const next = { ...prev };
      for (const [imgId, st] of Object.entries(prev)) {
        if (!st || st.layers.length === 0) continue;
        let imgChanged = false;
        const nextLayers = st.layers.map((l) => {
          if (isBatchLayerId(l.id)) return l;
          const normCur = normalizeSingleLine(l.text);
          const normSrc = l.sourceListText ? normalizeSingleLine(l.sourceListText) : '';
          for (const ch of changes) {
            const matchByIdx =
              l.sourceListIndex === ch.idx && (normCur === ch.oldText || normSrc === ch.oldText);
            const matchByText = normCur === ch.oldText || (normSrc && normSrc === ch.oldText);
            if (matchByIdx || matchByText) {
              imgChanged = true;
              return {
                ...l,
                text: ch.newText,
                sourceListIndex: ch.idx,
                sourceListText: ch.newText,
              };
            }
          }
          return l;
        });
        if (imgChanged) {
          mutated = true;
          next[imgId] = { ...st, layers: nextLayers, status: 'dirty' };
        }
      }
      return mutated ? next : prev;
    });
  }, []);

  const updateCurrentLayerLive = useCallback((layerId: string, patch: Partial<TextLayer>) => {
    const img = albumRef.current?.images[currentIndexRef.current];
    if (!img) return;
    const prevLayer = editStatesRef.current[img.id]?.layers.find((l) => l.id === layerId);
    const enrichedPatch: Partial<TextLayer> = { ...patch };
    if (typeof patch.text === 'string' && prevLayer && !isBatchLayerId(prevLayer.id)) {
      syncListLineFromLayer(prevLayer, patch.text);
      const flat = normalizeSingleLine(patch.text);
      if (flat) enrichedPatch.sourceListText = flat;
    }
    setEditStates((prev) => {
      const cur = prev[img.id] ?? createEmptyEditState();
      const nextLayers = cur.layers.map((l) => (l.id === layerId ? { ...l, ...enrichedPatch } : l));
      return {
        ...prev,
        [img.id]: {
          ...cur,
          layers: nextLayers,
          status: 'dirty',
        },
      };
    });
  }, [syncListLineFromLayer]);

  const handleUpdateLayer = useCallback(
    (layerId: string, patch: Partial<TextLayer>, commit = false, label?: string) => {
      const img = albumRef.current?.images[currentIndexRef.current];
      if (!img) return;
      const cur = ensureEditState(img.id);
      const prevLayer = cur.layers.find((l) => l.id === layerId);
      const enrichedPatch: Partial<TextLayer> = { ...patch };
      if (typeof patch.text === 'string' && prevLayer && !isBatchLayerId(prevLayer.id)) {
        syncListLineFromLayer(prevLayer, patch.text);
        const flat = normalizeSingleLine(patch.text);
        if (flat) enrichedPatch.sourceListText = flat;
      }
      const nextLayers = cur.layers.map((l) => (l.id === layerId ? { ...l, ...enrichedPatch } : l));
      const updated = nextLayers.find((l) => l.id === layerId);
      if (updated && !isBatchLayerId(updated.id) && settingsRef.current.rememberStyleForNext) {
        setLastUsedStyle(extractStyleTemplate(updated));
      }
      if (commit) {
        commitLayersWithHistory(img.id, nextLayers, cur.layers, label ?? 'Chỉnh sửa chữ', 'text');
      } else {
        setEditStates((prev) => ({
          ...prev,
          [img.id]: {
            ...(prev[img.id] ?? createEmptyEditState()),
            layers: nextLayers,
            status: 'dirty',
          },
        }));
      }
    },
    [ensureEditState, commitLayersWithHistory, syncListLineFromLayer]
  );

  const handleCommitHistory = useCallback(
    (beforeLayers?: TextLayer[], label = 'Chỉnh sửa chữ') => {
      const img = albumRef.current?.images[currentIndexRef.current];
      if (!img) return;
      const cur = ensureEditState(img.id);
      const active = cur.layers.find((l) => l.id === selectedLayerId);
      if (active && !isBatchLayerId(active.id) && settingsRef.current.rememberStyleForNext) {
        setLastUsedStyle(extractStyleTemplate(active));
      }
      commitLayersWithHistory(img.id, cur.layers, beforeLayers, label, 'text');
    },
    [ensureEditState, commitLayersWithHistory, selectedLayerId]
  );

  const handleCommitAdjustmentsHistory = useCallback(
    (label = 'Tinh chỉnh màu ảnh') => {
      const img = albumRef.current?.images[currentIndexRef.current];
      if (!img) return;
      const cur = ensureEditState(img.id);
      commitLayersWithHistory(img.id, cur.layers, undefined, label, 'color', cur.adjustments);
    },
    [ensureEditState, commitLayersWithHistory]
  );

  const handleImageDimensions = useCallback((imgId: string, width: number, height: number) => {
    setEditStates((prev) => {
      const cur = prev[imgId];
      if (cur && cur.naturalWidth === width && cur.naturalHeight === height) return prev;
      return {
        ...prev,
        [imgId]: {
          ...(cur ?? createEmptyEditState()),
          naturalWidth: width,
          naturalHeight: height,
        },
      };
    });
  }, []);

  const applyAlbumResult = useCallback(
    (result: AlbumLoadResult, targetFileName?: string) => {
      if (result.images.length === 0) {
        pushToast('info', 'Thư mục này chưa có ảnh JPG, PNG hoặc WEBP.');
        return;
      }
      const restoredStates: Record<string, ImageEditState> = {};
      let restoredCount = 0;
      if (result.savedEdits) {
        for (const img of result.images) {
          const rec = result.savedEdits[img.fileName.toLowerCase()];
          if (rec && rec.hasBackup) {
            const layers = Array.isArray(rec.layers) ? cloneLayers(rec.layers) : [];
            const adjustments = normalizeAdjustments(rec.adjustments);
            const transform = normalizeTransform(rec.transform);
            const origin = makeHistoryEntry(
              'Ảnh gốc ban đầu',
              'origin',
              [],
              DEFAULT_ADJUSTMENTS,
              DEFAULT_TRANSFORM,
              rec.savedAtMs || Date.now()
            );
            const savedEntry = makeHistoryEntry(
              'Bản đã lưu gần nhất',
              'save',
              layers,
              adjustments,
              transform,
              rec.savedAtMs || Date.now()
            );
            restoredStates[img.id] = {
              layers,
              adjustments,
              transform,
              history: [origin, savedEntry],
              historyIndex: 1,
              status: 'saved',
              hasSessionBackup: true,
              fileVersion: 1,
              savedAtMs: rec.savedAtMs,
            };
            restoredCount += 1;
          }
        }
      }

      // Restore unsaved auto-draft edits (from abrupt shutdown before hitting Save)
      let restoredDraftCount = 0;
      if (result.savedDrafts) {
        for (const img of result.images) {
          const draft = result.savedDrafts[img.fileName.toLowerCase()];
          if (!draft) continue;
          const layers = Array.isArray(draft.layers) ? cloneLayers(draft.layers) : [];
          const adjustments = normalizeAdjustments(draft.adjustments);
          const transform = normalizeTransform(draft.transform);
          const draftEntry = makeHistoryEntry(
            'Khôi phục bản nháp chưa lưu',
            'text',
            layers,
            adjustments,
            transform,
            draft.updatedAtMs || Date.now()
          );
          const existing = restoredStates[img.id];
          if (existing) {
            restoredStates[img.id] = {
              ...existing,
              layers,
              adjustments,
              transform,
              history: [...existing.history, draftEntry],
              historyIndex: existing.history.length,
              status: 'dirty',
            };
          } else {
            const origin = makeHistoryEntry(
              'Ảnh gốc ban đầu',
              'origin',
              [],
              DEFAULT_ADJUSTMENTS,
              DEFAULT_TRANSFORM,
              draft.updatedAtMs || Date.now()
            );
            restoredStates[img.id] = {
              layers,
              adjustments,
              transform,
              history: [origin, draftEntry],
              historyIndex: 1,
              status: 'dirty',
              hasSessionBackup: false,
              fileVersion: 1,
            };
          }
          restoredDraftCount += 1;
        }
      }
      setInitialHasDrafts(restoredDraftCount > 0);
      setAlbumCorruptFiles(result.crashReport?.corruptImageFiles ?? []);
      const wsId = result.folderPath.toLowerCase();
      const existingWs = workspaces.find((w) => w.id === wsId);
      if (existingWs && existingWs.listText) {
        setRawListText(existingWs.listText);
      }

      setAlbum(result);
      setEditStates(restoredStates);
      setFilter('all');
      setZoom(1);
      setIsInlineEditing(false);
      let startIdx = 0;
      if (targetFileName) {
        const found = result.images.findIndex(
          (im) => im.fileName.toLowerCase() === targetFileName.toLowerCase()
        );
        if (found >= 0) startIdx = found;
      } else if (existingWs && existingWs.lastIndex >= 0 && existingWs.lastIndex < result.images.length) {
        startIdx = existingWs.lastIndex;
      }
      setCurrentIndex(startIdx);
      const startLayers = (restoredStates[result.images[startIdx]?.id]?.layers ?? []).filter(
        (l) => !isBatchLayerId(l.id)
      );
      setSelectedLayerId(startLayers.length > 0 ? startLayers[startLayers.length - 1].id : null);

      // Generate up to 4 lightweight preview thumbs sampled across the album
      setCurrentThumbs(existingWs?.previewThumbs ?? []);
      generateWorkspaceThumbs(result.images, 4).then((thumbs) => {
        if (thumbs.length > 0) setCurrentThumbs(thumbs);
      }).catch(() => {});

      if (restoredCount > 0) {
        pushToast(
          'success',
          `Đã mở "${result.folderName}" (${result.images.length} ảnh — khôi phục ${restoredCount} ảnh sửa được chữ).`
        );
      } else {
        pushToast('success', `Đã mở "${result.folderName}" (${result.images.length} ảnh).`);
      }

      if (restoredDraftCount > 0) {
        pushToast(
          'info',
          `Đã khôi phục ${restoredDraftCount} ảnh bản nháp chưa lưu từ phiên làm việc trước.`
        );
      }

      // Auto-rename photos to single canonical syntax DD-MM-YYYY-<CODE>-<STT> upon opening workspace
      const needsCanonicalRename = result.images.some(
        (im) => !isCanonicalFileName(im.fileName, result.folderPath)
      );
      if (needsCanonicalRename) {
        const desired = ensureUniqueFileNames(
          result.images.map((im, idx) =>
            buildCanonicalFileName(result.folderPath, im.fileName, idx, result.images.length)
          )
        );
        const itemsToRename = result.images.map((im, idx) => ({
          id: im.id,
          filePath: im.filePath,
          newFileName: desired[idx],
        }));
        window.electronAPI
          .reorderImages(itemsToRename)
          .then((renRes) => {
            if (!renRes.ok) return;
            const renameMap = new Map(renRes.renamed.map((r) => [r.id, r]));
            const changed = renRes.renamed.filter((r) => r.oldFilePath !== r.newFilePath).length;
            if (changed === 0) return;
            setAlbum((prev) => {
              if (!prev || prev.folderPath !== result.folderPath) return prev;
              return {
                ...prev,
                images: prev.images.map((im) => {
                  const r = renameMap.get(im.id);
                  return r ? { ...im, filePath: r.newFilePath, fileName: r.newFileName } : im;
                }),
              };
            });
            pushToast('info', `Đã tự đổi tên ${changed} ảnh theo quy tắc DD-MM-YYYY-MÃ-STT.`);
          })
          .catch(() => {});
      }

      const report = result.crashReport;
      if (report) {
        if (report.recoveredReorderFiles.length > 0) {
          pushToast(
            'info',
            `Đã khôi phục tên cho ${report.recoveredReorderFiles.length} ảnh từ lần sắp xếp bị gián đoạn trước đó.`
          );
        }
        if (report.removedTempFiles.length > 0) {
          pushToast(
            'info',
            `Đã dọn ${report.removedTempFiles.length} file tạm còn sót do lần tắt máy đột ngột.`
          );
        }
        if (report.corruptImageFiles.length > 0) {
          const preview = report.corruptImageFiles.slice(0, 3).join(', ');
          const extra =
            report.corruptImageFiles.length > 3
              ? ` (+${report.corruptImageFiles.length - 3} ảnh khác)`
              : '';
          pushToast(
            'error',
            `Cảnh báo: phát hiện ${report.corruptImageFiles.length} ảnh bị hỏng/0 byte: ${preview}${extra}`
          );
        }
      }
    },
    [pushToast, workspaces]
  );

  const performOpenDialog = useCallback(async () => {
    const result = await window.electronAPI.openAlbumDialog();
    if (result) applyAlbumResult(result, result.targetFileName);
  }, [applyAlbumResult]);

  const handleOpenWorkspace = useCallback(
    async (ws: WorkspaceRecord) => {
      const res = await window.electronAPI.loadAlbumFolder(ws.folderPath);
      if (res && res.images.length > 0) {
        applyAlbumResult(res);
        return;
      }
      if (isWebPreviewMode() && ws.folderPath.startsWith('web://')) {
        pushToast('info', `Trình duyệt cần cấp quyền lại cho thư mục "${ws.folderName}".`);
        await performOpenDialog();
        return;
      }
      // Folder was moved or renamed -> open relocate modal so user can point to the new path
      setMissingWorkspace(ws);
    },
    [applyAlbumResult, performOpenDialog, pushToast]
  );

  const handleRelocateWorkspace = useCallback(
    async (oldWs: WorkspaceRecord) => {
      const result = await window.electronAPI.openAlbumDialog();
      if (!result || result.images.length === 0) return;

      const newWsId = result.folderPath.toLowerCase();
      const migrated: WorkspaceRecord = {
        ...oldWs,
        id: newWsId,
        folderPath: result.folderPath,
        folderName: result.folderName,
        totalImages: result.images.length,
        lastIndex: Math.min(Math.max(0, oldWs.lastIndex), Math.max(0, result.images.length - 1)),
        lastOpenedMs: Date.now(),
      };

      if (oldWs.id !== newWsId) {
        await window.electronAPI?.removeWorkspace?.(oldWs.id).catch(() => {});
      }
      await window.electronAPI?.saveWorkspace?.(migrated).catch(() => {});
      setWorkspaces((prev) => [
        migrated,
        ...prev.filter((w) => w.id !== oldWs.id && w.id !== newWsId),
      ]);
      if (oldWs.listText) {
        setRawListText(oldWs.listText);
      }
      setMissingWorkspace(null);
      applyAlbumResult(result, result.targetFileName);
      pushToast('success', `Đã cập nhật đường dẫn mới cho Workspace "${result.folderName}".`);
    },
    [applyAlbumResult, pushToast]
  );

  const handleRemoveWorkspace = useCallback(
    async (id: string) => {
      setWorkspaces((prev) => prev.filter((w) => w.id !== id));
      await window.electronAPI?.removeWorkspace?.(id).catch(() => {});
      pushToast('info', 'Đã xoá khỏi Workspace gần đây (ảnh gốc không bị ảnh hưởng).');
    },
    [pushToast]
  );

  const requestGoHome = useCallback(() => {
    if (!albumRef.current) return;
    const hasDirty = (albumRef.current?.images ?? []).some(
      (img) => editStatesRef.current[img.id]?.status === 'dirty'
    );
    if (hasDirty) {
      setPendingAction({ type: 'go-home' });
    } else {
      setAlbum(null);
      setSelectedLayerId(null);
      setIsInlineEditing(false);
    }
  }, []);

  const performLoadFolder = useCallback(
    async (folderPath: string, targetFileName?: string) => {
      const result = await window.electronAPI.loadAlbumFolder(folderPath);
      if (result) applyAlbumResult(result, targetFileName);
    },
    [applyAlbumResult]
  );

  const requestOpenAlbum = useCallback(() => {
    const hasDirty = (albumRef.current?.images ?? []).some(
      (img) => editStatesRef.current[img.id]?.status === 'dirty'
    );
    if (hasDirty) {
      setPendingAction({ type: 'open-dialog' });
    } else {
      performOpenDialog();
    }
  }, [performOpenDialog]);

  const videoPhotoSources: VideoPhotoSource[] = useMemo(() => {
    if (!album) return [];
    return album.images.map((img) => {
      const st = editStates[img.id];
      const version = st?.fileVersion ?? 1;
      const layers = st?.layers ?? [];
      return {
        id: img.id,
        fileName: img.fileName,
        imageUrl: buildAlbumImageUrl(img.filePath, version, false),
        backupUrl: buildAlbumImageUrl(img.filePath, version, Boolean(st?.hasSessionBackup)),
        hasText: layers.some((l) => !isBatchLayerId(l.id)),
        isDirty: st?.status === 'dirty',
        layers,
        adjustments: st?.adjustments ?? DEFAULT_ADJUSTMENTS,
        transform: st?.transform ?? DEFAULT_TRANSFORM,
        preferBackup: Boolean(st?.hasSessionBackup),
      };
    });
  }, [album, editStates]);

  // Sync live video sources to any open standalone Video Maker window
  useEffect(() => {
    window.electronAPI.sendVideoSync({
      type: 'video:state',
      workspaceKey: album?.folderPath ?? '',
      folderName: album?.folderName ?? '',
      photos: videoPhotoSources,
    });
  }, [album?.folderPath, album?.folderName, videoPhotoSources]);

  useEffect(() => {
    const unsub = window.electronAPI.onVideoSync((msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'video:request-state') {
        const curAlbum = albumRef.current;
        const curImages = curAlbum?.images ?? [];
        window.electronAPI.sendVideoSync({
          type: 'video:state',
          workspaceKey: curAlbum?.folderPath ?? '',
          folderName: curAlbum?.folderName ?? '',
          photos: curImages.map((img) => {
            const st = editStatesRef.current[img.id];
            const version = st?.fileVersion ?? 1;
            const layers = st?.layers ?? [];
            return {
              id: img.id,
              fileName: img.fileName,
              imageUrl: buildAlbumImageUrl(img.filePath, version, false),
              backupUrl: buildAlbumImageUrl(img.filePath, version, Boolean(st?.hasSessionBackup)),
              hasText: layers.some((l) => !isBatchLayerId(l.id)),
              isDirty: st?.status === 'dirty',
              layers,
              adjustments: st?.adjustments ?? DEFAULT_ADJUSTMENTS,
              transform: st?.transform ?? DEFAULT_TRANSFORM,
              preferBackup: Boolean(st?.hasSessionBackup),
            };
          }),
        });
      }
    });
    return unsub;
  }, []);

  const handleOpenVideoWindow = useCallback(async () => {
    await window.electronAPI.openVideoWindow();
    setShowVideoMaker(false);
  }, []);

  const galleryItems: GalleryItemSnapshot[] = useMemo(() => {
    if (!album) return [];
    return album.images.map((img) => {
      const st = editStates[img.id];
      const version = st?.fileVersion ?? 1;
      return {
        id: img.id,
        filePath: img.filePath,
        fileName: img.fileName,
        ext: img.ext,
        sizeBytes: img.sizeBytes,
        status: st?.status ?? 'untouched',
        fileVersion: version,
        thumbUrl: buildAlbumImageUrl(img.filePath, version, false),
        rotate90: st?.transform.rotate90 ?? 0,
        hasText: Boolean(st && st.layers.some((l) => !isBatchLayerId(l.id))),
        hasBatchText: Boolean(st && st.layers.some((l) => isBatchLayerId(l.id))),
      };
    });
  }, [album, editStates]);

  const handleApplyGalleryOrder = useCallback(
    async (
      orderedIds: string[],
      addPrefix: boolean,
      separator: PrefixSeparator,
      override?: { mode: 'prefix' | 'rule'; rule: BatchRuleConfig; dateStr: string }
    ) => {
      const curAlbum = albumRef.current;
      if (!curAlbum || orderedIds.length === 0) return;

      const byId = new Map(curAlbum.images.map((i) => [i.id, i]));
      const ordered = orderedIds
        .map((id) => byId.get(id))
        .filter((x): x is AlbumImageInfo => Boolean(x));
      if (ordered.length === 0) return;

      const desiredNames = ensureUniqueFileNames(
        ordered.map((img, idx) =>
          buildCanonicalFileName(curAlbum.folderPath, img.fileName, idx, ordered.length)
        )
      );
      void addPrefix;
      void separator;
      void override;

      setIsApplyingOrder(true);
      try {
        const res = await window.electronAPI.reorderImages(
          ordered.map((img, idx) => ({
            id: img.id,
            filePath: img.filePath,
            newFileName: desiredNames[idx],
          }))
        );
        if (!res.ok) {
          const msg = `Lỗi sắp xếp: ${res.error ?? 'Không rõ nguyên nhân'}`;
          pushToast('error', msg);
          window.electronAPI.sendGallerySync({ type: 'gallery:applied', ok: false, message: msg });
          return;
        }

        const renameMap = new Map(res.renamed.map((r) => [r.id, r]));
        const prevCurrentId = curAlbum.images[currentIndexRef.current]?.id ?? null;
        const nextImages = ordered.map((img) => {
          const r = renameMap.get(img.id);
          if (!r) return img;
          return {
            ...img,
            filePath: r.newFilePath,
            fileName: r.newFileName,
          };
        });

        const changedCount = res.renamed.filter(
          (r) => r.oldFilePath !== r.newFilePath || byId.get(r.id)?.fileName !== r.newFileName
        ).length;

        setAlbum((prev) => (prev ? { ...prev, images: nextImages } : prev));
        setEditStates((prev) => {
          const next = { ...prev };
          for (const r of res.renamed) {
            const oldImg = byId.get(r.id);
            if (oldImg && (r.oldFilePath !== r.newFilePath || oldImg.fileName !== r.newFileName)) {
              const st = next[r.id];
              if (st) next[r.id] = { ...st, fileVersion: st.fileVersion + 1 };
            }
          }
          return next;
        });

        if (prevCurrentId) {
          const nextIdx = nextImages.findIndex((i) => i.id === prevCurrentId);
          if (nextIdx >= 0) setCurrentIndex(nextIdx);
        }

        const msg =
          changedCount > 0
            ? `Đã sắp xếp ${nextImages.length} ảnh & đổi tên ${changedCount} file.`
            : `Đã cập nhật thứ tự ${nextImages.length} ảnh.`;
        pushToast('success', msg);
        window.electronAPI.sendGallerySync({ type: 'gallery:applied', ok: true, message: msg });
      } finally {
        setIsApplyingOrder(false);
      }
    },
    [pushToast]
  );

  // Sync live album state to any open standalone Gallery window
  useEffect(() => {
    window.electronAPI.sendGallerySync({
      type: 'gallery:state',
      folderName: album?.folderName ?? '',
      items: galleryItems,
      currentId: album?.images[currentIndex]?.id ?? null,
      fonts: fonts,
      albumRenameMode: settings.albumRenameMode ?? 'prefix',
      albumRenameRule: settings.albumRenameRule,
      albumRenameDate: settings.albumRenameDate ?? '',
    });
  }, [album, galleryItems, currentIndex, fonts, settings.albumRenameMode, settings.albumRenameRule, settings.albumRenameDate]);

  const handleOpenGalleryWindow = useCallback(async () => {
    await window.electronAPI.openGalleryWindow();
    setShowGallery(false);
  }, []);

  const handleRemoveImageFromAlbum = useCallback(
    (targetIdx: number, notify = true) => {
      const curAlbum = albumRef.current;
      if (!curAlbum) return;
      const target = curAlbum.images[targetIdx];
      if (!target) return;

      const remaining = curAlbum.images.filter((_, i) => i !== targetIdx);
      setAlbum((prev) => (prev ? { ...prev, images: remaining } : prev));
      setEditStates((prev) => {
        const next = { ...prev };
        delete next[target.id];
        return next;
      });
      setIsInlineEditing(false);
      setSelectedLayerId(null);
      setCurrentIndex((prevIdx) => {
        if (remaining.length === 0) return 0;
        if (targetIdx < prevIdx) return prevIdx - 1;
        return Math.min(prevIdx, remaining.length - 1);
      });
      if (notify) {
        pushToast('info', `Đã bỏ ${target.fileName} khỏi album.`);
      }
    },
    [pushToast]
  );

  const handleDeleteImageFile = useCallback(
    async (targetIdx: number) => {
      const curAlbum = albumRef.current;
      if (!curAlbum) return;
      const target = curAlbum.images[targetIdx];
      if (!target) return;

      const res = await window.electronAPI.deleteImageFile(target.filePath);
      if (!res.ok) {
        pushToast('error', `Không xoá được ${target.fileName}: ${res.error}`);
        return;
      }
      handleRemoveImageFromAlbum(targetIdx, false);
      pushToast('success', `Đã xoá ảnh ${target.fileName}.`);
    },
    [handleRemoveImageFromAlbum, pushToast]
  );

  const handleAddImagesToAlbum = useCallback(
    async (files: FileList) => {
      const curAlbum = albumRef.current;
      if (!curAlbum || !files || files.length === 0) return;

      let added: AlbumImageInfo[] = [];
      if (typeof window.electronAPI.addBrowserFilesToAlbum === 'function') {
        added = await window.electronAPI.addBrowserFilesToAlbum(Array.from(files));
      } else {
        const paths = Array.from(files)
          .map((f) => window.electronAPI.getPathForFile(f))
          .filter(Boolean);
        if (paths.length > 0) {
          added = await window.electronAPI.addImagesToAlbum(paths);
        }
      }

      if (added.length === 0) {
        pushToast('info', 'Không có ảnh mới hợp lệ (JPG, PNG, WEBP) để thêm vào album.');
        return;
      }

      const firstNewIndex = curAlbum.images.length;
      setAlbum((prev) =>
        prev ? { ...prev, images: [...prev.images, ...added] } : prev
      );
      setEditStates((prev) => {
        const next = { ...prev };
        for (const img of added) {
          if (!next[img.id]) next[img.id] = createEmptyEditState();
        }
        return next;
      });
      setFilter('all');
      setCurrentIndex(firstNewIndex);
      setSelectedLayerId(null);
      setIsInlineEditing(false);
      pushToast('success', `Đã thêm ${added.length} ảnh vào album.`);
    },
    [pushToast]
  );

  const handleDropFiles = useCallback(
    async (files: FileList) => {
      const first = files[0];
      if (!first) return;
      const filePath = window.electronAPI.getPathForFile(first);
      if (!filePath) return;
      const info = await window.electronAPI.inspectPath(filePath);
      if (!info.exists) return;

      const hasDirty = (albumRef.current?.images ?? []).some(
        (img) => editStatesRef.current[img.id]?.status === 'dirty'
      );
      const targetFile = info.isDirectory ? undefined : info.fileName;
      if (hasDirty) {
        setPendingAction({
          type: 'load-folder',
          folderPath: info.folderPath,
          targetFileName: targetFile,
        });
      } else {
        performLoadFolder(info.folderPath, targetFile);
      }
    },
    [performLoadFolder]
  );

  const saveImageAtIndex = useCallback(
    async (idx: number, silent = false): Promise<boolean> => {
      const curAlbum = albumRef.current;
      if (!curAlbum) return false;
      const img = curAlbum.images[idx];
      if (!img) return false;
      const st = editStatesRef.current[img.id];
      if (!st) return false;

      // If all text layers, color edits AND crop/rotate were cleared on a photo with a backup, restore original cleanly
      const hasColor = !isDefaultAdjustments(st.adjustments);
      const hasTransform = !isDefaultTransform(st.transform);
      if (st.layers.length === 0 && !hasColor && !hasTransform && st.hasSessionBackup) {
        const res = await window.electronAPI.restoreOriginalImage(img.filePath);
        if (!res.ok) {
          pushToast('error', `Lỗi khôi phục ${img.fileName}: ${res.error}`);
          return false;
        }
        setEditStates((prev) => {
          const c = prev[img.id] ?? createEmptyEditState();
          return {
            ...prev,
            [img.id]: {
              ...c,
              adjustments: { ...DEFAULT_ADJUSTMENTS },
              transform: { ...DEFAULT_TRANSFORM, crop: { ...DEFAULT_TRANSFORM.crop } },
              status: 'untouched',
              hasSessionBackup: false,
              fileVersion: c.fileVersion + 1,
            },
          };
        });
        if (!silent) pushToast('info', `Đã khôi phục gốc ${img.fileName}`);
        return true;
      }

      const rendered = await renderAndEncodeImage(
        img.filePath,
        img.ext,
        st.hasSessionBackup,
        st.layers,
        settingsRef.current.jpegQuality,
        st.adjustments,
        st.transform
      );
      if (!rendered.ok) {
        pushToast('error', `Không xuất được ${img.fileName}: ${rendered.error}`);
        return false;
      }

      const saveRes = await window.electronAPI.saveImageDirect({
        filePath: img.filePath,
        mimeType: rendered.mimeType,
        data: rendered.data,
        layers: st.layers,
        adjustments: hasColor ? st.adjustments : undefined,
        transform: hasTransform ? st.transform : undefined,
        keepEditableBackup: settingsRef.current.keepEditableBackup,
      });

      if (!saveRes.ok) {
        window.electronAPI?.writeLog?.('ERROR', 'save-image', `${img.fileName}: ${saveRes.error}`);
        pushToast('error', `Lỗi lưu ${img.fileName}: ${saveRes.error}`);
        return false;
      }

      setEditStates((prev) => {
        const c = prev[img.id] ?? createEmptyEditState();
        const trimmed = c.history.slice(0, c.historyIndex + 1);
        const savedEntry = makeHistoryEntry('Đã lưu trực tiếp', 'save', c.layers, c.adjustments, c.transform);
        const nextHistory =
          trimmed.length > 0 && trimmed[trimmed.length - 1].kind === 'save'
            ? [...trimmed.slice(0, -1), savedEntry]
            : [...trimmed, savedEntry];
        const capped =
          nextHistory.length > MAX_HISTORY
            ? [nextHistory[0], ...nextHistory.slice(nextHistory.length - (MAX_HISTORY - 1))]
            : nextHistory;
        return {
          ...prev,
          [img.id]: {
            ...c,
            history: capped,
            historyIndex: capped.length - 1,
            status: 'saved',
            hasSessionBackup: Boolean(saveRes.hasSessionBackup),
            fileVersion: c.fileVersion + 1,
            savedAtMs: Date.now(),
          },
        };
      });

      if (!silent) {
        pushToast('success', `Đã lưu trực tiếp ${img.fileName}`);
      }
      return true;
    },
    [pushToast]
  );

  const handleSaveCurrent = useCallback(async () => {
    if (!currentImage || isSavingRef.current) return;
    const st = editStatesRef.current[currentImage.id];
    const hasColor = !isDefaultAdjustments(st?.adjustments);
    const hasTransform = !isDefaultTransform(st?.transform);
    if (!st || (st.layers.length === 0 && !hasColor && !hasTransform && !st.hasSessionBackup)) {
      pushToast('info', 'Ảnh này chưa có thay đổi nào để lưu.');
      return;
    }
    setIsSaving(true);
    try {
      await saveImageAtIndex(currentIndexRef.current, false);
    } finally {
      setIsSaving(false);
    }
  }, [currentImage, saveImageAtIndex, pushToast]);

  const handleSaveAllDirty = useCallback(async (): Promise<boolean> => {
    const curAlbum = albumRef.current;
    if (!curAlbum || isSavingRef.current) return false;
    const indices: number[] = [];
    curAlbum.images.forEach((im, idx) => {
      if (editStatesRef.current[im.id]?.status === 'dirty') indices.push(idx);
    });
    if (indices.length === 0) {
      pushToast('info', 'Không có ảnh nào chưa lưu.');
      return true;
    }

    setIsSaving(true);
    let okCount = 0;
    try {
      for (const idx of indices) {
        const ok = await saveImageAtIndex(idx, true);
        if (ok) okCount += 1;
      }
      if (okCount === indices.length) {
        pushToast('success', `Đã lưu thành công ${okCount} ảnh.`);
        return true;
      }
      pushToast('error', `Đã lưu ${okCount}/${indices.length} ảnh (một số ảnh bị lỗi).`);
      return false;
    } finally {
      setIsSaving(false);
    }
  }, [saveImageAtIndex, pushToast]);

  const navigateToIndex = useCallback(
    async (targetIdx: number) => {
      const curAlbum = albumRef.current;
      if (!curAlbum) return;
      const bounded = clamp(targetIdx, 0, curAlbum.images.length - 1);
      const fromIdx = currentIndexRef.current;
      if (bounded === fromIdx) return;

      setIsInlineEditing(false);
      // Optional auto-save on navigate
      if (settingsRef.current.autoSaveOnNavigate) {
        const fromImg = curAlbum.images[fromIdx];
        if (fromImg && editStatesRef.current[fromImg.id]?.status === 'dirty') {
          setIsSaving(true);
          try {
            await saveImageAtIndex(fromIdx, true);
          } finally {
            setIsSaving(false);
          }
        }
      }

      setCurrentIndex(bounded);
      const nextImg = curAlbum.images[bounded];
      const nextLayers = (editStatesRef.current[nextImg.id]?.layers ?? []).filter(
        (l) => !isBatchLayerId(l.id)
      );
      setSelectedLayerId(
        nextLayers.length > 0 ? nextLayers[nextLayers.length - 1].id : null
      );
    },
    [saveImageAtIndex]
  );

  const handleRotateImageById = useCallback(
    (imageId: string, delta: -90 | 90) => {
      const cur = ensureEditState(imageId);
      const nextRot = ((((cur.transform.rotate90 + delta) % 360) + 360) % 360) as 0 | 90 | 180 | 270;
      const nextTransform: ImageTransform = {
        ...cur.transform,
        rotate90: nextRot,
        crop: { x: 0, y: 0, w: 1, h: 1 },
      };
      commitLayersWithHistory(
        imageId,
        cur.layers,
        undefined,
        delta < 0 ? 'Xoay trái 90°' : 'Xoay phải 90°',
        'crop',
        cur.adjustments,
        nextTransform
      );
    },
    [ensureEditState, commitLayersWithHistory]
  );

  const handleBatchApplyText = useCallback(
    (payload: BatchTextApplyPayload) => {
      const curAlbum = albumRef.current;
      if (!curAlbum) return;
      const byId = new Map(curAlbum.images.map((i) => [i.id, i]));
      const ordered = payload.orderedIds
        .map((id) => byId.get(id))
        .filter((x): x is AlbumImageInfo => Boolean(x));

      const targets: Array<{ img: AlbumImageInfo; albumIdx: number }> = [];
      ordered.forEach((img, idx) => {
        const st = editStatesRef.current[img.id];
        const hasRegularText = Boolean(st && st.layers.some((l) => !isBatchLayerId(l.id)));
        if (
          payload.scope === 'all' ||
          (payload.scope === 'has-text' && hasRegularText) ||
          (payload.scope === 'no-text' && !hasRegularText)
        ) {
          targets.push({ img, albumIdx: idx });
        }
      });

      if (targets.length === 0) {
        pushToast('info', 'Không có ảnh nào thuộc phạm vi đã chọn.');
        return;
      }

      const totalForPad =
        payload.rule.seqMode === 'album'
          ? payload.rule.startNumber + ordered.length - 1
          : payload.rule.startNumber + targets.length - 1;

      targets.forEach(({ img, albumIdx }, i) => {
        const seqNum =
          payload.rule.seqMode === 'album'
            ? payload.rule.startNumber + albumIdx
            : payload.rule.startNumber + i;
        const code = generateBatchCode(payload.rule, payload.dateStr, seqNum, totalForPad);
        if (!code) return;

        const cur = ensureEditState(img.id);
        const keptLayers = payload.replaceExistingBatch
          ? cur.layers.filter((l) => !isBatchLayerId(l.id))
          : cur.layers;
        const newLayer = buildBatchTextLayer(code, payload.style);
        commitLayersWithHistory(
          img.id,
          [...keptLayers, newLayer],
          cur.layers,
          `Đánh mã "${code}"`,
          'text'
        );
      });

      const msg = `Đã thêm mã / brand hàng loạt cho ${targets.length} ảnh.`;
      pushToast('success', msg);
      window.electronAPI.sendGallerySync({ type: 'gallery:applied', ok: true, message: msg });
    },
    [ensureEditState, commitLayersWithHistory, pushToast]
  );

  const handleBatchDeleteText = useCallback(
    (payload: BatchTextDeletePayload) => {
      const curAlbum = albumRef.current;
      if (!curAlbum) return;
      const byId = new Map(curAlbum.images.map((i) => [i.id, i]));
      const ordered = payload.orderedIds
        .map((id) => byId.get(id))
        .filter((x): x is AlbumImageInfo => Boolean(x));

      let affected = 0;
      for (const img of ordered) {
        const st = editStatesRef.current[img.id];
        if (!st || st.layers.length === 0) continue;
        const hasRegularText = st.layers.some((l) => !isBatchLayerId(l.id));
        const inScope =
          payload.scope === 'all' ||
          (payload.scope === 'has-text' && hasRegularText) ||
          (payload.scope === 'no-text' && !hasRegularText);
        if (!inScope) continue;

        const nextLayers = payload.deleteAllLayers
          ? []
          : st.layers.filter((l) => !isBatchLayerId(l.id));
        if (nextLayers.length === st.layers.length) continue;

        commitLayersWithHistory(
          img.id,
          nextLayers,
          st.layers,
          payload.deleteAllLayers ? 'Xoá toàn bộ chữ' : 'Xoá mã hàng loạt',
          'text'
        );
        affected += 1;
      }

      const msg =
        affected > 0
          ? `Đã xoá chữ hàng loạt trên ${affected} ảnh.`
          : 'Không tìm thấy lớp mã nào để xoá trong phạm vi đã chọn.';
      pushToast(affected > 0 ? 'success' : 'info', msg);
      window.electronAPI.sendGallerySync({ type: 'gallery:applied', ok: true, message: msg });
    },
    [commitLayersWithHistory, pushToast]
  );

  useEffect(() => {
    const unsub = window.electronAPI.onGallerySync((msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'gallery:request-state') {
        const curAlbum = albumRef.current;
        const curImages = curAlbum?.images ?? [];
        window.electronAPI.sendGallerySync({
          type: 'gallery:state',
          folderName: curAlbum?.folderName ?? '',
          fonts: fonts,
          albumRenameMode: settingsRef.current.albumRenameMode ?? 'prefix',
          albumRenameRule: settingsRef.current.albumRenameRule,
          albumRenameDate: settingsRef.current.albumRenameDate ?? '',
          items: curImages.map((img) => {
            const st = editStatesRef.current[img.id];
            const version = st?.fileVersion ?? 1;
            return {
              id: img.id,
              filePath: img.filePath,
              fileName: img.fileName,
              ext: img.ext,
              sizeBytes: img.sizeBytes,
              status: st?.status ?? 'untouched',
              fileVersion: version,
              thumbUrl: buildAlbumImageUrl(img.filePath, version, false),
              rotate90: st?.transform.rotate90 ?? 0,
              hasText: Boolean(st && st.layers.some((l) => !isBatchLayerId(l.id))),
              hasBatchText: Boolean(st && st.layers.some((l) => isBatchLayerId(l.id))),
            };
          }),
          currentId: curImages[currentIndexRef.current]?.id ?? null,
        });
      } else if (msg.type === 'gallery:apply-order') {
        handleApplyGalleryOrder(msg.orderedIds, msg.addPrefix, msg.separator);
      } else if (msg.type === 'gallery:select-image') {
        const curAlbum = albumRef.current;
        const idx = curAlbum?.images.findIndex((i) => i.id === msg.imageId) ?? -1;
        if (idx >= 0) {
          navigateToIndex(idx);
        }
      } else if (msg.type === 'gallery:rotate-image') {
        handleRotateImageById(msg.imageId, msg.delta);
      } else if (msg.type === 'gallery:batch-apply') {
        handleBatchApplyText(msg.payload as BatchTextApplyPayload);
      } else if (msg.type === 'gallery:batch-delete') {
        handleBatchDeleteText(msg.payload as BatchTextDeletePayload);
      }
    });
    return unsub;
  }, [handleApplyGalleryOrder, handleRotateImageById, handleBatchApplyText, handleBatchDeleteText, navigateToIndex, fonts]);

  const handlePrev = useCallback(() => {
    navigateToIndex(currentIndexRef.current - 1);
  }, [navigateToIndex]);

  const handleNext = useCallback(() => {
    navigateToIndex(currentIndexRef.current + 1);
  }, [navigateToIndex]);

  const handleSaveAsAlbum = useCallback(() => {
    const curAlbum = albumRef.current;
    if (!curAlbum || curAlbum.images.length === 0 || isSavingRef.current) return;
    setShowExportModal(true);
  }, []);

  const executeExportAlbum = useCallback(
    async (options: ExportPresetOptions) => {
      setShowExportModal(false);
      const curAlbum = albumRef.current;
      if (!curAlbum || curAlbum.images.length === 0 || isSavingRef.current) return;

      let dest: { folderPath: string; folderName: string } | null = null;
      try {
        dest = await window.electronAPI.chooseExportFolder();
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Không chọn được thư mục lưu.');
        return;
      }
      if (!dest) return;

      const wm =
        options.includeWatermark && settingsRef.current.watermark?.dataUrl
          ? { ...settingsRef.current.watermark, enabled: true }
          : null;
      const keepEmbedded = !options.cleanOutput && settingsRef.current.keepEditableBackup;

      setIsSaving(true);
      let okCount = 0;
      const total = curAlbum.images.length;
      try {
        for (let i = 0; i < total; i += 1) {
          const img = curAlbum.images[i];
          const st = editStatesRef.current[img.id];
          pushToast('info', `Đang xuất ${i + 1}/${total}: ${img.fileName}`);

          const hasColor = Boolean(st && !isDefaultAdjustments(st.adjustments));
          const hasTransform = Boolean(st && !isDefaultTransform(st.transform));
          const hasEdits = Boolean(st && (st.layers.length > 0 || hasColor || hasTransform));
          const canCopyEditableLosslessly = Boolean(
            !options.cleanOutput &&
              !options.maxEdgePx &&
              !wm &&
              st &&
              st.status === 'saved' &&
              st.hasSessionBackup
          );
          const needsRender =
            !canCopyEditableLosslessly && (hasEdits || Boolean(options.maxEdgePx) || Boolean(wm));

          if (!needsRender || !st) {
            const copyRes = await window.electronAPI.saveImageCopy({
              targetDir: dest.folderPath,
              fileName: img.fileName,
              sourceFilePath: img.filePath,
            });
            if (copyRes.ok) okCount += 1;
            continue;
          }

          const rendered = await renderAndEncodeImage(
            img.filePath,
            img.ext,
            st.hasSessionBackup,
            st.layers,
            options.jpegQuality,
            st.adjustments,
            st.transform,
            {
              maxEdgePx: options.maxEdgePx,
              watermark: wm,
            }
          );
          if (!rendered.ok) {
            window.electronAPI?.writeLog?.('ERROR', 'export', `${img.fileName}: ${rendered.error}`);
            continue;
          }

          const saveRes = await window.electronAPI.saveImageCopy({
            targetDir: dest.folderPath,
            fileName: img.fileName,
            sourceFilePath: img.filePath,
            mimeType: rendered.mimeType,
            data: rendered.data,
            layers: hasEdits ? st.layers : [],
            adjustments: hasColor ? st.adjustments : undefined,
            transform: hasTransform ? st.transform : undefined,
            keepEditableBackup: keepEmbedded && hasEdits,
          });
          if (saveRes.ok) okCount += 1;
          else window.electronAPI?.writeLog?.('ERROR', 'export', `${img.fileName}: ${saveRes.error}`);
        }

        if (okCount === total) {
          pushToast(
            'success',
            `Đã xuất ${okCount} ảnh${options.cleanOutput ? ' (bản sạch)' : ''}${options.maxEdgePx ? ` • ${options.maxEdgePx}px` : ''} vào "${dest.folderName}"`
          );
        } else {
          pushToast('error', `Đã xuất ${okCount}/${total} ảnh vào "${dest.folderName}" (một số ảnh bị lỗi).`);
        }
      } finally {
        setIsSaving(false);
      }
    },
    [pushToast]
  );

  const handleExportBackup = useCallback(async () => {
    const res = await window.electronAPI?.exportBackup?.({
      settings: settingsRef.current,
      stylePresets,
    });
    if (!res || res.canceled) return;
    if (res.ok) {
      pushToast('success', `Đã sao lưu ${res.workspaceCount ?? 0} Workspace & cấu hình.`);
    } else {
      pushToast('error', `Lỗi sao lưu: ${res.error}`);
    }
  }, [pushToast, stylePresets]);

  const handleImportBackup = useCallback(async () => {
    const res = await window.electronAPI?.importBackup?.();
    if (!res || res.canceled) return;
    if (res.ok) {
      if (Array.isArray(res.workspaces)) setWorkspaces(res.workspaces);
      const bundle = res.settingsBundle;
      if (bundle && typeof bundle === 'object') {
        if (bundle.settings && typeof bundle.settings === 'object') {
          setSettings((prev) => ({ ...prev, ...(bundle.settings as Partial<AppSettings>) }));
        }
        if (Array.isArray(bundle.stylePresets) && bundle.stylePresets.length > 0) {
          setStylePresets(bundle.stylePresets as StylePreset[]);
        }
      }
      pushToast('success', `Đã khôi phục ${res.workspaceCount ?? 0} Workspace & cấu hình.`);
    } else {
      pushToast('error', `Lỗi khôi phục: ${res.error}`);
    }
  }, [pushToast]);

  const handleOpenLogsFolder = useCallback(async () => {
    await window.electronAPI?.openLogsFolder?.();
  }, []);

  const focusTextInputSoon = useCallback(() => {
    window.setTimeout(() => {
      if (textInputRef.current) {
        textInputRef.current.focus();
        textInputRef.current.select();
      }
    }, 30);
  }, []);

  const handleAddText = useCallback(() => {
    const img = albumRef.current?.images[currentIndexRef.current];
    if (!img) return;
    const cur = ensureEditState(img.id);
    const curMainLayers = cur.layers.filter((l) => !isBatchLayerId(l.id));
    const selectedMainLayer =
      selectedLayerId && !isBatchLayerId(selectedLayerId)
        ? curMainLayers.find((l) => l.id === selectedLayerId) ?? null
        : null;
    const activeSourceLayer =
      selectedMainLayer ?? (curMainLayers.length > 0 ? curMainLayers[curMainLayers.length - 1] : null);
    const tpl = activeSourceLayer
      ? extractStyleTemplate(activeSourceLayer)
      : lastUsedStyle ?? defaultStyle;

    // Slight offset if this photo already has a main text layer at the exact same spot (ignore batch SKU/brand layers)
    const hasOverlap = cur.layers.some(
      (l) => !isBatchLayerId(l.id) && Math.abs(l.x - tpl.x) < 0.02 && Math.abs(l.y - tpl.y) < 0.02
    );
    const newLayer = createTextLayerFromTemplate(
      tpl,
      settingsRef.current.defaultText || 'Nhập chữ ở đây',
      hasOverlap ? { dx: 0, dy: -0.08 } : undefined
    );

    const nextLayers = [...cur.layers, newLayer];
    commitLayersWithHistory(
      img.id,
      nextLayers,
      cur.layers,
      `Thêm chữ "${shortTextSnippet(newLayer.text)}"`,
      'text'
    );
    setSelectedLayerId(newLayer.id);
    setIsInlineEditing(false);

    if (settingsRef.current.autoFocusNewText) {
      focusTextInputSoon();
    }
  }, [ensureEditState, selectedLayerId, lastUsedStyle, defaultStyle, commitLayersWithHistory, focusTextInputSoon]);

  const handleCopyPrevStyle = useCallback(() => {
    if (!lastUsedStyle) return;
    handleAddText();
  }, [lastUsedStyle, handleAddText]);

  const insertTextFromList = useCallback(
    (text: string, pos?: { x: number; y: number }) => {
      const curAlbum = albumRef.current;
      const curIdx = currentIndexRef.current;
      const img = curAlbum?.images[curIdx];
      if (!curAlbum || !img) {
        pushToast('info', 'Hãy mở album ảnh trước khi đưa chữ vào.');
        return;
      }
      const cur = ensureEditState(img.id);

      // When clicking "+", match the exact position (and style) of the nearest preceding MAIN text layer (ignore batch SKU/brand layers!)
      let prevLayer: TextLayer | null = null;
      if (!pos) {
        for (let i = curIdx - 1; i >= 0; i--) {
          const prevLayers = (editStatesRef.current[curAlbum.images[i].id]?.layers ?? []).filter(
            (l) => !isBatchLayerId(l.id)
          );
          if (prevLayers.length > 0) {
            prevLayer = prevLayers[prevLayers.length - 1];
            break;
          }
        }
      }

      const tpl: LayerStyleTemplate = prevLayer
        ? extractStyleTemplate(prevLayer)
        : settingsRef.current.rememberStyleForNext && lastUsedStyle
          ? lastUsedStyle
          : defaultStyle;

      const targetX = pos ? pos.x : tpl.x;
      const targetY = pos ? pos.y : tpl.y;
      const hasOverlap =
        !pos &&
        cur.layers.some(
          (l) => !isBatchLayerId(l.id) && Math.abs(l.x - targetX) < 0.02 && Math.abs(l.y - targetY) < 0.02
        );

      const newLayer: TextLayer = {
        ...createTextLayerFromTemplate(
          { ...tpl, x: targetX, y: targetY },
          text,
          hasOverlap ? { dx: 0, dy: -0.08 } : undefined
        ),
        sourceListIndex: (() => {
          const normTarget = normalizeSingleLine(text);
          const nonEmpty = rawListText
            .split(/\r?\n/)
            .map((l) => normalizeSingleLine(l))
            .filter(Boolean);
          const found = nonEmpty.findIndex((l) => l === normTarget);
          return found >= 0 ? found : undefined;
        })(),
        sourceListText: normalizeSingleLine(text),
      };

      if (settingsRef.current.rememberStyleForNext) {
        setLastUsedStyle(extractStyleTemplate(newLayer));
      }

      commitLayersWithHistory(
        img.id,
        [...cur.layers, newLayer],
        cur.layers,
        `Chèn chữ "${shortTextSnippet(text)}"`,
        'text'
      );
      setSelectedLayerId(newLayer.id);
      setIsInlineEditing(false);
    },
    [ensureEditState, lastUsedStyle, defaultStyle, commitLayersWithHistory, pushToast, rawListText]
  );

  const handleInsertNextUncheckedText = useCallback(() => {
    if (!albumRef.current) return;
    const lines = rawListText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      pushToast('info', 'List Text đang trống — hãy dán danh sách chữ ở cột trái.');
      return;
    }
    const nextLine = lines.find((line) => !usedTextMap.has(normalizeSingleLine(line)));
    if (!nextLine) {
      pushToast('info', 'Tất cả dòng trong List Text đều đã được sử dụng.');
      return;
    }
    insertTextFromList(nextLine);
  }, [rawListText, usedTextMap, insertTextFromList, pushToast]);

  const handleApplyStyleToAlbum = useCallback(
    (opts: ApplyStyleOptions) => {
      const curAlbum = albumRef.current;
      const curImg = curAlbum?.images[currentIndexRef.current];
      if (!curAlbum || !curImg) return;
      const curLayers = editStatesRef.current[curImg.id]?.layers ?? [];
      const src =
        (selectedLayerId && !isBatchLayerId(selectedLayerId)
          ? curLayers.find((l) => l.id === selectedLayerId)
          : null) ?? curLayers.find((l) => !isBatchLayerId(l.id));
      if (!src) {
        pushToast('info', 'Hãy chọn 1 lớp chữ chính làm mẫu trước khi áp dụng.');
        return;
      }

      let updatedPhotos = 0;
      let updatedLayers = 0;

      for (const img of curAlbum.images) {
        const st = editStatesRef.current[img.id];
        if (!st || st.layers.length === 0) continue;
        if (opts.onlyDirty && st.status !== 'dirty') continue;

        let changed = false;
        const nextLayers = st.layers.map((l) => {
          if (opts.excludeBatch && isBatchLayerId(l.id)) return l;
          changed = true;
          updatedLayers += 1;
          return {
            ...l,
            ...(opts.applyTypography
              ? {
                  fontFamily: src.fontFamily,
                  fontSizeRatio: src.fontSizeRatio,
                  bold: src.bold,
                  italic: src.italic,
                  underline: src.underline,
                  align: src.align,
                  color: src.color,
                  opacity: src.opacity,
                  lineHeight: src.lineHeight,
                  letterSpacing: src.letterSpacing,
                  maxWidthRatio: src.maxWidthRatio,
                  stroke: { ...src.stroke },
                  shadow: { ...src.shadow },
                  background: { ...src.background },
                }
              : {}),
            ...(opts.applyPosition
              ? {
                  x: src.x,
                  y: src.y,
                  rotation: src.rotation,
                  align: src.align,
                }
              : {}),
          };
        });

        if (changed) {
          commitLayersWithHistory(
            img.id,
            nextLayers,
            st.layers,
            opts.excludeBatch ? 'Áp dụng style chữ (trừ Brand)' : 'Áp dụng style toàn bộ chữ',
            'text'
          );
          updatedPhotos += 1;
        }
      }

      pushToast(
        updatedPhotos > 0 ? 'success' : 'info',
        updatedPhotos > 0
          ? `Đã áp dụng style cho ${updatedLayers} lớp chữ trên ${updatedPhotos} ảnh${
              opts.excludeBatch ? ' (đã bỏ qua Brand/Mã)' : ''
            }.`
          : 'Không có lớp chữ nào phù hợp để áp dụng.'
      );
    },
    [selectedLayerId, commitLayersWithHistory, pushToast]
  );

  const handleOpenApplyStyleModal = useCallback(() => {
    const curImg = albumRef.current?.images[currentIndexRef.current];
    if (!curImg) return;
    const curLayers = editStatesRef.current[curImg.id]?.layers ?? [];
    const src =
      (selectedLayerId && !isBatchLayerId(selectedLayerId)
        ? curLayers.find((l) => l.id === selectedLayerId)
        : null) ?? curLayers.find((l) => !isBatchLayerId(l.id));
    if (!src) {
      pushToast('info', 'Hãy chọn 1 lớp chữ chính trên ảnh làm mẫu style trước.');
      return;
    }
    setShowApplyStyleModal(true);
  }, [selectedLayerId, pushToast]);

  const handleDropTextFromList = useCallback(
    (text: string, x: number, y: number) => {
      insertTextFromList(text, { x, y });
    },
    [insertTextFromList]
  );

  const handleAddTextFromList = useCallback(
    (text: string) => {
      insertTextFromList(text);
    },
    [insertTextFromList]
  );

  const handleDeleteLayer = useCallback(
    (layerId: string) => {
      const img = albumRef.current?.images[currentIndexRef.current];
      if (!img) return;
      const cur = ensureEditState(img.id);
      const deleted = cur.layers.find((l) => l.id === layerId);
      const nextLayers = cur.layers.filter((l) => l.id !== layerId);
      commitLayersWithHistory(
        img.id,
        nextLayers,
        cur.layers,
        `Xoá chữ "${shortTextSnippet(deleted?.text ?? '')}"`,
        'text'
      );
      setIsInlineEditing(false);
      setSelectedLayerId((prevSel) => {
        if (prevSel !== layerId) return prevSel;
        const regularNext = nextLayers.filter((l) => !isBatchLayerId(l.id));
        return regularNext.length > 0 ? regularNext[regularNext.length - 1].id : null;
      });
    },
    [ensureEditState, commitLayersWithHistory]
  );

  const handleDuplicateLayer = useCallback(
    (layerId: string) => {
      const img = albumRef.current?.images[currentIndexRef.current];
      if (!img) return;
      const cur = ensureEditState(img.id);
      const src = cur.layers.find((l) => l.id === layerId);
      if (!src) return;
      const copy: TextLayer = {
        ...src,
        id: createLayerId(),
        x: clamp(src.x + 0.03, 0.05, 0.95),
        y: clamp(src.y + 0.04, 0.05, 0.95),
        stroke: { ...src.stroke },
        shadow: { ...src.shadow },
        background: { ...src.background },
      };
      const nextLayers = [...cur.layers, copy];
      commitLayersWithHistory(
        img.id,
        nextLayers,
        cur.layers,
        `Nhân bản chữ "${shortTextSnippet(src.text)}"`,
        'text'
      );
      setSelectedLayerId(copy.id);
    },
    [ensureEditState, commitLayersWithHistory]
  );

  const handleCopyLayer = useCallback(
    (layerId?: string) => {
      const img = albumRef.current?.images[currentIndexRef.current];
      if (!img) return;
      const cur = editStatesRef.current[img.id];
      const targetId = layerId ?? selectedLayerId;
      const target = cur?.layers.find((l) => l.id === targetId);
      if (!target) return;
      setClipboardLayer({
        ...target,
        stroke: { ...target.stroke },
        shadow: { ...target.shadow },
        background: { ...target.background },
      });
      pushToast('info', 'Đã sao chép lớp chữ (Ctrl+V để dán).');
    },
    [selectedLayerId, pushToast]
  );

  const handlePasteLayer = useCallback(() => {
    const img = albumRef.current?.images[currentIndexRef.current];
    if (!img || !clipboardLayer) return;
    const cur = ensureEditState(img.id);
    const pasted: TextLayer = {
      ...clipboardLayer,
      id: createLayerId(),
      stroke: { ...clipboardLayer.stroke },
      shadow: { ...clipboardLayer.shadow },
      background: { ...clipboardLayer.background },
    };
    commitLayersWithHistory(img.id, [...cur.layers, pasted], cur.layers);
    setSelectedLayerId(pasted.id);
  }, [clipboardLayer, ensureEditState, commitLayersWithHistory]);

  const handleMoveLayerOrder = useCallback(
    (layerId: string, dir: 'up' | 'down') => {
      const img = albumRef.current?.images[currentIndexRef.current];
      if (!img) return;
      const cur = ensureEditState(img.id);
      const idx = cur.layers.findIndex((l) => l.id === layerId);
      if (idx < 0) return;
      const target = dir === 'up' ? idx + 1 : idx - 1;
      if (target < 0 || target >= cur.layers.length) return;
      const next = [...cur.layers];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      commitLayersWithHistory(img.id, next, cur.layers);
    },
    [ensureEditState, commitLayersWithHistory]
  );

  const handleApplyPreset = useCallback(
    (layerId: string, presetId: string) => {
      const preset = stylePresets.find((p) => p.id === presetId);
      if (!preset) return;
      const img = albumRef.current?.images[currentIndexRef.current];
      if (!img) return;
      const cur = ensureEditState(img.id);
      const target = cur.layers.find((l) => l.id === layerId);
      if (!target) return;
      const patch: Partial<TextLayer> = {
        ...preset.style,
        stroke: preset.style.stroke ? { ...preset.style.stroke } : target.stroke,
        shadow: preset.style.shadow ? { ...preset.style.shadow } : target.shadow,
        background: preset.style.background ? { ...preset.style.background } : target.background,
      };
      handleUpdateLayer(layerId, patch, true, `Mẫu chữ "${preset.name}"`);
    },
    [stylePresets, ensureEditState, handleUpdateLayer]
  );

  const buildPresetStyleFromLayer = (layer: TextLayer): Partial<LayerStyleTemplate> => ({
    fontFamily: layer.fontFamily,
    bold: layer.bold,
    italic: layer.italic,
    underline: layer.underline,
    align: layer.align,
    color: layer.color,
    opacity: layer.opacity,
    lineHeight: layer.lineHeight,
    letterSpacing: layer.letterSpacing,
    stroke: { ...layer.stroke },
    shadow: { ...layer.shadow },
    background: { ...layer.background },
  });

  const handleAddStylePreset = useCallback(
    (name: string, layer: TextLayer) => {
      const newPreset: StylePreset = {
        id: `custom-${Date.now().toString(36)}`,
        name,
        previewBg: layer.background.enabled
          ? layer.background.color
          : layer.color.toLowerCase() === '#ffffff'
            ? '#334155'
            : '#e2e8f0',
        style: buildPresetStyleFromLayer(layer),
      };
      setStylePresets((prev) => [...prev, newPreset]);
      pushToast('success', `Đã thêm mẫu nhanh "${name}".`);
    },
    [pushToast]
  );

  const handleRenameStylePreset = useCallback(
    (presetId: string, name: string) => {
      setStylePresets((prev) => prev.map((p) => (p.id === presetId ? { ...p, name } : p)));
      pushToast('success', `Đã đổi tên mẫu thành "${name}".`);
    },
    [pushToast]
  );

  const handleUpdateStylePresetFromLayer = useCallback(
    (presetId: string, layer: TextLayer) => {
      setStylePresets((prev) =>
        prev.map((p) =>
          p.id === presetId
            ? {
                ...p,
                previewBg: layer.background.enabled
                  ? layer.background.color
                  : layer.color.toLowerCase() === '#ffffff'
                    ? '#334155'
                    : '#e2e8f0',
                style: buildPresetStyleFromLayer(layer),
              }
            : p
        )
      );
      pushToast('success', 'Đã cập nhật mẫu nhanh theo kiểu chữ đang chọn.');
    },
    [pushToast]
  );

  const handleDeleteStylePreset = useCallback(
    (presetId: string) => {
      setStylePresets((prev) => prev.filter((p) => p.id !== presetId));
      pushToast('info', 'Đã xoá mẫu nhanh.');
    },
    [pushToast]
  );

  const handleResetStylePresets = useCallback(() => {
    setStylePresets(QUICK_STYLE_PRESETS);
    pushToast('info', `Đã khôi phục ${QUICK_STYLE_PRESETS.length} mẫu nhanh gốc.`);
  }, [pushToast]);

  const handleSetDefaultStyle = useCallback(
    (layer: TextLayer) => {
      const tpl = extractStyleTemplate(layer);
      setDefaultStyle(tpl);
      setLastUsedStyle(tpl);
      pushToast('success', 'Đã lưu làm kiểu chữ mặc định cho các ảnh sau.');
    },
    [pushToast]
  );

  const handleJumpToHistory = useCallback((targetIndex: number) => {
    const img = albumRef.current?.images[currentIndexRef.current];
    if (!img) return;
    setEditStates((prev) => {
      const cur = prev[img.id];
      if (!cur || targetIndex < 0 || targetIndex >= cur.history.length) return prev;
      const entry = cur.history[targetIndex];
      const restoredLayers = cloneLayers(entry.layers);
      const restoredAdj = { ...entry.adjustments };
      const restoredTransform = normalizeTransform(entry.transform);
      const isClean =
        restoredLayers.length === 0 &&
        isDefaultAdjustments(restoredAdj) &&
        isDefaultTransform(restoredTransform) &&
        !cur.hasSessionBackup;
      const nextStatus =
        entry.kind === 'save' ? 'saved' : isClean ? 'untouched' : 'dirty';
      return {
        ...prev,
        [img.id]: {
          ...cur,
          layers: restoredLayers,
          adjustments: restoredAdj,
          transform: restoredTransform,
          historyIndex: targetIndex,
          status: nextStatus,
        },
      };
    });
    setIsInlineEditing(false);
  }, []);

  const handleUndo = useCallback(() => {
    const img = albumRef.current?.images[currentIndexRef.current];
    if (!img) return;
    const cur = editStatesRef.current[img.id];
    if (!cur || cur.historyIndex <= 0) return;
    handleJumpToHistory(cur.historyIndex - 1);
  }, [handleJumpToHistory]);

  const handleRedo = useCallback(() => {
    const img = albumRef.current?.images[currentIndexRef.current];
    if (!img) return;
    const cur = editStatesRef.current[img.id];
    if (!cur || cur.historyIndex >= cur.history.length - 1) return;
    handleJumpToHistory(cur.historyIndex + 1);
  }, [handleJumpToHistory]);

  const handleUpdateAdjustments = useCallback((patch: Partial<ImageAdjustments>) => {
    const img = albumRef.current?.images[currentIndexRef.current];
    if (!img) return;
    const prevState = editStatesRef.current[img.id] ?? createEmptyEditState();
    const nextAdj = normalizeAdjustments({ ...prevState.adjustments, ...patch });
    setLastUsedColor(nextAdj);
    setEditStates((prev) => {
      const cur = prev[img.id] ?? createEmptyEditState();
      const isClean = cur.layers.length === 0 && isDefaultAdjustments(nextAdj) && !cur.hasSessionBackup;
      return {
        ...prev,
        [img.id]: {
          ...cur,
          adjustments: nextAdj,
          status: isClean ? 'untouched' : 'dirty',
        },
      };
    });
  }, []);

  const handleApplyPhotoPreset = useCallback(
    (presetId: string) => {
      const img = albumRef.current?.images[currentIndexRef.current];
      if (!img) return;
      const cur = ensureEditState(img.id);
      const preset = PHOTO_COLOR_PRESETS.find((p) => p.id === presetId);
      const nextAdj = normalizeAdjustments(preset?.adjustments ?? {});
      if (!isDefaultAdjustments(nextAdj)) setLastUsedColor(nextAdj);
      commitLayersWithHistory(
        img.id,
        cur.layers,
        undefined,
        presetId === 'original' ? 'Đặt lại màu gốc' : `Preset màu "${preset?.name ?? presetId}"`,
        'color',
        nextAdj
      );
    },
    [ensureEditState, commitLayersWithHistory]
  );

  const handleResetAdjustments = useCallback(() => {
    const img = albumRef.current?.images[currentIndexRef.current];
    if (!img) return;
    const cur = ensureEditState(img.id);
    commitLayersWithHistory(
      img.id,
      cur.layers,
      undefined,
      'Đặt lại màu gốc',
      'color',
      { ...DEFAULT_ADJUSTMENTS }
    );
  }, [ensureEditState, commitLayersWithHistory]);

  const handleCopyPrevColor = useCallback(() => {
    const img = albumRef.current?.images[currentIndexRef.current];
    if (!img || !lastUsedColor) return;
    const cur = ensureEditState(img.id);
    commitLayersWithHistory(
      img.id,
      cur.layers,
      undefined,
      'Áp dụng màu ảnh trước',
      'color',
      { ...lastUsedColor }
    );
  }, [lastUsedColor, ensureEditState, commitLayersWithHistory]);

  const handleApplyColorToAll = useCallback(() => {
    const curAlbum = albumRef.current;
    const img = curAlbum?.images[currentIndexRef.current];
    if (!curAlbum || !img) return;
    const sourceAdj = normalizeAdjustments(editStatesRef.current[img.id]?.adjustments);
    setLastUsedColor(sourceAdj);
    setEditStates((prev) => {
      const next = { ...prev };
      for (const item of curAlbum.images) {
        const cur = next[item.id] ?? createEmptyEditState();
        const isClean = cur.layers.length === 0 && isDefaultAdjustments(sourceAdj) && !cur.hasSessionBackup;
        const entry = makeHistoryEntry('Áp dụng màu cả album', 'color', cur.layers, sourceAdj);
        const trimmed = [...cur.history.slice(0, cur.historyIndex + 1), entry];
        const capped =
          trimmed.length > MAX_HISTORY
            ? [trimmed[0], ...trimmed.slice(trimmed.length - (MAX_HISTORY - 1))]
            : trimmed;
        next[item.id] = {
          ...cur,
          adjustments: { ...sourceAdj },
          history: capped,
          historyIndex: capped.length - 1,
          status: isClean ? 'untouched' : 'dirty',
        };
      }
      return next;
    });
    pushToast(
      'success',
      `Đã áp dụng màu cho ${curAlbum.images.length} ảnh. Bấm "Lưu hết" hoặc Ctrl+Shift+S để lưu!`
    );
  }, [pushToast]);

  const handleRotate90 = useCallback(
    (delta: -90 | 90) => {
      const img = albumRef.current?.images[currentIndexRef.current];
      if (!img) return;
      handleRotateImageById(img.id, delta);
    },
    [handleRotateImageById]
  );

  const handleFlip = useCallback(
    (axis: 'x' | 'y') => {
      const img = albumRef.current?.images[currentIndexRef.current];
      if (!img) return;
      const cur = ensureEditState(img.id);
      const nextTransform: ImageTransform = {
        ...cur.transform,
        flipX: axis === 'x' ? !cur.transform.flipX : cur.transform.flipX,
        flipY: axis === 'y' ? !cur.transform.flipY : cur.transform.flipY,
      };
      commitLayersWithHistory(
        img.id,
        cur.layers,
        undefined,
        axis === 'x' ? 'Lật ngang ảnh' : 'Lật dọc ảnh',
        'crop',
        cur.adjustments,
        nextTransform
      );
    },
    [ensureEditState, commitLayersWithHistory]
  );

  const handleStraightenLive = useCallback((deg: number) => {
    const img = albumRef.current?.images[currentIndexRef.current];
    if (!img) return;
    setEditStates((prev) => {
      const cur = prev[img.id] ?? createEmptyEditState();
      return {
        ...prev,
        [img.id]: {
          ...cur,
          transform: { ...cur.transform, straighten: deg },
          status: 'dirty',
        },
      };
    });
  }, []);

  const handleStraightenCommit = useCallback(
    (deg: number) => {
      const img = albumRef.current?.images[currentIndexRef.current];
      if (!img) return;
      const cur = ensureEditState(img.id);
      const label = deg === 0 ? 'Đặt xoay thẳng 0°' : `Xoay chỉnh thẳng ${deg > 0 ? '+' : ''}${deg}°`;
      commitLayersWithHistory(
        img.id,
        cur.layers,
        undefined,
        label,
        'crop',
        cur.adjustments,
        { ...cur.transform, straighten: deg }
      );
    },
    [ensureEditState, commitLayersWithHistory]
  );

  const handleUpdateCropLive = useCallback((crop: ImageCrop) => {
    const img = albumRef.current?.images[currentIndexRef.current];
    if (!img) return;
    setEditStates((prev) => {
      const cur = prev[img.id] ?? createEmptyEditState();
      return {
        ...prev,
        [img.id]: {
          ...cur,
          transform: { ...cur.transform, crop },
          status: 'dirty',
        },
      };
    });
  }, []);

  const handleCommitCropHistory = useCallback(() => {
    const img = albumRef.current?.images[currentIndexRef.current];
    if (!img) return;
    const cur = ensureEditState(img.id);
    commitLayersWithHistory(
      img.id,
      cur.layers,
      undefined,
      'Cắt khung ảnh',
      'crop',
      cur.adjustments,
      cur.transform
    );
  }, [ensureEditState, commitLayersWithHistory]);

  const handleSelectCropAspect = useCallback(
    (aspectId: string) => {
      setCropAspectId(aspectId);
      const img = albumRef.current?.images[currentIndexRef.current];
      if (!img) return;
      const cur = ensureEditState(img.id);
      const preset = CROP_ASPECT_PRESETS.find((p) => p.id === aspectId);
      if (!preset) return;
      const nw = cur.naturalWidth ?? 1;
      const nh = cur.naturalHeight ?? 1;
      const { rotW, rotH } = getRotatedDimensions(nw, nh, cur.transform);
      const ratio = preset.ratio === -1 ? rotW / rotH : preset.ratio;
      const crop = computeCropForAspectRatio(rotW, rotH, ratio);
      const nextTransform = { ...cur.transform, crop };
      commitLayersWithHistory(
        img.id,
        cur.layers,
        undefined,
        `Tỉ lệ cắt "${preset.label}"`,
        'crop',
        cur.adjustments,
        nextTransform
      );
    },
    [ensureEditState, commitLayersWithHistory]
  );

  const handleResetTransform = useCallback(() => {
    setCropAspectId('free');
    const img = albumRef.current?.images[currentIndexRef.current];
    if (!img) return;
    const cur = ensureEditState(img.id);
    commitLayersWithHistory(
      img.id,
      cur.layers,
      undefined,
      'Đặt lại cắt / xoay',
      'crop',
      cur.adjustments,
      { ...DEFAULT_TRANSFORM, crop: { ...DEFAULT_TRANSFORM.crop } }
    );
  }, [ensureEditState, commitLayersWithHistory]);

  const handleRestoreOriginal = useCallback(async () => {
    const img = albumRef.current?.images[currentIndexRef.current];
    if (!img) return;
    const res = await window.electronAPI.restoreOriginalImage(img.filePath);
    if (!res.ok) {
      pushToast('error', res.error ?? 'Không khôi phục được ảnh gốc.');
      return;
    }
    setCropAspectId('free');
    setEditStates((prev) => {
      const cur = prev[img.id] ?? createEmptyEditState();
      const adj = { ...DEFAULT_ADJUSTMENTS };
      const tr = { ...DEFAULT_TRANSFORM, crop: { ...DEFAULT_TRANSFORM.crop } };
      return {
        ...prev,
        [img.id]: {
          ...cur,
          layers: [],
          adjustments: adj,
          transform: tr,
          history: [makeHistoryEntry('Ảnh gốc ban đầu', 'origin', [], adj, tr)],
          historyIndex: 0,
          status: 'untouched',
          hasSessionBackup: false,
          fileVersion: cur.fileVersion + 1,
        },
      };
    });
    setSelectedLayerId(null);
    setIsInlineEditing(false);
    pushToast('success', `Đã khôi phục ảnh gốc ${img.fileName}`);
  }, [pushToast]);

  const executePendingAction = useCallback(async () => {
    const act = pendingAction;
    setPendingAction(null);
    if (!act) return;
    if (act.type === 'close') {
      window.electronAPI.confirmCloseReady(true);
    } else if (act.type === 'open-dialog') {
      await performOpenDialog();
    } else if (act.type === 'go-home') {
      setAlbum(null);
      setSelectedLayerId(null);
      setIsInlineEditing(false);
    } else if (act.type === 'install-update') {
      await window.electronAPI?.installUpdate?.();
    } else if (act.type === 'load-folder') {
      await performLoadFolder(act.folderPath, act.targetFileName);
    }
  }, [pendingAction, performOpenDialog, performLoadFolder]);

  const handleCheckUpdates = useCallback(async () => {
    await window.electronAPI?.checkForUpdates?.();
  }, []);

  const handleInstallUpdate = useCallback(() => {
    const hasDirty = (albumRef.current?.images ?? []).some(
      (img) => editStatesRef.current[img.id]?.status === 'dirty'
    );
    if (hasDirty) {
      setShowSettings(false);
      setPendingAction({ type: 'install-update' });
    } else {
      window.electronAPI?.installUpdate?.();
    }
  }, []);

  const handleOpenReleases = useCallback(() => {
    window.electronAPI?.openReleasesPage?.();
  }, []);

  // Global keyboard shortcuts tuned for rapid 50-100 photo editing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showSettings || showShortcuts || pendingAction || deleteImageIdx !== null) {
        if (e.key === 'Escape' && !pendingAction) {
          setShowSettings(false);
          setShowShortcuts(false);
          setDeleteImageIdx(null);
        }
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      const typing = isTypingTarget(e.target);

      if (e.key === 'F1') {
        e.preventDefault();
        setShowShortcuts((v) => !v);
        return;
      }

      // Always-active Ctrl shortcuts
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (e.shiftKey) {
          handleSaveAllDirty();
        } else {
          handleSaveCurrent();
        }
        return;
      }

      if (mod && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        requestOpenAlbum();
        return;
      }

      // Always-active Ctrl + [ / Ctrl + ] to adjust selected MAIN text layer size in px (±2px)
      if (mod && (e.code === 'BracketLeft' || e.code === 'BracketRight') && !e.altKey && !e.shiftKey && currentImage) {
        const regularLayers = currentLayers.filter((l) => !isBatchLayerId(l.id));
        const targetLayer =
          (selectedLayerId && !isBatchLayerId(selectedLayerId)
            ? currentLayers.find((l) => l.id === selectedLayerId)
            : null) ??
          (regularLayers.length > 0 ? regularLayers[regularLayers.length - 1] : null);
        if (targetLayer) {
          e.preventDefault();
          const st = editStatesRef.current[currentImage.id];
          const base =
            st?.naturalWidth && st?.naturalHeight
              ? Math.min(st.naturalWidth, st.naturalHeight)
              : 1000;
          const deltaPx = e.code === 'BracketRight' ? 2 : -2;
          const curPx = Math.round(targetLayer.fontSizeRatio * base);
          const nextPx = Math.max(10, Math.min(600, curPx + deltaPx));
          const nextRatio = clamp(nextPx / base, 0.01, 0.45);
          handleUpdateLayer(targetLayer.id, { fontSizeRatio: nextRatio }, true, 'Đổi cỡ chữ');
          setStatusNotice({ kind: 'info', text: `Cỡ chữ: ${nextPx} px` });
          return;
        }
      }

      if (typing) {
        if (e.key === 'Escape') {
          (e.target as HTMLElement).blur();
          setIsInlineEditing(false);
        }
        return;
      }

      // Non-typing shortcuts
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (mod && e.key.toLowerCase() === 'c' && selectedLayer) {
        e.preventDefault();
        handleCopyLayer(selectedLayer.id);
        return;
      }

      if (mod && e.key.toLowerCase() === 'v' && clipboardLayer && currentImage) {
        e.preventDefault();
        handlePasteLayer();
        return;
      }

      if (e.key.toLowerCase() === 't' && !mod && !e.altKey && currentImage) {
        e.preventDefault();
        handleAddText();
        return;
      }

      if (e.key === 'Enter' && selectedLayerId && currentImage) {
        e.preventDefault();
        setIsInlineEditing(true);
        return;
      }

      if (e.key === 'Escape') {
        setIsInlineEditing(false);
        setSelectedLayerId(null);
        return;
      }

      if (e.key === 'Delete' && !mod && !e.altKey) {
        if (selectedLayerId && !isBatchLayerId(selectedLayerId)) {
          e.preventDefault();
          handleDeleteLayer(selectedLayerId);
          return;
        }
        if (currentImage) {
          e.preventDefault();
          setDeleteImageIdx(currentIndexRef.current);
          return;
        }
      }

      if (
        (e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown') &&
        !mod &&
        !e.altKey &&
        currentImage
      ) {
        e.preventDefault();
        if (e.shiftKey) {
          // Shift + Arrow ALWAYS nudges the selected (or top-most) MAIN text layer cleanly.
          // NEVER fall through to delete / switch photo / insert line!
          const regularIds = currentLayers
            .filter((l) => !isBatchLayerId(l.id))
            .map((l) => l.id);
          const targetId =
            (selectedLayerId && !isBatchLayerId(selectedLayerId) ? selectedLayerId : null) ??
            (regularIds.length > 0 ? regularIds[regularIds.length - 1] : null);
          if (!targetId) return;

          const step = 0.008;
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          const imgId = currentImage.id;

          setEditStates((prev) => {
            const cur = prev[imgId];
            if (!cur) return prev;
            const nextLayers = cur.layers.map((l) => {
              if (l.id !== targetId) return l;
              return {
                ...l,
                x: clamp(l.x + dx, 0.02, 0.98),
                y: clamp(l.y + dy, 0.02, 0.98),
              };
            });
            const clonedNext = cloneLayers(nextLayers);
            const trimmed = cur.history.slice(0, cur.historyIndex + 1);
            const top = trimmed[trimmed.length - 1];
            // Coalesce consecutive Shift+Arrow nudges into one clean Undo step
            if (top && top.label === 'Di chuyển chữ' && top.kind === 'text') {
              trimmed[trimmed.length - 1] = {
                ...top,
                layers: clonedNext,
                timestampMs: Date.now(),
              };
            } else {
              trimmed.push(
                makeHistoryEntry('Di chuyển chữ', 'text', clonedNext, cur.adjustments, cur.transform)
              );
            }
            const capped =
              trimmed.length > MAX_HISTORY
                ? [trimmed[0], ...trimmed.slice(trimmed.length - (MAX_HISTORY - 1))]
                : trimmed;
            return {
              ...prev,
              [imgId]: {
                ...cur,
                layers: clonedNext,
                history: capped,
                historyIndex: capped.length - 1,
                status: 'dirty',
              },
            };
          });
          setSelectedLayerId(targetId);
          return;
        }
        if (e.key === 'ArrowLeft') {
          handlePrev();
        } else if (e.key === 'ArrowRight') {
          handleNext();
        } else if (e.key === 'ArrowUp') {
          // Delete selected MAIN text layer (or top-most MAIN text layer). STRICTLY never touch batch/brand layers!
          const regularLayers = currentLayers.filter((l) => !isBatchLayerId(l.id));
          const selectedMain =
            selectedLayerId && !isBatchLayerId(selectedLayerId) ? selectedLayerId : null;
          const targetId =
            selectedMain ??
            (regularLayers.length > 0 ? regularLayers[regularLayers.length - 1].id : null);
          if (targetId) handleDeleteLayer(targetId);
        } else if (e.key === 'ArrowDown') {
          // Insert next unchecked caption line from List Text
          handleInsertNextUncheckedText();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    showSettings,
    showShortcuts,
    pendingAction,
    deleteImageIdx,
    selectedLayerId,
    selectedLayer,
    clipboardLayer,
    currentImage,
    currentLayers,
    handleCopyLayer,
    handlePasteLayer,
    handleSaveAllDirty,
    handleSaveCurrent,
    handleNext,
    handlePrev,
    handleUndo,
    handleRedo,
    handleAddText,
    handleInsertNextUncheckedText,
    handleDeleteLayer,
    handleUpdateLayer,
    requestOpenAlbum,
  ]);

  const canUndo = Boolean(currentEditState && currentEditState.historyIndex > 0);
  const canRedo = Boolean(
    currentEditState && currentEditState.historyIndex < currentEditState.history.length - 1
  );

  return (
    <div className="app-shell">
      {/* Sleek Cursor / VS Code-style unified Header (also native frameless titlebar in Electron) */}
      <header className="topbar">
        <div className="topbar-left">
          <button
            type="button"
            className={`brand ${album ? 'is-clickable' : ''}`}
            onClick={album ? requestGoHome : undefined}
            title={album ? 'Quay về danh sách Workspace' : 'Hado Album Caption'}
          >
            {album && <ChevronLeft size={13} className="brand-back" />}
            <div className="brand-badge">Aa</div>
            <span className="brand-name">Hado Album Caption</span>
          </button>

          {album && currentImage && (
            <>
              <span className="topbar-sep" />
              <button
                type="button"
                className="topbar-album-btn"
                onClick={() => window.electronAPI.revealInExplorer(currentImage.filePath)}
                title={`${album.folderPath}\n(Bấm để mở thư mục trong Explorer)`}
              >
                <span className="topbar-album-name">{album.folderName}</span>
                <span className="topbar-album-count">
                  {savedCount}/{album.images.length}
                </span>
                <FolderSearch size={12} className="topbar-album-icon" />
              </button>
            </>
          )}
        </div>

        {/* Center Command-Bar style active image indicator */}
        {album && currentImage ? (
          <div className="topbar-center">
            <div className="topbar-command-pill" title={currentImage.fileName}>
              <span className={`status-dot ${currentEditState?.status ?? 'untouched'}`} />
              <span className="topbar-file-name">{currentImage.fileName}</span>
              {currentEditState?.naturalWidth && currentEditState?.naturalHeight && (
                <span className="topbar-dims">
                  {currentEditState.naturalWidth}×{currentEditState.naturalHeight}
                </span>
              )}
              <span className={`topbar-file-status ${currentEditState?.status ?? 'untouched'}`}>
                {currentEditState?.status === 'saved'
                  ? 'Đã lưu'
                  : currentEditState?.status === 'dirty'
                    ? 'Chưa lưu'
                    : 'Chưa chỉnh'}
              </span>
            </div>
          </div>
        ) : (
          <div className="topbar-center" />
        )}

        <div className="topbar-right">
          {album && (
            <>
              <div className="zoom-inline" role="group" aria-label="Phóng to / Thu nhỏ">
                <button
                  type="button"
                  className="tb-icon-btn"
                  title="Thu nhỏ"
                  disabled={zoom <= 0.36}
                  onClick={() => {
                    const next = clamp(zoom / 1.2, 0.35, 5);
                    setZoom(Math.abs(next - 1) < 0.06 ? 1 : next);
                  }}
                >
                  <ZoomOut size={13} />
                </button>
                <button
                  type="button"
                  className={`zoom-inline-label ${Math.abs(zoom - 1) < 0.01 ? 'is-fit' : ''}`}
                  title="Bấm để đưa ảnh về vừa khung xem (100% Fit)"
                  onClick={() => setZoom(1)}
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  className="tb-icon-btn"
                  title="Phóng to"
                  disabled={zoom >= 4.95}
                  onClick={() => {
                    const next = clamp(zoom * 1.2, 0.35, 5);
                    setZoom(Math.abs(next - 1) < 0.06 ? 1 : next);
                  }}
                >
                  <ZoomIn size={13} />
                </button>
                <button
                  type="button"
                  className={`tb-icon-btn ${Math.abs(zoom - 1) >= 0.01 ? 'is-active' : ''}`}
                  title="Đưa ảnh về vừa chiều dài / rộng khung xem"
                  onClick={() => setZoom(1)}
                >
                  <Maximize2 size={11.5} />
                </button>
              </div>

              <span className="topbar-sep" />

              <button
                type="button"
                className="tb-icon-btn"
                disabled={!canUndo}
                onClick={handleUndo}
                title="Hoàn tác (Ctrl+Z)"
              >
                <Undo2 size={13.5} />
              </button>
              <button
                type="button"
                className="tb-icon-btn"
                disabled={!canRedo}
                onClick={handleRedo}
                title="Làm lại (Ctrl+Y)"
              >
                <Redo2 size={13.5} />
              </button>

              <span className="topbar-sep" />

              <button
                type="button"
                className={`tb-icon-btn ${showListPanel ? 'is-active' : ''}`}
                onClick={() => setShowListPanel((v) => !v)}
                title={showListPanel ? 'Ẩn cột List Text' : 'Hiện cột List Text'}
              >
                <PanelLeft size={13.5} />
              </button>
              <button
                type="button"
                className={`tb-icon-btn ${showInspector ? 'is-active' : ''}`}
                onClick={() => setShowInspector((v) => !v)}
                title={showInspector ? 'Ẩn cột chỉnh sửa' : 'Hiện cột chỉnh sửa'}
              >
                <PanelRight size={13.5} />
              </button>
              <button
                type="button"
                className={`tb-icon-btn ${!filmstripCollapsed ? 'is-active' : ''}`}
                onClick={() => setFilmstripCollapsed((v) => !v)}
                title={filmstripCollapsed ? 'Hiện thanh ảnh thu nhỏ' : 'Ẩn thanh ảnh để xem ảnh lớn hơn'}
              >
                <PanelBottom size={13.5} />
              </button>
            </>
          )}

          <button
            type="button"
            className="tb-icon-btn"
            onClick={() => setShowShortcuts(true)}
            title="Phím tắt (F1)"
          >
            <HelpCircle size={13.5} />
          </button>
          <button
            type="button"
            className="tb-icon-btn"
            onClick={() => setShowSettings(true)}
            title="Cài đặt"
          >
            <Settings size={13.5} />
          </button>

          {album && (
            <>
              <span className="topbar-sep" />
              {dirtyIndices.length > 1 && (
                <button
                  type="button"
                  className="tb-action-btn is-success"
                  disabled={isSaving}
                  onClick={handleSaveAllDirty}
                  title="Lưu trực tiếp tất cả ảnh chưa lưu (Ctrl+Shift+S)"
                >
                  <SaveAll size={12.5} />
                  <span>Lưu tất cả ({dirtyIndices.length})</span>
                </button>
              )}
              <button
                type="button"
                className="tb-action-btn"
                disabled={isSaving || !currentImage}
                onClick={handleSaveCurrent}
                title="Lưu trực tiếp vào file gốc (giữ lớp chữ sửa lại) — Ctrl+S"
              >
                {isSaving ? <span className="spinner" style={{ width: 11, height: 11 }} /> : <Save size={12.5} />}
                <span>Lưu</span>
              </button>
              <button
                type="button"
                className="tb-action-btn is-primary"
                disabled={isSaving || !album || album.images.length === 0}
                onClick={handleSaveAsAlbum}
                title="Xuất toàn bộ album sang thư mục khác (bản sạch, resize theo kênh, đóng dấu logo)"
              >
                <FolderOutput size={12.5} />
                <span>Xuất album</span>
              </button>
            </>
          )}
        </div>
      </header>

      {/* Main Workspace or Workspace Hub */}
      <div className="workspace">
        {!album ? (
          <WorkspaceHub
            workspaces={workspaces}
            onOpenNewAlbum={requestOpenAlbum}
            onOpenWorkspace={handleOpenWorkspace}
            onRemoveWorkspace={handleRemoveWorkspace}
            onDropFiles={handleDropFiles}
            onExportBackup={handleExportBackup}
            onImportBackup={handleImportBackup}
            onOpenQuickSetup={() => setShowQuickSetup(true)}
          />
        ) : (
          <>
            {showListPanel && (
              <>
                <ListTextPanel
                  width={layout.leftWidth}
                  inputHeight={layout.listInputHeight}
                  rawListText={rawListText}
                  usedTextMap={usedTextMap}
                  onInputHeightChange={(h) => setLayout((p) => ({ ...p, listInputHeight: h }))}
                  onResetInputHeight={() =>
                    setLayout((p) => ({ ...p, listInputHeight: DEFAULT_LAYOUT.listInputHeight }))
                  }
                  onRawListTextChange={handleRawListTextChangeLinked}
                  onAddTextToCanvas={handleAddTextFromList}
                  onJumpToImageIndex={navigateToIndex}
                  onCollapse={() => setShowListPanel(false)}
                />
                <div
                  className={`split-handle-v ${resizingSide === 'left' ? 'is-dragging' : ''}`}
                  onPointerDown={(e) => startSideResize('left', e)}
                  onDoubleClick={() =>
                    setLayout((p) => ({ ...p, leftWidth: DEFAULT_LAYOUT.leftWidth }))
                  }
                  title="Kéo trái/phải để đổi độ rộng cột List Text (double-click đặt lại)"
                />
              </>
            )}

            <CanvasStage
              currentImage={currentImage}
              prevImage={currentIndex > 0 ? images[currentIndex - 1] : null}
              nextImage={currentIndex < images.length - 1 ? images[currentIndex + 1] : null}
              prevImageVersion={
                currentIndex > 0 ? editStates[images[currentIndex - 1].id]?.fileVersion ?? 1 : 1
              }
              nextImageVersion={
                currentIndex < images.length - 1
                  ? editStates[images[currentIndex + 1].id]?.fileVersion ?? 1
                  : 1
              }
              editState={currentEditState}
              currentIndex={currentIndex}
              totalImages={images.length}
              selectedLayerId={selectedLayerId}
              settings={settings}
              zoom={zoom}
              isInlineEditing={isInlineEditing}
              isCropMode={inspectorTab === 'crop'}
              cropAspectRatio={cropAspectRatio}
              onUpdateCropLive={handleUpdateCropLive}
              onCommitCropHistory={handleCommitCropHistory}
              onSelectLayer={setSelectedLayerId}
              canPaste={Boolean(clipboardLayer)}
              onAddText={handleAddText}
              onInsertNextText={handleInsertNextUncheckedText}
              onSaveCurrent={handleSaveCurrent}
              onCopyLayer={handleCopyLayer}
              onPasteLayer={handlePasteLayer}
              onDuplicateLayer={handleDuplicateLayer}
              onDeleteLayer={handleDeleteLayer}
              onMoveLayerOrder={handleMoveLayerOrder}
              onUpdateLayerLive={updateCurrentLayerLive}
              onCommitHistory={handleCommitHistory}
              onStartInlineEdit={(id) => {
                setSelectedLayerId(id);
                setIsInlineEditing(true);
              }}
              onEndInlineEdit={() => setIsInlineEditing(false)}
              onPrev={handlePrev}
              onNext={handleNext}
              onOpenAlbum={requestOpenAlbum}
              onImageDimensions={handleImageDimensions}
              onDropFiles={handleDropFiles}
              onDropTextFromList={handleDropTextFromList}
            />

            {showInspector && (
              <>
                <div
                  className={`split-handle-v ${resizingSide === 'right' ? 'is-dragging' : ''}`}
                  onPointerDown={(e) => startSideResize('right', e)}
                  onDoubleClick={() =>
                    setLayout((p) => ({ ...p, rightWidth: DEFAULT_LAYOUT.rightWidth }))
                  }
                  title="Kéo trái/phải để đổi độ rộng cột chỉnh chữ (double-click đặt lại)"
                />
                <InspectorPanel
                  width={layout.rightWidth}
                  layerPaneHeight={layout.layerPaneHeight}
                  onLayerPaneHeightChange={(h) => setLayout((p) => ({ ...p, layerPaneHeight: h }))}
                  onResetLayerPaneHeight={() =>
                    setLayout((p) => ({ ...p, layerPaneHeight: DEFAULT_LAYOUT.layerPaneHeight }))
                  }
                  fonts={fonts}
                  layers={currentLayers}
                  selectedLayer={selectedLayer}
                  adjustments={currentAdjustments}
                  transform={currentTransform}
                  naturalWidth={currentEditState?.naturalWidth}
                  naturalHeight={currentEditState?.naturalHeight}
                  activeTab={inspectorTab}
                  cropAspectId={cropAspectId}
                  history={currentEditState?.history ?? []}
                  historyIndex={currentEditState?.historyIndex ?? 0}
                  currentThumbUrl={currentThumbUrl}
                  totalImages={images.length}
                  hasPrevColor={Boolean(lastUsedColor)}
                  hasSessionBackup={Boolean(currentEditState?.hasSessionBackup)}
                  hasPrevStyle={Boolean(lastUsedStyle)}
                  textInputRef={textInputRef}
                  stylePresets={stylePresets}
                  onTabChange={setInspectorTab}
                  onAddText={handleAddText}
                  onSelectLayer={setSelectedLayerId}
                  onUpdateLayer={handleUpdateLayer}
                  onUpdateAdjustments={handleUpdateAdjustments}
                  onCommitAdjustmentsHistory={handleCommitAdjustmentsHistory}
                  onApplyPhotoPreset={handleApplyPhotoPreset}
                  onResetAdjustments={handleResetAdjustments}
                  onCopyPrevColor={handleCopyPrevColor}
                  onApplyColorToAll={handleApplyColorToAll}
                  onRotate90={handleRotate90}
                  onFlip={handleFlip}
                  onStraightenLive={handleStraightenLive}
                  onStraightenCommit={handleStraightenCommit}
                  onSelectCropAspect={handleSelectCropAspect}
                  onResetTransform={handleResetTransform}
                  onApplyCropDone={() => setInspectorTab('text')}
                  onJumpToHistory={handleJumpToHistory}
                  onCommitHistory={(label) => handleCommitHistory(undefined, label)}
                  onDeleteLayer={handleDeleteLayer}
                  onDuplicateLayer={handleDuplicateLayer}
                  onMoveLayerOrder={handleMoveLayerOrder}
                  onApplyPreset={handleApplyPreset}
                  onAddStylePreset={handleAddStylePreset}
                  onRenameStylePreset={handleRenameStylePreset}
                  onUpdateStylePresetFromLayer={handleUpdateStylePresetFromLayer}
                  onDeleteStylePreset={handleDeleteStylePreset}
                  onResetStylePresets={handleResetStylePresets}
                  onSetDefaultStyle={handleSetDefaultStyle}
                  onCopyPrevStyle={handleCopyPrevStyle}
                  onRestoreOriginal={handleRestoreOriginal}
                />
              </>
            )}
          </>
        )}
      </div>

      {/* Bottom Filmstrip */}
      {album && !filmstripCollapsed && (
        <Filmstrip
          images={images}
          filteredIndices={filteredIndices}
          editStates={editStates}
          currentIndex={currentIndex}
          filter={filter}
          height={layout.filmstripHeight}
          onHeightChange={(h) => setLayout((p) => ({ ...p, filmstripHeight: h }))}
          onResetHeight={() =>
            setLayout((p) => ({ ...p, filmstripHeight: DEFAULT_LAYOUT.filmstripHeight }))
          }
          onFilterChange={setFilter}
          onSelectIndex={navigateToIndex}
          onDropFiles={handleAddImagesToAlbum}
          onRemoveFromAlbum={(idx) => handleRemoveImageFromAlbum(idx, true)}
          onRequestDeleteImage={(idx) => setDeleteImageIdx(idx)}
          onOpenGallery={() => setShowGallery(true)}
          onOpenBatchText={() => setShowBatchModal(true)}
          onOpenRenameModal={() => setShowRenameModal(true)}
          onOpenApplyStyle={handleOpenApplyStyleModal}
          onOpenVideoMaker={() => setShowVideoMaker(true)}
        />
      )}

      {/* Sleek bottom Status Bar (all notifications appear cleanly here) */}
      <footer className="statusbar">
        <div className="statusbar-left">
          <span className={`statusbar-msg ${statusNotice.kind}`} title={statusNotice.text}>
            {isSaving && <span className="spinner" style={{ width: 11, height: 11, borderWidth: 1.5 }} />}
            {!isSaving && statusNotice.kind === 'success' && <CheckCircle2 size={12} />}
            {!isSaving && statusNotice.kind === 'error' && <AlertCircle size={12} />}
            {!isSaving && statusNotice.kind === 'info' && <span className="status-dot dirty" style={{ background: '#60a5fa', boxShadow: 'none' }} />}
            <span>{isSaving ? 'Đang lưu ảnh…' : statusNotice.text}</span>
          </span>
        </div>

        <div className="statusbar-right">
          {updateStatus.state === 'downloaded' && (
            <button
              type="button"
              className="statusbar-update-btn is-ready"
              onClick={handleInstallUpdate}
              title={updateStatus.releaseNotes || `Đã tải xong v${updateStatus.availableVersion}. Bấm để khởi động lại & cập nhật`}
            >
              <ArrowUpCircle size={12} />
              <span>Cập nhật v{updateStatus.availableVersion} • Khởi động lại</span>
            </button>
          )}
          {(updateStatus.state === 'downloading' || updateStatus.state === 'available') && (
            <button
              type="button"
              className="statusbar-update-btn is-downloading"
              onClick={() => setShowSettings(true)}
              title={updateStatus.message}
            >
              <Download size={11.5} />
              <span>
                Đang tải v{updateStatus.availableVersion}
                {updateStatus.state === 'downloading' ? ` (${updateStatus.progressPercent ?? 0}%)` : '…'}
              </span>
            </button>
          )}
          {album && currentImage ? (
            <>
              <span className="statusbar-item">
                Ảnh {currentIndex + 1}/{album.images.length}
              </span>
              <span className="statusbar-sep">•</span>
              <span className="statusbar-item">
                Đã lưu {savedCount}/{album.images.length}
              </span>
              {dirtyIndices.length > 0 && (
                <>
                  <span className="statusbar-sep">•</span>
                  <button
                    type="button"
                    className="statusbar-update-btn"
                    style={{
                      color: '#fcd34d',
                      background: 'rgba(245, 158, 11, 0.14)',
                      border: '1px solid rgba(245, 158, 11, 0.35)',
                      padding: '1px 7px',
                      borderRadius: 6,
                      fontSize: 11,
                    }}
                    disabled={isSaving}
                    onClick={handleSaveAllDirty}
                    title={
                      !settings.autoSaveOnNavigate && dirtyIndices.length >= 5
                        ? 'Bấm để lưu tất cả ngay. Mẹo: bạn có thể bật "Tự động lưu khi chuyển ảnh" trong Cài đặt!'
                        : 'Bấm để lưu tất cả ảnh nháp chưa lưu (Ctrl+Shift+S)'
                    }
                  >
                    {dirtyIndices.length} ảnh nháp chưa lưu • Lưu ngay
                  </button>
                  {!settings.autoSaveOnNavigate && dirtyIndices.length >= 5 && (
                    <button
                      type="button"
                      className="statusbar-item"
                      style={{ color: '#93c5fd', background: 'none', border: 'none', cursor: 'pointer', fontSize: 11, textDecoration: 'underline' }}
                      onClick={() => setSettings((p) => ({ ...p, autoSaveOnNavigate: true }))}
                      title="Tự động lưu mỗi khi chuyển sang ảnh khác"
                    >
                      Bật tự lưu
                    </button>
                  )}
                </>
              )}
              <span className="statusbar-sep">•</span>
              <span className="statusbar-item">
                JPG {Math.round(settings.jpegQuality * 100)}%
              </span>
              <span className="statusbar-sep">•</span>
              <span className="statusbar-item" style={{ color: 'var(--text-muted)' }}>
                v{__APP_VERSION__}
              </span>
            </>
          ) : (
            <span className="statusbar-item">Hado Album Caption v{__APP_VERSION__}</span>
          )}
        </div>
      </footer>

      {/* Modals */}
      {showSettings && (
        <SettingsModal
          settings={settings}
          hasAlbum={Boolean(album)}
          updateStatus={updateStatus}
          onCheckUpdates={handleCheckUpdates}
          onInstallUpdate={handleInstallUpdate}
          onOpenReleases={handleOpenReleases}
          onChange={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
          onClearHistory={async () => {
            await window.electronAPI.clearAlbumHistory();
            setEditStates((prev) => {
              const next: Record<string, ImageEditState> = {};
              for (const [k, v] of Object.entries(prev)) {
                next[k] = { ...v, hasSessionBackup: false };
              }
              return next;
            });
            pushToast('info', 'Đã dọn các bản gốc đã lưu của album hiện tại.');
          }}
          onExportBackup={handleExportBackup}
          onImportBackup={handleImportBackup}
          onOpenLogsFolder={handleOpenLogsFolder}
          onOpenOnboarding={() => {
            setShowSettings(false);
            setShowOnboarding(true);
          }}
          onClose={() => setShowSettings(false)}
        />
      )}
      {showExportModal && album && (
        <ExportModal
          folderName={album.folderName}
          images={album.images}
          editStates={editStates}
          rawListText={rawListText}
          defaultQuality={settings.jpegQuality}
          watermark={settings.watermark}
          corruptFiles={albumCorruptFiles}
          onConfirmExport={executeExportAlbum}
          onClose={() => setShowExportModal(false)}
        />
      )}
      {showOnboarding && (
        <OnboardingModal
          onClose={() => {
            setShowOnboarding(false);
            setSettings((prev) => ({ ...prev, onboardingSeen: true }));
          }}
        />
      )}
      {showQuickSetup && (
        <QuickSetupModal
          settings={settings}
          defaultStyle={defaultStyle}
          onChangeSettings={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
          onApplyDefaultStyle={(stylePatch) => {
            setDefaultStyle((prev) => ({
              ...prev,
              ...stylePatch,
              stroke: stylePatch.stroke ? { ...stylePatch.stroke } : prev.stroke,
              shadow: stylePatch.shadow ? { ...stylePatch.shadow } : prev.shadow,
              background: stylePatch.background ? { ...stylePatch.background } : prev.background,
            }));
            pushToast('success', 'Đã cập nhật mẫu chữ mặc định.');
          }}
          onClose={() => setShowQuickSetup(false)}
        />
      )}
      {showShortcuts && <ShortcutsModal onClose={() => setShowShortcuts(false)} />}
      {showVideoMaker && album && (
        <VideoMaker
          mode="inline"
          workspaceKey={album.folderPath}
          folderName={album.folderName}
          photos={videoPhotoSources}
          onPopOut={handleOpenVideoWindow}
          onClose={() => setShowVideoMaker(false)}
        />
      )}
      {showGallery && album && (
        <GallerySorter
          mode="inline"
          folderName={album.folderName}
          items={galleryItems}
          fonts={fonts}
          defaultFontFamily={defaultStyle.fontFamily}
          albumRenameMode={settings.albumRenameMode ?? 'prefix'}
          albumRenameRule={settings.albumRenameRule}
          albumRenameDate={settings.albumRenameDate ?? ''}
          currentId={currentImage?.id ?? null}
          isApplying={isApplyingOrder}
          onApply={handleApplyGalleryOrder}
          onSelectImage={(imageId) => {
            const idx = album.images.findIndex((i) => i.id === imageId);
            if (idx >= 0) navigateToIndex(idx);
            setShowGallery(false);
          }}
          onRotateImage={handleRotateImageById}
          onBatchApply={handleBatchApplyText}
          onBatchDelete={handleBatchDeleteText}
          onOpenRenameSettings={() => setShowRenameModal(true)}
          onPopOut={handleOpenGalleryWindow}
          onClose={() => setShowGallery(false)}
        />
      )}
      {showBatchModal && album && (
        <BatchTextModal
          items={galleryItems}
          orderedIds={album.images.map((i) => i.id)}
          fonts={fonts}
          defaultFontFamily={defaultStyle.fontFamily}
          watermark={settings.watermark}
          onChangeWatermark={(next) => setSettings((p) => ({ ...p, watermark: next }))}
          onApply={handleBatchApplyText}
          onDelete={handleBatchDeleteText}
          onClose={() => setShowBatchModal(false)}
        />
      )}
      {showRenameModal && album && (
        <AlbumRenameModal
          items={galleryItems}
          orderedIds={album.images.map((i) => i.id)}
          folderName={album.folderName}
          initialMode={settings.albumRenameMode ?? 'prefix'}
          initialRule={settings.albumRenameRule}
          initialDate={settings.albumRenameDate ?? ''}
          usedAlbumPrefixes={settings.usedAlbumPrefixes ?? []}
          isApplying={isApplyingOrder}
          onSaveRule={(cfg: AlbumRenameApplyConfig) => {
            setSettings((prev) => ({
              ...prev,
              albumRenameMode: cfg.mode,
              albumRenameRule: cfg.rule,
              albumRenameDate: cfg.dateStr,
            }));
          }}
          onApplyRename={async (ids, cfg) => {
            await handleApplyGalleryOrder(ids, true, cfg.separator, {
              mode: cfg.mode,
              rule: cfg.rule,
              dateStr: cfg.dateStr,
            });
          }}
          onClose={() => setShowRenameModal(false)}
        />
      )}
      {showApplyStyleModal && album && (() => {
        const curLayers = editStates[album.images[currentIndex]?.id]?.layers ?? [];
        const src =
          (selectedLayerId && !isBatchLayerId(selectedLayerId)
            ? curLayers.find((l) => l.id === selectedLayerId)
            : null) ?? curLayers.find((l) => !isBatchLayerId(l.id));
        if (!src) return null;
        let targetPhotoCount = 0;
        let targetLayerCount = 0;
        let batchLayerCount = 0;
        for (const img of album.images) {
          const st = editStates[img.id];
          if (!st) continue;
          const mainCount = st.layers.filter((l) => !isBatchLayerId(l.id)).length;
          const bCount = st.layers.length - mainCount;
          if (mainCount > 0) targetPhotoCount += 1;
          targetLayerCount += mainCount;
          batchLayerCount += bCount;
        }
        return (
          <ApplyStyleModal
            sourceLayer={src}
            targetPhotoCount={targetPhotoCount}
            targetLayerCount={targetLayerCount}
            batchLayerCount={batchLayerCount}
            onApply={handleApplyStyleToAlbum}
            onClose={() => setShowApplyStyleModal(false)}
          />
        );
      })()}
      {deleteImageIdx !== null && album && album.images[deleteImageIdx] && (() => {
        const target = album.images[deleteImageIdx];
        const st = editStates[target.id];
        return (
          <DeleteImageModal
            fileName={target.fileName}
            imageUrl={buildAlbumImageUrl(target.filePath, st?.fileVersion ?? 1, false)}
            indexLabel={`Ảnh ${deleteImageIdx + 1} / ${album.images.length}`}
            onCancel={() => setDeleteImageIdx(null)}
            onRemoveFromAlbum={() => {
              const idx = deleteImageIdx;
              setDeleteImageIdx(null);
              handleRemoveImageFromAlbum(idx, true);
            }}
            onDeleteFile={async () => {
              const idx = deleteImageIdx;
              setDeleteImageIdx(null);
              await handleDeleteImageFile(idx);
            }}
          />
        );
      })()}
      {missingWorkspace && (
        <div className="modal-backdrop" onClick={() => setMissingWorkspace(null)}>
          <div
            className="modal-card"
            style={{ width: 460, maxWidth: '94vw' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <FolderSearch size={17} style={{ color: '#f59e0b' }} />
                Không tìm thấy thư mục Workspace
              </div>
              <button
                type="button"
                className="btn btn-sm btn-icon btn-ghost"
                onClick={() => setMissingWorkspace(null)}
              >
                ×
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 13, color: 'var(--text-primary)', lineHeight: 1.5 }}>
                Thư mục <strong>{missingWorkspace.folderName}</strong> có thể đã được di chuyển hoặc đổi tên.
              </div>
              <div
                style={{
                  fontSize: 11.5,
                  color: 'var(--text-muted)',
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 8,
                  padding: '8px 10px',
                  wordBreak: 'break-all',
                }}
              >
                Đường dẫn cũ: {missingWorkspace.folderPath}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                Chọn lại vị trí mới để giữ nguyên toàn bộ <strong>List Text</strong>, vị trí ảnh đang làm dở và ảnh xem trước.
              </div>
            </div>
            <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  const id = missingWorkspace.id;
                  setMissingWorkspace(null);
                  handleRemoveWorkspace(id);
                }}
              >
                Xoá khỏi danh sách
              </button>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn" onClick={() => setMissingWorkspace(null)}>
                  Đóng
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => handleRelocateWorkspace(missingWorkspace)}
                >
                  <FolderSearch size={14} />
                  Chọn đường dẫn mới
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {pendingAction && (
        <UnsavedDialog
          dirtyCount={dirtyIndices.length}
          isSaving={isSaving}
          onCancel={() => setPendingAction(null)}
          onDiscardAndProceed={executePendingAction}
          onSaveAllAndProceed={async () => {
            const ok = await handleSaveAllDirty();
            if (ok) await executePendingAction();
          }}
        />
      )}
    </div>
  );
}
