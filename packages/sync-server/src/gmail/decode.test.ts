import { describe, expect, it } from 'vitest';

import { decodeGmailMessage } from './decode';
import type { DecodeRejection, GmailMessage, GmailMessagePart } from './models';

// Invented Gmail API message resources (users.messages.get, format=full):
// Gmail returns each part's bytes, transfer encoding removed, as base64url.
function data(content: string | Buffer) {
  return Buffer.from(content).toString('base64url');
}
function part(
  mimeType: string,
  content: string | Buffer | null,
  headers: Record<string, string> = {},
  extra: Partial<GmailMessagePart> = {},
): GmailMessagePart {
  return {
    mimeType,
    filename: '',
    headers: Object.entries(headers).map(([name, value]) => ({ name, value })),
    body:
      content === null
        ? { size: 0 }
        : { size: Buffer.from(content).length, data: data(content) },
    ...extra,
  };
}
function html(content: string) {
  return part('text/html', content, {
    'Content-Type': 'text/html; charset=utf-8',
  });
}
const SIGNED =
  'mx.google.com; dkim=pass header.i=@example.com header.s=s1 header.b=AbCd; spf=pass (google.com: domain of bounce@example.com designates 192.0.2.1 as permitted sender) smtp.mailfrom=bounce@example.com; dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=example.com';
function message(
  patch: {
    headers?: [string, string][];
    body?: GmailMessagePart;
    omit?: string[];
  } = {},
): GmailMessage {
  const defaults: [string, string][] = [
    ['Delivered-To', 'reader@example.org'],
    ['Authentication-Results', SIGNED],
    ['Date', 'Fri, 11 Dec 2026 14:03:22 -0800 (PST)'],
    ['From', 'Fixture Sender <receipts@example.com>'],
    ['To', 'Reader <reader@example.org>'],
    ['Subject', 'Test Person paid you $12.50'],
  ];
  // `omit` drops defaults only, so a test can replace one.
  const headers = [
    ...defaults.filter(([name]) => !patch.omit?.includes(name)),
    ...(patch.headers ?? []),
  ];
  const body =
    patch.body ??
    part('text/plain', 'Line one\nNote: fixture', {
      'Content-Type': 'text/plain; charset="UTF-8"',
    });
  return {
    id: 'msg-fixture-1',
    payload: {
      ...body,
      headers: [
        ...headers.map(([name, value]) => ({ name, value })),
        ...(body.headers ?? []),
      ],
    },
  };
}
function decoded(input: GmailMessage) {
  const result = decodeGmailMessage(input);
  if (result.status !== 'decoded') {
    throw new Error(`rejected: ${result.reason}`);
  }
  return result.email;
}
function reason(input: GmailMessage) {
  const result = decodeGmailMessage(input);
  return result.status === 'rejected' ? result.reason : null;
}
function textOf(content: string) {
  return decoded(message({ body: html(content) })).text;
}

