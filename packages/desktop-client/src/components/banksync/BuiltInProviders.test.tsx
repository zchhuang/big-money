import { render, screen } from '@testing-library/react';
import { vi } from 'vitest';

import { TestProviders } from '#mocks';

import { BuiltInProviders } from './BuiltInProviders';
import type { BuiltInBankSyncProviderState } from './useBuiltInBankSyncProviders';

function provider(isConfigured: boolean): BuiltInBankSyncProviderState {
  return {
    id: 'simpleFin',
    displayName: 'SimpleFIN',
    description: 'Fixture provider',
    isConfigured,
    canConfigure: true,
    onConfigure: vi.fn(),
    onLink: vi.fn(),
    onReset: vi.fn(),
  };
}

// Credentials belong to the signed-in person, so nothing on the card calls
// them shared ("global") or tied to one budget (PROFILES.md).
it.each([true, false])(
  'says the credentials are your own, configured %s',
  isConfigured => {
    render(
      <TestProviders>
        <BuiltInProviders
          providers={[provider(isConfigured)]}
          syncServerStatus="online"
        />
      </TestProviders>,
    );

    expect(
      screen.getByText(/other people on this server set up their own/),
    ).toBeInTheDocument();
    expect(screen.queryByText('global')).toBeNull();
    expect(screen.queryByText('this budget only')).toBeNull();
    expect(
      screen.getByRole('button', {
        name: isConfigured ? 'Edit setup' : 'Set up',
      }),
    ).toBeEnabled();
  },
);
