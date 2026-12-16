import type { TransactionEntity } from '@actual-app/core/types/models';

type ExpectedSummary = {
  count: number;
  missed: number;
  due: number;
  /** What they add up to, leaving out transfers between own accounts. */
  total: number;
};

export function expectedSummary(
  expected: readonly TransactionEntity[],
  isTransfer: (id: TransactionEntity['id']) => boolean,
): ExpectedSummary {
  const payments = expected.filter(payment => !payment.is_child);
  // The status of a payment that has not happened is kept as its category.
  const withStatus = (status: string) =>
    payments.filter(
      payment => !payment.forceUpcoming && payment.category === status,
    ).length;
  // A split counts by its parts, since one of them can be a transfer.
  const splitIds = new Set(
    expected.flatMap(payment => payment.parent_id ?? []),
  );
  return {
    count: payments.length,
    missed: withStatus('missed'),
    due: withStatus('due'),
    total: expected
      .filter(payment => !splitIds.has(payment.id) && !isTransfer(payment.id))
      .reduce((sum, payment) => sum + payment.amount, 0),
  };
}
