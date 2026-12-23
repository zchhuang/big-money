import { createPortal } from 'react-dom';

import { theme } from '@actual-app/components/theme';

import type { DropLinePlace } from './useReorder';

/** Where the thing being dragged would go. */
export function DropLine({ place }: { place: DropLinePlace | null }) {
  return (
    place &&
    createPortal(
      <div
        data-testid="drop-line"
        style={{
          position: 'fixed',
          top: place.top - 1,
          left: place.left,
          width: place.width,
          height: 3,
          borderRadius: 3,
          backgroundColor: theme.brand,
          pointerEvents: 'none',
          zIndex: 10000,
        }}
      />,
      document.body,
    )
  );
}
