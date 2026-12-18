import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

vi.mock(
  '@actual-app/core/platform/client/connection',
  () => import('#mocks/connection'),
);

// A phone: where PrivacyFilter used to stay off.
vi.mock('@actual-app/components/hooks/useResponsive', () => ({
  useResponsive: () => ({ isNarrowWidth: true, isWideWidth: false }),
}));

// The test setup loads the store, and with it the real connection, before
// this file's mock applies; start from fresh modules so saves reach it.
async function load() {
  vi.resetModules();
  const { initServer } =
    await import('@actual-app/core/platform/client/connection');
  const { createTestAppStore, TestProviders } = await import('#mocks');
  const { MobilePageHeader } = await import('#components/Page');
  const { PrivacyFilter } = await import('#components/PrivacyFilter');
  return {
    initServer,
    createTestAppStore,
    TestProviders,
    MobilePageHeader,
    PrivacyFilter,
  };
}

/** The squiggle copy PrivacyFilter lays over a hidden figure. */
function redactedCopy() {
  return document.querySelector('[aria-hidden="true"]');
}

describe('MobilePageHeader privacy switch', () => {
  it('hides amounts on a phone, and shows them again', async () => {
    const {
      initServer,
      createTestAppStore,
      TestProviders,
      MobilePageHeader,
      PrivacyFilter,
    } = await load();
    const saved: Array<{ id: string; value: unknown }> = [];
    initServer({
      'preferences/save': async ({ id, value }) => {
        saved.push({ id, value });
      },
    });
    const store = createTestAppStore();
    render(
      <TestProviders store={store}>
        <MobilePageHeader title="Wealth" privacyToggle />
        <PrivacyFilter>
          <span data-testid="figure">1,234.56</span>
        </PrivacyFilter>
      </TestProviders>,
    );
    const user = userEvent.setup();
    expect(redactedCopy()).toBeNull();

    await user.click(
      screen.getByRole('button', { name: 'Enable privacy mode' }),
    );

    expect(
      await screen.findByRole('button', { name: 'Disable privacy mode' }),
    ).toBeInTheDocument();
    expect(saved).toEqual([{ id: 'isPrivacyEnabled', value: 'true' }]);
    expect(store.getState().prefs.synced.isPrivacyEnabled).toBe('true');
    expect(redactedCopy()).toHaveTextContent('1*234*56');

    await user.click(
      screen.getByRole('button', { name: 'Disable privacy mode' }),
    );

    expect(
      await screen.findByRole('button', { name: 'Enable privacy mode' }),
    ).toBeInTheDocument();
    expect(saved.at(-1)).toEqual({ id: 'isPrivacyEnabled', value: 'false' });
    expect(redactedCopy()).toBeNull();
    expect(screen.getByTestId('figure')).toHaveTextContent('1,234.56');
  });

  it('is left out unless the page asks for it', async () => {
    const { createTestAppStore, TestProviders, MobilePageHeader } =
      await load();
    render(
      <TestProviders store={createTestAppStore()}>
        <MobilePageHeader title="Edit" />
      </TestProviders>,
    );
    expect(screen.getByRole('heading', { name: 'Edit' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /privacy mode/ }),
    ).not.toBeInTheDocument();
  });
});
