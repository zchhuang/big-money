import type { ReactNode } from 'react';

import { View } from '@actual-app/components/view';

import { useWideLayout } from '#hooks/useWideLayout';

/**
 * How a page uses a wide window (DESIGN.md, Wide windows). Its title, tabs
 * and content share the edges.
 * - `columns`: opens into more columns from 1800px.
 * - `lists`: full rows, which need more room to sit side by side.
 * - `reading`: one column to read and answer, however wide the window.
 */
export type PageWidth = 'columns' | 'lists' | 'reading';

// With the page's 20px sides.
const OPEN_WIDTH = 2560;
const CLOSED_WIDTH = 1440;
const READING_WIDTH = 1140;

type PageFrameProps = { width: PageWidth; children: ReactNode };

/** The column of the window a page keeps to, centered when there is room. */
export function PageFrame({ width, children }: PageFrameProps) {
  const { isCentered, isWide, isExtraWide } = useWideLayout();
  const isOpen = width === 'lists' ? isExtraWide : isWide;
  return (
    <View
      style={{
        flex: 1,
        width: '100%',
        maxWidth:
          width === 'reading'
            ? READING_WIDTH
            : isOpen
              ? OPEN_WIDTH
              : CLOSED_WIDTH,
        alignSelf: isCentered ? 'center' : 'flex-start',
      }}
    >
      {children}
    </View>
  );
}
