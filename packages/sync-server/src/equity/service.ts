import { randomUUID } from 'node:crypto';

import type {
  EquityCompany,
  EquityCompanyInput,
  EquityDocumentInfo,
  EquityGrant,
  EquityGrantInput,
  EquityOverview,
  EquityTimelinePoint,
  EquityVesting,
} from '@actual-app/core/types/models';

import type { FinancialAccount, SourceBatch } from '#financial/models';
import { isCalendarDate } from '#financial/validation';

import type { EquityRepository, StoredCompany } from './repository';
import {
  EQUITY_PROVIDER,
  equityBatch,
  equityVersion,
  grantSharePrice,
  valueOf,
} from './source';
import { vestedOn, vestingSchedule } from './vesting';

/** The largest document kept: 10 MB. */
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
/** Documents one grant may keep. */
export const MAX_DOCUMENTS_PER_GRANT = 10;
const MAX_SHARES = 1_000_000_000_000;
const PRICE = /^\d{1,9}(\.\d{1,6})?$/;
const BASES = ['fmv-409a', 'preferred', 'estimate'] as const;
const EVERY = [1, 3, 6, 12] as const;
const KINDS = ['option', 'rsu', 'shares'] as const;
// What each kind of document starts with; anything else is refused.
const SIGNATURES: Record<EquityDocumentInfo['type'], number[]> = {
  'application/pdf': [0x25, 0x50, 0x44, 0x46, 0x2d],
  'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  'image/jpeg': [0xff, 0xd8, 0xff],
};

/** The financial module's two calls this source needs. */
export type EquityFinancial = {
  ingestBatch(batch: SourceBatch): unknown;
  accounts(): FinancialAccount[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function text(value: unknown, max: number, error: string, required: boolean) {
  if (typeof value !== 'string') throw new Error(error);
  const trimmed = value.trim();
  if (trimmed.length > max || (required && !trimmed)) throw new Error(error);
  return trimmed;
}
function priceText(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== 'string' || !PRICE.test(value.trim())) {
    throw new Error('invalid-equity-price');
  }
  return value.trim();
}
function isMultiple(value: unknown, of: number, min: number, max: number) {
  return (
    Number.isSafeInteger(value) &&
    (value as number) >= min &&
    (value as number) <= max &&
    (value as number) % of === 0
  );
}

/** A company as the owner may enter it; throws `invalid-equity-…`. */
export function parseCompany(body: unknown): EquityCompanyInput {
  if (!isRecord(body)) throw new Error('invalid-equity-company');
  const name = text(body.name, 100, 'invalid-equity-name', true);
  const price = priceText(body.price ?? null);
  const priceAsOf = body.priceAsOf ?? null;
  const priceBasis = body.priceBasis ?? null;
  if (price === null) {
    if (priceAsOf !== null || priceBasis !== null) {
      throw new Error('invalid-equity-price');
    }
    return { name, price, priceAsOf: null, priceBasis: null };
  }
  if (!isCalendarDate(priceAsOf)) throw new Error('invalid-equity-date');
  if (!BASES.includes(priceBasis as (typeof BASES)[number])) {
    throw new Error('invalid-equity-price-basis');
  }
  return {
    name,
    price,
    priceAsOf,
    priceBasis: priceBasis as (typeof BASES)[number],
  };
}

function parseVesting(value: unknown): EquityVesting | null {
  if (value === null) return null;
  if (!isRecord(value)) throw new Error('invalid-equity-vesting');
  const { start, months, cliffMonths, every } = value;
  if (
    !isCalendarDate(start) ||
    !EVERY.includes(every as (typeof EVERY)[number]) ||
    !isMultiple(months, every as number, 1, 240) ||
    !isMultiple(cliffMonths, every as number, 0, months as number)
  ) {
    throw new Error('invalid-equity-vesting');
  }
  return {
    start,
    months: months as number,
    cliffMonths: cliffMonths as number,
    every: every as EquityVesting['every'],
  };
}

/** A grant as the owner may enter it; throws `invalid-equity-…`. */
export function parseGrant(body: unknown): EquityGrantInput {
  if (!isRecord(body)) throw new Error('invalid-equity-grant');
  const kind = body.kind;
  if (!KINDS.includes(kind as (typeof KINDS)[number])) {
    throw new Error('invalid-equity-kind');
  }
  const label = text(body.label ?? '', 100, 'invalid-equity-label', false);
  if (!isCalendarDate(body.grantedOn)) throw new Error('invalid-equity-date');
  const shares = body.shares;
  if (
    !Number.isSafeInteger(shares) ||
    (shares as number) < 1 ||
    (shares as number) > MAX_SHARES
  ) {
    throw new Error('invalid-equity-shares');
  }
  const strike = priceText(body.strike ?? null);
  // Only an option has a strike, and an option always does.
  if ((kind === 'option') !== (strike !== null)) {
    throw new Error('invalid-equity-strike');
  }
  return {
    kind: kind as EquityGrantInput['kind'],
    label,
    grantedOn: body.grantedOn,
    shares: shares as number,
    strike,
    vesting: parseVesting(body.vesting ?? null),
  };
}

/**
 * A document the owner uploads: its name, its type and its contents as
 * base64. The contents must start the way that type does, and fit the limit.
 */
export function parseDocument(body: unknown): {
  name: string;
  type: EquityDocumentInfo['type'];
  content: Buffer;
} {
  if (!isRecord(body)) throw new Error('invalid-equity-document');
  const name = text(body.name, 200, 'invalid-equity-document-name', true);
  const type = body.type;
  if (typeof type !== 'string' || !(type in SIGNATURES)) {
    throw new Error('invalid-equity-document-type');
  }
  const encoded = body.content;
  if (
    typeof encoded !== 'string' ||
    encoded.length > Math.ceil(MAX_DOCUMENT_BYTES / 3) * 4 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded) ||
    encoded.length % 4 !== 0
  ) {
    throw new Error('invalid-equity-document');
  }
  const content = Buffer.from(encoded, 'base64');
  if (content.length === 0) throw new Error('invalid-equity-document');
  if (content.length > MAX_DOCUMENT_BYTES) {
    throw new Error('equity-document-too-large');
  }
  const signature = SIGNATURES[type as EquityDocumentInfo['type']];
  if (!signature.every((byte, index) => content[index] === byte)) {
    throw new Error('invalid-equity-document-type');
  }
  return { name, type: type as EquityDocumentInfo['type'], content };
}

