// Install hints for the PWA. Only browsers that implement app install fire `beforeinstallprompt`
// (Chrome, Edge; not Safari or Firefox, nor Chromium browsers without app install such as Arc and
// Dia), so the Install button appears only once that event arrives, and every other browser gets
// a sentence saying where its own install option lives.

/**
 * Where this browser keeps its install option:
 * 'ios'    iPhone and iPad, where every browser installs from Share → Add to Home Screen;
 * 'safari' Safari on the Mac, which installs from File → Add to Dock but never fires the event;
 * 'other'  everything else (Chromium browsers may fire the event; the rest use their menu, if any).
 * @param {Navigator | undefined} nav
 */
export function installPlatform(nav) {
  const ua = nav?.userAgent ?? '';
  const apple = (nav?.vendor ?? '').startsWith('Apple');
  const mac = /Macintosh/.test(ua);
  // iPadOS asks for desktop sites with a Mac user agent; touch support gives it away.
  if (/iPhone|iPad|iPod/.test(ua) || (apple && mac && nav.maxTouchPoints > 1)) return 'ios';
  if (apple && mac) return 'safari';
  return 'other';
}

const MENU_HINTS = {
  ios: 'To install, use Share → Add to Home Screen.',
  safari: 'To install, use File → Add to Dock.',
  other: 'To install, use the browser menu if it supports web apps (Chrome and Edge do).',
};

/**
 * What the settings page shows about installing.
 * @param {object} state
 * @param {boolean} [state.standalone] running as the installed app
 * @param {boolean} [state.installed] installed during this visit
 * @param {boolean} [state.canPrompt] a deferred `beforeinstallprompt` event is waiting
 * @param {string} [state.platform] from installPlatform()
 * @returns {{ button: boolean, hint: string }} whether to show the Install button, and the sentence under it
 */
export function installUi({ standalone = false, installed = false, canPrompt = false, platform = 'other' } = {}) {
  if (standalone) return { button: false, hint: 'Running as an installed app.' };
  if (installed) return { button: false, hint: 'Installed — runs as a standalone app.' };
  if (canPrompt) return { button: true, hint: 'Install from here or the browser menu.' };
  return { button: false, hint: MENU_HINTS[platform] ?? MENU_HINTS.other };
}
