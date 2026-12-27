import React, { useEffect, useState } from 'react';
import { GalleryItemSnapshot } from '../types';
import { PrefixSeparator } from '../utils/galleryOrder';
import { GallerySorter } from './GallerySorter';

export const GalleryStandaloneApp: React.FC = () => {
  const [folderName, setFolderName] = useState<string>('');
  const [items, setItems] = useState<GalleryItemSnapshot[]>([]);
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

  return (
    <GallerySorter
      mode="standalone"
      folderName={folderName}
      items={items}
      currentId={currentId}
      isApplying={isApplying}
      statusMessage={statusMessage}
      onApply={handleApply}
      onSelectImage={handleSelectImage}
      onRotateImage={handleRotateImage}
      onClose={() => window.close()}
    />
  );
};
