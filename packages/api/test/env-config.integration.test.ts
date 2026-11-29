import test from 'node:test';
import assert from 'node:assert/strict';
import { generateTestJwtSecret } from './_fixtures/secrets';

const load = async () => import('../src/config/env');
const clearCaches = async () => {
    (await import('../src/services/auth')).clearAuthRuntimeConfigCache();
    (await import('../src/config/cors')).clearCorsConfigCache();
    (await import('../src/config/redis')).clearRedisConfigCache();
};

const CRITICAL = [
    'NODE_ENV',
    'JWT_SECRET_PRIMARY',
    'JWT_SECRET',
    'JWT_SECRET_ROLLOVER',
    'CORS_ALLOWED_ORIGINS',
    'CORS_ALLOW_CREDENTIALS',
    'REDIS_URL',
    'REDIS_KEY_PREFIX',
    'BLACKOUT_DB_MODE',
    'DATABASE_URL',
    'LOG_HASH_SALT',
    'INTERNAL_METRICS_TOKEN',
    'PORT',
    'STEGO_KEY',
    'LINKED_ACCOUNT_ENCRYPTION_KEYS',
    'BLACKOUT_API_SKIP_LISTEN',
    'AUTH_TOKEN_TRANSPORT',
    'MAIL_PROVIDER',
    'TRUSTED_PROXY_CIDRS',
    'TRUSTED_PROXY_HOPS',
    'BLACKOUT_BUILD_COMMIT',
];
const reset = async () => {
    for (const k of CRITICAL) delete process.env[k];
    await clearCaches();
};

const setValidProd = () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET_PRIMARY = generateTestJwtSecret();
    process.env.CORS_ALLOWED_ORIGINS = 'https://app.example.com';
    process.env.REDIS_URL = 'redis://cache:6379';
    process.env.BLACKOUT_DB_MODE = 'postgres';
    process.env.DATABASE_URL = 'postgres://u:p@db:5432/blackout';
    process.env.LOG_HASH_SALT = 'a-non-default-salt';
    process.env.INTERNAL_METRICS_TOKEN = `metrics-${generateTestJwtSecret()}`;
    process.env.STEGO_KEY = 'a-real-stego-key';
    process.env.LINKED_ACCOUNT_ENCRYPTION_KEYS = `k1:${Buffer.alloc(32, 7).toString('base64')}`;
    process.env.TRUSTED_PROXY_CIDRS = '172.18.0.0/16';
    process.env.MAIL_PROVIDER = 'smtp';
};

test('valid production config has no fatal problems', async () => {
    await reset();
    const env = await load();
    setValidProd();
    await clearCaches();
    const r = env.validateEnv();
    assert.equal(r.ok, true, JSON.stringify(r.fatal));
    assert.equal(r.fatal.length, 0);
});

test('production missing JWT secret is fatal', async () => {
    await reset();
    const env = await load();
    setValidProd();
    delete process.env.JWT_SECRET_PRIMARY;
    await clearCaches();
    const r = env.validateEnv();
    assert.equal(r.ok, false);
    assert.ok(r.fatal.some((f) => /JWT/i.test(f)));
});

test('production BLACKOUT_DB_MODE=file is fatal', async () => {
    await reset();
    const env = await load();
    setValidProd();
    process.env.BLACKOUT_DB_MODE = 'file';
    await clearCaches();
    const r = env.validateEnv();
    assert.ok(r.fatal.some((f) => /BLACKOUT_DB_MODE/.test(f)));
});

test('production missing LOG_HASH_SALT is fatal', async () => {
    await reset();
    const env = await load();
    setValidProd();
    delete process.env.LOG_HASH_SALT;
    await clearCaches();
    const r = env.validateEnv();
    assert.ok(r.fatal.some((f) => /LOG_HASH_SALT/.test(f)));
});

