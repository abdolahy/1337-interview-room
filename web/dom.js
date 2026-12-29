export const byId = id => document.getElementById(id);

/** Replaces an element's content, keeping keyboard focus when the same control is still there. */
export function setContent(element, markup) {
  const focused = element.contains(document.activeElement) ? document.activeElement : null;
  element.innerHTML = markup;
  if (!focused) return;
  const controls = [...element.querySelectorAll('button, a, summary')];
  controls.find(control => control.isEqualNode(focused))?.focus({ preventScroll: true });
}