describe('decoding a Gmail message', () => {
  it('reads a signed plain-text message into an email', () => {
    expect(decoded(message())).toEqual({
      messageId: 'msg-fixture-1',
      receivedAt: '2026-12-11T14:03:22-08:00',
      from: 'Fixture Sender <receipts@example.com>',
      subject: 'Test Person paid you $12.50',
      text: 'Line one\nNote: fixture',
      recipient: 'reader@example.org',
      authenticated: true,
    });
  });

  it.each([
    ['a bare address', 'reader@example.org', 'reader@example.org'],
    [
      'a name in quotes',
      '"Reader, A." <reader@example.org>',
      'reader@example.org',
    ],
    ['two recipients', 'a@example.org, b@example.org', null],
    ['a group', 'Undisclosed recipients:;', null],
    ['no To header', null, null],
  ])('reads the one recipient from %s', (_case, to, recipient) => {
    expect(
      decoded(
        message({ omit: ['To'], headers: to === null ? [] : [['To', to]] }),
      ).recipient,
    ).toBe(recipient);
  });

  it('rejects MIME nested deeper than any real message, without overflowing the stack', () => {
    function nested(depth: number) {
      let inner = part('text/plain', 'deep');
      for (let i = 0; i < depth; i++) {
        inner = part('multipart/mixed', null, {}, { parts: [inner] });
      }
      return inner;
    }
    expect(decoded(message({ body: nested(31) })).text).toBe('deep');
    expect(reason(message({ body: nested(33) }))).toBe('nested-too-deep');
    expect(reason(message({ body: nested(200_000) }))).toBe('nested-too-deep');
  });

  it('prefers the plain-text alternative and skips attachments and attached messages, however deeply nested', () => {
    const body = part(
      'multipart/mixed',
      null,
      {},
      {
        parts: [
          part('text/plain', 'An attached file', {}, { filename: 'notes.txt' }),
          part('text/plain', 'Attached too', {
            'Content-Disposition': 'attachment',
          }),
          part(
            'message/rfc822',
            null,
            {},
            {
              parts: [part('text/plain', 'A forwarded message')],
            },
          ),
          part(
            'multipart/alternative',
            null,
            {},
            {
              parts: [
                part('text/html', '<p>From HTML</p>'),
                part('text/plain', 'From plain text'),
              ],
            },
          ),
        ],
      },
    );
    expect(decoded(message({ body })).text).toBe('From plain text');
  });

  it('turns an HTML-only message into the lines a reader sees', () => {
    expect(
      textOf(
        [
          '<html><head><style>p { color: red; }</style><title>Receipt</title></head>',
          '<body><!-- a comment --><script>var x = "<p>hidden</p>";</script>',
          '<div>Test Person paid you</div><p>Amount: <b>$12.50</b></p>',
          '<table><tr><td>Note:</td><td>pizza &amp; drinks &#8212; &#x1F355; &rsquo;</td></tr></table>',
          'Line<br>break&nbsp;here<br/>',
          '</body></html>',
        ].join('\n'),
      ),
    ).toBe(
      [
        'Test Person paid you',
        'Amount: $12.50',
        "Note: pizza & drinks — 🍕 '",
        'Line',
        'break here',
      ].join('\n'),
    );
  });

  it('collapses whitespace in HTML as a browser does, so a newline in the source makes no line', () => {
    expect(textOf('<p>Amount:\n  $12.50</p><p>Note: two\nwords</p>')).toBe(
      'Amount: $12.50\nNote: two words',
    );
  });

  it('keeps a > inside a quoted attribute in its tag', () => {
    expect(
      textOf(
        `<p>Before<img alt="Test>Transaction ID: 999" title='x>y'></p><p>After</p>`,
      ),
    ).toBe('Before\nAfter');
  });

  it('drops hidden elements', () => {
    expect(
      textOf(
        [
          '<div style="display:none;max-height:0">Note: hidden preheader</div>',
          '<div style="color: red; DISPLAY : NONE">Amount: $1.00</div>',
          '<p hidden>Hidden too<span>and its child</span></p>',
          '<p>Shown</p>',
        ].join(''),
      ),
    ).toBe('Shown');
  });

  it('turns HTML that never closes its tags into text without hanging', () => {
    for (const hostile of [
      '<script'.repeat(70_000),
      '<!--'.repeat(100_000),
      '<'.repeat(400_000),
      '<div hidden>'.repeat(40_000),
    ]) {
      const started = performance.now();
      decodeGmailMessage(message({ body: html(hostile) }));
      expect(performance.now() - started).toBeLessThan(2_000);
    }
  });

  it('rejects a body too large to read', () => {
    expect(reason(message({ body: html('a'.repeat(1_048_577)) }))).toBe(
      'oversized-body',
    );
  });

  it.each([
    ['ISO-8859-1', Buffer.from([0x43, 0x61, 0x66, 0xe9]), 'Café'],
    ['windows-1252', Buffer.from([0x80, 0x35]), '€5'],
    ['us-ascii', Buffer.from('plain'), 'plain'],
  ])('decodes a %s body', (charset, bytes, text) => {
    const body = part('text/plain', bytes, {
      'Content-Type': `text/plain; charset=${charset}`,
    });
    expect(decoded(message({ body })).text).toBe(text);
  });

  it('reads a body with no charset as UTF-8, and normalizes line endings', () => {
    const body = part('text/plain', 'Café\r\nnext\rlast');
    expect(decoded(message({ body })).text).toBe('Café\nnext\nlast');
  });

  it('decodes encoded words in the subject and the sender name', () => {
    const email = decoded(
      message({
        omit: ['Subject', 'From'],
        headers: [
          [
            'Subject',
            '=?UTF-8?B?VGVzdCBQZXJzb24=?= =?UTF-8?Q?_paid_you_=2412=2E50_=E2=9C=93?=',
          ],
          ['From', '=?ISO-8859-1?Q?Caf=E9_Fixture?= <receipts@example.com>'],
        ],
      }),
    );
    expect(email.subject).toBe('Test Person paid you $12.50 ✓');
    expect(email.from).toBe('Café Fixture <receipts@example.com>');
  });

  it('leaves an encoded word in an unknown charset as it was', () => {
    const subject = '=?x-unknown?Q?abc?= rest';
    expect(
      decoded(message({ omit: ['Subject'], headers: [['Subject', subject]] }))
        .subject,
    ).toBe(subject);
  });

  it.each([
    [
      'a display name that looks like an address',
      '"receipts@example.com" <other@example.net>',
      'receipts@example.com <other@example.net>',
      false,
    ],
    [
      'an encoded display name that hides an address',
      '=?UTF-8?Q?x_=3Creceipts@example.com=3E?= <other@example.net>',
      'x receipts@example.com <other@example.net>',
      false,
    ],
    [
      'an address in a comment',
      'Fixture (receipts@example.com) <other@example.net>',
      'Fixture <other@example.net>',
      false,
    ],
    [
      'a bare address with a comment',
      'receipts@example.com (Fixture)',
      'receipts@example.com',
      true,
    ],
  ])(
    'reads the sender from %s by its address alone',
    (_case, from, read, authenticated) => {
      const email = decoded(
        message({ omit: ['From'], headers: [['From', from]] }),
      );
      expect(email.from).toBe(read);
      expect(email.authenticated).toBe(authenticated);
    },
  );

  it.each([
    ['11 Dec 2026 14:03:22 -0800', '2026-12-11T14:03:22-08:00'],
    ['Fri, 1 Jan 2027 09:05 +0530', '2027-01-01T09:05:00+05:30'],
    ['Fri, 11 Dec 2026 22:03:22 GMT', '2026-12-11T22:03:22+00:00'],
    ['Fri, 11 Dec 2026 22:03:22 +0000 (UTC)', '2026-12-11T22:03:22+00:00'],
    ['Fri, 11 Dec 2026 22:03:22 -0000', '2026-12-11T22:03:22+00:00'],
    ['Fri, 11 Dec 2026 17:03:22 EST', '2026-12-11T17:03:22-05:00'],
    ['Fri,  11  Dec  2026  14:03:22  -0800', '2026-12-11T14:03:22-08:00'],
  ])('reads the Date header %s', (date, iso) => {
    expect(
      decoded(message({ omit: ['Date'], headers: [['Date', date]] }))
        .receivedAt,
    ).toBe(iso);
  });

  it.each([
    [
      'a date that is not a date',
      [['Date', 'yesterday']],
      ['Date'],
      'bad-date',
    ],
    [
      'a calendar date that does not exist',
      [['Date', '31 Feb 2026 10:00:00 +0000']],
      ['Date'],
      'bad-date',
    ],
    [
      'an offset no zone has',
      [['Date', '11 Dec 2026 14:03:22 +9959']],
      ['Date'],
      'bad-date',
    ],
    [
      'a two-digit-era year',
      [['Date', '11 Dec 0026 14:03:22 +0000']],
      ['Date'],
      'bad-date',
    ],
    ['no Date header', [], ['Date'], 'bad-date'],
    ['no From header', [], ['From'], 'bad-from'],
    [
      'two senders',
      [['From', 'A <a@example.com>, B <b@example.com>']],
      ['From'],
      'bad-from',
    ],
    [
      'a bare second sender after a named one',
      [['From', 'A <a@example.com>, b@example.com']],
      ['From'],
      'bad-from',
    ],
    [
      'a group of senders',
      [['From', 'Team: a@example.com, b@example.com;']],
      ['From'],
      'bad-from',
    ],
    [
      'a sender with no address',
      [['From', 'Just a name']],
      ['From'],
      'bad-from',
    ],
    [
      'two Subject headers',
      [['Subject', 'Test Person paid you $5,000.00']],
      [],
      'duplicate-header',
    ],
    [
      'two From headers',
      [['From', 'Other <other@example.net>']],
      [],
      'duplicate-header',
    ],
    [
      'two To headers',
      [['To', 'Other <other@example.org>']],
      [],
      'duplicate-header',
    ],
    [
      'two Date headers',
      [['Date', 'Sat, 12 Dec 2026 14:03:22 -0800']],
      [],
      'duplicate-header',
    ],
  ] satisfies [string, [string, string][], string[], DecodeRejection][])(
    'rejects a message with %s',
    (_case, headers, omit, why) => {
      expect(reason(message({ headers, omit }))).toBe(why);
    },
  );

  it.each([
    [
      'a body Gmail holds as an attachment',
      part(
        'text/plain',
        null,
        {},
        {
          body: { size: 90_000, attachmentId: 'att-1' },
        },
      ),
      'body-not-inline',
    ],
    ['no text part', part('image/png', Buffer.from([1, 2, 3])), 'no-text-part'],
    [
      'an unknown charset',
      part('text/plain', 'abc', {
        'Content-Type': 'text/plain; charset=x-made-up',
      }),
      'unsupported-charset',
    ],
    [
      'bytes that are not UTF-8',
      part('text/plain', Buffer.from([0x66, 0xff, 0xfe])),
      'undecodable-text',
    ],
  ] satisfies [string, GmailMessagePart, DecodeRejection][])(
    'rejects a message with %s',
    (_case, body, why) => {
      expect(reason(message({ body }))).toBe(why);
    },
  );

  it('rejects a message without a payload', () => {
    expect(reason({ id: 'msg-empty' })).toBe('missing-payload');
  });
});

