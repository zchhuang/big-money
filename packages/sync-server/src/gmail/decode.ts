import { formatSender, parseMailbox } from './address';
import { isAuthenticated } from './authentication';
import { messageText } from './body';
import {
  decodeEncodedWords,
  headerValue,
  headerValues,
  parseMailDate,
} from './headers';
import type { DecodeRejection, DecodeResult, GmailMessage } from './models';

// DKIM covers one copy of each signed header (the lowest), so a message
// carrying two of a header a source reads cannot be trusted either way.
const SINGLE = ['From', 'To', 'Date', 'Subject'];

/**
 * One Gmail API message (users.messages.get, format=full) as a decoded
 * email, or why it cannot be read. Pure: no mailbox access, no knowledge of
 * any sender (docs/big-money/GMAIL.md).
 */
export function decodeGmailMessage(message: GmailMessage): DecodeResult {
  const reject = (reason: DecodeRejection): DecodeResult => ({
    status: 'rejected',
    messageId: message.id,
    reason,
  });
  const { payload } = message;
  if (!payload) return reject('missing-payload');
  const headers = payload.headers ?? [];
  if (SINGLE.some(name => headerValues(headers, name).length > 1)) {
    return reject('duplicate-header');
  }
  const sender = parseMailbox(headerValue(headers, 'From') ?? '');
  if (sender === null) return reject('bad-from');
  const dateHeader = headerValue(headers, 'Date');
  const receivedAt = dateHeader === null ? null : parseMailDate(dateHeader);
  if (receivedAt === null) return reject('bad-date');
  const body = messageText(payload);
  if ('error' in body) return reject(body.error);
  return {
    status: 'decoded',
    email: {
      messageId: message.id,
      receivedAt,
      from: formatSender(sender),
      subject: decodeEncodedWords(headerValue(headers, 'Subject') ?? '').trim(),
      text: body.text,
      recipient:
        parseMailbox(headerValue(headers, 'To') ?? '')?.address ?? null,
      authenticated: isAuthenticated(headers, sender.address),
    },
  };
}
