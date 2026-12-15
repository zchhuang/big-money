import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { TestProviders } from '#mocks';

import { MonthStepper } from './MonthStepper';

it('goes back to the month of the day it was given, not a later one', async () => {
  const onSelect = vi.fn();
  // The test clock says January 1: these figures are from before midnight.
  render(
    <TestProviders>
      <MonthStepper
        month="2016-11"
        bounds={{ start: '2016-10', end: '2016-12' }}
        today="2016-12-31"
        onSelect={onSelect}
      />
    </TestProviders>,
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Back to this month' }),
  );
  expect(onSelect).toHaveBeenCalledWith('2016-12');
});