describe('whether a Gmail message is authenticated', () => {
  function authenticated(results: string[], from?: string) {
    return decoded(
      message({
        omit: ['Authentication-Results', ...(from ? ['From'] : [])],
        headers: [
          ...results.map(
            value =>
              ['Authentication-Results', value] satisfies [string, string],
          ),
          ...(from ? [['From', from] satisfies [string, string]] : []),
        ],
      }),
    ).authenticated;
  }
  // Gmail's own DMARC verdict for the sender's domain, which a pass needs.
  const DMARC =
    'dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=example.com';

  it.each([
    ["a DKIM and DMARC pass by the sender's domain", [SIGNED], undefined, true],
    [
      'a pass named by header.d',
      [`mx.google.com; dkim=pass header.d=example.com; ${DMARC}`],
      undefined,
      true,
    ],
    [
      'upper-case results',
      [
        'MX.GOOGLE.COM; DKIM=Pass header.i=@Example.COM; DMARC=Pass header.from=Example.COM',
      ],
      undefined,
      true,
    ],
    [
      "a pass by the parent of the sender's domain",
      [
        'mx.google.com; dkim=pass header.i=@example.com; dmarc=pass header.from=mail.example.com',
      ],
      'Fixture <r@mail.example.com>',
      true,
    ],
    [
      'a pass among several signatures',
      [
        `mx.google.com; dkim=pass header.i=@other.example; dkim=pass header.i=@example.com; ${DMARC}`,
      ],
      undefined,
      true,
    ],
    [
      "Gmail's result with a version and a reason",
      [
        `mx.google.com 1; dkim=pass reason="signature ok" header.d=example.com header.s=s1; ${DMARC}`,
      ],
      undefined,
      true,
    ],
    [
      'a DKIM pass without DMARC',
      ['mx.google.com; dkim=pass header.d=example.com'],
      undefined,
      false,
    ],
    [
      'a DKIM pass with a DMARC fail',
      [
        'mx.google.com; dkim=pass header.d=example.com; dmarc=fail header.from=example.com',
      ],
      undefined,
      false,
    ],
    [
      'a DMARC pass for another domain',
      [
        'mx.google.com; dkim=pass header.d=example.com; dmarc=pass header.from=other.example',
      ],
      undefined,
      false,
    ],
    [
      'two DMARC results',
      [
        `mx.google.com; dkim=pass header.d=example.com; ${DMARC}; dmarc=fail header.from=example.com`,
      ],
      undefined,
      false,
    ],
    [
      'a DMARC pass without an aligned DKIM pass',
      [
        `mx.google.com; dkim=pass header.i=@other.example; spf=pass smtp.mailfrom=example.com; ${DMARC}`,
      ],
      undefined,
      false,
    ],
    [
      'a pass by another domain',
      [`mx.google.com; dkim=pass header.i=@other.example; ${DMARC}`],
      undefined,
      false,
    ],
    [
      "a domain that only ends like the sender's",
      [`mx.google.com; dkim=pass header.d=badexample.com; ${DMARC}`],
      undefined,
      false,
    ],
    [
      "a sender domain that only ends like the signer's",
      [
        'mx.google.com; dkim=pass header.d=example.com; dmarc=pass header.from=badexample.com',
      ],
      'Fixture <r@badexample.com>',
      false,
    ],
    [
      'a failed signature',
      [`mx.google.com; dkim=fail header.i=@example.com; ${DMARC}`],
      undefined,
      false,
    ],
    [
      'a pass inside a comment that holds a semicolon',
      [
        `mx.google.com; dkim=fail (reason; dkim=pass header.d=example.com ) header.d=example.com; ${DMARC}`,
      ],
      undefined,
      false,
    ],
    [
      'a pass inside a quoted sender address',
      [
        `mx.google.com; dkim=pass header.i=@other.example; spf=pass (google.com: domain of "x;dkim=pass header.d=example.com x"@other.example designates 192.0.2.1 as permitted sender) smtp.mailfrom="x;dkim=pass header.d=example.com x"@other.example; ${DMARC}`,
      ],
      undefined,
      false,
    ],
    [
      // A quoted local part in MAIL FROM, echoed into Gmail's comment, can
      // close that comment early and leave text that reads as results.
      'a pass that a quoted sender address breaks out of its comment to write',
      [
        'mx.google.com; dkim=pass header.i=@other.example; spf=pass (google.com: domain of "a)b; dkim=pass header.d=example.com; c(d"@other.example designates 192.0.2.1 as permitted sender) smtp.mailfrom="a)b; dkim=pass header.d=example.com; c(d"@other.example; dmarc=fail (p=REJECT) header.from=example.com',
      ],
      undefined,
      false,
    ],
    [
      'results that a sender address writes in valid form, with a DMARC pass of its own',
      [
        'mx.google.com; dkim=pass header.i=@other.example; spf=pass (google.com: domain of "a) smtp.x=y; dkim=pass header.d=example.com; dmarc=pass header.from=example.com; arc=none ("@other.example designates 192.0.2.1 as permitted sender) smtp.mailfrom="a) smtp.x=y; dkim=pass header.d=example.com; dmarc=pass header.from=example.com; arc=none ("@other.example; dmarc=fail (p=REJECT) header.from=example.com',
      ],
      undefined,
      false,
    ],
    [
      'a result with text left over',
      [`mx.google.com; dkim=pass header.d=example.com stray; ${DMARC}`],
      undefined,
      false,
    ],
    [
      'a pass inside a quoted pair in a comment',
      [
        `mx.google.com; dkim=fail (a \\) ; dkim=pass header.d=example.com) header.d=example.com; ${DMARC}`,
      ],
      undefined,
      false,
    ],
    [
      'a signer that is not a domain name',
      [`mx.google.com; dkim=pass header.d="example.com x"; ${DMARC}`],
      undefined,
      false,
    ],
    [
      'results from another server',
      [`relay.example.net; dkim=pass header.d=example.com; ${DMARC}`],
      undefined,
      false,
    ],
    [
      "a forged pass below Gmail's own fail",
      [
        'mx.google.com; dkim=fail header.d=example.com; dmarc=fail header.from=example.com',
        `mx.google.com; dkim=pass header.d=example.com; ${DMARC}`,
      ],
      undefined,
      false,
    ],
    ['no results at all', [], undefined, false],
  ] satisfies [string, string[], string | undefined, boolean][])(
    '%s gives %s',
    (_case, results, from, expected) => {
      expect(authenticated(results, from)).toBe(expected);
    },
  );
});
