import { shouldCheck } from './candidate.mts';

const december = { month: '2026-12', budgeted: 10_000 };
const january = { month: '2027-01', budgeted: 0 };
const examples = [
  {
    name: 'First month, no plan',
    months: [january],
    selected: january.month,
    expected: false,
  },
  {
    name: 'One cent allocated',
    months: [{ ...january, budgeted: 1 }],
    selected: january.month,
    expected: true,
  },
];
const acceptance = [
  {
    name: 'December funded, January empty',
    months: [december, january],
    selected: january.month,
    expected: false,
  },
  {
    name: 'December selected',
    months: [january, december],
    selected: december.month,
    expected: true,
  },
  {
    name: 'Selected month absent',
    months: [december],
    selected: january.month,
    expected: false,
  },
  {
    name: 'Negative total',
    months: [{ ...january, budgeted: -1 }],
    selected: january.month,
    expected: false,
  },
];

const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== '--examples')) {
  throw new Error('Usage: node verify.mts [--examples]');
}
for (const { name, months, selected, expected } of args.length
  ? examples
  : [...examples, ...acceptance]) {
  const actual = shouldCheck(months, selected);
  if (actual === expected) {
    console.log('PASS', name);
  } else {
    console.error('FAIL', name, 'expected', expected, 'received', actual);
    process.exitCode = 1;
  }
}
