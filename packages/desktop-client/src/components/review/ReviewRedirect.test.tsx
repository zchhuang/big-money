import { MemoryRouter, Route, Routes, useLocation } from 'react-router';

import { render, screen } from '@testing-library/react';
import { vi } from 'vitest';

import { ReviewRedirect } from './ReviewRedirect';

const responsive = vi.hoisted(() => ({ isNarrowWidth: false }));
vi.mock('@actual-app/components/hooks/useResponsive', () => ({
  useResponsive: () => responsive,
}));

function Where() {
  const location = useLocation();
  return (
    <output>
      {location.pathname} {JSON.stringify(location.state)}
    </output>
  );
}

function renderAt(state?: object) {
  render(
    <MemoryRouter initialEntries={[{ pathname: '/review', state }]}>
      <Routes>
        <Route path="/review" element={<ReviewRedirect />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
  return screen.getByRole('status').textContent;
}

describe('ReviewRedirect', () => {
  it('opens the lane beside Accounts, keeping what the link asked', () => {
    responsive.isNarrowWidth = false;
    expect(renderAt({ showAutomatic: true })).toBe(
      '/accounts {"showAutomatic":true,"openReview":true}',
    );
  });

  it('opens To review on a phone', () => {
    responsive.isNarrowWidth = true;
    expect(renderAt()).toBe('/accounts/to-review {"openReview":true}');
  });
});
