import { Navigate } from 'react-router';

/**
 * One-offs this year, `/budget/one-offs` (L064, `plans/w9-3-budget-setup.md`,
 * track T4). Until it is built the address opens the Budget page, so nothing
 * new is shown.
 */
export function OneOffsPage() {
  return <Navigate to="/budget" replace />;
}
