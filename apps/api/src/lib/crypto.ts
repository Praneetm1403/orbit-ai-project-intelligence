import { createHash, randomBytes } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';

/**
 * Passwords: argon2id, a deliberately slow, memory-hard hash. Slowness is the point:
 * it makes guessing passwords from a stolen database expensive. The library defaults
 * (19 MiB memory, 2 iterations) match OWASP's recommended minimum. A random salt is
 * generated per password and stored inside the hash string.
 */
export function hashPassword(password: string): Promise<string> {
  return hash(password);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false; // malformed hash: treat as a failed check, never as a crash
  }
}

/**
 * Hash of a random throwaway password, computed once. When someone logs in with an
 * email that doesn't exist we still run one verify against this, so "unknown email" and
 * "wrong password" take the same time and an attacker can't detect which emails exist.
 */
let dummyHash: Promise<string> | undefined;
export function getDummyPasswordHash(): Promise<string> {
  dummyHash ??= hash(randomBytes(16).toString('hex'));
  return dummyHash;
}

/** 256 bits of randomness, URL-safe. Used for session tokens. */
export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/**
 * Session tokens are stored as SHA-256 hashes. Unlike passwords they are already long and
 * random, so a fast hash is enough: there is nothing to brute-force.
 */
export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
