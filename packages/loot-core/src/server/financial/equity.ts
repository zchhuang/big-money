import { post } from '#server/post';
import type {
  EquityCompanyInput,
  EquityDocumentInfo,
  EquityGrantInput,
  EquityOverview,
} from '#types/models';

import { session, settle } from './session';
import type { FinancialResult } from './session';

// Equity entered by hand (stock plans held at Carta): the sync server keeps
// the grants and documents sealed for the profile, works out vesting and
// values, and feeds the Portfolio; the app only asks.

async function request<T>(
  path: string,
  body: unknown = {},
): Promise<FinancialResult<T>> {
  const current = await session();
  if ('error' in current) return current;
  return settle<T>(() =>
    post(current.server.EQUITY_SERVER + path, body, current.headers),
  );
}

/** Every company, its grants, vesting and values, as of today. */
export async function getEquityOverview() {
  return request<EquityOverview>('/overview');
}

/** A new company (no `id`) or a change to one. */
export async function saveEquityCompany({
  id,
  company,
}: {
  id?: string;
  company: EquityCompanyInput;
}) {
  return request<{ id: string }>('/companies/save', { id, company });
}

/** Removes a company, its grants and their documents. */
export async function removeEquityCompany({ id }: { id: string }) {
  return request<null>('/companies/remove', { id });
}

/** A new grant (no `id`) or a change to one. */
export async function saveEquityGrant({
  companyId,
  id,
  grant,
}: {
  companyId: string;
  id?: string;
  grant: EquityGrantInput;
}) {
  return request<{ id: string }>('/grants/save', { companyId, id, grant });
}

export async function removeEquityGrant({ id }: { id: string }) {
  return request<null>('/grants/remove', { id });
}

/** Keeps a document with a grant; `content` is base64. */
export async function addEquityDocument({
  grantId,
  document,
}: {
  grantId: string;
  document: { name: string; type: EquityDocumentInfo['type']; content: string };
}) {
  return request<EquityDocumentInfo>('/documents/add', { grantId, document });
}

/** A document with its contents, as base64. */
export async function getEquityDocument({ id }: { id: string }) {
  return request<EquityDocumentInfo & { content: string }>('/documents/get', {
    id,
  });
}

export async function removeEquityDocument({ id }: { id: string }) {
  return request<null>('/documents/remove', { id });
}
