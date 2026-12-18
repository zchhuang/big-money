import type { ReactNode } from 'react';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

type EquityFieldProps = {
  label: string;
  /** Under the control: what the value means. */
  hint?: string;
  width?: number;
  children: ReactNode;
};

/** A labelled control in an equity form. */
export function EquityField({
  label,
  hint,
  width,
  children,
}: EquityFieldProps) {
  return (
    <View style={{ gap: 4, width, flexShrink: 0 }}>
      <label style={{ fontSize: 12, color: theme.pageTextSubdued }}>
        {label}
        <View style={{ marginTop: 4, color: theme.pageText }}>{children}</View>
      </label>
      {hint && (
        <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          {hint}
        </span>
      )}
    </View>
  );
}
