// A classic script loaded in <head>, so the saved theme applies before first paint.
(() => {
  let theme = 'light';
  try {
    theme = localStorage.getItem('room-theme') || theme;
  } catch {
    // Storage can be blocked; the default theme still works.
  }
  document.documentElement.dataset.theme = theme;
})();
