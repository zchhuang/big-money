import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { spacing } from '@actual-app/components/tokens';

import { filterButtonStyle } from './filterButtonStyle';

type CheckButtonProps = {
  label: string;
  /** How many transactions it would leave. */
  count: number | undefined;
  isOn: boolean;
  onPress: () => void;
};

/** A filter that is only on or off. */
export function CheckButton({ label, count, isOn, onPress }: CheckButtonProps) {
  return (
    <Button
      aria-pressed={isOn}
      onPress={onPress}
      style={filterButtonStyle(isOn)}
    >
      {label}
      {count !== undefined && (
        <span style={{ ...styles.tnum, marginLeft: spacing.sm }}>{count}</span>
      )}
    </Button>
  );
}
