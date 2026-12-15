// The address of a model server on the owner's machine or network. What the
// layer may send "local" it may not send anywhere else, so a public address is
// refused here when it is an IP, and when connecting when it is a name
// (createPrivateNetworkDispatcher).
import ipaddr from 'ipaddr.js';

import { isPrivateIp } from '#util/ssrf';

export function readLocalAddress(
  raw: unknown,
):
  | { origin: string }
  | { refused: 'invalid-local-address' | 'local-address-not-private' } {
  const invalid = { refused: 'invalid-local-address' } as const;
  if (typeof raw !== 'string' || raw.length > 300) return invalid;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return invalid;
  }
  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    // People copy the address with or without the API's own prefix.
    !/^\/(v1\/?)?$/.test(url.pathname)
  ) {
    return invalid;
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (ipaddr.isValid(host) && !isPrivateIp(host)) {
    return { refused: 'local-address-not-private' };
  }
  return { origin: url.origin };
}
