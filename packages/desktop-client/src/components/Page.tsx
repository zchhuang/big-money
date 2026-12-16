import React, { createContext, useContext, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { useWideLayout } from '#hooks/useWideLayout';

const HEADER_HEIGHT = 50;

type PageHeaderProps = {
  title: ReactNode;
  style?: CSSProperties;
};

export function PageHeader({ title, style }: PageHeaderProps) {
  return (
    <View
      style={{
        flexDirection: 'row',
        justifyContent: 'flex-start',
        alignItems: 'center',
        marginLeft: 20,
        ...style,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          fontSize: 20,
          fontWeight: 600,
        }}
      >
        {typeof title === 'string' ? <Text>{title}</Text> : title}
      </View>
    </View>
  );
}

type MobilePageHeaderProps = {
  title: ReactNode;
  style?: CSSProperties;
  leftContent?: ReactNode;
  rightContent?: ReactNode;
};

export function MobilePageHeader({
  title,
  style,
  leftContent,
  rightContent,
}: MobilePageHeaderProps) {
  return (
    <View
      style={{
        alignItems: 'center',
        flexDirection: 'row',
        flexShrink: 0,
        // Extend under the status bar / notch (non-zero only in the native
        // mobile app, where the web view covers the whole screen).
        height: `calc(${HEADER_HEIGHT}px + env(safe-area-inset-top))`,
        paddingTop: 'env(safe-area-inset-top)',
        backgroundColor: theme.mobileHeaderBackground,
        '& *': {
          color: theme.mobileHeaderText,
        },
        '& button[data-pressed]': {
          backgroundColor: theme.mobileHeaderTextHover,
        },
        ...style,
      }}
    >
      <View
        style={{
          flex: '0 0 auto',
          minWidth: styles.mobileMinHeight,
          justifyContent: 'flex-start',
          flexDirection: 'row',
        }}
      >
        {leftContent}
      </View>
      <h1
        style={{
          textAlign: 'center',
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'row',
          flex: 1,
          minWidth: 0,
          fontSize: 17,
          fontWeight: 500,
          overflowWrap: 'anywhere',
          display: 'flex',
          margin: 0,
          padding: 0,
        }}
      >
        {title}
      </h1>
      <View
        style={{
          flex: '0 0 auto',
          minWidth: styles.mobileMinHeight,
          justifyContent: 'flex-end',
          flexDirection: 'row',
        }}
      >
        {rightContent}
      </View>
    </View>
  );
}

// On mobile the page header element stays mounted while navigating between
// pages so its background doesn't flash while the next page renders. Pages
// render their header into a single persistent `<MobilePageHeaderSlot />`
// (rendered by the app shell) through a portal. Without a provider (e.g. in
// tests or storybook) the header is rendered inline instead.
const MobilePageHeaderSlotContext = createContext<HTMLElement | null>(null);
const MobilePageHeaderSlotRefContext = createContext<
  ((element: HTMLElement | null) => void) | null
>(null);

export function MobilePageHeaderProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <MobilePageHeaderSlotRefContext.Provider value={setSlot}>
      <MobilePageHeaderSlotContext.Provider value={slot}>
        {children}
      </MobilePageHeaderSlotContext.Provider>
    </MobilePageHeaderSlotRefContext.Provider>
  );
}

type MobilePageHeaderSlotProps = {
  style?: CSSProperties;
};

export function MobilePageHeaderSlot({ style }: MobilePageHeaderSlotProps) {
  const slotRef = useContext(MobilePageHeaderSlotRefContext);
  return (
    <View
      ref={slotRef ?? undefined}
      style={{
        flexShrink: 0,
        minHeight: `calc(${HEADER_HEIGHT}px + env(safe-area-inset-top))`,
        backgroundColor: theme.mobileHeaderBackground,
        ...style,
      }}
    />
  );
}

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

type PageProps = {
  header: ReactNode;
  style?: CSSProperties;
  /** Keeps the page to a width, centered. Unset, it fills the window. */
  width?: PageWidth;
  padding?: number;
  children: ReactNode;
  footer?: ReactNode;
};

export function Page({
  header,
  style,
  width,
  padding,
  children,
  footer,
}: PageProps) {
  const { isNarrowWidth } = useResponsive();
  const { isCentered, isWide, isExtraWide } = useWideLayout();
  const isOpen = width === 'lists' ? isExtraWide : isWide;
  const mobileHeaderSlot = useContext(MobilePageHeaderSlotContext);
  const childrenPadding = padding != null ? padding : isNarrowWidth ? 10 : 20;

  const headerToRender =
    typeof header === 'string' ? (
      isNarrowWidth ? (
        <MobilePageHeader title={header} />
      ) : (
        <PageHeader title={header} />
      )
    ) : (
      header
    );

  const main = (
    <View
      role="main"
      style={{
        flex: 1,
        overflowY: isNarrowWidth ? 'auto' : undefined,
        padding: `0 ${childrenPadding}px`,
      }}
    >
      {children}
    </View>
  );

  if (isNarrowWidth) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: theme.mobilePageBackground,
          ...style,
        }}
      >
        {mobileHeaderSlot
          ? createPortal(headerToRender, mobileHeaderSlot)
          : headerToRender}
        {main}
        {footer}
      </View>
    );
  }

  return (
    <View
      style={{
        ...styles.page,
        flex: 1,
        backgroundColor: theme.pageBackground,
        ...style,
      }}
    >
      {width ? (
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
          {headerToRender}
          {main}
        </View>
      ) : (
        <>
          {headerToRender}
          {main}
        </>
      )}
      {footer}
    </View>
  );
}
