import React, { useEffect, useState } from 'react';
import { VideoPhotoSource } from '../utils/videoEngine';
import { VideoMaker } from './VideoMaker';

export const VideoStandaloneApp: React.FC = () => {
  const [workspaceKey, setWorkspaceKey] = useState<string>('');
  const [folderName, setFolderName] = useState<string>('');
  const [photos, setPhotos] = useState<VideoPhotoSource[]>([]);
  const [loaded, setLoaded] = useState<boolean>(false);

  useEffect(() => {
    document.title = 'Tạo video nhanh — Hado Album Caption';
    const unsub = window.electronAPI.onVideoSync((msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'video:state') {
        setWorkspaceKey(msg.workspaceKey);
        setFolderName(msg.folderName);
        setPhotos(msg.photos);
        setLoaded(true);
      }
    });
    window.electronAPI.sendVideoSync({ type: 'video:request-state' });
    return unsub;
  }, []);

  // Wait briefly for initial album sync so timeline auto-seeds properly
  if (!loaded) {
    return (
      <div
        className="vm-overlay"
        style={{ alignItems: 'center', justifyContent: 'center', gap: 10, color: 'var(--text-secondary)' }}
      >
        <span className="spinner" style={{ width: 22, height: 22 }} />
        <span style={{ fontSize: 12.5 }}>Đang đồng bộ danh sách ảnh từ cửa sổ chính…</span>
      </div>
    );
  }

  return (
    <VideoMaker
      mode="standalone"
      workspaceKey={workspaceKey || folderName}
      folderName={folderName}
      photos={photos}
      onClose={() => window.close()}
    />
  );
};
