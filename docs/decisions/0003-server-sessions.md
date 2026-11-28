# ADR-0003: Server-side sessions instead of JWTs

**Status:** Proposed · 2026-11-28

## Context

We need authentication for a browser app served from the same origin as the API.

## Decision

On login, generate a 32-byte random token, store only its SHA-256 hash in a `sessions` table
with an expiry (7 days), and send the raw token in an `httpOnly`, `Secure`, `SameSite=Lax` cookie.
Passwords are hashed with argon2id.

## Why not JWT

- Logout and "revoke all sessions" are a single `DELETE` — JWTs can't be revoked before expiry
  without building a denylist, which is a session table anyway.
- A session lookup is one indexed query; performance is not a concern at this scale.
- `httpOnly` cookies are not readable by JavaScript, limiting token theft via XSS.

## Consequences

- Every authenticated request hits the database once for the session (indexed on `token_hash`).
- Hashing the token means a leaked database dump does not contain usable session tokens.
- `SameSite=Lax` plus JSON-only mutating endpoints mitigates CSRF; documented in `security.md`.
