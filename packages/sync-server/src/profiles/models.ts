// A financial profile owns money: bank connections, credentials, financial
// records and the budgets built from them. A person (users.id) reaches a
// profile only through membership. W6.1 gives each person one personal
// profile; households and sharing roles arrive with W6.2.
export type ProfileRole = 'owner';

export type ProfileMembership = {
  profileId: string;
  role: ProfileRole;
};

// Profile ids are server-generated UUIDs. A requested id that does not have
// this shape is refused before any lookup.
const PROFILE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isProfileId(value: unknown): value is string {
  return typeof value === 'string' && PROFILE_ID.test(value);
}
