import type { desktopApi } from '../electron/preload';

declare global {
  interface Window {
    bobDesktop: typeof desktopApi;
  }
}

export {};
