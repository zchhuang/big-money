import { Navigate } from 'react-router';

/**
 * Budget setup, `/budget/setup` (L064, `plans/w9-3-budget-setup.md`, track
 * T3). Until it is built the address opens the Budget page, so nothing new is
 * shown.
 */
export function BudgetSetupPage() {
  return <Navigate to="/budget" replace />;
}
