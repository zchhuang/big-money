import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useQueryClient } from '@tanstack/react-query';

import { accountQueries, useSyncAndDownloadMutation } from '#accounts';
import { portfolioQueries } from '#components/portfolio/queries';
import { WEALTH_KEY } from '#components/wealth/wealthKey';
import { financialQueries } from '#financial/queries';

import { describeEquityError } from './equityText';
import { equityQueries } from './queries';

type Result<T> = { data: T } | { error: string };

/**
 * Runs one change to equity entered by hand. After it, the figures are read
 * again everywhere they show, and the budget is synced so the account's value
 * there follows (a new company's account is added by itself, as a bank's).
 */
export function useEquityChange() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { mutate: syncAndDownload } = useSyncAndDownloadMutation();
  const [isWorking, setIsWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * `changesValue`: false for a document, which changes no figure, so only
   * the page is read again.
   */
  async function run<T>(
    change: () => Promise<Result<T>>,
    { changesValue = true }: { changesValue?: boolean } = {},
  ): Promise<T | null> {
    setIsWorking(true);
    setError(null);
    try {
      const result = await change();
      if ('error' in result) {
        setError(describeEquityError(t, result.error));
        return null;
      }
      await queryClient.invalidateQueries({ queryKey: equityQueries.all() });
      if (!changesValue) return result.data;
      void queryClient.invalidateQueries({
        queryKey: portfolioQueries.all(),
      });
      void queryClient.invalidateQueries({
        queryKey: financialQueries.all(),
      });
      void queryClient.invalidateQueries({ queryKey: WEALTH_KEY });
      // A new company's account joins the budget's account list.
      void queryClient.invalidateQueries({ queryKey: accountQueries.lists() });
      syncAndDownload({ notify: 'problems' });
      return result.data;
    } catch {
      setError(describeEquityError(t, 'network-failure'));
      return null;
    } finally {
      setIsWorking(false);
    }
  }

  return { run, isWorking, error, clearError: () => setError(null) };
}