function sum(values: Array<{ minor: string } | null>) {
  let total = 0n;
  for (const value of values) {
    if (value === null) return null;
    total += BigInt(value.minor);
  }
  return { code: 'USD', scale: 2, minor: total.toString() };
}

export function createEquityService(
  repository: EquityRepository,
  financial: EquityFinancial,
  {
    now = () => new Date(),
    newId = () => randomUUID(),
  }: { now?: () => Date; newId?: () => string } = {},
) {
  const today = () => now().toISOString().slice(0, 10);

  function openCompany(id: string): StoredCompany {
    const company = repository.company(id);
    if (!company || company.isClosed) {
      throw new Error('equity-company-not-found');
    }
    return company;
  }
  function grantOf(id: string) {
    const companyId = repository.grantCompany(id);
    if (companyId === null) throw new Error('equity-grant-not-found');
    return companyId;
  }

  /**
   * Sends every company whose batch is not the one last sent: after an
   * edit, and once a day for what vested. A company that fails is left for
   * the next read; the rest still go.
   */
  function refresh(): { failed: number } {
    const day = today();
    const observedAt = now().toISOString();
    let failed = 0;
    for (const company of repository.companies()) {
      const version = equityVersion(company.revision, day, company.isClosed);
      if (version === company.ingestedVersion) continue;
      try {
        repository.atomic(() => {
          financial.ingestBatch(
            equityBatch(
              {
                companyId: company.id,
                revision: company.revision,
                isClosed: company.isClosed,
                company: company.input,
                grants: repository.grants(company.id),
              },
              day,
              observedAt,
            ),
          );
          repository.markIngested(company.id, version);
        });
      } catch {
        failed++;
      }
    }
    return { failed };
  }

  function grantView(
    company: EquityCompanyInput,
    id: string,
    input: EquityGrantInput,
    documents: EquityDocumentInfo[],
    day: string,
  ): EquityGrant {
    const schedule = vestingSchedule(input.shares, input.vesting);
    const vested = vestedOn(input, day);
    const unvested = input.shares - vested;
    const price = grantSharePrice(company, input);
    return {
      ...input,
      id,
      vested,
      unvested,
      fullyVestedOn: schedule.at(-1)?.date ?? null,
      schedule,
      vestedValue: price === null ? null : valueOf(vested, price),
      unvestedValue: price === null ? null : valueOf(unvested, price),
      documents,
    };
  }

  /**
   * The vested value on each day a grant vests (and the earliest grant
   * date), at today's estimate, so the chart shows past and future vesting.
   */
  function timeline(
    company: EquityCompanyInput,
    grants: EquityGrant[],
  ): EquityTimelinePoint[] {
    if (company.price === null || grants.length === 0) return [];
    const days = new Set<string>();
    for (const grant of grants) {
      days.add(grant.vesting === null ? grant.grantedOn : grant.vesting.start);
      for (const point of grant.schedule) days.add(point.date);
    }
    return [...days].sort().map(date => {
      let total = 0n;
      for (const grant of grants) {
        const price = grantSharePrice(company, grant);
        if (price === null) continue;
        total += BigInt(valueOf(vestedOn(grant, date), price).minor);
      }
      return {
        date,
        value: { code: 'USD', scale: 2, minor: total.toString() },
      };
    });
  }

  return {
    refresh,
    /** Every open company, its grants and their documents, as of today. */
    overview(): EquityOverview {
      refresh();
      const day = today();
      const documents = repository.documents();
      const accounts = financial
        .accounts()
        .filter(account =>
          account.connections.some(c => c.provider === EQUITY_PROVIDER),
        );
      const companies = repository
        .companies()
        .filter(company => !company.isClosed)
        .map((company): EquityCompany => {
          // Oldest grant first; grants of one day in the order entered.
          const grants = repository
            .grants(company.id)
            .sort((a, b) => a.input.grantedOn.localeCompare(b.input.grantedOn))
            .map(grant =>
              grantView(
                company.input,
                grant.id,
                grant.input,
                documents
                  .filter(document => document.grantId === grant.id)
                  .map(({ grantId: _grantId, ...info }) => info),
                day,
              ),
            );
          const account = accounts.find(a =>
            a.connections.some(c => c.connectionId === company.id),
          );
          return {
            ...company.input,
            id: company.id,
            accountId: account?.id ?? null,
            grants,
            vestedValue:
              company.input.price === null
                ? null
                : sum(grants.map(grant => grant.vestedValue)),
            unvestedValue:
              company.input.price === null
                ? null
                : sum(grants.map(grant => grant.unvestedValue)),
            timeline: timeline(company.input, grants),
          };
        });
      return { companies };
    },
    /** A new company, or a change to one; its ID. */
    saveCompany(id: string | null, input: EquityCompanyInput): string {
      const saved = repository.atomic(() => {
        if (id === null) {
          const created = newId();
          repository.insertCompany(created, input, now().toISOString());
          return created;
        }
        openCompany(id);
        repository.updateCompany(id, input);
        return id;
      });
      refresh();
      return saved;
    },
    /**
     * Removes a company with its grants and documents. Its account stays,
     * holding nothing, as a removed bank account's does.
     */
    removeCompany(id: string) {
      repository.atomic(() => {
        openCompany(id);
        repository.closeCompany(id);
      });
      refresh();
    },
    /** A new grant, or a change to one; its ID. */
    saveGrant(
      companyId: string,
      id: string | null,
      input: EquityGrantInput,
    ): string {
      const saved = repository.atomic(() => {
        openCompany(companyId);
        if (id !== null && grantOf(id) !== companyId) {
          throw new Error('equity-grant-not-found');
        }
        const grantId = id ?? newId();
        repository.saveGrant(grantId, companyId, input, now().toISOString());
        repository.touchCompany(companyId);
        return grantId;
      });
      refresh();
      return saved;
    },
    removeGrant(id: string) {
      repository.atomic(() => {
        const companyId = grantOf(id);
        repository.deleteGrant(id);
        repository.touchCompany(companyId);
      });
      refresh();
    },
    addDocument(
      grantId: string,
      { name, type, content }: ReturnType<typeof parseDocument>,
    ): EquityDocumentInfo {
      return repository.atomic(() => {
        grantOf(grantId);
        if (repository.documentCount(grantId) >= MAX_DOCUMENTS_PER_GRANT) {
          throw new Error('equity-document-limit');
        }
        const info: EquityDocumentInfo = {
          id: newId(),
          name,
          type,
          size: content.length,
          addedAt: now().toISOString(),
        };
        repository.insertDocument(grantId, info, content);
        return info;
      });
    },
    /** A document's description and its contents as base64. */
    document(id: string): EquityDocumentInfo & { content: string } {
      const found = repository.document(id);
      if (!found) throw new Error('equity-document-not-found');
      const { grantId: _grantId, ...info } = found.info;
      return { ...info, content: found.content.toString('base64') };
    },
    removeDocument(id: string) {
      if (!repository.deleteDocument(id)) {
        throw new Error('equity-document-not-found');
      }
    },
  };
}
export type EquityService = ReturnType<typeof createEquityService>;