test('production missing CORS allowlist is fatal', async () => {
    await reset();
    const env = await load();
    setValidProd();
    delete process.env.CORS_ALLOWED_ORIGINS;
    await clearCaches();
    const r = env.validateEnv();
    assert.ok(r.fatal.some((f) => /CORS/.test(f)));
});

test('production missing REDIS_URL is fatal', async () => {
    await reset();
    const env = await load();
    setValidProd();
    delete process.env.REDIS_URL;
    await clearCaches();
    const r = env.validateEnv();
    assert.ok(r.fatal.some((f) => /REDIS_URL|Redis/i.test(f)));
});

test('invalid REDIS_URL scheme is fatal', async () => {
    await reset();
    const env = await load();
    setValidProd();
    process.env.REDIS_URL = 'http://cache:6379';
    await clearCaches();
    const r = env.validateEnv();
    assert.ok(r.fatal.some((f) => /redis/i.test(f)));
});

test('non-numeric PORT is fatal', async () => {
    await reset();
    const env = await load();
    setValidProd();
    process.env.PORT = 'not-a-port';
    await clearCaches();
    const r = env.validateEnv();
    assert.ok(r.fatal.some((f) => /PORT/i.test(f)));
});

test('default STEGO_KEY in production warns but is not fatal', async () => {
    await reset();
    const env = await load();
    setValidProd();
    delete process.env.STEGO_KEY;
    await clearCaches();
    const r = env.validateEnv();
    assert.equal(r.ok, true, JSON.stringify(r.fatal));
    assert.ok(r.warnings.some((w) => /STEGO_KEY/.test(w)));
});

test('development with JWT only is ok (no prod-only fatals)', async () => {
    await reset();
    const env = await load();
    process.env.NODE_ENV = 'development';
    process.env.JWT_SECRET_PRIMARY = generateTestJwtSecret();
    await clearCaches();
    const r = env.validateEnv();
    assert.equal(r.ok, true, JSON.stringify(r.fatal));
});

test('assertEnvAtBoot throws in a real production boot when fatal', async () => {
    await reset();
    const env = await load();
    process.env.NODE_ENV = 'production'; // BLACKOUT_API_SKIP_LISTEN unset => failFast
    await clearCaches();
    assert.throws(() => env.assertEnvAtBoot(), /Environment validation failed/);
});

test('assertEnvAtBoot does not throw under skip-listen even in production', async () => {
    await reset();
    const env = await load();
    process.env.NODE_ENV = 'production';
    process.env.BLACKOUT_API_SKIP_LISTEN = '1';
    setValidProd();
    process.env.BLACKOUT_API_SKIP_LISTEN = '1';
    await clearCaches();
    assert.doesNotThrow(() => env.assertEnvAtBoot());
});

// Whose address a request is counted against (middleware/client-address.ts,
// docs/security/forwarded-headers-2026-11-29.md). An entry that cannot be read
// is left out of the allowlist; with none left the API counts hops again.

test('a trusted-proxy entry that cannot be read is fatal in production, a warning elsewhere', async () => {
    await reset();
    const env = await load();
    setValidProd();
    process.env.TRUSTED_PROXY_CIDRS = '172.18.0.0/16, 172.18.0.0/33, reverse-proxy';
    await clearCaches();
    const prod = env.validateEnv();
    assert.equal(prod.ok, false);
    const problem = prod.fatal.find((f) => f.startsWith('TRUSTED_PROXY_CIDRS'));
    assert.ok(problem, JSON.stringify(prod.fatal));
    assert.match(problem, /2 entries/);
    assert.match(problem, /172\.18\.0\.0\/33, reverse-proxy/);
    assert.equal(prod.summary.trustedProxies, 1, 'the readable entry is still counted');

    process.env.NODE_ENV = 'development';
    await clearCaches();
    const dev = env.validateEnv();
    assert.equal(dev.ok, true, JSON.stringify(dev.fatal));
    assert.ok(dev.warnings.some((w) => w.startsWith('TRUSTED_PROXY_CIDRS')));
});

