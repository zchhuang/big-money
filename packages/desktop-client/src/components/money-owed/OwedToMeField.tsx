import { useTranslation } from 'react-i18next';

import type { TransactionEntity } from '@actual-app/core/types/models';

import { FieldLabel, TapField } from '#components/mobile/MobileForms';
import { pushModal } from '#modals/modalsSlice';
import { useOwedLabel } from '#money-owed/useOwedLabel';
import { useDispatch } from '#redux';

type OwedToMeFieldProps = {
  transaction: Pick<TransactionEntity, 'id' | 'payee'>;
  /** The transaction's amount in cents (the phone's form holds dollars). */
  amount: number;
  isDisabled?: boolean;
};

/** On a phone's transaction page: who owes it back, and a tap to change it. */
export function OwedToMeField({
  transaction,
  amount,
  isDisabled,
}: OwedToMeFieldProps) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const label = useOwedLabel(transaction.id);
  return (
    <>
      <FieldLabel title={t('Owed to me')} />
      <TapField
        aria-label={t('Owed to me')}
        placeholder={t('Mark as owed to me')}
        value={label ?? undefined}
        isDisabled={isDisabled}
        onPress={() =>
          dispatch(
            pushModal({
              modal: {
                name: 'money-owed',
                options: {
                  transactionId: transaction.id,
                  transactionAmount: amount,
                  payee: transaction.payee,
                },
              },
            }),
          )
        }
      />
    </>
  );
}
