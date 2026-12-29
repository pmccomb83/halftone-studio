import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent, RefObject } from 'react';

const INTERACTIVE_TARGET =
  'button, a, input, select, textarea, label, option, [contenteditable="true"], [role="button"], [role="slider"], [role="switch"], [role="textbox"], [role="combobox"]';

type DragState = {
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  baseLeft: number;
  baseTop: number;
  width: number;
  height: number;
};

function clampAxis(value: number, low: number, high: number, fallback: number): number {
  if (low > high) return fallback;
  return Math.min(high, Math.max(low, value));
}

/** Let the user move a modal by its [data-modal-drag-handle] area, inside the viewport. */
export function useDraggableModal<T extends HTMLElement>(dialogRef: RefObject<T | null>, active = true) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const offsetRef = useRef(offset);
  const dragRef = useRef<DragState | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (active) return;
    dragRef.current = null;
    setDragging(false);
    const origin = { x: 0, y: 0 };
    offsetRef.current = origin;
    setOffset(origin);
  }, [active]);

  const updateOffset = (next: { x: number; y: number }) => {
    offsetRef.current = next;
    setOffset(next);
  };

  const onPointerDown = (event: ReactPointerEvent<T>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const target = event.target as Element | null;
    const dialog = dialogRef.current;
    if (!target || !dialog) return;
    const handle = target.closest('[data-modal-drag-handle]');
    if (!handle || !dialog.contains(handle)) return;
    if (target.closest(INTERACTIVE_TARGET)) return;

    const rect = dialog.getBoundingClientRect();
    const current = offsetRef.current;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: current.x,
      originY: current.y,
      baseLeft: rect.left - current.x,
      baseTop: rect.top - current.y,
      width: rect.width,
      height: rect.height,
    };
    setDragging(true);
  };

  const onPointerMove = (event: ReactPointerEvent<T>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const minX = -drag.baseLeft;
    const maxX = window.innerWidth - drag.baseLeft - drag.width;
    const minY = -drag.baseTop;
    const maxY = window.innerHeight - drag.baseTop - drag.height;
    updateOffset({
      x: clampAxis(drag.originX + event.clientX - drag.startX, minX, maxX, drag.originX),
      y: clampAxis(drag.originY + event.clientY - drag.startY, minY, maxY, drag.originY),
    });
  };

  const endDrag = (event: ReactPointerEvent<T>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const style: CSSProperties | undefined =
    offset.x !== 0 || offset.y !== 0
      ? { transform: `translate3d(${offset.x}px, ${offset.y}px, 0)` }
      : undefined;

  return {
    style,
    onPointerDown,
    onPointerMove,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onLostPointerCapture: endDrag,
    'data-dragging': dragging ? 'true' : undefined,
  };
}
