// A deleted account's access tokens stop working (middleware/auth.ts,
// db.recordDeletedAccount).
//
// An access token is a signed JWT, valid until it expires whatever happens to
// the account. Until 2026-11-29 deleting an account revoked only the token
// that confirmed the deletion; a token held by another device kept working
// for up to a day and could still write data nothing would ever erase. And
// the revocation rows reference the account, so in Postgres they were deleted
// with it: after a restart even the confirming token worked again.
// docs/security/deleted-account-tokens-2026-11-29.md

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

process.env.NODE_ENV = process.env.NODE_ENV ?? 'test';
process.env.BLACKOUT_DB_MODE = 'memory';
process.env.JWT_SECRET_PRIMARY =
    process.env.JWT_SECRET_PRIMARY ?? 'Str0ng!TestKey-For-Api-Integration-1234#ABCxyzZZ';
process.env.JWT_ISSUER = process.env.JWT_ISSUER ?? 'blackout-api-test';
process.env.JWT_AUDIENCE = process.env.JWT_AUDIENCE ?? 'blackout-client-test';
process.env.AUTH_RATE_LIMIT_MAX = process.env.AUTH_RATE_LIMIT_MAX ?? '1000';

const { default: app } = await import('../src/index');
const { signJwt } = await import('../src/services/auth');
const { db, PostgresBackedDb } = await import('../src/db/store');
const { MIGRATIONS_DIR } = await import('../src/db/migrate');
const { requestAccountDeletion } = await import('../src/services/accountLifecycle');
const { runAuthRowsPrune } = await import('../src/services/authRowsPruneScheduler');
const { PGlite } = await import('@electric-sql/pglite');

const account = (prefix: string) => {
    const id = randomUUID();
    const username = `${prefix}-${id.slice(0, 8)}`;
    db.createUser({
        id,
        username,
        email: `${username}@example.com`,
        passwordHash: 'unused',
        reputationScore: 0,
        reputationTier: 'member',
        pubkeyEd25519: 'pk',
    });
    return { id, username };
};

