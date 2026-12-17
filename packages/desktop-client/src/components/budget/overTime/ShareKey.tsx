import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';

/** What the marks of a bar mean. */
export function ShareKey() {
  const { t } = useTranslation();
  const box = { width: 10, height: 10, borderRadius: 2 };
  const marks: Array<{ name: string; style: CSSProperties }> = [
    {
      name: t('Spent'),
      style: { ...box, backgroundColor: theme.pageTextSubdued },
    },
    {
      name: t('Scheduled, not paid yet'),
      style: { ...box, border: `1.5px solid ${theme.pageTextSubdued}` },
    },
    {
      name: t('Budget'),
      style: { width: 2, height: 12, backgroundColor: theme.pageText },
    },
  ];
  return (
    <span
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: '2px 14px',
        fontSize: 12,
        color: theme.pageTextSubdued,
      }}
    >
      {marks.map(({ name, style }) => (
        <span
          key={name}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
        >
          <span aria-hidden style={{ flexShrink: 0, ...style }} />
          {name}
        </span>
      ))}
    </span>
  );
}
