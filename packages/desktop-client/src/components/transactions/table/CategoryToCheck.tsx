import { createContext, useContext } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { theme } from '@actual-app/components/theme';

/** Accepts the suggested category for a transaction, where a table can. */
export const AcceptSuggestionContext = createContext<
  ((id: string) => Promise<void>) | null
>(null);

type CategoryToCheckProps = {
  name: string;
  /** The transaction, for Accept; without it the row only says "? check". */
  transactionId?: string;
};

/** A category that is only suggested: the transaction has none yet. */
export function CategoryToCheck({ name, transactionId }: CategoryToCheckProps) {
  const { t } = useTranslation();
  const accept = useContext(AcceptSuggestionContext);
  const canAccept = !!accept && !!transactionId;
  return (
    <span
      title={t('Suggested, not set yet')}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
    >
      <span>
        <span style={{ color: theme.pageTextSubdued }}>{name}</span>{' '}
        <Trans>? check</Trans>
      </span>
      {canAccept && (
        // The cell opens its category menu on a press; Accept is its own.
        <span
          onMouseDown={event => event.stopPropagation()}
          onPointerDown={event => event.stopPropagation()}
          onClick={event => event.stopPropagation()}
          style={{ display: 'inline-flex' }}
        >
          <Button
            variant="normal"
            size="small"
            aria-label={t('Accept {{category}}', { category: name })}
            onPress={() => void accept(transactionId)}
            style={{ padding: '0 8px', fontStyle: 'normal', fontWeight: 400 }}
          >
            <Trans>Accept</Trans>
          </Button>
        </span>
      )}
    </span>
  );
}
