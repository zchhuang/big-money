import * as monthUtils from '@actual-app/core/shared/months';
import type { RuleConditionEntity } from '@actual-app/core/types/models';
import { isEqual } from 'es-toolkit/compat';

/** The fields with a button of their own. */
const QUICK_FIELDS = ['date', 'category', 'amount'] as const;
export type QuickField = (typeof QUICK_FIELDS)[number];

/**
 * The filter each button stands for: the first of its field. The rest, and
 * all of them when any one is enough to match, are listed under the buttons.
 */
export function splitConditions(
  conditions: RuleConditionEntity[],
  conditionsOp: 'and' | 'or',
) {
  const quick: Partial<Record<QuickField, RuleConditionEntity>> = {};
  if (conditionsOp === 'or' && conditions.length > 1) {
    return { quick, listed: conditions };
  }
  const listed = conditions.filter(condition => {
    const field = QUICK_FIELDS.find(name => name === condition.field);
    if (!field || condition.customName || quick[field]) return true;
    quick[field] = condition;
    return false;
  });
  return { quick, listed };
}

type Preset<Name extends string> = {
  name: Name;
  condition: RuleConditionEntity;
};

export type DatePreset =
  | 'this-month'
  | 'last-month'
  | 'last-30-days'
  | 'this-year'
  | 'last-year';

export function datePresets(today: string): Preset<DatePreset>[] {
  const month = monthUtils.monthFromDate(today);
  const year = Number(monthUtils.getYear(month));
  const inMonth = (value: string): RuleConditionEntity => ({
    field: 'date',
    op: 'is',
    value,
    type: 'date',
    options: { month: true },
  });
  const inYear = (value: number): RuleConditionEntity => ({
    field: 'date',
    op: 'is',
    value: String(value),
    type: 'date',
    options: { year: true },
  });
  return [
    { name: 'this-month', condition: inMonth(month) },
    { name: 'last-month', condition: inMonth(monthUtils.prevMonth(month)) },
    {
      name: 'last-30-days',
      condition: {
        field: 'date',
        op: 'gte',
        value: monthUtils.subDays(today, 29),
        type: 'date',
      },
    },
    { name: 'this-year', condition: inYear(year) },
    { name: 'last-year', condition: inYear(year - 1) },
  ];
}

export type AmountPreset = 'out' | 'in';

export const amountPresets: Preset<AmountPreset>[] = [
  {
    name: 'out',
    condition: {
      field: 'amount',
      op: 'gt',
      value: 0,
      type: 'number',
      options: { outflow: true },
    },
  },
  {
    name: 'in',
    condition: {
      field: 'amount',
      op: 'gt',
      value: 0,
      type: 'number',
      options: { inflow: true },
    },
  },
];

/** Which preset a filter is, however it was made. */
export function presetOf<Name extends string>(
  condition: RuleConditionEntity,
  presets: readonly Preset<Name>[],
): Name | null {
  const options = condition.options ?? {};
  const preset = presets.find(
    ({ condition: other }) =>
      other.field === condition.field &&
      other.op === condition.op &&
      other.value === condition.value &&
      isEqual(other.options ?? {}, options),
  );
  return preset?.name ?? null;
}

/** An edited filter that no longer asks for anything. */
export function isBlank({ value }: RuleConditionEntity): boolean {
  return (
    value === null ||
    value === '' ||
    (Array.isArray(value) && value.length === 0)
  );
}
