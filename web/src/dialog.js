import { useRef } from 'react';

// Native modal dialogs retarget backdrop events to <dialog> itself. Its
// padding does too, so require a point outside the dialog's border box.
function onBackdrop(event) {
  if (event.target !== event.currentTarget) return false;
  const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
  return event.clientX < left || event.clientX >= right
    || event.clientY < top || event.clientY >= bottom;
}

export function useBackdropDismiss(dismiss) {
  const started = useRef(null);
  return {
    onPointerDown(event) {
      started.current = event.isPrimary && event.button === 0 && onBackdrop(event)
        ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
    },
    onPointerUp(event) {
      const start = started.current;
      if (!start || event.pointerId !== start.id || !onBackdrop(event)
        || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) {
        started.current = null;
      }
    },
    onPointerCancel() { started.current = null; },
    onClick(event) {
      const start = started.current;
      started.current = null;
      // Dismiss on click, after the pointer gesture completes. A press that
      // starts inside, or a release that ends inside, never dismisses.
      if (start && event.detail > 0 && onBackdrop(event)) dismiss();
    },
  };
}
