import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import { AcceptSuggestionContext, CategoryToCheck } from './CategoryToCheck';

describe('CategoryToCheck', () => {
  it('accepts the suggestion for its own transaction, and nothing else', async () => {
    const accept = vi.fn(() => Promise.resolve());
    const opened = vi.fn();
    render(
      // The cell around it opens its category menu on a press.
      <div onMouseDown={opened} onClick={opened}>
        <AcceptSuggestionContext value={accept}>
          <CategoryToCheck name="Food" transactionId="t-1" />
        </AcceptSuggestionContext>
      </div>,
    );

    expect(screen.getByText('? check')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Accept Food' }));
    expect(accept).toHaveBeenCalledWith('t-1');
    expect(opened).not.toHaveBeenCalled();
  });

  it('only says "? check" where nothing can accept it', () => {
    render(<CategoryToCheck name="Food" transactionId="t-1" />);
    expect(screen.getByText('? check')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
