# Gmail message decoding

`packages/sync-server/src/gmail/` turns one Gmail API message into a decoded
email that a mail source can read, such as the Venmo parser
([VENMO.md](VENMO.md)). It is pure. It never contacts Google, and it holds
no credentials or mailbox state.

**Status (2026-12-12):** decoding only, tested on invented message resources
(example.com senders). There is no Gmail authorization, Google Cloud project,
fetching, connector or refresh job yet. Those need the user's authorization.

## Contract

`decodeGmailMessage(message)` takes a `users.messages.get` resource fetched
with `format=full`. It returns one of:

- `{ status: 'decoded', email }`, where `email` is
  `{ messageId, receivedAt, from, subject, text, recipient, authenticated }`.
  That is the shape `VenmoEmail` expects, plus `recipient`, but nothing in
  the module knows about Venmo.
  - `recipient` is the one address in `To`. It is null when there is none,
    several, or a group.
- `{ status: 'rejected', messageId, reason }`, with a fixed reason:
  `missing-payload`, `bad-from`, `bad-date`, `duplicate-header`,
  `nested-too-deep`, `no-text-part`, `body-not-inline`, `oversized-body`,
  `unsupported-charset` or `undecodable-text`. The reason never includes
  message content.

## Decoding

- **Headers:**
  - Header names match case-insensitively, and folding is undone.
  - A message with more than one `From`, `Date` or `Subject` is rejected
    (`duplicate-header`). DKIM checks only one copy of each signed header,
    so an extra one written above a genuine message would be read unchecked.
  - `Subject` and the sender's display name have their RFC 2047 encoded
    words decoded (`B` and `Q`, any charset `TextDecoder` knows).
    Whitespace between two encoded words is dropped. A word in an unknown
    charset is left as written.
- **Sender:**
  - `From` is read in one pass that skips quoted strings and comments.
  - It must name exactly one mailbox with a plain address
    (`local@domain`), or it is rejected as `bad-from`. That covers several
    senders, a group, a quoted local part, an IP literal or no address.
  - Encoded words are decoded only in the display name. The checked
    address is never decoded.
  - `from` is returned as `Name <address>`, or the bare address. `<`, `>`
    and `"` are removed from the name, so the address in the last `<...>`
    is the one that was checked.
- **Date:** `receivedAt` is the `Date` header in ISO 8601 with its own
  offset, for example `2026-12-11T14:03:22-08:00`.
  - Accepted: an optional weekday, seconds or none, numeric zones up to
    14 hours from UTC, the RFC 5322 names `UT`, `GMT`, `EST` to `PDT`, and
    a trailing comment.
  - Rejected: a date that does not exist (such as 31 February), and a year
    before 1970.
- **Body:**
  - It reads the first inline `text/plain` part, depth first. Failing that,
    it reads the first inline `text/html` part, turned into lines of text.
    Parts with a filename or `Content-Disposition: attachment` are skipped.
  - Gmail returns each part with its transfer encoding (base64 or
    quoted-printable) already removed, as base64url in `body.data`. The
    module decodes the base64url, then the charset from `Content-Type`
    (UTF-8 when none is given), strictly. Bytes that are not valid in their
    charset are rejected rather than replaced. As the web standard does,
    `iso-8859-1` and `us-ascii` are read as windows-1252.
  - A text part over 1 MiB is refused before it is read
    (`oversized-body`).
  - Attached messages (`message/rfc822`, a forward) are never read as the
    message's text.
  - Line endings become `\n`.
  - A body Gmail holds as an attachment (`attachmentId`, no `data`) is
    rejected. Fetching it is the connector's job.
- **HTML as text:** read in one linear pass, so hostile HTML cannot stall
  a refresh.
  - Whitespace collapses as in a browser, so a newline in the source makes
    no line. Line breaks and block elements start new lines, and table
    cells are joined by a space.
  - The head, scripts, styles, titles, comments and hidden elements
    (`hidden`, `display:none`, `visibility:hidden`) are dropped. A `>`
    inside a quoted attribute stays in its tag.
  - Entities are decoded, zero-width characters removed and empty lines
    dropped.
  - A tag or comment that never closes ends the text there.
  - This is enough for a template parser that reads labelled lines. It is
    not a renderer: other ways to hide text, such as a zero font size or
    white on white, are kept.

