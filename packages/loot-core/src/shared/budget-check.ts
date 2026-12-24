import type {
  GridCategory,
  GridFlag,
  YearGrid,
} from '#shared/budget-year-grid';

/** Over a usual month by this much: the room budget setup gives too (D3). */
const HEADROOM = 1.1;
/** Suggested budgets are rounded up to this many cents. */
const ROUND_TO = 1000;

/** The month a suggested budget is worked out from. */
export type SuggestionBasis = 'usual' | 'lastThree' | 'average';

export type CheckRow = GridCategory & {
  groupName: string;
  basis: SuggestionBasis;
  /** The budget to set; null for a lumpy one, which a budget does not fix. */
  suggested: number | null;
};

export type CheckSection = { kind: GridFlag; rows: CheckRow[] };

export type BudgetCheck = {
  /** In the order to read them; each category is in one at most. */
  sections: CheckSection[];
  /** Categories with enough months to judge. */
  judged: number;
  /** Of those, how many are in no section. */
  fine: number;
};

/** The order the kinds are read in, and the one a category is listed under. */
const ORDER: readonly GridFlag[] = ['over', 'rising', 'unused', 'lumpy'];

function roundUp(amount: number) {
  return Math.ceil(amount / ROUND_TO) * ROUND_TO;
}

function basisOf(kind: GridFlag, { stats }: GridCategory): SuggestionBasis {
  if (kind === 'rising') return 'lastThree';
  // A few months can hold what an unused budget does spend: its usual month
  // alone would leave nothing for them.
  return kind === 'unused' && (stats.average ?? 0) > (stats.usual ?? 0)
    ? 'average'
    : 'usual';
}

function suggest(
  kind: GridFlag,
  basis: SuggestionBasis,
  { stats, budget }: GridCategory,
) {
  const spent = stats[basis];
  if (kind === 'lumpy' || spent === null) return null;
  const suggested = roundUp(Math.max(0, spent) * HEADROOM);
  return suggested === budget ? null : suggested;
}

/**
 * The budgets that do not match how the money is spent, by what is wrong
 * with them, each with the budget that would match.
 */
export function buildBudgetCheck(grid: YearGrid): BudgetCheck {
  const rows = grid.groups.flatMap(group =>
    group.categories.map(category => ({ ...category, groupName: group.name })),
  );
  const judged = rows.filter(row => row.stats.usual !== null);
  const sections = ORDER.map(kind => ({
    kind,
    rows: judged
      .filter(row => ORDER.find(flag => row.flags.includes(flag)) === kind)
      .map(row => {
        const basis = basisOf(kind, row);
        return { ...row, basis, suggested: suggest(kind, basis, row) };
      })
      // A budget that is what would be suggested already fits.
      .filter(row => kind === 'lumpy' || row.suggested !== null),
  })).filter(section => section.rows.length > 0);
  return {
    sections,
    judged: judged.length,
    fine: judged.length - sections.reduce((n, s) => n + s.rows.length, 0),
  };
}

/**
 * Every budget the check would set in one step, by category. A budget that is
 * never spent may be money being saved up, so emptying it is left to its row.
 */
export function getSuggestions(check: BudgetCheck) {
  return check.sections.flatMap(section =>
    section.rows.flatMap(row =>
      row.suggested === null || row.suggested === 0
        ? []
        : [{ category: row.id, amount: row.suggested }],
    ),
  );
}
