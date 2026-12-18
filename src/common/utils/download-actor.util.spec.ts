import { createHash, createHmac } from 'crypto';
import { downloadActorKey, downloadActorSalt, saltedDownloadActorKey } from './download-actor.util';

describe('downloadActorKey', () => {
  it('identifies a signed-in account the same way on every entry point', () => {
    expect(downloadActorKey(42, '198.51.100.7', 'Launcher/1.0')).toBe('user:42');
    expect(downloadActorKey('42', '198.51.100.7', 'Launcher/1.0')).toBe('user:42');
    expect(downloadActorKey(42, null, null)).toBe('user:42');
  });

  it('derives one key for the same anonymous visitor regardless of how the agent was read', () => {
    const longUserAgent = `Mozilla/${'x'.repeat(120)}`;
    // The web route reads the header whole while the game-content route already
    // cut it to 80 characters; both must produce the same key.
    expect(downloadActorKey(null, '198.51.100.7', longUserAgent))
      .toBe(downloadActorKey(null, '198.51.100.7', longUserAgent.slice(0, 80)));
    expect(downloadActorKey(null, '198.51.100.7', longUserAgent))
      .toBe(`ipua:198.51.100.7:${longUserAgent.slice(0, 80)}`);
  });

  it('separates distinct anonymous visitors by address and agent', () => {
    expect(downloadActorKey(null, '198.51.100.7', 'A'))
      .not.toBe(downloadActorKey(null, '198.51.100.8', 'A'));
    expect(downloadActorKey(null, '198.51.100.7', 'A'))
      .not.toBe(downloadActorKey(null, '198.51.100.7', 'B'));
  });

  it('falls back to the anonymous key when the user id is missing or unusable', () => {
    expect(downloadActorKey(0, '198.51.100.7', 'A')).toBe('ipua:198.51.100.7:A');
    expect(downloadActorKey(Number.NaN, '198.51.100.7', null)).toBe('ipua:198.51.100.7:');
    expect(downloadActorKey(undefined, undefined, undefined)).toBe('ipua:unknown:');
  });
});

describe('saltedDownloadActorKey', () => {
  const original = {
    salt: process.env.DOWNLOAD_ACTOR_SALT,
    mobile: process.env.MOBILE_AUTH_REFRESH_HMAC_SECRET,
    nodeEnv: process.env.NODE_ENV,
  };
  const restoreEnv = (key: 'DOWNLOAD_ACTOR_SALT' | 'MOBILE_AUTH_REFRESH_HMAC_SECRET' | 'NODE_ENV', value: string | undefined) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  };
  afterEach(() => {
    restoreEnv('DOWNLOAD_ACTOR_SALT', original.salt);
    restoreEnv('MOBILE_AUTH_REFRESH_HMAC_SECRET', original.mobile);
    restoreEnv('NODE_ENV', original.nodeEnv);
  });

  it('derives an irreversible server-salted digest instead of the raw identity', () => {
    process.env.DOWNLOAD_ACTOR_SALT = 'unit-test-salt-a';
    const actorKey = downloadActorKey(null, '198.51.100.7', 'Launcher/1.0');
    const digest = saltedDownloadActorKey(actorKey);
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(digest).not.toContain('198.51.100.7');
    expect(digest).not.toContain('Launcher');
    expect(digest).toBe(createHmac('sha256', 'unit-test-salt-a').update(actorKey).digest('hex'));
    // Knowing IP/UA is not enough to reproduce the stored digest without the salt.
    expect(digest).not.toBe(createHash('sha256').update(actorKey).digest('hex'));
    expect(digest).not.toBe(saltedDownloadActorKey(actorKey, 'unit-test-salt-b'));
  });

  it('prefers DOWNLOAD_ACTOR_SALT and falls back to MOBILE_AUTH_REFRESH_HMAC_SECRET', () => {
    delete process.env.DOWNLOAD_ACTOR_SALT;
    process.env.MOBILE_AUTH_REFRESH_HMAC_SECRET = 'mobile-fallback-secret';
    expect(downloadActorSalt()).toBe('mobile-fallback-secret');
    process.env.DOWNLOAD_ACTOR_SALT = 'dedicated-salt';
    expect(downloadActorSalt()).toBe('dedicated-salt');
  });

  it('fails closed in production when no server-side salt is configured', () => {
    delete process.env.DOWNLOAD_ACTOR_SALT;
    delete process.env.MOBILE_AUTH_REFRESH_HMAC_SECRET;
    process.env.NODE_ENV = 'production';
    expect(() => downloadActorSalt()).toThrow(/DOWNLOAD_ACTOR_SALT/);
  });
});
