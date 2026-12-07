import { Trans } from 'react-i18next';

import { Button } from '@actual-app/components/button';

type ReportOptionsToggleProps = {
  /** The id of the options panel this button shows and hides. */
  controls: string;
  isExpanded: boolean;
  onToggle: () => void;
};

/** On a phone, a report's options sit behind this button. */
export function ReportOptionsToggle({
  controls,
  isExpanded,
  onToggle,
}: ReportOptionsToggleProps) {
  return (
    <Button
      aria-expanded={isExpanded}
      aria-controls={controls}
      onPress={onToggle}
    >
      <Trans>Report options</Trans>
    </Button>
  );
}
