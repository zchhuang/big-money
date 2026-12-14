import { theme } from '@actual-app/components/theme';

import type { StatusTone } from './connectionStatus';

/**
 * The colour of a status in each tone, shared by Source Health, the alerts
 * inbox and the portfolio. "Needs attention" is `warningText` (Bullion in
 * Night Shift) until DESIGN.md settles a warning colour.
 */
export const toneColor: Record<StatusTone, string> = {
  ok: theme.noticeText,
  quiet: theme.pageTextSubdued,
  attention: theme.warningText,
  error: theme.errorText,
};
