import { createContext, useContext } from 'react';

export type ReviewLaneState = {
  /** The lane sits beside the table (from 1800px); otherwise a drawer. */
  isDocked: boolean;
  /** The drawer is open. */
  isOpen: boolean;
  open: () => void;
  close: () => void;
};

export const ReviewLaneStateContext = createContext<ReviewLaneState | null>(
  null,
);

/** Where the review lane is, around an account page; null elsewhere. */
export function useReviewLaneState(): ReviewLaneState | null {
  return useContext(ReviewLaneStateContext);
}
