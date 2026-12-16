import { MemoryRouter } from 'react-router';

import { render, screen, waitFor } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { settingElementId, settingPath } from './settingsAnchors';
import type { SettingsAnchor } from './settingsAnchors';
import { useScrollToSetting } from './useScrollToSetting';

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

function Page({ anchors }: { anchors: SettingsAnchor[] }) {
  useScrollToSetting();
  return anchors.map(anchor => (
    <div
      key={anchor}
      id={settingElementId(anchor)}
      data-testid={anchor}
      tabIndex={-1}
    />
  ));
}

function open(anchor: SettingsAnchor, anchors: SettingsAnchor[]) {
  render(
    <MemoryRouter initialEntries={[settingPath(anchor)]}>
      <Page anchors={anchors} />
    </MemoryRouter>,
  );
}

describe('useScrollToSetting', () => {
  it('goes to the setting a link names', async () => {
    open('ai-all-names', ['themes', 'ai-suggestions', 'ai-all-names']);
    await waitFor(() =>
      expect(screen.getByTestId('ai-all-names')).toHaveFocus(),
    );
  });

  it.each(['ai-all-names', 'ai-automatic'] as const)(
    'goes to AI suggestions while %s is hidden',
    async anchor => {
      open(anchor, ['themes', 'ai-suggestions']);
      await waitFor(() =>
        expect(screen.getByTestId('ai-suggestions')).toHaveFocus(),
      );
    },
  );
});
