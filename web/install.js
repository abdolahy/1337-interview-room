// Installing the site as an app, on browsers that support it.

import { openDialog } from './dialog.js';
import { html } from './html.js';

// Only Safari and the other iPhone and iPad browsers define navigator.standalone.
// They never offer installation themselves.
const NEEDS_MANUAL_INSTALL = 'standalone' in navigator && navigator.maxTouchPoints > 0;

let installPrompt = null; // the browser's offer, which can be used once
let notifyChange;

const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

export const canInstall = () => !isInstalled() && (NEEDS_MANUAL_INSTALL || installPrompt !== null);

function setInstallPrompt(prompt) {
  installPrompt = prompt;
  notifyChange();
}

/** Registers the service worker. Calls `onChange` when canInstall() may have changed. */
export function enableInstall(onChange) {
  notifyChange = onChange;
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    setInstallPrompt(event);
  });
  window.addEventListener('appinstalled', () => setInstallPrompt(null));
  // The site works without the service worker, for example in a private window.
  navigator.serviceWorker?.register('/service-worker.js').catch(() => {});
}

export async function installApp() {
  if (!installPrompt) {
    showInstallSteps();
    return;
  }
  const prompt = installPrompt;
  setInstallPrompt(null);
  await prompt.prompt();
}

function showInstallSteps() {
  openDialog('Install app', html`
    <p>1. Open the browser's Share menu.</p>
    <p>2. Choose Add to Home Screen.</p>
    <p>3. Tap Add.</p>`);
}
