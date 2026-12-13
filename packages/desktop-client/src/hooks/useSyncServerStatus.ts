import { useServerURL } from '#components/ServerContext';
import { useSelector } from '#redux';

type SyncServerStatus = 'offline' | 'online';

/**
 * Whether the app can reach its server right now. There is no budgeting
 * without a server, so an app that does not know its server yet is offline
 * like any other that cannot reach it.
 */
export function useSyncServerStatus(): SyncServerStatus {
  const serverUrl = useServerURL();
  const userData = useSelector(state => state.user.data);

  return serverUrl && userData && !userData.offline ? 'online' : 'offline';
}
