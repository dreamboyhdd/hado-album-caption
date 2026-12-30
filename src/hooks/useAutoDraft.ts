import { useEffect, useRef } from 'react';
import { AlbumDraftEntry, AlbumLoadResult, ImageEditState } from '../types';
import { isDefaultAdjustments } from '../utils/colorPresets';
import { isDefaultTransform } from '../utils/imageTransform';

/**
 * Persists unsaved (dirty) edits per album as lightweight JSON outside image files
 * so sudden power loss / crash never loses in-progress captions, color edits, or crops.
 */
export function useAutoDraft(
  album: AlbumLoadResult | null,
  editStates: Record<string, ImageEditState>,
  initialHasDrafts: boolean
) {
  const lastDraftSigRef = useRef<string>('');
  const hasSavedDraftsRef = useRef<boolean>(initialHasDrafts);

  useEffect(() => {
    hasSavedDraftsRef.current = initialHasDrafts;
    lastDraftSigRef.current = '';
  }, [album?.folderPath, initialHasDrafts]);

  useEffect(() => {
    if (!album) {
      lastDraftSigRef.current = '';
      hasSavedDraftsRef.current = false;
      return;
    }

    const items: Record<string, AlbumDraftEntry> = {};
    let dirtyCount = 0;
    for (const img of album.images) {
      const st = editStates[img.id];
      if (!st || st.status !== 'dirty') continue;
      const hasColor = !isDefaultAdjustments(st.adjustments);
      const hasTransform = !isDefaultTransform(st.transform);
      items[img.fileName.toLowerCase()] = {
        fileName: img.fileName,
        layers: st.layers,
        adjustments: hasColor ? st.adjustments : undefined,
        transform: hasTransform ? st.transform : undefined,
        updatedAtMs: Date.now(),
      };
      dirtyCount += 1;
    }

    const sig =
      dirtyCount === 0
        ? ''
        : JSON.stringify(
            Object.entries(items)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([k, v]) => [k, v.layers, v.adjustments, v.transform])
          );
    if (sig === lastDraftSigRef.current) return;

    const timer = window.setTimeout(() => {
      if (dirtyCount === 0) {
        if (hasSavedDraftsRef.current) {
          hasSavedDraftsRef.current = false;
          window.electronAPI?.clearAlbumDrafts?.(album.folderPath).catch(() => {});
        }
      } else {
        hasSavedDraftsRef.current = true;
        window.electronAPI?.saveAlbumDrafts?.(album.folderPath, items).catch(() => {});
      }
      lastDraftSigRef.current = sig;
    }, 800);

    return () => window.clearTimeout(timer);
  }, [album, editStates]);
}
