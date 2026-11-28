-- CHECK constraints that Prisma's schema language cannot express.
-- The application already enforces these; the database enforces them again so that
-- no code path (a script, a future bug) can store invalid data.

-- Emails are compared case-insensitively by storing them lower-cased.
-- Without this, "A@x.com" and "a@x.com" could both pass the unique index.
ALTER TABLE "users"
  ADD CONSTRAINT "users_email_lowercase" CHECK ("email" = lower("email"));

-- Slugs appear in URLs: lower-case letters, digits and hyphens, 3–40 characters.
ALTER TABLE "organizations"
  ADD CONSTRAINT "organizations_slug_format" CHECK ("slug" ~ '^[a-z0-9-]{3,40}$');