## Authenticity

`authenticated` is true only when Gmail's own checks found that the
sender's domain signed the message: one DMARC pass for that domain, and a
DKIM pass by it.

- Only the **topmost** `Authentication-Results` header is read, and only when
  its server is `mx.google.com`, with an optional version. Gmail adds its
  own above every header the sender wrote, so a sender-written `dkim=pass`
  lower down counts for nothing.
- Some text inside Gmail's header is written by the sender. Gmail echoes
  the envelope address (MAIL FROM) twice: in a comment and in
  `smtp.mailfrom`. A quoted local part can hold `"`, `(`, `)` and `;`, so
  it can close Gmail's comment early and leave text that looks like
  results. Three rules contain this:
  - **Tokenizing:** the header is split into results by RFC 8601's rules.
    Comments (nested, with quoted pairs) and quoted strings are skipped. A
    quote or comment that never closes fails the check.
  - **Strict results:** each result must be exactly `method=result`, an
    optional `reason=`, then only `ptype.property=value` pairs (`smtp`,
    `header`, `body`, `policy`). Anything left over fails the whole header.
  - **One DMARC result:** there must be exactly one `dmarc` result. It must
    be `pass`, and its `header.from` must be the sender's domain. Gmail
    always writes its own DMARC result last, after the echoed address, so
    a DMARC pass written by the sender adds a second result and fails.
    Gmail's DMARC pass for a domain needs that domain's aligned DKIM or SPF,
    which a forger does not have.
- A `dkim=pass` must also be present, whose `header.d` (or the domain of its
  `header.i`) is a plain domain name: the sender's domain, or a parent or
  child of it (relaxed alignment). Matching is on whole labels, so
  `badexample.com` is not `example.com`.
- SPF alone does not count. A sender domain with no DMARC record gets no
  DMARC pass, so its mail is never `authenticated`.

The source decides which senders it trusts. The Venmo parser checks the
exact address against its own list, so both checks must pass.

Open risks, for the connector to close:

- **Replayed receipts.** DKIM proves the sender wrote a message, not that
  it was sent to this person. Someone can forward their own genuine receipt
  ("X paid you $N") unchanged, and it passes both checks.
  - The connector must accept a message only when `recipient` is the
    account's own address.
  - The decoder rejects a repeated `To`, so `recipient` is the one copy
    DKIM can cover.
- **Mail without a results header that Gmail wrote for it.** Gmail can
  carry mail into the mailbox in other ways: its POP fetcher ("Check mail
  from other accounts"), imports, and filters that file such mail in
  `INBOX`. So a label check proves nothing. For such mail, the topmost
  `Authentication-Results` is whatever the original carried, which may be
  forged.
  - The check to make: trust the results only when they sit in Gmail's own
    delivery block. Above them, Gmail's SMTP hop (`Received: from ... by
    mx.google.com with ESMTPS`) and `Received-SPF`. Above those, only
    Google's internal hops, and no `with POP3` or `with IMAP` hop.
  - That layout has to be confirmed on the user's real headers before it is
    enforced, so until then this risk is **accepted**, on the assumption
    that the mailbox fetches no other account by POP. Record the user's
    answer when Gmail is authorized.

## To check against real mail

These are unverified until the user authorizes Gmail:

- That `format=full` bodies arrive with quoted-printable already removed. A
  body still showing `=3D` or `=20` would mean the module has to remove the
  transfer encoding itself.
- That Venmo's receipts carry a plain-text part. If they are HTML only, the
  HTML-to-text lines have to match the parser's labelled lines.
- The `Authentication-Results` server name Gmail uses for the user's
  account, and the layout of Gmail's delivery block (Open risks).
- That Venmo's DKIM signature lists `To` in its `h=` tag. If it doesn't,
  `To` is not signed and `recipient` cannot stop a replay.
- That Venmo's DKIM signature has no `l=` (body length) tag. With one,
  content appended after the signed length still passes DKIM. A signature
  carrying `l=` should make `authenticated` false.
