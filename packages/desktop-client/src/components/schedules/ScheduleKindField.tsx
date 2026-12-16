import { Trans, useTranslation } from 'react-i18next';

import { Select } from '@actual-app/components/select';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import {
  getKindChoices,
  getScheduleKind,
} from '@actual-app/core/shared/schedule-kind';

import { FormField, FormLabel } from '#components/forms';
import { useScheduleAccounts } from '#hooks/useScheduleAccounts';

import type {
  ScheduleEditFormDispatch,
  ScheduleFormFields,
} from './ScheduleEditForm';
import { getScheduleKindLabel } from './scheduleKindLabel';

type ScheduleKindFieldProps = {
  fields: ScheduleFormFields;
  dispatch: (action: ScheduleEditFormDispatch) => void;
};

/** What the schedule is. Says when the answer is the app's and not the owner's. */
export function ScheduleKindField({
  fields,
  dispatch,
}: ScheduleKindFieldProps) {
  const { t } = useTranslation();
  const accounts = useScheduleAccounts();
  if (accounts == null) {
    return null;
  }

  const schedule = {
    kind: fields.kind,
    _payee: fields.payee,
    _amount: fields.amount,
  };
  const resolved = getScheduleKind(schedule, accounts);
  const choices = getKindChoices(schedule, accounts);
  const chosen = resolved?.source === 'owner' ? resolved.kind : '';

  return (
    <FormField style={{ marginTop: 20 }}>
      <FormLabel title={t('Kind')} htmlFor="kind-field" />
      {choices.length === 0 ? (
        <Text>{resolved && getScheduleKindLabel(t, resolved.kind)}</Text>
      ) : (
        <Select
          id="kind-field"
          options={[
            [
              '',
              resolved?.source === 'data'
                ? getScheduleKindLabel(t, resolved.kind)
                : t('Not set'),
            ],
            ...choices
              .filter(
                kind =>
                  !(resolved?.source === 'data' && resolved.kind === kind),
              )
              .map(kind => [kind, getScheduleKindLabel(t, kind)] as const),
          ]}
          value={chosen}
          onChange={value =>
            dispatch({
              type: 'set-field',
              field: 'kind',
              value: choices.find(kind => kind === value) ?? null,
            })
          }
        />
      )}
      {resolved?.source !== 'owner' && resolved != null && (
        <Text size="small" style={{ color: theme.pageTextLight, marginTop: 3 }}>
          {resolved.source === 'guess' ? (
            <Trans>
              Probably a loan payment: it goes to an account that started out
              owed. Choose one to confirm.
            </Trans>
          ) : resolved.kind === 'income' ? (
            <Trans>Read from the amount: money coming in</Trans>
          ) : (
            <Trans>Read from the payee: one of your own accounts</Trans>
          )}
        </Text>
      )}
    </FormField>
  );
}
