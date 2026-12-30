import { useEffect, useRef } from 'react';
import { AlbumLoadResult, WorkspaceRecord } from '../types';

interface UseWorkspaceSyncParams {
  album: AlbumLoadResult | null;
  savedCount: number;
  currentIndex: number;
  currentThumbs: string[];
  rawListText: string;
  onUpdateWorkspaces: (updater: (prev: WorkspaceRecord[]) => WorkspaceRecord[]) => void;
}

/**
 * Syncs current album snapshot to the durable per-workspace store.
 * Sends preview thumbnails only when they actually change so routine saves stay <1KB.
 */
export function useWorkspaceSync({
  album,
  savedCount,
  currentIndex,
  currentThumbs,
  rawListText,
  onUpdateWorkspaces,
}: UseWorkspaceSyncParams) {
  const lastSavedThumbsKeyRef = useRef<string>('');

  useEffect(() => {
    if (!album) return;
    const timer = window.setTimeout(() => {
      const wsId = album.folderPath.toLowerCase();
      const record: WorkspaceRecord = {
        id: wsId,
        folderPath: album.folderPath,
        folderName: album.folderName,
        folderCreatedMs: album.folderCreatedMs,
        totalImages: album.images.length,
        editedCount: savedCount,
        lastIndex: currentIndex,
        lastOpenedMs: Date.now(),
        previewThumbs: currentThumbs,
        listText: rawListText,
      };
      onUpdateWorkspaces((prev) => {
        const existing = prev.find((item) => item.id === wsId);
        const rest = prev.filter((item) => item.id !== wsId);
        return [
          {
            ...record,
            folderCreatedMs: record.folderCreatedMs ?? existing?.folderCreatedMs,
          },
          ...rest,
        ];
      });

      const thumbsKey = `${wsId}:${currentThumbs.length}:${currentThumbs[0]?.slice(0, 32) ?? ''}:${currentThumbs[currentThumbs.length - 1]?.slice(-32) ?? ''}`;
      const payload: WorkspaceRecord =
        currentThumbs.length > 0 && thumbsKey !== lastSavedThumbsKeyRef.current
          ? record
          : { ...record, previewThumbs: [] };
      if (currentThumbs.length > 0 && thumbsKey !== lastSavedThumbsKeyRef.current) {
        lastSavedThumbsKeyRef.current = thumbsKey;
      }
      window.electronAPI?.saveWorkspace?.(payload).catch(() => {});
    }, 350);

    return () => window.clearTimeout(timer);
  }, [album, savedCount, currentIndex, currentThumbs, rawListText, onUpdateWorkspaces]);
}
