import type { ReactNode } from 'react';

import { theme } from '@actual-app/components/theme';

type FactRowProps = {
  label: string;
  children: ReactNode;
  /** For the line that answers the panel's question. */
  color?: string;
};

/** A name and its value on one line of a panel. */
export function FactRow({ label, children, color }: FactRowProps) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        gap: 12,
        color,
      }}
    >
      <dt style={{ color: color ?? theme.pageTextSubdued }}>{label}</dt>
      <dd style={{ margin: 0, textAlign: 'right' }}>{children}</dd>
    </div>
  );
}
