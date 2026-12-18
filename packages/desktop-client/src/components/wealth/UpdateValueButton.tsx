import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import type { WealthAccount } from '@actual-app/core/shared/wealth/wealthModel';

import { Link } from '#components/common/Link';
import { pushModal } from '#modals/modalsSlice';
import { useDispatch } from '#redux';

/** Something kept by hand at an estimate: property, or another asset. */
export function isEstimated(account: WealthAccount): boolean {
  return (
    account.isLinked === false &&
    !account.closed &&
    (account.class === 'property' || account.class === 'other')
  );
}

type UpdateValueButtonProps = {
  account: WealthAccount;
  /** A small bare button on a row, or a link in a line of text. */
  variant?: 'bare' | 'link';
};

/** Opens Update value for an account kept by hand at an estimate. */
export function UpdateValueButton({
  account,
  variant = 'bare',
}: UpdateValueButtonProps) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const { isNarrowWidth } = useResponsive();
  const open = () =>
    dispatch(
      pushModal({
        modal: {
          name: 'update-value',
          options: {
            accountId: account.id,
            name: account.name,
            isProperty: account.class === 'property',
          },
        },
      }),
    );
  if (variant === 'link') {
    return (
      <Link variant="text" onClick={open}>
        <Trans>Update</Trans>
      </Link>
    );
  }
  return (
    <Button
      variant="bare"
      aria-label={t('Update the value of {{name}}', { name: account.name })}
      onPress={open}
      style={{
        padding: '0 4px',
        minHeight: isNarrowWidth ? 40 : undefined,
        fontSize: 12,
        color: theme.pageTextSubdued,
      }}
    >
      <Trans>Update</Trans>
    </Button>
  );
}
