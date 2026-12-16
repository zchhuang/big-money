import { MemoryRouter, Route, Routes, useLocation } from 'react-router';

import { render, screen } from '@testing-library/react';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';
import { mergeSyncedPrefs } from '#prefs/prefsSlice';

import { StartPageRedirect } from './StartPageRedirect';

function Landed() {
  return <p data-testid="landed">{useLocation().pathname}</p>;
}

function land(width: number, startPage?: string) {
  window.innerWidth = width;
  const store = createTestAppStore();
  if (startPage) {
    store.dispatch(mergeSyncedPrefs({ 'sidebar-start-page': startPage }));
  }
  render(
    <TestProviders store={store} queryClient={createTestQueryClient()}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<StartPageRedirect />} />
          <Route path="*" element={<Landed />} />
        </Routes>
      </MemoryRouter>
    </TestProviders>,
  );
  return screen.getByTestId('landed').textContent;
}

const initialWidth = window.innerWidth;
afterEach(() => {
  window.innerWidth = initialWidth;
});

describe('StartPageRedirect', () => {
  it.each([375, 1280])('opens the saved start page at %i wide', width => {
    expect(land(width, 'budget')).toBe('/budget');
  });

  it('opens Wealth while the saved start page, Reports, is hidden', () => {
    expect(land(1280, 'reports')).toBe('/wealth');
  });

  it.each([375, 1280])('opens Wealth at %i wide when none is saved', width => {
    expect(land(width)).toBe('/wealth');
  });
});
