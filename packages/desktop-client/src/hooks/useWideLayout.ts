import { useResponsive } from '@actual-app/components/hooks/useResponsive';

/**
 * How much room a desktop window gives a page (DESIGN.md, Wide windows).
 * Nothing here is true at 1440px or below, where the layouts of
 * `useResponsive` are all there is.
 */
export function useWideLayout() {
  const { width } = useResponsive();
  return {
    /** More than a page needs: it is centered. */
    isCentered: width > 1440,
    /** Room for another column beside the ones a laptop shows. */
    isWide: width >= 1800,
    /** Room for a full table beside a chart, or two lists side by side. */
    isExtraWide: width >= 2300,
  };
}
