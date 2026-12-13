import { useEffect, useId, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { Input } from '@actual-app/components/input';
import { Menu } from '@actual-app/components/menu';
import { Select } from '@actual-app/components/select';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { HistoryPreview } from '@actual-app/core/server/financial-sync/history-preview';
import * as monthUtils from '@actual-app/core/shared/months';
import type {
  AccountEntity,
  FinancialAccountEntity,
} from '@actual-app/core/types/models';

import { Checkbox } from '#components/forms';

import { describeError } from './connectionStatus';
import { MappingPreviewPanel } from './MappingPreviewPanel';
import type { ConfirmedPreview, MappingChoice } from './useFinancialAccounts';

type Mapping = Exclude<MappingChoice, { kind: 'none' }>;

type BankAccountMappingRowProps = {
  account: FinancialAccountEntity;
  /** A line under the account kind, such as why it has no holdings. */
  note?: string | null;
  /**
   * When it looks like a bank account already importing here (linked
   * again): what it looks like, and the owner's way to say it is a
   * different account.
   */
  relink?: {
    text: string;
    isConfirmed: boolean;
    onConfirm: () => void;
  } | null;
  /** When a refresh last brought it, or that the last one left it out. */
  collected?: { text: string; isMissing: boolean } | null;
  /** The budget's open accounts it can go to. */
  budgetAccounts: AccountEntity[];
  /** Other bank accounts of this budget that fill the same budget account. */
  sharedWith: string[];
  /** For each budget account, the other bank accounts that fill it. */
  filledFrom: Readonly<Record<string, string[]>>;
  isSaving: boolean;
  error: string | null;
  onPreview: (
    choice: Mapping,
    importStartDate: string | null,
  ) => Promise<{ data: HistoryPreview } | { error: string }>;
  /** Saves the choice; resolves to why it failed, if it did. */
  onChoose: (
    choice: MappingChoice,
    importStartDate: string | null,
    confirmed?: ConfirmedPreview,
  ) => Promise<string | null>;
};

const NONE = 'none';
const CALENDAR_DAY = /^\d{4}-\d{2}-\d{2}$/;
// How far back a new mapping starts unless the person chooses (PLAID.md).
const DEFAULT_START_DAYS = 90;

function defaultStartDate() {
  return monthUtils.subDays(monthUtils.currentDay(), DEFAULT_START_DAYS);
}
const NEW = 'new';

function choiceValue(account: FinancialAccountEntity) {
  return account.actualAccountId ? `account:${account.actualAccountId}` : NONE;
}

function valueOf(choice: Mapping) {
  return choice.kind === 'new' ? NEW : `account:${choice.accountId}`;
}

// Errors after which the preview is out of date: show the new one.
const STALE = new Set([
  'financial-preview-changed',
  'financial-adoption-changed',
]);

/**
 * Whether saving this choice writes history the person has not seen, so the
 * preview comes first (plans/w2-3-history.md, decision 2): a first mapping,
 * a move, a new account, or an earlier start date. A later start date only
 * keeps rows out.
 */
function needsPreview(
  choice: Mapping,
  start: string | null,
  mappedTo: string | null,
  saved: string | null,
) {
  if (choice.kind === 'new' || choice.accountId !== mappedTo) return true;
  if (saved === null) return false;
  return start === null || start < saved;
}

function parseChoice(value: string): MappingChoice {
  if (value === NEW) return { kind: 'new' };
  if (value.startsWith('account:')) {
    return { kind: 'account', accountId: value.slice('account:'.length) };
  }
  return { kind: 'none' };
}

/**
 * One bank account and where its transactions go in this budget: a budget
 * account (shared with other bank accounts or not), a new one, or nowhere,
 * from a start date.
 */
export function BankAccountMappingRow({
  account,
  note = null,
  relink = null,
  collected = null,
  budgetAccounts,
  sharedWith,
  filledFrom,
  isSaving,
  error,
  onPreview,
  onChoose,
}: BankAccountMappingRowProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const mappedTo = account.actualAccountId;
  const saved = account.importStartDate;
  // A new mapping starts 90 days back unless the person picks another date
  // or ticks "All history": importing everything is never a side effect of
  // an empty field.
  const [startDate, setStartDate] = useState(
    saved ?? (mappedTo ? '' : defaultStartDate()),
  );
  const [isAllHistory, setIsAllHistory] = useState(
    mappedTo !== null && saved === null,
  );
  // A date typed only in part reads as '' but is not a date.
  const [isDateIncomplete, setIsDateIncomplete] = useState(false);
  const [needsDate, setNeedsDate] = useState(false);
  const dateInput = useRef<HTMLInputElement>(null);
  // The choice being previewed, and its preview once it has come.
  const [pending, setPending] = useState<{
    choice: Mapping;
    start: string | null;
    preview: HistoryPreview | null;
  } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const previewRun = useRef(0);

  async function openPreview(choice: Mapping, start: string | null) {
    const run = ++previewRun.current;
    setPreviewError(null);
    setPending({ choice, start, preview: null });
    const result = await onPreview(choice, start);
    if (run !== previewRun.current) return;
    if ('error' in result) {
      setPending(null);
      setPreviewError(result.error);
      return;
    }
    setPending({ choice, start, preview: result.data });
  }

  // The account's choice, where focus returns when a preview closes.
  const selectId = useId();
  const [refocus, setRefocus] = useState(false);
  useEffect(() => {
    if (!refocus || isSaving) return;
    setRefocus(false);
    document.getElementById(selectId)?.focus();
  }, [refocus, isSaving, selectId]);

  function closePreview() {
    previewRun.current++;
    if (pending?.preview) setRefocus(true);
    setPending(null);
  }

  async function save(choice: MappingChoice, start: string | null) {
    setPreviewError(null);
    if (
      choice.kind !== 'none' &&
      needsPreview(choice, start, mappedTo, saved)
    ) {
      await openPreview(choice, start);
      return;
    }
    closePreview();
    await onChoose(choice, start);
  }

  async function importPreviewed(adopt: ConfirmedPreview['adopt']) {
    if (!pending?.preview) return;
    const { choice, start, preview } = pending;
    const failed = await onChoose(choice, start, {
      previewRevision: preview.revision,
      adopt,
    });
    if (failed && STALE.has(failed)) {
      await openPreview(choice, start);
      return;
    }
    closePreview();
  }
  // After a save or a failed one, show what is stored.
  useEffect(() => {
    setStartDate(saved ?? (mappedTo ? '' : defaultStartDate()));
    setIsAllHistory(mappedTo !== null && saved === null);
    setIsDateIncomplete(false);
    setNeedsDate(false);
  }, [saved, mappedTo]);
  // The start the person chose: a date, null for all history, or undefined
  // while there is neither.
  const chosenStart = isAllHistory
    ? null
    : !isDateIncomplete && CALENDAR_DAY.test(startDate)
      ? startDate
      : undefined;
  const dateChanged =
    mappedTo !== null && chosenStart !== undefined && chosenStart !== saved;
  // A mapping to an account closed or deleted since still shows its target.
  const missing =
    mappedTo !== null &&
    !budgetAccounts.some(budgetAccount => budgetAccount.id === mappedTo);
  const options: Array<readonly [string, string] | typeof Menu.line> = [
    [NONE, t("Don't import")],
    Menu.line,
    ...budgetAccounts.map(
      budgetAccount =>
        [`account:${budgetAccount.id}`, budgetAccount.name] as const,
    ),
    ...(missing
      ? [[`account:${mappedTo}`, t('A closed or deleted account')] as const]
      : []),
    Menu.line,
    [NEW, t('New account: {{name}}', { name: account.name })],
  ];
  const kind = {
    bank: t('Bank account'),
    credit_card: t('Credit card'),
    wallet: t('Wallet'),
    loan: t('Loan'),
    investment: t('Investment'),
    other: t('Other account'),
  }[account.type];

  return (
    <View
      role="listitem"
      aria-label={account.name}
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 10,
        padding: '10px 0',
        borderTop: `1px solid ${theme.tableBorder}`,
      }}
    >
      <View style={{ flex: '1 1 180px', minWidth: 0, gap: 2 }}>
        <Text style={{ color: theme.pageText }}>{account.name}</Text>
        <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          {kind}
        </Text>
        {note && (
          <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
            {note}
          </Text>
        )}
        {relink && (
          <View style={{ gap: 4, alignItems: 'flex-start' }}>
            <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
              {relink.isConfirmed
                ? t('Marked as a different account. Choose where it goes.')
                : relink.text}
            </Text>
            {!relink.isConfirmed && (
              <Button
                variant="normal"
                isDisabled={isSaving}
                onPress={relink.onConfirm}
              >
                <Trans>This is a different account</Trans>
              </Button>
            )}
          </View>
        )}
        {collected && (
          <Text
            style={{
              ...styles.tnum,
              fontFamily: 'var(--font-family-figure)',
              fontSize: 12,
              color: collected.isMissing
                ? theme.warningText
                : theme.pageTextSubdued,
            }}
          >
            {collected.text}
          </Text>
        )}
      </View>
      <View style={{ flex: '1 1 200px', gap: 4 }}>
        <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          <Trans>Goes to</Trans>
        </Text>
        <Select
          id={selectId}
          options={options}
          value={pending ? valueOf(pending.choice) : choiceValue(account)}
          disabled={isSaving}
          onChange={value => {
            const choice = parseChoice(value);
            if (choice.kind === 'none') {
              void save(choice, null);
              return;
            }
            if (dateInput.current?.validity.badInput) {
              setIsDateIncomplete(true);
            }
            if (
              chosenStart === undefined ||
              dateInput.current?.validity.badInput
            ) {
              setNeedsDate(true);
              return;
            }
            void save(choice, chosenStart);
          }}
          style={{
            width: '100%',
            minHeight: isNarrowWidth ? 40 : undefined,
          }}
        />
      </View>
      <View style={{ flex: '0 1 160px', gap: 4 }}>
        <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          <Trans>From</Trans>
        </Text>
        <Input
          ref={dateInput}
          type="date"
          aria-label={t('Import transactions from')}
          value={isAllHistory ? '' : startDate}
          // The preview is for the date it was opened with.
          disabled={isSaving || isAllHistory || pending !== null}
          onChangeValue={(value, event) => {
            setStartDate(value);
            setIsDateIncomplete(event.currentTarget.validity.badInput);
            setNeedsDate(false);
          }}
          style={{ height: isNarrowWidth ? 40 : undefined }}
        />
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            fontSize: 12,
            color: theme.pageTextSubdued,
          }}
        >
          <Checkbox
            checked={isAllHistory}
            disabled={isSaving || pending !== null}
            onChange={event => {
              setIsAllHistory(event.currentTarget.checked);
              setNeedsDate(false);
            }}
          />
          <Trans>All history</Trans>
        </label>
      </View>
      {dateChanged && mappedTo && !pending && (
        <Button
          variant="normal"
          isDisabled={isSaving}
          onPress={() =>
            void save({ kind: 'account', accountId: mappedTo }, chosenStart)
          }
          style={{ alignSelf: 'flex-end' }}
        >
          {chosenStart === null
            ? t('Import all history')
            : t('Import from {{date}}', { date: chosenStart })}
        </Button>
      )}
      {pending && !pending.preview && (
        <Text
          role="status"
          style={{
            flexBasis: '100%',
            fontSize: 12,
            color: theme.pageTextSubdued,
          }}
        >
          <Trans>Checking what this would import…</Trans>
        </Text>
      )}
      {pending?.preview && (
        <MappingPreviewPanel
          key={pending.preview.revision}
          preview={pending.preview}
          accountId={
            pending.choice.kind === 'account' ? pending.choice.accountId : null
          }
          sharedWith={
            pending.choice.kind === 'account'
              ? (filledFrom[pending.choice.accountId] ?? [])
              : []
          }
          importStartDate={pending.start}
          isSaving={isSaving}
          onImport={adopt => void importPreviewed(adopt)}
          onStartAfter={date => {
            setStartDate(date);
            setIsAllHistory(false);
            setIsDateIncomplete(false);
            void openPreview(pending.choice, date);
          }}
          onCancel={closePreview}
        />
      )}
      {(sharedWith.length > 0 ||
        error ||
        previewError ||
        isSaving ||
        isDateIncomplete ||
        needsDate) && (
        <View style={{ flexBasis: '100%', gap: 2 }}>
          {(isDateIncomplete || needsDate) && (
            <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
              <Trans>Choose a start date, or tick All history.</Trans>
            </Text>
          )}
          {isSaving && (
            <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
              <Trans>Saving…</Trans>
            </Text>
          )}
          {sharedWith.length > 0 && (
            <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
              {t(
                'Shares its budget account with {{names}}; their transactions add up there.',
                { names: sharedWith.join(', ') },
              )}
            </Text>
          )}
          {(previewError ?? error) && (
            <Text role="alert" style={{ fontSize: 12, color: theme.errorText }}>
              {describeError(t, previewError ?? error ?? '')}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}
