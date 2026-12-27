import React, { useEffect, useState } from 'react';
import { GalleryItemSnapshot } from '../types';
import { BatchRuleConfig, BatchTextApplyPayload, BatchTextDeletePayload } from '../utils/batchCode';
import { PrefixSeparator } from '../utils/galleryOrder';
import { GallerySorter } from './GallerySorter';

export const GalleryStandaloneApp: React.FC = () => {
  const [folderName, setFolderName] = useState<string>('');
  const [items, setItems] = useState<GalleryItemSnapshot[]>([]);
  const [fonts, setFonts] = useState<string[]>([]);
  const [albumRenameMode, setAlbumRenameMode] = useState<'prefix' | 'rule'>('prefix');
  const [albumRenameRule, setAlbumRenameRule] = useState<BatchRuleConfig | undefined>(undefined);
  const [albumRenameDate, setAlbumRenameDate] = useState<string>('');
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [isApplying, setIsApplying] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>('Đang đồng bộ danh sách ảnh…');

  useEffect(() => {
    document.title = 'Sắp xếp ảnh — Hado Album Caption';
    const unsub = window.electronAPI.onGallerySync((msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'gallery:state') {
        setFolderName(msg.folderName);
        setItems(msg.items);
        setCurrentId(msg.currentId);
        if (Array.isArray(msg.fonts)) setFonts(msg.fonts);
        if (msg.albumRenameMode) setAlbumRenameMode(msg.albumRenameMode);
        if (msg.albumRenameRule) setAlbumRenameRule(msg.albumRenameRule);
        if (typeof msg.albumRenameDate === 'string') setAlbumRenameDate(msg.albumRenameDate);
        setStatusMessage(null);
      } else if (msg.type === 'gallery:applied') {
        setIsApplying(false);
        setStatusMessage(msg.message);
        window.setTimeout(() => setStatusMessage(null), 4000);
      }
    });
    window.electronAPI.sendGallerySync({ type: 'gallery:request-state' });
    return unsub;
  }, []);

  const handleApply = (orderedIds: string[], addPrefix: boolean, separator: PrefixSeparator) => {
    setIsApplying(true);
    setStatusMessage('Đang sắp xếp & đổi tên file…');
    window.electronAPI.sendGallerySync({
      type: 'gallery:apply-order',
      orderedIds,
      addPrefix,
      separator,
    });
  };

  const handleSelectImage = (imageId: string) => {
    window.electronAPI.sendGallerySync({ type: 'gallery:select-image', imageId });
  };

  const handleRotateImage = (imageId: string, delta: 90 | -90) => {
    window.electronAPI.sendGallerySync({ type: 'gallery:rotate-image', imageId, delta });
  };

  const handleBatchApply = (payload: BatchTextApplyPayload) => {
    window.electronAPI.sendGallerySync({ type: 'gallery:batch-apply', payload });
  };

  const handleBatchDelete = (payload: BatchTextDeletePayload) => {
    window.electronAPI.sendGallerySync({ type: 'gallery:batch-delete', payload });
  };

  return (
    <GallerySorter
      mode="standalone"
      folderName={folderName}
      items={items}
      fonts={fonts}
      albumRenameMode={albumRenameMode}
      albumRenameRule={albumRenameRule}
      albumRenameDate={albumRenameDate}
      currentId={currentId}
      isApplying={isApplying}
      statusMessage={statusMessage}
      onApply={handleApply}
      onSelectImage={handleSelectImage}
      onRotateImage={handleRotateImage}
      onBatchApply={handleBatchApply}
      onBatchDelete={handleBatchDelete}
      onClose={() => window.close()}
    />
  );
};
