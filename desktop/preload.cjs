/**
 * Sandbox-safe preload for the Redact desktop shell. It exposes a single read-only flag so the web build can
 * tell it is running inside the desktop app (for example, to skip service-worker registration).
 */
const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('redactDesktop', {
  platform: process.platform,
});
