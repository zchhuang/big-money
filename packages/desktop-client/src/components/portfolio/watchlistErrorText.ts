import type { TFunction } from 'i18next';

/** A refusal from the server, in a sentence. */
export function watchlistErrorText(t: TFunction, reason: string): string {
  switch (reason) {
    case 'invalid-watchlist-name':
      return t('A list needs a name of at most 60 characters.');
    case 'invalid-watchlist-target':
      return t('A target is a price above zero, such as 42.50.');
    case 'invalid-watchlist-note':
      return t('A note can be at most 2,000 characters.');
    case 'watchlist-limit':
      return t('You can keep at most 20 lists.');
    case 'watchlist-item-limit':
      return t('A list can hold at most 200 tickers.');
    case 'watchlist-not-found':
    case 'watchlist-item-not-found':
      return t('That is no longer there. The list has been read again.');
    default:
      return t('The server could not save that. Try again.');
  }
}
