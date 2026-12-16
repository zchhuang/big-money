import { useTranslation } from 'react-i18next';

import { SvgLockClosed } from '@actual-app/components/icons/v2';
import { theme } from '@actual-app/components/theme';

type ClearedMarkProps = {
  status: 'reconciled' | 'bank-pending' | 'cleared' | null;
};

/** Filled when cleared, hollow when not, and a lock once reconciled. */
export function ClearedMark({ status }: ClearedMarkProps) {
  const { t } = useTranslation();
  const labels = {
    reconciled: t('Reconciled: locked after reconciliation'),
    cleared: t('Cleared: verified against your account'),
    'bank-pending': t('Pending: the bank has not posted it yet'),
    uncleared: t('Uncleared: not yet verified'),
  };
  const label = labels[status ?? 'uncleared'];
  const isCleared = status === 'cleared';

  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      style={{ display: 'flex', justifyContent: 'center', width: 13 }}
    >
      {status === 'reconciled' ? (
        <SvgLockClosed
          style={{ width: 12, height: 12, color: theme.noticeTextLight }}
        />
      ) : (
        <span
          style={{
            width: 9,
            height: 9,
            borderRadius: '50%',
            border: `1px solid ${isCleared ? theme.noticeTextLight : theme.pageTextSubdued}`,
            backgroundColor: isCleared ? theme.noticeTextLight : 'transparent',
          }}
        />
      )}
    </span>
  );
}
