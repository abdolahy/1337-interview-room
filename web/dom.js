export const byId = id => document.getElementById(id);

/** Replaces an element's content, keeping keyboard focus when the same control is still there. */
export function setContent(element, markup) {
  const focused = element.contains(document.activeElement) ? document.activeElement : null;
  element.innerHTML = markup;
  if (!focused) return;
  const controls = [...element.querySelectorAll('button, a, summary')];
  controls.find(control => isSameControl(control, focused))?.focus({ preventScroll: true });
}

/** The data attributes say what a control does; its class changes, for example, on the current page. */
const isSameControl = (a, b) => a.tagName === b.tagName && JSON.stringify(a.dataset) === JSON.stringify(b.dataset);
