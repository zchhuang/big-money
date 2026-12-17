import { theme } from '@actual-app/components/theme';

type MoneyValue = number | null | undefined;

/**
 * The color of what is held or left: below zero is Outflow. Anything else has
 * no color of its own, so it keeps the color of the text around it.
 */
export function balanceColor(value: MoneyValue): string | undefined {
  return value != null && value < 0 ? theme.numberNegative : undefined;
}

/** The color of money that moved: in is Inflow, out is Outflow. */
export function changeColor(value: MoneyValue): string | undefined {
  return value != null && value > 0
    ? theme.numberPositive
    : balanceColor(value);
}