const AID = {
    type: 'need',
    category: 'food',
    title: 'Groceries',
    description: 'A bag of groceries',
    location: { latitude: 51.5, longitude: -0.12 },
    displayRadiusMeters: 100,
    urgency: 'low',
};
let address = 0;
const request = (path: string, token: string, init: { method?: string; body?: unknown } = {}) => {
    address += 1;
    return app.request(`/v1${path}`, {
        method: init.method ?? 'GET',
        headers: {
            authorization: `Bearer ${token}`,
            'content-type': 'application/json',
            'x-forwarded-for': `10.66.0.${(address % 250) + 1}`,
        },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
};
const postAid = (token: string) =>
    request('/coalition/mutual-aid', token, { method: 'POST', body: AID });

test('deleting an account ends every token it holds, not only the one that confirmed it', async () => {
    const person = account('leaver');
    const bystander = account('stayer');
    // Two devices signed in to the same account, and someone else.
    const phone = signJwt(person.id, person.username, 3600);
    const laptop = signJwt(person.id, person.username, 3600);
    const other = signJwt(bystander.id, bystander.username, 3600);
    assert.equal(
        (await postAid(laptop)).status,
        201,
        'the second device works before the deletion'
    );

    // The phone deletes the account.
    const issued = requestAccountDeletion({ userId: person.id });
    assert.ok(issued);
    const confirmed = await request('/auth/account/delete/confirm', phone, {
        method: 'POST',
        body: { token: issued.token },
    });
    assert.equal(confirmed.status, 200, await confirmed.clone().text());
    assert.equal(db.getUserById(person.id), undefined);

    // Neither device's token is accepted any more, for reads or writes.
    const postsBefore = db.listCoalitionAidPosts().length;
    for (const [device, token] of [
        ['laptop', laptop],
        ['phone', phone],
    ] as const) {
        const write = await postAid(token);
        assert.equal(write.status, 401, `${device}: write`);
        assert.equal((await request('/auth/account/export', token)).status, 401, `${device}: read`);
    }
    assert.equal(db.listCoalitionAidPosts().length, postsBefore, 'nothing was written');

    // Nobody else is affected.
    assert.equal((await postAid(other)).status, 201);

    // What is kept: the id and two times, for about a day.
    const record = db.deletedAccounts.get(person.id);
    assert.ok(record);
    assert.deepEqual(Object.keys(record).sort(), ['deletedAt', 'expiresAt', 'userId']);
    const hours = (Date.parse(record.expiresAt) - Date.parse(record.deletedAt)) / 3_600_000;
    assert.ok(hours >= 24 && hours <= 26, `kept ${hours} h, at least as long as a token lives`);
});

test('the deletion record is pruned once no token of the account can still be valid', () => {
    const person = account('pruned');
    db.recordDeletedAccount(person.id);
    assert.equal(runAuthRowsPrune(new Date()).deletedAccounts, 0, 'not yet');
    assert.equal(db.isAccountDeleted(person.id), true);
    const later = new Date(Date.now() + 26 * 3_600_000);
    // An expired record refuses nobody, pruned or not.
    assert.equal(db.isAccountDeleted(person.id, later), false);
    assert.ok(runAuthRowsPrune(later).deletedAccounts >= 1);
    assert.equal(db.deletedAccounts.has(person.id), false);
    assert.equal(db.isAccountDeleted(person.id), false);
});

test('after a restart the deleted account is still refused, though its revocations went with it', async () => {
    // PostgresBackedDb against an in-process PGlite, as postgres-store.integration.test.ts does.
    type Pg = {
        query: (
            sql: string,
            params?: unknown[]
        ) => Promise<{ rows: Array<Record<string, unknown>> }>;
        exec: (sql: string) => Promise<unknown>;
    };
    const pg = new PGlite() as unknown as Pg;
    const files = readdirSync(MIGRATIONS_DIR)
        .filter((f) => f.endsWith('.sql') && !f.endsWith('.down.sql'))
        .sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10));
    for (const f of files) await pg.exec(readFileSync(join(MIGRATIONS_DIR, f), 'utf8'));
    const client = {
        query: (sql: string, params?: unknown[]) =>
            pg.query(sql, params) as Promise<{ rows: never[] }>,
        release: () => {},
    };
    const pool = { connect: async () => client, end: async () => {} } as never;

    const before = new PostgresBackedDb();
    await before.init(pool);
    const userId = randomUUID();
    before.createUser({
        id: userId,
        username: `u_${userId.slice(0, 8)}`,
        email: `${userId.slice(0, 8)}@example.test`,
        passwordHash: 'hash',
        reputationScore: 0,
        reputationTier: 'member',
        pubkeyEd25519: 'pk',
    });
    // What existed before this change: a revoked token and a log-out-everywhere cutoff.
    before.revokeSession({
        jti: 'confirming-token',
        userId,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        reason: 'account_deleted',
    });
    before.revokeUserTokensBefore(userId, 'logout_everywhere');
    await before.drain();

    before.recordDeletedAccount(userId);
    before.deleteUser(userId);
    await before.drain();

    const count = async (sql: string) => Number((await pg.query(sql, [userId])).rows[0]?.n ?? -1);
    assert.equal(
        await count('SELECT count(*)::int AS n FROM revoked_sessions WHERE user_id = $1'),
        0,
        'the revocation rows were deleted with the account'
    );
    assert.equal(
        await count('SELECT count(*)::int AS n FROM deleted_accounts WHERE user_id = $1'),
        1
    );

    // A restart: a new process hydrating from the same database.
    const after = new PostgresBackedDb();
    await after.init(pool);
    assert.equal(after.getUserById(userId), undefined);
    assert.equal(after.isSessionRevoked('confirming-token'), false, 'the old mechanism forgot');
    assert.equal(after.getUserTokenRevocationCutoff(userId), 0, 'and so did the cutoff');
    assert.equal(after.isAccountDeleted(userId), true, 'the deletion itself is remembered');

    // The prune deletes the row from the database only once it has expired.
    const stored = 'SELECT count(*)::int AS n FROM deleted_accounts WHERE user_id = $1';
    after.pruneExpiredDeletedAccounts(new Date());
    await after.drain();
    assert.equal(await count(stored), 1, 'kept while a token could still be valid');
    after.pruneExpiredDeletedAccounts(new Date(Date.now() + 26 * 3_600_000));
    await after.drain();
    assert.equal(await count(stored), 0, 'gone afterwards');
});
