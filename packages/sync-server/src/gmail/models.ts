// The parts of a Gmail API message resource (users.messages.get with
// format=full) that decoding reads. Gmail removes each part's transfer
// encoding and returns its bytes as base64url in `body.data`; the charset is
// left as the sender wrote it.
export type GmailHeader = { name: string; value: string };

export type GmailMessagePart = {
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: { size?: number; data?: string; attachmentId?: string };
  parts?: GmailMessagePart[];
};

export type GmailMessage = {
  id: string;
  payload?: GmailMessagePart;
};

/**
 * One message, decoded: the shape mail sources such as the Venmo parser read.
 * Nothing here is specific to a sender.
 */
export type DecodedEmail = {
  /** Gmail's message ID. */
  messageId: string;
  /** The `Date` header as ISO 8601 with its own offset. */
  receivedAt: string;
  /**
   * The sender as `Name <address>`, or the bare address: the address as it
   * was parsed and checked, the display name decoded and stripped of `<`,
   * `>` and `"`, so the address in the last `<...>` is the real one.
   */
  from: string;
  subject: string;
  /** The plain-text body, or the HTML body turned into lines of text. */
  text: string;
  /**
   * The one address in `To`; null when there is none, several, or a group.
   * A source checks it against the account's own address, so a genuine
   * message forwarded unchanged by someone else is not read as one sent to
   * this person (GMAIL.md, Open risks).
   */
  recipient: string | null;
  /**
   * Gmail's own check found a passing DKIM signature by the `From` domain
   * (or a parent of it). The `From` header alone can be forged.
   */
  authenticated: boolean;
};

export type DecodeRejection =
  | 'missing-payload'
  /** No single sender address: missing, several, a group, or malformed. */
  | 'bad-from'
  | 'bad-date'
  /** More than one From, To, Date or Subject: DKIM checks only one. */
  | 'duplicate-header'
  /** MIME parts nested more than 32 deep. */
  | 'nested-too-deep'
  | 'no-text-part'
  | 'body-not-inline'
  /** A text part over 1 MiB, refused before it is read. */
  | 'oversized-body'
  | 'unsupported-charset'
  | 'undecodable-text';

export type DecodeResult =
  | { status: 'decoded'; email: DecodedEmail }
  | { status: 'rejected'; messageId: string; reason: DecodeRejection };
