import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import type { RuleConditionEntity } from '@actual-app/core/types/models';

import { Value } from '#components/rules/Value';
import { friendlyOp, mapField } from '#util/rule';

import { subfieldFromFilter } from './subfieldFromFilter';

type ConditionTextProps = {
  condition: Pick<
    RuleConditionEntity,
    'field' | 'op' | 'value' | 'options' | 'customName'
  >;
};

/** A filter in words: "payee is Kroger". */
export function ConditionText({ condition }: ConditionTextProps) {
  const { customName, op, value, options } = condition;
  if (customName) {
    return <Text style={{ color: theme.pageTextPositive }}>{customName}</Text>;
  }
  const field = subfieldFromFilter({ field: condition.field, value });
  return (
    <>
      <Text style={{ color: theme.pageTextPositive }}>
        {mapField(field, options)}
      </Text>{' '}
      <Text>{friendlyOp(op, null)}</Text>{' '}
      {!['onbudget', 'offbudget'].includes(op?.toLocaleLowerCase()) && (
        <Value
          value={value}
          field={field}
          inline
          valueIsRaw={
            op === 'contains' ||
            op === 'matches' ||
            op === 'doesNotContain' ||
            op === 'hasTags' ||
            op === 'hasAnyTag'
          }
        />
      )}
    </>
  );
}
