import * as connection from '@actual-app/core/platform/client/connection';
import type { ServerEvents } from '@actual-app/core/types/server-events';
import type { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  overdueQueries,
  scheduleSuggestionQueries,
} from './components/schedules/queries';
import type { AppStore } from './redux/store';
import { dashboardQueries, reportQueries } from './reports';
import { listenForSyncEvent } from './sync-events';

const eventListeners = new Map<string, Array<(args: unknown) => void>>();

function mockListen(name: string, listener: (args: unknown) => void) {
  const listeners = eventListeners.get(name) ?? [];
  listeners.push(listener);
  eventListeners.set(name, listeners);

  return () => {
    eventListeners.set(
      name,
      (eventListeners.get(name) ?? []).filter(l => l !== listener),
    );
  };
}

function publishSyncEvent(event: ServerEvents['sync-event']) {
  (eventListeners.get('sync-event') ?? []).forEach(listener => listener(event));
}

function setup() {
  vi.spyOn(connection, 'listen').mockImplementation(
    // The real `listen` is overloaded per event name; the mock only needs
    // to record the handler
    mockListen as unknown as typeof connection.listen,
  );

  const invalidateQueries = vi.fn();
  const queryClient = { invalidateQueries } as unknown as QueryClient;

  // A budget must be loaded for the table -> invalidate mapping to run
  const store = {
    getState: () => ({
      prefs: { local: { id: 'budget-id' } },
      app: { loadingText: null },
    }),
    dispatch: vi.fn(),
  } as unknown as AppStore;

  listenForSyncEvent(store, queryClient);

  return { invalidateQueries, store };
}

function appliedEvent(tables: string[]): ServerEvents['sync-event'] {
  return { type: 'applied', tables } as ServerEvents['sync-event'];
}

describe('listenForSyncEvent', () => {
  beforeEach(() => {
    eventListeners.clear();
    vi.clearAllMocks();
  });

  it('invalidates the dashboard queries when widgets sync', () => {
    const { invalidateQueries } = setup();

    publishSyncEvent(appliedEvent(['dashboard']));

    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: dashboardQueries.lists(),
    });
  });

  it('invalidates the dashboard queries when dashboard pages sync', () => {
    const { invalidateQueries } = setup();

    publishSyncEvent(appliedEvent(['dashboard_pages']));

    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: dashboardQueries.lists(),
    });
  });

  it('invalidates the report queries when custom reports sync', () => {
    const { invalidateQueries } = setup();

    publishSyncEvent(appliedEvent(['custom_reports']));

    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: reportQueries.lists(),
    });
  });

  it.each(['accounts', 'payee_mapping', 'preferences', 'rules', 'schedules'])(
    'counts recurring suggestions again when %s sync',
    table => {
      const { invalidateQueries } = setup();

      publishSyncEvent(appliedEvent([table]));

      expect(invalidateQueries).toHaveBeenCalledWith(
        expect.objectContaining({
          queryKey: scheduleSuggestionQueries.pending().queryKey,
        }),
      );
    },
  );

  it.each([
    'transactions',
    'schedules',
    'schedules_next_date',
    'rules',
    'payee_mapping',
  ])('counts overdue payments again when %s sync', table => {
    const { invalidateQueries } = setup();

    publishSyncEvent(appliedEvent([table]));

    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: overdueQueries.all(),
    });
  });

  it('leaves the dashboard and report queries alone for unrelated tables', () => {
    const { invalidateQueries } = setup();

    publishSyncEvent(appliedEvent(['transactions']));

    expect(invalidateQueries).not.toHaveBeenCalledWith({
      queryKey: dashboardQueries.lists(),
    });
    expect(invalidateQueries).not.toHaveBeenCalledWith({
      queryKey: reportQueries.lists(),
    });
  });

  it('reads the synced prefs again when one was written elsewhere', () => {
    const { store } = setup();
    publishSyncEvent(appliedEvent(['transactions']));
    expect(store.dispatch).not.toHaveBeenCalled();

    publishSyncEvent(appliedEvent(['preferences']));
    expect(store.dispatch).toHaveBeenCalledOnce();
  });
});
