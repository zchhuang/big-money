import type { ReactNode } from 'react';
import { Route } from 'react-router';

import { isNonProductionEnvironment } from '@actual-app/core/shared/environment';

/**
 * `/dev/demo`, in a dev or e2e build only: for a signed-in account, `DevDemo`
 * makes the demo budget, saves it on the server and opens it. Returns null in
 * a production build, so the route does not exist there.
 */
export function devDemoRoute(element: ReactNode) {
  if (!isNonProductionEnvironment()) {
    return null;
  }
  return <Route path="/dev/demo" element={element} />;
}
