import { randomUUID } from 'node:crypto';

import type Database from 'better-sqlite3';

import { isProfileId } from './models';
import { createProfileRepository } from './repository';

export function createProfileService(db: Database.Database) {
  const repository = createProfileRepository(db);

  // Idempotent, and nests inside a caller's transaction (sign-up). Creating on
  // first use as well means every path that makes a person (sign-up, the
  // admin's user list, OpenID first login, accounts made before profiles)
  // ends up with exactly one personal profile.
  function ensurePersonalProfile(userId: string): string {
    return repository.transaction(() => {
      const existing = repository.personalProfileId(userId);
      if (existing) return existing;
      if (!repository.userExists(userId)) {
        throw new Error('profile-user-not-found');
      }
      const profileId = randomUUID();
      repository.insertPersonalProfile(
        profileId,
        userId,
        new Date().toISOString(),
      );
      return profileId;
    });
  }

  return {
    ensurePersonalProfile,

    personalProfileId(userId: string): string | undefined {
      return repository.personalProfileId(userId);
    },

    /** Where server-wide alerts go: the owner's personal profile, if any. */
    serverOwnerProfileId(): string | null {
      return repository.serverOwnerProfileId() ?? null;
    },

    /** As serverOwnerProfileId, and whether that owner has an account. */
    serverOwnerProfile() {
      return repository.serverOwnerProfile() ?? null;
    },

    // The profile a request acts for: the one it names, if the person is an
    // enabled member of it, otherwise their personal profile. Returns null
    // when the named profile is not theirs, so the caller can deny without
    // saying whether it exists.
    resolveProfile(userId: string, requested?: string): string | null {
      if (requested === undefined) {
        return repository.userExists(userId)
          ? ensurePersonalProfile(userId)
          : null;
      }
      if (!isProfileId(requested)) return null;
      return repository.membership(requested, userId) ? requested : null;
    },

    // Whether a budget is one of the profile's. W6.1: the budget's owner's
    // personal profile.
    holdsBudget(profileId: string, fileId: string): boolean {
      return repository.holdsBudget(profileId, fileId);
    },

    // The jobs owner check: a profile with no enabled owner gets no runs.
    isActive(profileId: string): boolean {
      return repository.hasEnabledOwner(profileId);
    },

    backfillPersonalProfiles(): number {
      const userIds = repository.userIdsWithoutPersonalProfile();
      for (const userId of userIds) ensurePersonalProfile(userId);
      return userIds.length;
    },
  };
}
export type ProfileService = ReturnType<typeof createProfileService>;
