/** The columns of a group's row and of its categories, so figures line up. */
export const SHARE_COLUMNS = {
  desktop: 'minmax(150px, 220px) 36px minmax(60px, 1fr) 76px 76px 104px',
  /** A name and three figures; the bar takes a line of its own. */
  phone: 'minmax(0, 31fr) repeat(3, minmax(0, 23fr))',
} as const;