test('production without a trusted-proxy list warns, naming the hop it falls back to', async () => {
    await reset();
    const env = await load();
    setValidProd();
    delete process.env.TRUSTED_PROXY_CIDRS;
    process.env.TRUSTED_PROXY_HOPS = '2';
    await clearCaches();
    const r = env.validateEnv();
    assert.equal(r.ok, true, JSON.stringify(r.fatal));
    const warning = r.warnings.find((w) => w.startsWith('TRUSTED_PROXY_CIDRS unset'));
    assert.ok(warning, JSON.stringify(r.warnings));
    assert.match(warning, /entry 2 from the right/);
    assert.equal(r.summary.trustedProxies, 0);
    assert.equal(r.summary.trustedProxyHops, 2);

    // Set and readable: no warning, and the count is in the summary.
    process.env.TRUSTED_PROXY_CIDRS = '172.18.0.0/16 10.0.0.9';
    await clearCaches();
    const set = env.validateEnv();
    assert.equal(
        set.warnings.some((w) => w.startsWith('TRUSTED_PROXY_CIDRS')),
        false
    );
    assert.equal(set.summary.trustedProxies, 2);
});

test('the boot summary carries the build commit only when it is a commit id', async () => {
    await reset();
    const env = await load();
    setValidProd();
    await clearCaches();
    assert.equal(env.validateEnv().summary.buildCommit, 'unknown');
    const commit = '0B6E40281A'.padEnd(40, 'c');
    process.env.BLACKOUT_BUILD_COMMIT = ` ${commit} `;
    assert.equal(env.validateEnv().summary.buildCommit, commit.toLowerCase());
    for (const notACommit of ['develop', 'abc', 'g'.repeat(40), 'a'.repeat(41), '$(id)']) {
        process.env.BLACKOUT_BUILD_COMMIT = notACommit;
        assert.equal(env.validateEnv().summary.buildCommit, 'unknown', notACommit);
    }
});

// services/mailer.ts refuses production without a mail provider, but from a
// promise the boot does not wait for: the API listened, then exited. Seen by
// booting it. The aggregated report now says so before anything starts.
test('production without a usable MAIL_PROVIDER is fatal; console is allowed and warned about', async () => {
    await reset();
    const env = await load();
    setValidProd();
    delete process.env.MAIL_PROVIDER;
    await clearCaches();
    const unset = env.validateEnv();
    assert.equal(unset.ok, false);
    assert.ok(unset.fatal.some((f) => /^MAIL_PROVIDER must be set in production/.test(f)));
    assert.equal(unset.summary.mailProvider, 'unset');

    process.env.MAIL_PROVIDER = 'sendmail';
    const unsupported = env.validateEnv();
    assert.ok(unsupported.fatal.some((f) => /^MAIL_PROVIDER is not one of/.test(f)));
    assert.equal(
        unsupported.fatal.some((f) => f.includes('sendmail')),
        false,
        'the value is not echoed'
    );

    process.env.MAIL_PROVIDER = ' Console ';
    const consoleMail = env.validateEnv();
    assert.equal(consoleMail.ok, true, JSON.stringify(consoleMail.fatal));
    assert.ok(consoleMail.warnings.some((w) => /^MAIL_PROVIDER=console: no mail is sent/.test(w)));
    assert.equal(consoleMail.summary.mailProvider, 'console');

    for (const provider of ['resend', 'smtp', 'resend-failover-smtp']) {
        process.env.MAIL_PROVIDER = provider;
        const r = env.validateEnv();
        assert.equal(r.ok, true, provider);
        assert.equal(
            r.warnings.some((w) => w.startsWith('MAIL_PROVIDER')),
            false,
            provider
        );
    }

    // Outside production nothing is required.
    process.env.NODE_ENV = 'development';
    delete process.env.MAIL_PROVIDER;
    await clearCaches();
    assert.equal(env.validateEnv().ok, true);
});
