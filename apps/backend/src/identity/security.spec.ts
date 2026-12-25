import { describe, expect, it } from '@jest/globals';
import { digest, hashPassword, normalizeEmail, opaqueSecret, verifyPassword } from './security.js';

describe('Primitives de sécurité', () => {
  it('normalise les adresses email', () => {
    expect(normalizeEmail('  TEST@Example.test ')).toBe('test@example.test');
  });

  it('produit des secrets opaques distincts et les réduit à une empreinte SHA-256', () => {
    const first = opaqueSecret();
    const second = opaqueSecret();
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(second).not.toBe(first);
    expect(digest(first)).toMatch(/^[a-f0-9]{64}$/);
    expect(digest(first)).not.toBe(digest(second));
  });

  it('sale les mots de passe et les vérifie avec Argon2id', async () => {
    const password = 'un mot de passe long de test';
    const first = await hashPassword(password);
    const second = await hashPassword(password);
    expect(first).toMatch(/^\$argon2id\$/);
    expect(first).not.toBe(second);
    expect(first).not.toContain(password);
    await expect(verifyPassword(password, first)).resolves.toBe(true);
    await expect(verifyPassword('mot de passe incorrect', first)).resolves.toBe(false);
    await expect(verifyPassword(password, undefined)).resolves.toBe(false);
  });
});
