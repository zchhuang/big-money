import Database from 'better-sqlite3';

import { createProfileRepository } from './repository';
import { createProfileSchema } from './schema';

let db: Database.Database;

beforeEach(() => {
  db = new Database(':memory:');
  db.exec(
    // user_name may be NULL, as in the multiuser migration.
    "CREATE TABLE users (id TEXT PRIMARY KEY, user_name TEXT DEFAULT '', owner INTEGER NOT NULL DEFAULT 0)",
  );
  createProfileSchema(db);
});
afterEach(() => db.close());

function person(id: string, owner: boolean, userName: string | null = id) {
  db.prepare('INSERT INTO users (id, user_name, owner) VALUES (?, ?, ?)').run(
    id,
    userName,
    owner ? 1 : 0,
  );
}

function personalProfile(id: string, userId: string, createdAt: string) {
  db.prepare(
    'INSERT INTO profiles (id, personal_user_id, created_at) VALUES (?, ?, ?)',
  ).run(id, userId, createdAt);
}

describe("the server owner's profile, where backup alerts go", () => {
  it("is the owner's personal profile, not another person's older one", () => {
    person('member', false);
    person('owner', true);
    personalProfile('member-profile', 'member', '2026-01-01T00:00:00.000Z');
    personalProfile('owner-profile', 'owner', '2026-06-01T00:00:00.000Z');
    expect(createProfileRepository(db).serverOwnerProfileId()).toBe(
      'owner-profile',
    );
  });

  it('is the oldest personal profile when more than one owner has one', () => {
    person('first-owner', true);
    person('second-owner', true);
    personalProfile('newer', 'first-owner', '2026-06-01T00:00:00.000Z');
    personalProfile('older', 'second-owner', '2026-03-01T00:00:00.000Z');
    const repository = createProfileRepository(db);
    expect(repository.serverOwnerProfileId()).toBe('older');
    expect(repository.serverOwnerProfileId()).toBe('older');
  });

  it("is the owner's from shared-password days, whose user name is empty", () => {
    person('legacy-owner', true, '');
    personalProfile(
      'legacy-profile',
      'legacy-owner',
      '2026-01-01T00:00:00.000Z',
    );
    expect(createProfileRepository(db).serverOwnerProfileId()).toBe(
      'legacy-profile',
    );
  });

  it('is the owner with an account, not an older unnamed placeholder beside it', () => {
    person('placeholder', true, '');
    personalProfile(
      'placeholder-profile',
      'placeholder',
      '2026-01-01T00:00:00.000Z',
    );
    person('owner', true);
    personalProfile('owner-profile', 'owner', '2026-02-01T00:00:00.000Z');
    expect(createProfileRepository(db).serverOwnerProfileId()).toBe(
      'owner-profile',
    );
  });

  it('counts a NULL user name as unnamed, after an owner with an account', () => {
    person('null-owner', true, null);
    personalProfile('null-profile', 'null-owner', '2026-01-01T00:00:00.000Z');
    person('owner', true);
    personalProfile('owner-profile', 'owner', '2026-02-01T00:00:00.000Z');
    expect(createProfileRepository(db).serverOwnerProfile()).toEqual({
      id: 'owner-profile',
      hasAccount: true,
    });
  });

  it("falls back to the unnamed owner's profile when the owner with an account has none", () => {
    person('placeholder', true, '');
    personalProfile(
      'placeholder-profile',
      'placeholder',
      '2026-01-01T00:00:00.000Z',
    );
    person('owner', true);
    expect(createProfileRepository(db).serverOwnerProfile()).toEqual({
      id: 'placeholder-profile',
      hasAccount: false,
    });
  });

  it('is missing when the owner has no personal profile', () => {
    person('owner', true);
    person('member', false);
    personalProfile('member-profile', 'member', '2026-01-01T00:00:00.000Z');
    expect(createProfileRepository(db).serverOwnerProfileId()).toBeUndefined();
  });
});
