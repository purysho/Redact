import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

// Offline support: register the generated service worker for the web build only — never in dev, never inside
// the Electron shell (file://) and never in other embedded previews that cannot serve a same-origin sw.js.
declare global {
  interface Window {
    redactDesktop?: { platform: string };
  }
}

const isDesktopShell = typeof window.redactDesktop !== 'undefined' || window.location.protocol === 'file:';
if (import.meta.env.PROD && !isDesktopShell && 'serviceWorker' in navigator && /^https?:$/.test(window.location.protocol)) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(new URL('sw.js', document.baseURI).href).catch(() => undefined);
  });
}
