import React from 'react';
import ReactDOM from 'react-dom/client';
import { installWebFallbackIfNeeded } from './utils/webFallback';
import App from './App';
import './styles/app.css';

installWebFallbackIfNeeded();

if (window.electronAPI && !(window as { __ACS_WEB_DEMO__?: boolean }).__ACS_WEB_DEMO__) {
  document.body.classList.add('is-electron');
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
