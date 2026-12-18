import type { LinkTokenGetSessionsResponse } from 'plaid/legacy';
import { describe, expect, it } from 'vitest';

import { linkProgress } from './link-progress';

function event(
  event_name: string,
  timestamp: string,
  metadata: Record<string, string> = {},
) {
  return {
    event_name,
    timestamp,
    event_id: `${event_name}-${timestamp}`,
    event_metadata: { institution_name: 'Fixture Bank', ...metadata },
  };
}

describe("a sign-in's progress", () => {
  it('reports the latest step across sessions, not the first or a name', () => {
    const sessions = [
      {
        link_session_id: 'a',
        events: [
          event('OPEN', '2026-12-18T05:56:40Z'),
          event('ERROR', '2026-12-18T05:57:10Z', {
            view_name: 'ERROR',
            error_type: 'INSTITUTION_ERROR',
            error_code: 'INSTITUTION_NOT_RESPONDING',
          }),
        ],
      },
      {
        link_session_id: 'b',
        events: [
          event('OPEN_OAUTH', '2026-12-18T05:56:50Z', { view_name: 'OAUTH' }),
        ],
      },
    ] as unknown as LinkTokenGetSessionsResponse[];
    expect(linkProgress(sessions)).toEqual({
      sessions: 2,
      finished: 0,
      step: 'ERROR',
      view: 'ERROR',
      error_type: 'INSTITUTION_ERROR',
      error_code: 'INSTITUTION_NOT_RESPONDING',
      exit: undefined,
    });
  });

  it('reports how the person left, from the exit record', () => {
    const sessions = [
      {
        link_session_id: 'a',
        finished_at: '2026-12-18T05:58:00Z',
        exit: {
          error: null,
          metadata: { status: 'requires_oauth' },
        },
      },
    ] as unknown as LinkTokenGetSessionsResponse[];
    expect(linkProgress(sessions)).toMatchObject({
      sessions: 1,
      finished: 1,
      step: undefined,
      exit: 'REQUIRES_OAUTH',
    });
  });

  it('says nothing when no one has opened the sign-in yet', () => {
    expect(linkProgress([])).toEqual({
      sessions: 0,
      finished: 0,
      step: undefined,
      view: undefined,
      error_type: undefined,
      error_code: undefined,
      exit: undefined,
    });
  });
});
