/**
 * Mark an element with this attribute when presses inside it must not count as
 * presses outside a dismissable popover, such as a guided tour layered over
 * an open panel.
 */
export const OVERLAY_IGNORE_ATTRIBUTE = 'data-overlay-ignore';

/** Whether a press on `element` should dismiss a popover it is outside of. */
export function isOutsideOverlayIgnore(element: Element): boolean {
  return !element.closest(`[${OVERLAY_IGNORE_ATTRIBUTE}]`);
}
