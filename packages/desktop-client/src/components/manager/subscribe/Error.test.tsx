import React from 'react';
import { MemoryRouter } from 'react-router';

import { render, screen } from '@testing-library/react';

import { Error } from './Error';

function renderError(error: string) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: '/error', state: { error } }]}>
      <Error />
    </MemoryRouter>,
  );
}

describe('Server error screen', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('says a development copy is not the app in use, and where it is', () => {
    vi.stubEnv('DEV', true);
    const { container } = renderError('parse-failure');

    expect(container).toHaveTextContent(/development copy/);
    expect(container).toHaveTextContent(window.location.host);
  });

  it('says nothing about development in a released app', () => {
    vi.stubEnv('DEV', false);
    const { container } = renderError('parse-failure');

    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
    expect(container).not.toHaveTextContent(/development|yarn|localhost/i);
  });

  it('tells an answer from something else apart from a server failure', () => {
    const { container } = renderError('parse-failure');
    const { container: failed } = renderError('get-server-failure');

    expect(container).toHaveTextContent(/not a Big Money server/);
    expect(failed).not.toHaveTextContent(/not a Big Money server/);
  });
});
