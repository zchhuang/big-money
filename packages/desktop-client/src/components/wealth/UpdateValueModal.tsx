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
import { send } from '@actual-app/core/platform/client/connection';
import * as monthUtils from '@actual-app/core/shared/months';
import { q } from '@actual-app/core/shared/query';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { v4 as uuidv4 } from 'uuid';

import {
  Modal,
  ModalButtons,
  ModalCloseButton,
  ModalHeader,
} from '#components/common/Modal';
import { FormField, FormLabel } from '#components/forms';
import { PrivacyFilter } from '#components/PrivacyFilter';
import { useFormat } from '#hooks/useFormat';
import { useLocale } from '#hooks/useLocale';
import { useSyncedPref } from '#hooks/useSyncedPref';
import type { Modal as ModalType } from '#modals/modalsSlice';
import { saveSyncedPrefs } from '#prefs/prefsSlice';
import { aqlQuery } from '#queries/aqlQuery';
import { useDispatch } from '#redux';

import { ChangeFigure } from './ChangeFigure';
import {
  gainSince,
  readPurchase,
  valueAdjustment,
  writePurchase,
} from './propertyValue';
import { wealthQueries } from './queries';

type UpdateValueModalProps = Extract<
  ModalType,
  { name: 'update-value' }
>['options'];

async function balanceOn(accountId: string, date: string): Promise<number> {
  const { data } = await aqlQuery(
    q('transactions')
      .filter({ account: accountId, date: { $lte: date } })
      .options({ splits: 'none' })
      .calculate({ $sum: '$amount' }),
  );
  return typeof data === 'number' ? data : 0;
}

/**
 * The owner's estimate of what something kept by hand is worth. Saving adds
 * one row for the difference on the day, so Wealth's history keeps the old
 * value up to then. Property also keeps what was paid for it.
 */
