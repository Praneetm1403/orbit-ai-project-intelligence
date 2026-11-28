-- One-time local database setup. Run as the PostgreSQL superuser:
--   psql -U postgres -h localhost -f scripts/setup-local-db.sql
--
-- Creates an application role with LOCAL-ONLY credentials (also in apps/api/.env.example)
-- and two databases: orbit_dev for running the app, orbit_test for integration tests.
-- CREATEDB is required because `prisma migrate dev` creates a temporary "shadow" database
-- to detect schema drift. Never reuse this password anywhere real.

\set ON_ERROR_STOP on

SELECT 'CREATE ROLE orbit LOGIN CREATEDB PASSWORD ''orbit_local_dev'''
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'orbit')\gexec

SELECT 'CREATE DATABASE orbit_dev OWNER orbit'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'orbit_dev')\gexec

SELECT 'CREATE DATABASE orbit_test OWNER orbit'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'orbit_test')\gexec

\echo 'Done: role "orbit" and databases "orbit_dev", "orbit_test" are ready.'
