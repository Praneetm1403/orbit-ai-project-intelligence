/**
 * The demo accounts created by prisma/seed.ts. Their password is public on purpose: the data
 * is fictional and can be reset at any time by re-seeding (docs/deployment.md).
 */
export const DEMO_PASSWORD = 'orbit-demo-password';

export const DEMO_ACCOUNTS = [
  { email: 'olivia@acme.test', about: 'Owner: approves proposals' },
  { email: 'max@acme.test', about: 'Member: edits tasks, drafts plans' },
  { email: 'vera@acme.test', about: 'Viewer: read-only' },
  { email: 'gus@globex.test', about: 'Owner of a separate workspace' },
] as const;
