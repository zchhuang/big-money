import type { PortfolioMoney } from './portfolio';

// Equity in a private company, entered by hand (stock plans held at Carta).
// The owner enters each grant and an estimated price per share; the sync
// server works out what has vested and its value, and sends it to the
// Portfolio as an investment account of its own (FINANCIAL_DATA.md, Equity
// entered by hand).

/** Stock options (with a strike), RSUs, or shares already owned. */
export type EquityGrantKind = 'option' | 'rsu' | 'shares';

/**
 * Vests every `every` months from `start` for `months` months, nothing
 * before the cliff. Null: all of it is owned from the grant date.
 */
export type EquityVesting = {
  /** YYYY-MM-DD. */
  start: string;
  /** 1–240, a multiple of `every`. */
  months: number;
  /** 0 to `months`, a multiple of `every`. */
  cliffMonths: number;
  every: 1 | 3 | 6 | 12;
};

/** What the owner enters for a grant. Prices are decimal text, in dollars. */
export type EquityGrantInput = {
  kind: EquityGrantKind;
  /** The owner's name for it, such as "2024 refresh". */
  label: string;
  /** YYYY-MM-DD. */
  grantedOn: string;
  /** Whole shares. */
  shares: number;
  /** Per share; options only, null otherwise. */
  strike: string | null;
  vesting: EquityVesting | null;
};

/** What the owner enters for a company: its name and their estimate. */
export type EquityCompanyInput = {
  name: string;
  /** Per share, decimal text in dollars; null before one is entered. */
  price: string | null;
  /** YYYY-MM-DD: the day the estimate is for. */
  priceAsOf: string | null;
  /** Where it comes from: a 409A valuation, the owner's guess, and so on. */
  priceBasis: 'fmv-409a' | 'preferred' | 'estimate' | null;
};

/** A day shares vest, and the total vested after it. */
export type EquityVestPoint = { date: string; vested: number };

/** A document kept with a grant, without its contents. */
export type EquityDocumentInfo = {
  id: string;
  name: string;
  type: 'application/pdf' | 'image/png' | 'image/jpeg';
  /** In bytes. */
  size: number;
  addedAt: string;
};

export type EquityGrant = EquityGrantInput & {
  id: string;
  /** As of today (UTC). */
  vested: number;
  unvested: number;
  /** When the last shares vest; null without a schedule. */
  fullyVestedOn: string | null;
  /** Every vest day, in order; empty without a schedule. */
  schedule: EquityVestPoint[];
  /**
   * Vested shares at the estimate, less the strike for options (never
   * below 0). Null while the company has no estimate.
   */
  vestedValue: PortfolioMoney | null;
  /** The same for the shares not vested yet; not part of net worth. */
  unvestedValue: PortfolioMoney | null;
  documents: EquityDocumentInfo[];
};

/** The vested value on one day, at today's estimate. */
export type EquityTimelinePoint = { date: string; value: PortfolioMoney };

export type EquityCompany = EquityCompanyInput & {
  id: string;
  /** The investment account it appears as, once the server made it. */
  accountId: string | null;
  grants: EquityGrant[];
  /** What counts toward net worth: every grant's vested value. */
  vestedValue: PortfolioMoney | null;
  unvestedValue: PortfolioMoney | null;
  /**
   * The vested value on each vest day of any grant, at today's estimate:
   * the past and what is still to vest. Empty without an estimate.
   */
  timeline: EquityTimelinePoint[];
};

/** Everything entered by hand, for the Equity page. */
export type EquityOverview = { companies: EquityCompany[] };
