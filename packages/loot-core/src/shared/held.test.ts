import { waitsForPerson } from './held';

describe('waitsForPerson', () => {
  it('leaves out what clears by itself', () => {
    const transaction = { kind: 'transaction', rowId: 'row' } as const;
    expect(waitsForPerson({ ...transaction, reason: 'locked' })).toBe(true);
    expect(waitsForPerson({ ...transaction, reason: 'duplicate-rows' })).toBe(
      true,
    );
    expect(waitsForPerson({ ...transaction, reason: 'mapping-conflict' })).toBe(
      true,
    );
    // The row bank sync wrote is still to arrive from another device.
    expect(
      waitsForPerson({
        ...transaction,
        rowId: null,
        reason: 'mapping-conflict',
      }),
    ).toBe(false);
    expect(waitsForPerson({ ...transaction, reason: 'missing-row' })).toBe(
      false,
    );
    expect(
      waitsForPerson({
        kind: 'valuation',
        rowId: 'row',
        reason: 'value-incomplete',
      }),
    ).toBe(false);
  });
});
