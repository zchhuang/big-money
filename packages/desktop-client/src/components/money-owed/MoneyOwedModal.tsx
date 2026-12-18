import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { Form } from 'react-aria-components';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { InitialFocus } from '@actual-app/components/initial-focus';
import { Input } from '@actual-app/components/input';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import {
  DEFAULT_REPAYMENT_METHOD,
  knownPeople,
} from '@actual-app/core/shared/money-owed';

import {
  Modal,
  ModalButtons,
  ModalCloseButton,
  ModalHeader,
} from '#components/common/Modal';
import { FormField, FormLabel } from '#components/forms';
import { useFormat } from '#hooks/useFormat';
import { usePayee } from '#hooks/usePayee';
import type { Modal as ModalType } from '#modals/modalsSlice';
import { useDeleteMoneyOwed, useSetMoneyOwed } from '#money-owed/mutations';
import { useMoneyOwed } from '#money-owed/useMoneyOwed';

type MoneyOwedModalProps = Extract<
  ModalType,
  { name: 'money-owed' }
>['options'];

/**
 * Marks a transaction as owed back, or changes what is owed on it: who owes
 * it, how much, what they have paid back so far and how they pay.
 */
export function MoneyOwedModal({
  transactionId,
  transactionAmount,
  payee,
  payeeName: knownPayeeName,
}: MoneyOwedModalProps) {
  const { t } = useTranslation();
  const format = useFormat();
  const { isNarrowWidth } = useResponsive();
  const { records, byId } = useMoneyOwed();
  const foundPayee = usePayee(payee).data?.name;
  const payeeName = knownPayeeName ?? foundPayee;
  const existing = byId.get(transactionId);
  const whole = Math.abs(transactionAmount);

  const [person, setPerson] = useState(existing?.person ?? '');
  const [amount, setAmount] = useState(
    format.forEdit(existing?.amount ?? whole),
  );
  const [repaid, setRepaid] = useState(format.forEdit(existing?.repaid ?? 0));
  const [method, setMethod] = useState(
    existing ? (existing.method ?? '') : DEFAULT_REPAYMENT_METHOD,
  );
  const [error, setError] = useState<string | null>(null);

  const setMoneyOwed = useSetMoneyOwed();
  const deleteMoneyOwed = useDeleteMoneyOwed();
  const ids = {
    person: useId(),
    people: useId(),
    amount: useId(),
    repaid: useId(),
    method: useId(),
  };
  const fieldHeight = isNarrowWidth ? styles.mobileMinHeight : undefined;
  const buttonStyle = isNarrowWidth ? { height: styles.mobileMinHeight } : {};

  function save(close: () => void) {
    const cents = format.fromEdit(amount);
    const repaidCents = existing ? format.fromEdit(repaid, 0) : 0;
    if (!person.trim()) {
      setError(t('Say who owes it.'));
      return;
    }
    if (cents === null || cents <= 0) {
      setError(t('What they owe must be more than 0.'));
      return;
    }
    if (repaidCents === null || repaidCents < 0 || repaidCents > cents) {
      setError(t("What they paid back can't be more than what they owe."));
      return;
    }
    setMoneyOwed.mutate(
      {
        id: transactionId,
        person,
        amount: cents,
        repaid: repaidCents,
        method,
      },
      { onSuccess: close },
    );
  }

  return (
    <Modal name="money-owed" containerProps={{ style: { width: 420 } }}>
      {({ state }) => (
        <>
          <ModalHeader
            title={existing ? t('Owed to me') : t('Mark as owed to me')}
            rightContent={<ModalCloseButton onPress={() => state.close()} />}
          />
          <Form
            onSubmit={(event: FormEvent<HTMLFormElement>) => {
              event.preventDefault();
              save(() => state.close());
            }}
          >
            <View style={{ gap: spacing.md }}>
              <Text style={{ color: theme.pageTextSubdued }}>
                {t(
                  '{{payee}}, {{amount}}. Only for your tracking: balances and the budget stay as they are.',
                  {
                    payee: payeeName || t('No payee'),
                    amount: format(transactionAmount, 'financial'),
                    interpolation: { escapeValue: false },
                  },
                )}
              </Text>

              <FormField>
                <FormLabel title={t('Who owes it')} htmlFor={ids.person} />
                <InitialFocus>
                  <Input
                    id={ids.person}
                    list={ids.people}
                    autoComplete="off"
                    value={person}
                    onChangeValue={setPerson}
                    style={{ height: fieldHeight }}
                  />
                </InitialFocus>
                <datalist id={ids.people}>
                  {knownPeople(records).map(name => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </FormField>

              <FormField>
                <FormLabel title={t('How much')} htmlFor={ids.amount} />
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: spacing.sm,
                  }}
                >
                  <Input
                    id={ids.amount}
                    inputMode="decimal"
                    value={amount}
                    onChangeValue={setAmount}
                    style={{ flex: 1, height: fieldHeight, ...styles.tnum }}
                  />
                  <Button
                    variant="bare"
                    style={buttonStyle}
                    onPress={() => setAmount(format.forEdit(whole))}
                  >
                    <Trans>All</Trans>
                  </Button>
                  <Button
                    variant="bare"
                    style={buttonStyle}
                    onPress={() =>
                      setAmount(format.forEdit(Math.round(whole / 2)))
                    }
                  >
                    <Trans>Half</Trans>
                  </Button>
                </View>
              </FormField>

              {existing && (
                <FormField>
                  <FormLabel
                    title={t('Paid back so far')}
                    htmlFor={ids.repaid}
                  />
                  <Input
                    id={ids.repaid}
                    inputMode="decimal"
                    value={repaid}
                    onChangeValue={setRepaid}
                    style={{ height: fieldHeight, ...styles.tnum }}
                  />
                </FormField>
              )}

              <FormField>
                <FormLabel title={t('Paid back by')} htmlFor={ids.method} />
                <Input
                  id={ids.method}
                  value={method}
                  onChangeValue={setMethod}
                  style={{ height: fieldHeight }}
                />
              </FormField>

              {error && (
                <Text role="alert" style={{ color: theme.errorText }}>
                  {error}
                </Text>
              )}
            </View>

            <ModalButtons
              style={{ marginTop: spacing.lg }}
              leftContent={
                existing ? (
                  <Button
                    variant="bare"
                    style={{ color: theme.errorText, ...buttonStyle }}
                    onPress={() =>
                      deleteMoneyOwed.mutate(
                        { id: transactionId },
                        { onSuccess: () => state.close() },
                      )
                    }
                  >
                    <Trans>Not owed</Trans>
                  </Button>
                ) : undefined
              }
            >
              <Button
                style={{ marginRight: spacing.sm, ...buttonStyle }}
                onPress={() => state.close()}
              >
                <Trans>Cancel</Trans>
              </Button>
              <Button
                type="submit"
                variant="primary"
                style={buttonStyle}
                isDisabled={setMoneyOwed.isPending}
              >
                <Trans>Save</Trans>
              </Button>
            </ModalButtons>
          </Form>
        </>
      )}
    </Modal>
  );
}
