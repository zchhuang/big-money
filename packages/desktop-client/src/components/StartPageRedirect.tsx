import { Navigate } from 'react-router';

import { useSidebarMenu } from '#hooks/useSidebarMenu';

/** Opens the start page the person chose, on any screen; Wealth by default. */
export function StartPageRedirect() {
  const { startPath } = useSidebarMenu();

  return <Navigate to={startPath} replace />;
}
