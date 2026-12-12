// The engine lives in loot-core so the CLI and the app's review queue share
// one implementation (docs/big-money/CATEGORIZATION.md).
export {
  createCategorizationReview,
  fingerprint,
} from '@actual-app/core/shared/categorization/review';
