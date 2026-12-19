import { useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';

import { useFormat } from '#hooks/useFormat';
import { usePrivacyMode } from '#hooks/usePrivacyMode';

import type { SetupCategory } from './setupModel';

type RangeStripProps = { category: SetupCategory };

/**
 * A category's usual months on one line: a dot each, the range as a band and
 * the median as a tick, from nothing up to its highest. A ring is a month as it was before something was
 * left out of it.
 */
export function RangeStrip({ category }: RangeStripProps) {
  const { t } = useTranslation();
  const format = useFormat();
  const isPrivate = usePrivacyMode();
  const { usual, months, leftOut } = category;
  if (usual == null || months.length === 0) return <div />;
  const at = (value: number) =>
    `${((Math.max(0, value) / Math.max(1, most)) * 100).toFixed(1)}%`;
  const kept = months.map(({ spent, leftOut: out }) => spent - out);
  const rings = leftOut.map(payment => {
    const index = months.findIndex(({ month }) => month === payment.month);
    return {
      id: payment.id,
      value: (index < 0 ? 0 : kept[index]) + payment.amount,
    };
  });
  // Its own scale, from nothing to the highest month or lump.
  const most = Math.max(usual.high, ...rings.map(({ value }) => value)) * 1.05;
  const money = (value: number) => format(value, 'financial-no-decimals');

  return (
    <div
      role="img"
      aria-label={
        isPrivate
          ? t('Range of the usual months')
          : t('From {{low}} to {{high}}, median {{median}}', {
              low: money(usual.low),
              high: money(usual.high),
              median: money(usual.median),
            })
      }
      style={{ position: 'relative', height: 28 }}
    >
      <div
        style={{
          position: 'absolute',
          top: 9,
          left: at(usual.low),
          width: `calc(${at(usual.high)} - ${at(usual.low)})`,
          minWidth: 2,
          height: 10,
          borderRadius: 2,
          backgroundColor: theme.tableBorder,
        }}
      />
      {kept.map((value, index) => (
        <span
          key={months[index].month}
          style={{
            position: 'absolute',
            top: 11,
            left: at(value),
            width: 6,
            height: 6,
            marginLeft: -3,
            borderRadius: '50%',
            backgroundColor: theme.chartSeries1,
          }}
        />
      ))}
      {rings.map(({ id, value }) => (
        <span
          key={id}
          style={{
            position: 'absolute',
            top: 10,
            left: `min(${at(value)}, 100%)`,
            boxSizing: 'border-box',
            width: 8,
            height: 8,
            marginLeft: -4,
            borderRadius: '50%',
            border: `1.5px solid ${theme.pageTextSubdued}`,
          }}
        />
      ))}
      <span
        style={{
          position: 'absolute',
          top: 5,
          left: at(usual.median),
          width: 2,
          height: 18,
          marginLeft: -1,
          backgroundColor: theme.pageText,
        }}
      />
    </div>
  );
}
