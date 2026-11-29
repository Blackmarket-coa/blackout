// The deleted-account record in the file store (BLACKOUT_DB_MODE=file, the
// default mode): written by its own mutator, carried in the snapshot, read
// back on restart. docs/security/deleted-account-tokens-2026-11-29.md
// (Runs in its own process; node --test isolates files, so this env is local.)

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmpDir = mkdtempSync(join(tmpdir(), 'deleted-accounts-file-'));
process.env.BLACKOUT_DB_MODE = 'file';
process.env.BLACKOUT_DB_FILE = join(tmpDir, 'store.json');
process.env.NODE_ENV = 'development';
delete process.env.BLACKOUT_DEMO_PASSWORD;

const { db, FileBackedDb } = await import('../src/db/store');

test.after(() => {
    rmSync(tmpDir, { recursive: true, force: true });
});

test('a deleted account is still refused after a restart of the file store, until its record is pruned', () => {
    const userId = randomUUID();
    const other = randomUUID();
    db.recordDeletedAccount(userId);

    const reopened = new FileBackedDb();
    assert.equal(reopened.isAccountDeleted(userId), true);
    assert.equal(reopened.isAccountDeleted(other), false);

    const later = new Date(Date.now() + 26 * 3_600_000);
    assert.equal(db.pruneExpiredDeletedAccounts(later), 1);
    assert.equal(new FileBackedDb().deletedAccounts.has(userId), false, 'the prune was written');
});
