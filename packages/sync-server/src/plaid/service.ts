import { createHash, randomUUID } from 'node:crypto';

import type { LinkTokenCreateRequest } from 'plaid/legacy';

import {
  backfillRead,
  calendarToday,
  coveredAfterRead,
  historyTarget,
  isActivityWindow,
  removalRange,
  trailingRead,
} from './activity-window';
import type { PlaidClient } from './client';
import type { PlaidConfig } from './config';
import { holdingsChanged } from './holdings-change';
import { itemProducts } from './item-products';
import { createLinkProgressLog } from './link-progress';
import type { FinancialData } from './models';
import { isShortHolding } from './normalize';
import type { PlaidIngestion } from './source';
import type { FinancialRecord, PlaidStore, RecordKind } from './store';

function plaidErrorField(
  error: unknown,
  field: 'error_code' | 'error_type',
): string | undefined {
  if (typeof error !== 'object' || error === null || !('response' in error)) {
    return;
  }
  const response = error.response;
  if (
    typeof response !== 'object' ||
    response === null ||
    !('data' in response)
  ) {
    return;
  }
  const data = response.data;
  if (typeof data !== 'object' || data === null || !(field in data)) return;
  const value: unknown = data[field as keyof typeof data];
  return typeof value === 'string' ? value : undefined;
}

export function plaidErrorCode(error: unknown): string | undefined {
  return plaidErrorField(error, 'error_code');
}

/** Plaid's error family, for example `RATE_LIMIT_EXCEEDED` or `ITEM_ERROR`. */
export function plaidErrorType(error: unknown): string | undefined {
  return plaidErrorField(error, 'error_type');
}

// Codes meaning Plaid no longer has a usable Item behind the stored token.
const deadToken = new Set(['ITEM_NOT_FOUND', 'INVALID_ACCESS_TOKEN']);
/** Plaid's codes for an institution or Item without the product. */
export const PRODUCT_UNAVAILABLE = new Set([
  'PRODUCTS_NOT_SUPPORTED',
  'NO_INVESTMENT_ACCOUNTS',
  'NO_INVESTMENT_AUTH_ACCOUNTS',
  'NO_LIABILITY_ACCOUNTS',
]);

// A long and a short position in one security are two holdings. A position
// Plaid repeats gets its own ID too, so that both are stored and the
// financial module rejects the account, rather than one overwriting the other.
function holdingId(
  holding: FinancialData['holding'],
  seen: Map<string, number>,
) {
  const base = `${holding.account_id}:${holding.security_id}${
    isShortHolding(holding) ? ':short' : ''
  }`;
  const count = (seen.get(base) ?? 0) + 1;
  seen.set(base, count);
  return count === 1 ? base : `${base}:${count}`;
}

