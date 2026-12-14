import { Navigate, useLocation } from 'react-router';

type ConnectionsRedirectProps = {
  to: string;
};

/**
 * Sends an old Bank Sync address to Connections, keeping its query (an
 * alert names the connection to show).
 */
export function ConnectionsRedirect({ to }: ConnectionsRedirectProps) {
  const location = useLocation();
  return <Navigate to={{ pathname: to, search: location.search }} replace />;
}
