import React from 'react';
import ReactDOM from 'react-dom/client';
import { installWebFallbackIfNeeded } from './utils/webFallback';
import App from './App';
import { GalleryStandaloneApp } from './components/GalleryStandaloneApp';
import { VideoStandaloneApp } from './components/VideoStandaloneApp';
import './styles/app.css';

installWebFallbackIfNeeded();

if (window.electronAPI && !(window as { __ACS_WEB_DEMO__?: boolean }).__ACS_WEB_DEMO__) {
  document.body.classList.add('is-electron');
}

const params = new URLSearchParams(window.location.search);
const isStandaloneGallery = params.get('gallery') === '1';
const isStandaloneVideo = params.get('video') === '1';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isStandaloneVideo ? (
      <VideoStandaloneApp />
    ) : isStandaloneGallery ? (
      <GalleryStandaloneApp />
    ) : (
      <App />
    )}
  </React.StrictMode>
);
