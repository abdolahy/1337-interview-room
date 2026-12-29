import { SLOT_MINUTES } from '../shared/rules.js';
import { formatMinute } from '../shared/time.js';
import { SLOT_HEIGHT } from './calendar.js';

// A finger that moves further than this is scrolling, not choosing a time.
const TAP_TOLERANCE = 12;

let drag = null;

export const isDragging = () => drag !== null;

/** Calls onSelect({ day, start, end }) after a drag, or a tap, on free time. */
export function enableCalendarDrag(onSelect) {
  document.addEventListener('pointerdown', startDrag);
  document.addEventListener('pointermove', moveDrag);
  document.addEventListener('pointercancel', event => {
    if (event.pointerId === drag?.pointerId) endDrag();
  });
  document.addEventListener('pointerup', event => {
    if (event.pointerId !== drag?.pointerId) return;
    const { column, fromY } = drag;
    const range = selectedRange();
    endDrag();
    const isScroll = event.pointerType !== 'mouse' && Math.abs(event.clientY - fromY) > TAP_TOLERANCE;
    if (column.isConnected && !isScroll) onSelect({ day: column.dataset.day, ...range });
  });
}

function startDrag(event) {
  const block = event.target.closest('.cellblock.open');
  if (event.button !== 0 || !block) return;
  endDrag();

  const column = block.closest('.daycol');
  drag = {
    column,
    pointerId: event.pointerId,
    fromY: event.clientY,
    min: Number(block.dataset.start),
    max: Number(block.dataset.end) - SLOT_MINUTES
  };
  drag.anchor = drag.current = slotAt(event.clientY);

  // Touch keeps its native scrolling, so only a mouse draws a selection.
  if (event.pointerType !== 'mouse') return;
  event.preventDefault();
  column.setPointerCapture(event.pointerId);
  drag.selection = document.createElement('div');
  drag.selection.className = 'selection';
  column.append(drag.selection);
  drawSelection();
}

function moveDrag(event) {
  if (event.pointerId !== drag?.pointerId || !drag.selection) return;
  drag.current = slotAt(event.clientY);
  drawSelection();
}

function endDrag() {
  drag?.selection?.remove();
  drag = null;
}

/** The slot under the pointer, kept inside the free range where the drag began. */
function slotAt(clientY) {
  const offset = clientY - drag.column.getBoundingClientRect().top;
  const minute = Math.floor(offset / SLOT_HEIGHT) * SLOT_MINUTES;
  return Math.max(drag.min, Math.min(drag.max, minute));
}

const selectedRange = () => ({
  start: Math.min(drag.anchor, drag.current),
  end: Math.max(drag.anchor, drag.current) + SLOT_MINUTES
});

function drawSelection() {
  const { start, end } = selectedRange();
  const { style } = drag.selection;
  style.top = `${start / SLOT_MINUTES * SLOT_HEIGHT}px`;
  style.height = `${(end - start) / SLOT_MINUTES * SLOT_HEIGHT}px`;
  drag.selection.textContent = `${formatMinute(start)} – ${formatMinute(end)} · ${end - start} min`;
}
