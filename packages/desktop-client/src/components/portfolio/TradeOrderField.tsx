import type { ReactNode } from 'react';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

/** One field of the order form: its caption over what it takes. */
export function TradeOrderField({
  caption,
  htmlFor,
  children,
}: {
  caption: string;
  /** The control the caption names, when nothing else names it. */
  htmlFor?: string;
  children: ReactNode;
}) {
  const style = { fontSize: 12, color: theme.pageTextSubdued };
  return (
    <View style={{ gap: 4 }}>
      {htmlFor ? (
        <label htmlFor={htmlFor} style={style}>
          {caption}
        </label>
      ) : (
        <span aria-hidden="true" style={style}>
          {caption}
        </span>
      )}
      {children}
    </View>
  );
}
