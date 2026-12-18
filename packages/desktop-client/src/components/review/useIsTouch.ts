import { useResponsive } from '@actual-app/components/hooks/useResponsive';

/**
 * Whether Review's rows are on a phone, where buttons and checkboxes get
 * touch-sized targets. A two-line row in the lane beside an account keeps
 * desktop sizes.
 */
export function useIsTouch(isNarrow: boolean): boolean {
  const { isNarrowWidth } = useResponsive();
  return isNarrow && isNarrowWidth;
}
