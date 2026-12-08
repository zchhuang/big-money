// The sync server's one job system. Modules register their job types at
// import time; app.ts starts it after migrations and stops it on shutdown.
import type Database from 'better-sqlite3';

import type { JobDefinition, Jobs, JobsHealth, OwnerCheck } from './models';
import type { AnyJobDefinition } from './service';

import { createJobs } from './index';

const registered: AnyJobDefinition[] = [];
const ownerChecks: Partial<Record<'profile' | 'file' | 'user', OwnerCheck>> =
  {};
let instance: Jobs | null = null;

/** Adds a job type. Call before the server starts. */
export function registerJob<P>(definition: JobDefinition<P>) {
  if (instance) {
    throw new Error(`Register job ${definition.type} before the server starts`);
  }
  registered.push(definition);
}

/**
 * Keep the check fast and synchronous: it runs inside the scheduler's write
 * transaction, once per due schedule, and before every attempt.
 *
 * Sets the run-time check for one owner kind, for example W6's
 * `profiles.isActive` for `profile`. Call before the server starts.
 */
export function registerOwnerCheck(
  kind: 'profile' | 'file' | 'user',
  check: OwnerCheck,
) {
  if (instance) {
    throw new Error(
      `Register the ${kind} owner check before the server starts`,
    );
  }
  ownerChecks[kind] = check;
}

/**
 * Creates the server's job system and starts its worker when any job type is
 * registered. With none, no timer runs and the server behaves as stock Actual.
 */
export function startServerJobs(db: Database.Database): Jobs {
  instance ??= createJobs({ db, definitions: registered, ownerChecks });
  instance.start();
  return instance;
}

/** Whether any module registered a job type (no query). */
export function hasRegisteredJobs() {
  return registered.length > 0;
}

/** The running job system, for enqueueing from routes and webhooks. */
export function getServerJobs(): Jobs | null {
  return instance;
}

export async function stopServerJobs(graceMs: number) {
  await instance?.stop({ graceMs });
}

/**
 * The jobs summary for `/health`, or null when no job type is registered, so
 * the route stays exactly as in stock Actual and runs no query.
 */
export function serverJobsHealth(): JobsHealth | { error: string } | null {
  if (!instance || registered.length === 0) return null;
  try {
    return instance.health();
  } catch {
    return { error: 'unavailable' };
  }
}

/** For tests only: forget the instance and registrations. */
export function resetServerJobsForTests() {
  instance = null;
  registered.length = 0;
  for (const kind of ['profile', 'file', 'user'] as const) {
    delete ownerChecks[kind];
  }
}
