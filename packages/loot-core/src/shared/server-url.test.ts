import { desktopServerURL, normalizeServerURL } from './server-url';

describe('normalizeServerURL', () => {
  it.each([
    'https://money.example',
    'https://money.example/',
    'https://money.example:443',
    'HTTPS://Money.Example:443//',
  ])('spells %s as the same server', url => {
    expect(normalizeServerURL(url)).toBe('https://money.example');
  });

  it.each([
    ['http://money.example', 'http://money.example:80/'],
    ['http://localhost:5006', 'http://localhost:5006/'],
    ['https://money.example/budget', 'https://money.example/budget/'],
  ])('keeps the parts that name the server: %s', (expected, url) => {
    expect(normalizeServerURL(url)).toBe(expected);
  });

  it('tells apart servers on other ports, schemes or hosts', () => {
    const spellings = [
      'https://money.example',
      'https://money.example:8443',
      'http://money.example',
      'https://other.example',
    ].map(normalizeServerURL);
    expect(new Set(spellings).size).toBe(4);
  });
});

describe('desktopServerURL', () => {
  it('is the configured server, or the local default', () => {
    expect(desktopServerURL('https://Money.Example/')).toBe(
      'https://money.example',
    );
    expect(desktopServerURL(undefined)).toBe('http://localhost:5006');
    expect(desktopServerURL('')).toBe('http://localhost:5006');
  });
});
