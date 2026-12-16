import { useRef } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';

import { Swatch } from '#components/charts/Swatch';
import { FinancialText } from '#components/FinancialText';
import { PrivacyFilter } from '#components/PrivacyFilter';

import type { ExpectedRow } from './expectedRows';
import { getAmountColor, getStateColor, KIND_COLORS } from './scheduleColors';
import { ScheduleMenuButton } from './ScheduleMenuButton';
import { ScheduleNameButton } from './ScheduleNameButton';
import { useScheduleActions } from './useScheduleActions';
import type { ScheduleText } from './useScheduleText';

type ExpectedTableRowProps = { row: ExpectedRow; text: ScheduleText };

/** One expected payment, on a wide screen. */
export function ExpectedTableRow({ row, text }: ExpectedTableRowProps) {
  const { t } = useTranslation();
  const rowRef = useRef<HTMLTableRowElement>(null);
  const actions = useScheduleActions(row.schedule);
  const { owed } = row;
  const name = text.name(row);
  const kind = text.kind(row);
  const range = text.range(row);

  return (
    <tr ref={rowRef} data-testid="row" onClick={actions.edit}>
      <td data-testid="date">
        {row.date != null && (
          <>
            <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
              {text.weekday(row.date)}
            </span>{' '}
            {text.day(row.date)}
          </>
        )}
      </td>
      <th scope="row">
        <ScheduleNameButton name={name} onEdit={actions.edit} />
        <div
          style={{
            ...styles.ellipsisText,
            fontSize: 12,
            color: theme.pageTextSubdued,
          }}
        >
          {text.frequency(row.schedule)}
          {row.payeeName && (
            <>
              {' · '}
              <span data-testid="payee">{row.payeeName}</span>
            </>
          )}
          {row.accountName && (
            <>
              {' · '}
              <span data-testid="account">{row.accountName}</span>
            </>
          )}
        </div>
      </th>
      <td data-testid="kind" style={{ color: theme.pageTextSubdued }}>
        {row.kind && kind && (
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Swatch color={KIND_COLORS[row.kind.kind]} />
            {kind}
          </span>
        )}
      </td>
      <td data-testid="status" style={{ color: getStateColor(row) }}>
        {text.state(row)}
      </td>
      <td style={{ textAlign: 'right' }}>
        <FinancialText
          data-testid="amount"
          style={{ color: getAmountColor(row), whiteSpace: 'nowrap' }}
        >
          <PrivacyFilter>{text.amount(row.amount, row.isAbout)}</PrivacyFilter>
        </FinancialText>
        {range && (
          <div style={{ fontSize: 12, color: theme.pageTextSubdued }}>
            <FinancialText>
              <PrivacyFilter>{range}</PrivacyFilter>
            </FinancialText>
          </div>
        )}
      </td>
      {/* Its own buttons; a click beside them does not open the row. */}
      <td onClick={event => event.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 2 }}>
          {row.group === 'now' && row.isNext && owed && (
            <>
              {owed.canPost && row.schedule._account != null && (
                <Button
                  variant="bare"
                  aria-label={t('Post {{name}} for {{day}}', {
                    name,
                    day: text.day(owed.date),
                  })}
                  onPress={() => void actions.post(owed.date)}
                >
                  <Trans>Post</Trans>
                </Button>
              )}
              {owed.canSkip && (
                <Button
                  variant="bare"
                  aria-label={t('Skip {{name}} on {{day}}', {
                    name,
                    day: text.day(owed.date),
                  })}
                  onPress={() => void actions.skip(owed.date)}
                >
                  <Trans>Skip</Trans>
                </Button>
              )}
            </>
          )}
          <ScheduleMenuButton row={row} text={text} rowRef={rowRef} />
        </div>
      </td>
    </tr>
  );
}