export function createPlaidService(
  client: PlaidClient,
  store: PlaidStore,
  config: PlaidConfig,
  // Runs after every sync that changes an Item's accounts or transactions.
  ingest: PlaidIngestion,
) {
  // Serialize lifecycle operations per Item and Link completion per session.
  // SQLite revision checks also prevent stale commits across server processes.
  const pending = new Map<string, Promise<unknown>>();
  const linkProgressLog = createLinkProgressLog();
  async function exclusive<T>(
    key: string,
    operation: () => Promise<T>,
  ): Promise<T> {
    const previous = pending.get(key) ?? Promise.resolve();
    const current = previous.catch(() => undefined).then(operation);
    pending.set(key, current);
    try {
      return await current;
    } finally {
      if (pending.get(key) === current) pending.delete(key);
    }
  }
  function requireProduct(product: string) {
    if (
      ![
        ...config.products,
        ...config.optionalProducts,
        ...config.consentedProducts,
      ].some(p => p === product)
    ) {
      throw new Error('plaid-product-not-configured');
    }
  }
  // A product the Item was not initialized with (only consented, or not
  // asked for at all) would be added, and billed, by its first call: a
  // subscription for Investments and Liabilities, a per-call fee for Auth and
  // Identity. Adding one is a deliberate step (W1.2 "Add investments"), never
  // a side effect of reading.
  function requireInitialized(
    profileId: string,
    itemId: string,
    product: 'investments' | 'liabilities' | 'auth' | 'identity',
  ) {
    if (!itemProducts(store.metadata(profileId, itemId))?.has(product)) {
      throw new Error('plaid-product-not-initialized');
    }
  }
  function coveredWindow(profileId: string, itemId: string) {
    const [entry] = store.entries(profileId, itemId, 'activity_window');
    return entry && isActivityWindow(entry.value) ? entry.value : null;
  }
  // One product read, committed and ingested. Callers check the guards.
  async function takeSnapshot(
    profileId: string,
    itemId: string,
    product: 'investments' | 'liabilities' | 'auth' | 'identity',
    signal?: AbortSignal,
  ) {
    return exclusive(itemId, () =>
      readSnapshot(profileId, itemId, product, signal),
    );
  }
  // Reads one product's snapshot and stores it. Runs inside `exclusive` for
  // the Item.
  async function readSnapshot(
    profileId: string,
    itemId: string,
    product: 'investments' | 'liabilities' | 'auth' | 'identity',
    signal?: AbortSignal,
  ) {
    {
      signal?.throwIfAborted();
      const row = store.item(profileId, itemId);
      const access_token = store.token(profileId, itemId);
      const records: FinancialRecord[] = [];
      const replace: RecordKind[] = [];
      if (product === 'investments') {
        const { data } = await client.investmentsHoldingsGet(
          { access_token },
          { signal },
        );
        // Only holdings are replaced. Securities are kept because stored
        // activity can still name one the holdings no longer list. Covered
        // accounts are kept because an account a read leaves out now holds
        // nothing that Plaid reports: its next snapshot is empty, never
        // its old positions read as current.
        replace.push('holding');
        const ids = new Map<string, number>();
        records.push(
          ...data.accounts.map(account => ({
            kind: 'investment_account' as const,
            id: account.account_id,
            accountId: account.account_id,
            data: account,
          })),
          ...data.holdings.map(h => ({
            kind: 'holding' as const,
            // A long and a short position in one security are two holdings.
            id: holdingId(h, ids),
            accountId: h.account_id,
            data: h,
          })),
          ...data.securities.map(s => ({
            kind: 'security' as const,
            id: s.security_id,
            data: s,
          })),
        );
        // Committed with the holdings, so the activity read it calls for
        // stays due if the run stops or that read fails.
        const covered = coveredWindow(profileId, itemId);
        const read = (kind: RecordKind) =>
          records
            .filter(record => record.kind === kind)
            .map(({ id, data: value }) => ({ id, value }));
        if (
          covered &&
          holdingsChanged(
            {
              holdings: store.entries(profileId, itemId, 'holding'),
              securities: store.entries(profileId, itemId, 'security'),
            },
            { holdings: read('holding'), securities: read('security') },
          )
        ) {
          records.push({
            kind: 'activity_window',
            id: 'covered',
            data: { ...covered, isBehindHoldings: true },
          });
        }
      } else if (product === 'liabilities') {
        const { data } = await client.liabilitiesGet(
          { access_token },
          { signal },
        );
        replace.push('liability');
        for (const entries of Object.values(data.liabilities)) {
          if (Array.isArray(entries)) {
            records.push(
              ...entries.map(entry => ({
                kind: 'liability' as const,
                id: entry.account_id,
                accountId: entry.account_id,
                data: entry,
              })),
            );
          }
        }
      } else if (product === 'auth') {
        const { data } = await client.authGet({ access_token }, { signal });
        replace.push('auth');
        records.push({ kind: 'auth', id: 'auth', data });
      } else {
        const { data } = await client.identityGet({ access_token }, { signal });
        replace.push('identity');
        records.push({ kind: 'identity', id: 'identity', data });
      }
      signal?.throwIfAborted();
      store.apply(
        profileId,
        itemId,
        row.revision,
        records,
        [],
        undefined,
        replace,
      );
      return {
        updated: records.length,
        ingestion: ingest(profileId, itemId),
      };
    }
  }
  // Reads one range of investment activity. Within it, the stored activity
  // becomes what Plaid returned: a stored record it left out is removed from
  // this mirror (the financial module keeps it, flagged as missing). The
  // range joins the covered window.
  // Runs inside `exclusive` for the Item.
  async function readActivity(
    profileId: string,
    itemId: string,
    startDate: string,
    requestedEnd: string,
    signal: AbortSignal | undefined,
    // Only the refresh's daily read counts as the daily read.
    trailing: boolean,
  ) {
    {
      signal?.throwIfAborted();
      const now = new Date();
      // Dates past today hold nothing yet, so no read covers them.
      const today = calendarToday(now);
      const endDate = requestedEnd < today ? requestedEnd : today;
      if (startDate > endDate) throw new Error('invalid-date-range');
      const row = store.item(profileId, itemId);
      const access_token = store.token(profileId, itemId);
      const records: FinancialRecord[] = [];
      const returned = new Set<string>();
      const totals = new Set<number>();
      let offset = 0;
      for (let page = 0; ; page++) {
        if (page >= 1000) throw new Error('plaid-pagination-limit');
        const { data } = await client.investmentsTransactionsGet(
          {
            access_token,
            start_date: startDate,
            end_date: endDate,
            options: { offset, count: 500 },
          },
          { signal },
        );
        totals.add(data.total_investment_transactions);
        for (const tx of data.investment_transactions) {
          returned.add(tx.investment_transaction_id);
        }
        records.push(
          ...data.investment_transactions.map(tx => ({
            kind: 'investment_transaction' as const,
            id: tx.investment_transaction_id,
            accountId: tx.account_id,
            data: tx,
          })),
          ...data.securities.map(s => ({
            kind: 'security' as const,
            id: s.security_id,
            data: s,
          })),
        );
        offset += data.investment_transactions.length;
        if (offset >= data.total_investment_transactions) break;
        if (!data.investment_transactions.length) {
          throw new Error('plaid-pagination-stalled');
        }
        signal?.throwIfAborted();
      }
      // Offset pages shift when Plaid's list changes during the read; a
      // record skipped that way would be taken as gone.
      const [total] = totals;
      if (totals.size !== 1 || returned.size !== total) {
        throw new Error('plaid-pagination-unstable');
      }
      signal?.throwIfAborted();
      const removal = removalRange({ from: startDate, to: endDate }, now);
      const removed = store
        .entries(profileId, itemId, 'investment_transaction')
        .filter(({ id, value }) => {
          const date = (value as { date?: unknown } | null)?.date;
          return (
            removal !== null &&
            !returned.has(id) &&
            typeof date === 'string' &&
            date >= removal.from &&
            date <= removal.to
          );
        })
        .map(({ id }) => ({ kind: 'investment_transaction' as const, id }));
      const stored = coveredWindow(profileId, itemId);
      const covered = coveredAfterRead(
        stored,
        { from: startDate, to: endDate },
        trailing
          ? now.toISOString()
          : (stored?.readAt ?? new Date(0).toISOString()),
      );
      store.apply(
        profileId,
        itemId,
        row.revision,
        [
          ...records,
          {
            kind: 'activity_window',
            id: 'covered',
            data:
              !trailing && stored?.isBehindHoldings
                ? { ...covered, isBehindHoldings: true }
                : covered,
          },
        ],
        removed,
      );
      return {
        updated: records.length,
        ingestion: ingest(profileId, itemId),
      };
    }
  }
  async function investmentTransactions(
    profileId: string,
    itemId: string,
    startDate: string,
    endDate: string,
    signal?: AbortSignal,
  ) {
    requireProduct('investments');
    requireInitialized(profileId, itemId, 'investments');
    return exclusive(itemId, () =>
      readActivity(profileId, itemId, startDate, endDate, signal, false),
    );
  }
  // A signal stops a refresh before its next request and before it commits,
  // so a cancelled or timed-out job never writes.
  async function refreshAccounts(
    profileId: string,
    itemId: string,
    signal?: AbortSignal,
  ) {
    signal?.throwIfAborted();
    const row = store.item(profileId, itemId);
    const result = await client.accountsGet(
      { access_token: store.token(profileId, itemId) },
      { signal },
    );
    signal?.throwIfAborted();
    store.apply(
      profileId,
      itemId,
      row.revision,
      result.data.accounts.map(account => ({
        kind: 'account',
        id: account.account_id,
        accountId: account.account_id,
        data: account,
      })),
      [],
      undefined,
      ['account'],
    );
    return {
      updated: result.data.accounts.length,
      ingestion: ingest(profileId, itemId),
    };
  }
  async function finish(profileId: string, sessionId: string) {
    const session = store.session(sessionId, profileId);
    if (session.status === 'complete' && session.item_id) {
      return {
        itemId: session.item_id,
        ingestion: ingest(profileId, session.item_id),
      };
    }
    let itemId = session.item_id;
    if (session.status === 'pending') {
      const result = await client.linkTokenGet({ link_token: session.token });
      const sessions = result.data.link_sessions ?? [];
      linkProgressLog.report(sessionId, sessions);
      // Every attempt finished by leaving Link: nothing will complete, so
      // the app stops waiting rather than polling until the token expires.
      const exited =
        sessions.length > 0 &&
        sessions.every(s => s.finished_at && (s.exit || s.on_exit));
      if (itemId) {
        if (!sessions.some(s => s.finished_at && !s.exit && !s.on_exit)) {
          throw new Error(exited ? 'plaid-link-exited' : 'plaid-link-pending');
        }
      } else {
        const tokens = sessions.flatMap(
          s =>
            s.results?.item_add_results?.map(r => r.public_token) ??
            (s.on_success ? [s.on_success.public_token] : []),
        );
        if (tokens.length === 0 && exited) {
          throw new Error('plaid-link-exited');
        }
        if (tokens.length !== 1) throw new Error('plaid-link-pending');
        const exchanged = await client.itemPublicTokenExchange({
          public_token: tokens[0],
        });
        itemId = exchanged.data.item_id;
        try {
          // Retain the credential before any further network request so an
          // accounts/metadata outage never loses the one-time exchange result.
          store.saveItem(profileId, itemId, exchanged.data.access_token, {
            item_id: itemId,
          });
          store.bindSession(sessionId, itemId);
        } catch (error) {
          await client.itemRemove({
            access_token: exchanged.data.access_token,
          });
          throw error;
        }
      }
    }
    if (!itemId) throw new Error('plaid-link-pending');
    const token = store.token(profileId, itemId);
    const metadata = await client.itemGet({ access_token: token });
    store.saveItem(profileId, itemId, token, metadata.data.item);
    const { ingestion } = await refreshAccounts(profileId, itemId);
    store.completeSession(sessionId, itemId);
    linkProgressLog.forget(sessionId);
    return { itemId, ingestion };
  }
  async function revoke(access_token: string) {
    try {
      await client.itemRemove({ access_token });
    } catch (error) {
      // Plaid already forgot it: nothing is left to revoke there.
      if (!deadToken.has(plaidErrorCode(error) ?? '')) throw error;
    }
  }
  return {
    async createLink(profileId: string, itemId?: string, product?: string) {
      // Update mode re-authorizes an Item. With a product it asks only the
      // person's consent for that product ("Add investments"); the product
      // is added by its first read afterwards.
      if (product) requireProduct(product);
      const products = product
        ? [
            ...config.products,
            ...config.optionalProducts,
            ...config.consentedProducts,
          ].filter(p => p === product)
        : config.products;
      const optionalProducts = config.optionalProducts.filter(
        p => !products.includes(p),
      );
      const consentedProducts = config.consentedProducts.filter(
        p => !products.includes(p),
      );
      const request: LinkTokenCreateRequest = {
        client_name: 'Big Money',
        language: 'en',
        country_codes: config.countryCodes,
        user: {
          client_user_id: createHash('sha256').update(profileId).digest('hex'),
        },
        hosted_link: {},
        ...(config.redirectUri ? { redirect_uri: config.redirectUri } : {}),
        ...(config.webhook ? { webhook: config.webhook } : {}),
        ...(itemId
          ? {
              access_token: store.token(profileId, itemId),
              ...(product ? { additional_consented_products: products } : {}),
            }
          : {
              products,
              ...(optionalProducts.length
                ? { optional_products: optionalProducts }
                : {}),
              ...(consentedProducts.length
                ? { additional_consented_products: consentedProducts }
                : {}),
            }),
      };
      let data;
      try {
        ({ data } = await client.linkTokenCreate(request));
      } catch (error) {
        // Update mode needs a working access token. Without one the only
        // repair is a new connection that replaces this Item.
        if (itemId && deadToken.has(plaidErrorCode(error) ?? '')) {
          throw new Error('plaid-item-needs-new-link');
        }
        throw error;
      }
      const id = randomUUID();
      store.saveSession(
        id,
        profileId,
        data.link_token,
        data.expiration,
        itemId,
      );
      return {
        sessionId: id,
        linkToken: data.link_token,
        url: data.hosted_link_url,
        expiration: data.expiration,
      };
    },
    complete(profileId: string, sessionId: string) {
      return exclusive(`session:${sessionId}`, () =>
        finish(profileId, sessionId),
      );
    },
    list(profileId: string) {
      return store.list(profileId);
    },
    /** Throws plaid-item-not-found unless the profile has this Item. */
    item(profileId: string, itemId: string) {
      store.item(profileId, itemId);
    },
    records(
      profileId: string,
      itemId: string,
      kind: RecordKind,
      limit: number,
      offset: number,
    ) {
      return store.records(profileId, itemId, kind, limit, offset);
    },
    /** The Item's decrypted metadata, read without touching other Items. */
    metadata(profileId: string, itemId: string) {
      return store.metadata(profileId, itemId);
    },
    refreshAccounts(profileId: string, itemId: string, signal?: AbortSignal) {
      return exclusive(itemId, () =>
        refreshAccounts(profileId, itemId, signal),
      );
    },
    async syncTransactions(
      profileId: string,
      itemId: string,
      signal?: AbortSignal,
    ) {
      requireProduct('transactions');
      return exclusive(itemId, async () => {
        signal?.throwIfAborted();
        const row = store.item(profileId, itemId);
        const accessToken = store.token(profileId, itemId);
        for (let attempt = 0; attempt < 3; attempt++) {
          let cursor = row.cursor ?? undefined;
          const records: FinancialRecord[] = [];
          const removed: string[] = [];
          try {
            for (let page = 0; ; page++) {
              if (page >= 1000) throw new Error('plaid-pagination-limit');
              signal?.throwIfAborted();
              const { data } = await client.transactionsSync(
                { access_token: accessToken, cursor, count: 500 },
                { signal },
              );
              for (const tx of [...data.added, ...data.modified]) {
                records.push({
                  kind: 'transaction',
                  id: tx.transaction_id,
                  accountId: tx.account_id,
                  data: tx,
                });
              }
              removed.push(...data.removed.map(tx => tx.transaction_id));
              cursor = data.next_cursor;
              if (!data.has_more) break;
            }
            signal?.throwIfAborted();
            store.apply(
              profileId,
              itemId,
              row.revision,
              records,
              removed,
              cursor,
            );
            return {
              updated: records.length,
              removed: removed.length,
              ingestion: ingest(profileId, itemId),
            };
          } catch (error) {
            if (
              plaidErrorCode(error) !==
                'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION' ||
              attempt === 2
            ) {
              throw error;
            }
            // Restart the entire batch at the original persisted cursor.
          }
        }
        throw new Error('plaid-sync-failed');
      });
    },
    async snapshot(
      profileId: string,
      itemId: string,
      product: 'investments' | 'liabilities' | 'auth' | 'identity',
      signal?: AbortSignal,
    ) {
      requireProduct(product);
      requireInitialized(profileId, itemId, product);
      return takeSnapshot(profileId, itemId, product, signal);
    },
    /**
     * Removes a snapshot product's stored records, for an Item that Plaid
     * says no longer has accounts for it.
     */
    clearSnapshot(
      profileId: string,
      itemId: string,
      product: 'investments' | 'liabilities',
      signal?: AbortSignal,
    ) {
      return exclusive(itemId, async () => {
        signal?.throwIfAborted();
        const row = store.item(profileId, itemId);
        // Covered accounts stay, so each gets an empty snapshot.
        const replace: RecordKind[] =
          product === 'investments' ? ['holding'] : ['liability'];
        store.apply(
          profileId,
          itemId,
          row.revision,
          [],
          [],
          undefined,
          replace,
        );
        return { ingestion: ingest(profileId, itemId) };
      });
    },
    investmentTransactions(
      profileId: string,
      itemId: string,
      startDate: string,
      endDate: string,
      signal?: AbortSignal,
    ) {
      return investmentTransactions(
        profileId,
        itemId,
        startDate,
        endDate,
        signal,
      );
    },
    /**
     * The refresh's read of recent investment activity: once a day, and when
     * the holdings have changed since the last. Null when neither is so (see
     * `trailingRead`).
     */
    async refreshActivity(
      profileId: string,
      itemId: string,
      signal?: AbortSignal,
    ) {
      requireProduct('investments');
      requireInitialized(profileId, itemId, 'investments');
      // Decided inside the Item's lock, so two refreshes make one read.
      return exclusive(itemId, async () => {
        const read = trailingRead(coveredWindow(profileId, itemId), new Date());
        if (!read) return null;
        return readActivity(
          profileId,
          itemId,
          read.from,
          read.to,
          signal,
          true,
        );
      });
    },
    /**
     * "Add investments" for an Item linked without them: one holdings read,
     * which makes Plaid add (and start billing) the product, then the Item
     * is read again so every guard accepts it. Plaid refuses when the person
     * has not consented (`plaid-consent-required`: update mode with the
     * product asks them) or when nothing there has investments.
     */
    async addInvestments(
      profileId: string,
      itemId: string,
    ): Promise<{ status: 'added'; holdings: 'stored' | 'pending' }> {
      requireProduct('investments');
      store.item(profileId, itemId);
      // One lock for the check, the read and the record, so two adds at
      // once (two tabs resuming one consent) read holdings once.
      return exclusive(itemId, async () => {
        if (
          itemProducts(store.metadata(profileId, itemId))?.has('investments')
        ) {
          return { status: 'added', holdings: 'stored' };
        }
        let failure: unknown = null;
        try {
          await readSnapshot(profileId, itemId, 'investments');
        } catch (error) {
          const code = plaidErrorCode(error) ?? '';
          if (code === 'ADDITIONAL_CONSENT_REQUIRED') {
            throw new Error('plaid-consent-required');
          }
          if (PRODUCT_UNAVAILABLE.has(code)) {
            throw new Error('plaid-product-not-supported');
          }
          // Plaid may have added the product, and its billing, before
          // the failure: ask it below before giving up.
          failure = error;
        }
        let item: unknown = null;
        try {
          const token = store.token(profileId, itemId);
          ({
            data: { item },
          } = await client.itemGet({ access_token: token }));
        } catch {
          // Decided from the holdings read alone.
        }
        if (itemProducts(item)?.has('investments')) {
          store.saveMetadata(profileId, itemId, item);
          // The refresh reads the holdings this read could not store.
          return { status: 'added', holdings: failure ? 'pending' : 'stored' };
        }
        if (failure) throw failure;
        // The holdings read added the product, and its billing. Record it
        // even though the Item could not confirm it, or nothing would
        // collect it.
        const stored = store.metadata(profileId, itemId);
        const metadata =
          typeof stored === 'object' && stored !== null ? stored : {};
        store.saveMetadata(profileId, itemId, {
          ...metadata,
          products: [...(itemProducts(metadata) ?? []), 'investments'],
        });
        return { status: 'added', holdings: 'stored' };
      });
    },
    /**
     * Whether investments can be added to this Item: the server collects
     * them, the Item does not yet, and it has an investment account. Null
     * when it cannot; `collected` when it already does.
     */
    investmentsState(profileId: string, itemId: string) {
      try {
        requireProduct('investments');
      } catch {
        return null;
      }
      if (itemProducts(store.metadata(profileId, itemId))?.has('investments')) {
        return 'collected' as const;
      }
      const hasInvestmentAccount = store
        .entries(profileId, itemId, 'account')
        .some(
          ({ value }) =>
            typeof value === 'object' &&
            value !== null &&
            'type' in value &&
            value.type === 'investment',
        );
      return hasInvestmentAccount ? ('can_add' as const) : null;
    },
    /**
     * How far back the stored activity reaches, against Plaid's two years;
     * null when the Item has no investments to load.
     */
    activityHistory(profileId: string, itemId: string) {
      try {
        requireProduct('investments');
        requireInitialized(profileId, itemId, 'investments');
      } catch {
        return null;
      }
      const covered = coveredWindow(profileId, itemId);
      return {
        from: covered?.from ?? null,
        to: covered?.to ?? null,
        target: historyTarget(new Date()),
      };
    },
    /**
     * Reads the next chunk of older activity (`backfillRead`) and commits
     * it. Not the daily read: the refresh still reads the last month. Returns
     * whether history now reaches back as far as Plaid keeps it.
     */
    async backfillActivity(
      profileId: string,
      itemId: string,
      signal?: AbortSignal,
    ) {
      requireProduct('investments');
      requireInitialized(profileId, itemId, 'investments');
      return exclusive(itemId, async () => {
        const read = backfillRead(coveredWindow(profileId, itemId), new Date());
        if (read) {
          await readActivity(
            profileId,
            itemId,
            read.from,
            read.to,
            signal,
            false,
          );
        }
        return {
          done: !backfillRead(coveredWindow(profileId, itemId), new Date()),
        };
      });
    },
    remove(profileId: string, itemId: string) {
      return exclusive(itemId, async () => {
        // The profile must own it, whatever state its token is in.
        store.item(profileId, itemId);
        let access_token: string | null = null;
        try {
          access_token = store.token(profileId, itemId);
        } catch (error) {
          const message = error instanceof Error ? error.message : '';
          // A ciphertext that does not open is what a wrong or rotated
          // server key looks like: the data comes back with the right key,
          // so it is kept, and the server's setup is what needs fixing.
          if (message === 'Invalid Plaid ciphertext') {
            throw new Error('plaid-token-unreadable');
          }
          // It opens but holds no token: nothing can revoke the Item at
          // Plaid, but the person can still remove the connection here.
          if (message !== 'Invalid Plaid token') throw error;
        }
        if (access_token !== null) await revoke(access_token);
        store.remove(profileId, itemId);
      });
    },
  };
}
export type PlaidService = ReturnType<typeof createPlaidService>;