export function UpdateValueModal({
  accountId,
  name,
  isProperty,
}: UpdateValueModalProps) {
  const { t } = useTranslation();
  const format = useFormat();
  const locale = useLocale();
  const queryClient = useQueryClient();
  const dispatch = useDispatch();
  const { isNarrowWidth } = useResponsive();
  const today = monthUtils.currentDay();
  // What it holds today: rows dated later, as a schedule makes, are not
  // its value yet.
  const { data: balance } = useQuery({
    queryKey: ['update-value-balance', accountId, today],
    queryFn: () => balanceOn(accountId, today),
    gcTime: 0,
  });
  const purchaseKey = `property-purchase-${accountId}` as const;
  const [purchasePref] = useSyncedPref(purchaseKey);
  const purchase = readPurchase(purchasePref);

  const [value, setValue] = useState<string | null>(null);
  const [date, setDate] = useState(today);
  const [typedPrice, setPrice] = useState<string | null>(null);
  const [typedBoughtOn, setBoughtOn] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const ids = {
    value: useId(),
    date: useId(),
    price: useId(),
    boughtOn: useId(),
  };
  const fieldHeight = isNarrowWidth ? styles.mobileMinHeight : undefined;
  const buttonStyle = isNarrowWidth ? { height: styles.mobileMinHeight } : {};

  // The figure in the field until the owner types: what it is worth now.
  const shownValue = value ?? (balance == null ? '' : format.forEdit(balance));
  const cents = format.fromEdit(shownValue);
  // The same for the purchase: one that is saved or synced while this is open
  // shows, and Save does not clear it.
  const price = typedPrice ?? (purchase ? format.forEdit(purchase.price) : '');
  const boughtOn = typedBoughtOn ?? purchase?.date ?? '';
  const priceCents = price.trim() ? format.fromEdit(price) : null;
  const gain =
    isProperty && cents !== null && priceCents !== null && priceCents >= 0
      ? gainSince({ price: priceCents, date: null }, cents)
      : null;

  async function save(close: () => void) {
    if (cents === null || cents < 0) {
      setError(t('Enter what it is worth, 0 or more.'));
      return;
    }
    if (!date || date > today) {
      setError(t("The date can't be later than today."));
      return;
    }
    if (isProperty && price.trim() && (priceCents === null || priceCents < 0)) {
      setError(t('Enter what you paid, 0 or more, or leave it empty.'));
      return;
    }
    if (isProperty && boughtOn && !price.trim()) {
      setError(t('Enter what you paid, or clear the date you bought it.'));
      return;
    }
    if (isProperty && boughtOn > today) {
      setError(t("The date you bought it can't be later than today."));
      return;
    }
    setError(null);
    setIsSaving(true);
    try {
      const adjustment = valueAdjustment({
        accountId,
        date,
        value: cents,
        balanceOn: await balanceOn(accountId, date),
        notes: t('Estimated value'),
      });
      if (adjustment) {
        await send('transactions-batch-update', {
          added: [{ id: uuidv4(), ...adjustment }],
        });
      }
      if (isProperty) {
        // Waited for, so a failure is shown and the dialog opens again with it.
        await dispatch(
          saveSyncedPrefs({
            prefs: {
              [purchaseKey]:
                priceCents === null
                  ? ''
                  : writePurchase({
                      price: priceCents,
                      date: boughtOn || null,
                    }),
            },
          }),
        ).unwrap();
      }
      void queryClient.invalidateQueries({ queryKey: wealthQueries.all() });
      close();
    } catch {
      setError(t('The value could not be saved. Try again.'));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Modal name="update-value" containerProps={{ style: { width: 420 } }}>
      {({ state }) => (
        <>
          <ModalHeader
            title={t('Update value')}
            rightContent={<ModalCloseButton onPress={() => state.close()} />}
          />
          <Form
            onSubmit={(event: FormEvent<HTMLFormElement>) => {
              event.preventDefault();
              void save(() => state.close());
            }}
          >
            <View style={{ gap: spacing.md }}>
              <Text style={{ color: theme.pageTextSubdued }}>
                {t(
                  '{{name}}, at your own estimate. The change counts on the day you give.',
                  { name, interpolation: { escapeValue: false } },
                )}
              </Text>

              <View
                style={{
                  flexDirection: isNarrowWidth ? 'column' : 'row',
                  gap: spacing.md,
                }}
              >
                <FormField style={{ flex: 1 }}>
                  <FormLabel title={t('Worth about')} htmlFor={ids.value} />
                  <InitialFocus>
                    <Input
                      id={ids.value}
                      inputMode="decimal"
                      value={shownValue}
                      onChangeValue={setValue}
                      style={{ height: fieldHeight, ...styles.tnum }}
                    />
                  </InitialFocus>
                </FormField>
                <FormField style={{ flex: 1 }}>
                  <FormLabel title={t('As of')} htmlFor={ids.date} />
                  <Input
                    id={ids.date}
                    type="date"
                    max={today}
                    value={date}
                    onChangeValue={setDate}
                    style={{ height: fieldHeight }}
                  />
                </FormField>
              </View>

              {isProperty && (
                <View
                  style={{
                    flexDirection: isNarrowWidth ? 'column' : 'row',
                    gap: spacing.md,
                  }}
                >
                  <FormField style={{ flex: 1 }}>
                    <FormLabel title={t('You paid')} htmlFor={ids.price} />
                    <Input
                      id={ids.price}
                      inputMode="decimal"
                      placeholder={t('Optional')}
                      value={price}
                      onChangeValue={setPrice}
                      style={{ height: fieldHeight, ...styles.tnum }}
                    />
                  </FormField>
                  <FormField style={{ flex: 1 }}>
                    <FormLabel title={t('Bought on')} htmlFor={ids.boughtOn} />
                    <Input
                      id={ids.boughtOn}
                      type="date"
                      max={today}
                      value={boughtOn}
                      onChangeValue={setBoughtOn}
                      style={{ height: fieldHeight }}
                    />
                  </FormField>
                </View>
              )}

              {gain && (
                <Text style={{ color: theme.pageTextSubdued }}>
                  <ChangeFigure
                    amount={gain.amount}
                    suffix={
                      gain.percent === null
                        ? undefined
                        : ` (${gain.percent > 0 ? '+' : ''}${gain.percent}%)`.replace(
                            '-',
                            '−',
                          )
                    }
                  />{' '}
                  <PrivacyFilter>
                    {boughtOn
                      ? t('since you bought it in {{month}}', {
                          month: monthUtils.format(
                            boughtOn,
                            'MMMM yyyy',
                            locale,
                          ),
                        })
                      : t('since you paid {{price}}', {
                          price: format(priceCents ?? 0, 'financial'),
                        })}
                  </PrivacyFilter>
                </Text>
              )}

              {error && (
                <Text role="alert" style={{ color: theme.errorText }}>
                  {error}
                </Text>
              )}
            </View>

            <ModalButtons style={{ marginTop: spacing.lg }}>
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
                isDisabled={isSaving}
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
