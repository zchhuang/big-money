import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { useUpdateAccountMutation } from '#accounts';
import { NameInput } from '#components/common/NameInput';
import { validateAccountName } from '#components/util/accountValidation';
import { useAccounts } from '#hooks/useAccounts';

import type { AddedAccount } from './useAddToBudget';

type AddedAccountLineProps = {
  added: AddedAccount;
  /** What came of it, under the name the account has now. */
  describe: (added: AddedAccount) => string;
};

/**
 * One account just added. It came with the bank's name, which can be
 * corrected here.
 */
export function AddedAccountLine({ added, describe }: AddedAccountLineProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const { data: accounts = [] } = useAccounts();
  const { mutateAsync: updateAccount } = useUpdateAccountMutation();
  const [isRenaming, setIsRenaming] = useState(false);
  const account = accounts.find(({ id }) => id === added.actualAccountId);
  const name = account?.name ?? added.name;

  async function onSave(newName: string) {
    if (!account) return null;
    const problem = validateAccountName(newName, account.id, accounts);
    if (problem) return problem;
    try {
      await updateAccount({ account: { ...account, name: newName } });
      return null;
    } catch {
      return t('The name could not be changed. Try again.');
    }
  }

  if (isRenaming) {
    return (
      <View style={{ maxWidth: 320 }}>
        <NameInput
          label={t('New name for {{name}}', {
            name,
            interpolation: { escapeValue: false },
          })}
          defaultName={name}
          onSave={onSave}
          onClose={() => setIsRenaming(false)}
        />
      </View>
    );
  }

  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '0 8px',
      }}
    >
      <Text style={{ ...styles.tnum, color: theme.pageText }}>
        {describe({ ...added, name })}
      </Text>
      {account && (
        <Button
          variant="bare"
          aria-label={t('Rename {{name}}', {
            name,
            interpolation: { escapeValue: false },
          })}
          onPress={() => setIsRenaming(true)}
          style={{
            color: theme.pageTextSubdued,
            textDecoration: 'underline',
            textUnderlineOffset: 3,
            minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
          }}
        >
          <Trans>Rename</Trans>
        </Button>
      )}
    </View>
  );
}
