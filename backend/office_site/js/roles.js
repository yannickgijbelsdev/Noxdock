// The roles somebody can have. In the demo the people have one; for real sessions you choose it for each folder in
// roles.json (server/roles.mjs has the same list). A role never says what a session is doing.
export const ROLES = {
  embedded: 'Embedded software engineer',
  electronics: 'Electronics engineer',
  fleet: 'Fleet management engineer',
  research: 'Research',
  backend: 'Backend',
  frontend: 'Frontend',
  testing: 'Testing',
  design: 'Design',
  operations: 'Operations',
  review: 'Review',
  data: 'Data',
  documentation: 'Documentation',
  planning: 'Planning',
};
/** What to call a role on the page: one from the list, or your own words. */
export const roleName = (job) => (job ? (Object.hasOwn(ROLES, job) ? ROLES[job] : job) : '');
