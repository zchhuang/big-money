import type { AlertMoney } from '@actual-app/core/types/models';

/** An exact amount in its own currency, as money out (no minus sign). */
export function formatOutflow(amount: AlertMoney, language: string) {
  const minor = BigInt(amount.minor);
  return formatMoney(
    { ...amount, minor: (minor < 0n ? -minor : minor).toString() },
    language,
  );
}

/** An exact amount in its own currency, with its sign. */
export function formatMoney(amount: AlertMoney, language: string) {
  const minor = BigInt(amount.minor);
  const sign = minor < 0n ? '-' : '';
  const units = minor < 0n ? -minor : minor;
  const divisor = 10n ** BigInt(amount.scale);
  const whole = units / divisor;
  const fraction = (units % divisor).toString().padStart(amount.scale, '0');
  const decimal = `${sign}${amount.scale > 0 ? `${whole}.${fraction}` : whole}`;
  try {
    return new Intl.NumberFormat(language, {
      style: 'currency',
      currency: amount.code,
      minimumFractionDigits: amount.scale,
      maximumFractionDigits: amount.scale,
      // Exact for any amount below 2^53 minor units, at its own scale.
    }).format(Number(decimal));
  } catch {
    return `${decimal} ${amount.code}`;
  }
}
