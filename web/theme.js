import { icon } from './icons.js';

const root = document.documentElement;

export function toggleTheme() {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  try {
    localStorage.setItem('room-theme', root.dataset.theme);
  } catch {
    // Storage can be blocked; the choice then lasts until the page reloads.
  }
  syncThemeButtons();
}

/** Call after rendering a theme button, so it matches the current theme. */
export function syncThemeButtons() {
  const isDark = root.dataset.theme === 'dark';
  const label = isDark ? 'Switch to light mode' : 'Switch to dark mode';
  for (const button of document.querySelectorAll('.theme-toggle')) {
    button.innerHTML = icon(isDark ? 'sun' : 'moon');
    button.title = label;
    button.setAttribute('aria-label', label);
  }
}
