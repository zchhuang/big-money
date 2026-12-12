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
  `{ messageId, receivedAt, from, subject, text, authenticated }`. That is
  the shape `VenmoEmail` expects, but nothing in the module knows about
  Venmo.
- `{ status: 'rejected', messageId, reason }`, with a fixed reason:
  `missing-payload`, `bad-from`, `bad-date`, `duplicate-header`,
  `no-text-part`, `body-not-inline`, `oversized-body`,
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

`authenticated` is true only when Gmail's own check passed a DKIM signature
by the sender's domain:

- Only the **topmost** `Authentication-Results` header is read, and only when
  its server is `mx.google.com`. Gmail adds its own above every header the
  sender wrote, so a sender-written `dkim=pass` lower down counts for
  nothing.
- The header is split into results by RFC 8601's rules. A sender writes
  some text inside it, such as the envelope address it echoes. So comments
  (nested, with quoted pairs) and quoted strings are skipped, and a `;` or
  `dkim=pass` inside them cannot start a result. A quote or comment that
  never closes fails the check.
- The signer must be a plain domain name.
- A `dkim=pass` result counts when its `header.d` (or the domain of its
  `header.i`) is the `From` address's domain, or a parent or child of it
  (relaxed alignment). Matching is on whole labels, so `badexample.com` is
  not `example.com`.
- SPF and DMARC results alone do not count.

The source decides which senders it trusts. The Venmo parser checks the
exact address against its own list, so both checks must pass.

Open risks, for the connector to close:

- **Replayed receipts.** DKIM proves the sender wrote a message, not that
  it was sent to this person. Someone can forward their own genuine receipt
  ("X paid you $N") unchanged, and it passes both checks. The connector
  should only accept messages whose `To` (which DKIM signs) is the
  account's own address, or have the user confirm unexpected senders.
- **Mail with no Gmail-added results.** Mail fetched from another account
  (POP), imported or migrated mail, and the user's own sent mail may carry
  no `Authentication-Results` written by Gmail. The topmost one is then
  whatever the original carried, including a forged one. The connector
  should read delivered mail only, for example the `INBOX` label, and skip
  `SENT`.

## To check against real mail

These are unverified until the user authorizes Gmail:

- That `format=full` bodies arrive with quoted-printable already removed. A
  body still showing `=3D` or `=20` would mean the module has to remove the
  transfer encoding itself.
- That Venmo's receipts carry a plain-text part. If they are HTML only, the
  HTML-to-text lines have to match the parser's labelled lines.
- The `Authentication-Results` server name Gmail uses for the user's
  account.
