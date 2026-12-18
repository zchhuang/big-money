import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';
import type { ReactNode } from 'react';

/**
 * Who pointed at the pair: the lane's cursor (the table scrolls to it), the
 * pointer over a lane card, or the pointer over a row in the table.
 */
export type PairSource = 'lane' | 'lane-hover' | 'table';

type ReviewPair = {
  /** The transactions waiting in the lane beside the table. */
  waiting: ReadonlySet<string>;
  pairedId: string | null;
  source: PairSource | null;
  setWaiting: (ids: ReadonlySet<string>) => void;
  /** Points at one waiting transaction in both places, or at none. */
  pair: (id: string | null, source: PairSource) => void;
};

const ReviewPairContext = createContext<ReviewPair | null>(null);

/**
 * Links a transaction in the review lane to its row in the account's table
 * (DESIGN.md, Accounts, Review lane): both show the same 1px Bullion ring,
 * so a waiting transaction reads as one, not two.
 */
export function ReviewPairProvider({ children }: { children: ReactNode }) {
  const [waiting, setWaiting] = useState<ReadonlySet<string>>(new Set());
  const [paired, setPaired] = useState<{
    id: string | null;
    source: PairSource | null;
  }>({ id: null, source: null });
  // The same function from render to render, so effects can depend on it.
  const pair = useCallback(
    (id: string | null, source: PairSource) =>
      setPaired(current =>
        current.id === id && current.source === source
          ? current
          : { id, source: id ? source : null },
      ),
    [],
  );
  const value = useMemo<ReviewPair>(
    () => ({
      waiting,
      pairedId: paired.id,
      source: paired.source,
      setWaiting,
      pair,
    }),
    [waiting, paired, pair],
  );
  return <ReviewPairContext value={value}>{children}</ReviewPairContext>;
}

/** The pair, or null where no lane sits beside the table. */
export function useReviewPair(): ReviewPair | null {
  return useContext(ReviewPairContext);
}
