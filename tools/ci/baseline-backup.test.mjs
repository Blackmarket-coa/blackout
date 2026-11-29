// infra/single-server-baseline/backup/backup.sh and restore-check.sh, run
// against a stand-in `docker` (fixtures/stub-docker.sh).
//
// The script these replace dumped one database of the four the stack keeps
// (not the API's), left the server's secrets readable by every local user,
// and deleted any old directory under BACKUP_ROOT, whatever it was.
// docs/security/release-controls-2026-11-29.md
//
// PostgreSQL is faked here. With BLACKOUT_TEST_PG set (see the last test) the
// same scripts take a real dump from one server and restore it into another.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BACKUP = path.join(repoRoot, 'infra/single-server-baseline/backup/backup.sh');
const RESTORE_CHECK = path.join(repoRoot, 'infra/single-server-baseline/backup/restore-check.sh');
const STUB = path.join(repoRoot, 'tools/ci/fixtures/stub-docker.sh');
const has = (tool) => spawnSync('bash', ['-c', `command -v ${tool}`]).status === 0;

const SECRET = 'JWT_SECRET_PRIMARY=the-secret-that-must-not-be-readable';
const STAMP = /^\d{8}T\d{6}Z$/;
const DAY = 24 * 3600 * 1000;
const NEVER = /\b(down|stop|restart|kill|prune|pull|up|rmi|volume rm|system)\b/;

// Every throwaway directory a test made, removed when the file is done.
const roots = [];
process.on('exit', () => {
    for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
});

const world = () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'baseline-backup-'));
    roots.push(root);
    const stack = path.join(root, 'stack');
    const backups = path.join(root, 'var', 'backups');
    const state = path.join(root, 'state');
    const bin = path.join(root, 'bin');
    for (const dir of [stack, state, bin, path.join(stack, 'synapse')]) {
        fs.mkdirSync(dir, { recursive: true });
    }
    fs.copyFileSync(STUB, path.join(bin, 'docker'));
    fs.chmodSync(path.join(bin, 'docker'), 0o755);

    fs.writeFileSync(path.join(stack, 'docker-compose.yml'), 'services: {}\n');
    fs.writeFileSync(path.join(stack, '.env'), `${SECRET}\n`);
    fs.writeFileSync(path.join(stack, 'synapse', 'homeserver.yaml'), 'server_name: example.test\n');
    fs.writeFileSync(path.join(state, 'databases'), 'blackout_api\nmetabase\nspatial\nsynapse\n');
    for (const volume of ['blackout-synapse-data', 'blackout-synapse-media']) {
        fs.mkdirSync(path.join(state, 'volumes', volume), { recursive: true });
        fs.writeFileSync(path.join(state, 'volumes', volume, 'file.txt'), `${volume}\n`);
    }
    fs.writeFileSync(
        path.join(state, 'volumes', 'blackout-synapse-data', 'example.test.signing.key'),
        'key\n'
    );
    // The stack's running containers, as the stub knows them.
    fs.mkdirSync(path.join(state, 'containers'), { recursive: true });
    fs.writeFileSync(
        path.join(state, 'containers', 'postgres'),
        'postgis/postgis:16-3.4-alpine sha256:pg healthy\n'
    );
    fs.writeFileSync(
        path.join(state, 'containers', 'api'),
        'blackout-api:hono sha256:api healthy\n'
    );

    const env = (extra) => ({
        PATH: `${bin}:${process.env.PATH}`,
        HOME: root,
        STACK_DIR: stack,
        BACKUP_ROOT: backups,
        POSTGRES_USER: 'synapse_user',
        POSTGRES_DB: 'synapse',
        MIN_FREE_MB: '1',
        STUB_STATE: state,
        ...extra,
    });
    const exec = (script, args, extra) => {
        const result = spawnSync('bash', [script, ...args], { encoding: 'utf8', env: env(extra) });
        return { ...result, text: `${result.stdout}${result.stderr}` };
    };
    return {
        root,
        stack,
        backups,
        state,
        backup: (extra = {}) => exec(BACKUP, [], extra),
        restoreCheck: (dir, extra = {}) => exec(RESTORE_CHECK, [dir], extra),
        calls: () =>
            fs.existsSync(path.join(state, 'calls.log'))
                ? fs.readFileSync(path.join(state, 'calls.log'), 'utf8').split('\n').filter(Boolean)
                : [],
        clearCalls: () => fs.rmSync(path.join(state, 'calls.log'), { force: true }),
        entries: () => (fs.existsSync(backups) ? fs.readdirSync(backups).sort() : []),
        finished: () =>
            fs.existsSync(backups)
                ? fs
                      .readdirSync(backups)
                      .filter((n) => STAMP.test(n))
                      .sort()
                : [],
        /** A directory under the backup root, last changed `days` ago. */
        old(name, files, days = 30) {
            const dir = path.join(backups, name);
            fs.mkdirSync(dir, { recursive: true });
            for (const file of files) fs.writeFileSync(path.join(dir, file), 'x\n');
            const when = new Date(Date.now() - days * DAY);
            fs.utimesSync(dir, when, when);
            return dir;
        },
    };
};

const mode = (file) => (fs.statSync(file).mode & 0o777).toString(8);

test('a backup holds every database, the roles, the volumes and the configuration, readable by its owner only', () => {
    const w = world();
    // The backup root as the script before this one left it: open to every
    // local user, with the server's secrets inside.
    fs.mkdirSync(w.backups, { recursive: true });
    fs.chmodSync(w.backups, 0o755);
    const result = w.backup();
    assert.equal(result.status, 0, result.text);

    const [stamp, ...others] = w.finished();
    assert.deepEqual(others, []);
    assert.deepEqual(w.entries(), [stamp], 'no unfinished directory is left');
    const dir = path.join(w.backups, stamp);
    assert.deepEqual(fs.readdirSync(dir).sort(), [
        'MANIFEST.txt',
        'SHA256SUMS',
        'config-.env',
        'config-docker-compose.yml',
        'config-synapse_homeserver.yaml',
        'db-blackout_api.dump',
        'db-metabase.dump',
        'db-spatial.dump',
        'db-synapse.dump',
        'globals.sql',
        'volume-blackout-synapse-data.tgz',
        'volume-blackout-synapse-media.tgz',
    ]);
    // The API's database is in it, not only POSTGRES_DB.
    assert.match(
        fs.readFileSync(path.join(dir, 'db-blackout_api.dump'), 'utf8'),
        /fake dump of blackout_api/
    );
    assert.match(fs.readFileSync(path.join(dir, 'globals.sql'), 'utf8'), /CREATE ROLE blackout/);
    const manifest = fs.readFileSync(path.join(dir, 'MANIFEST.txt'), 'utf8');
    assert.match(manifest, /^databases=blackout_api metabase spatial synapse$/m);
    assert.match(manifest, /^encrypted=no$/m);
    assert.match(manifest, /^image_api=blackout-api:hono sha256:api$/m);
    assert.match(result.text, /NOTE: this backup is not encrypted/);

    // The signing key is in the data volume's archive.
    const listing = spawnSync('tar', ['tzf', path.join(dir, 'volume-blackout-synapse-data.tgz')], {
        encoding: 'utf8',
    }).stdout;
    assert.match(listing, /example\.test\.signing\.key/);

    // Nobody but the owner can read any of it.
    assert.equal(mode(w.backups), '700');
    assert.equal(mode(dir), '700');
    for (const file of fs.readdirSync(dir)) assert.equal(mode(path.join(dir, file)), '600', file);

    // Its own checksums hold.
    assert.equal(
        spawnSync('sha256sum', ['--check', '--quiet', 'SHA256SUMS'], { cwd: dir }).status,
        0
    );

    // It read from the stack and changed nothing in it.
    for (const call of w.calls()) assert.doesNotMatch(call, NEVER, call);
    const runs = w.calls().filter((c) => c.startsWith('run '));
    assert.equal(runs.length, 2);
    for (const run of runs) {
        assert.match(run, /--network none/);
        assert.match(run, /-v blackout-synapse-(data|media):\/from:ro /);
        assert.match(run, / postgis\/postgis:16-3\.4-alpine tar /, 'an image already on the host');
    }
});

test('a dump that fails leaves no finished backup and deletes nothing', () => {
    const w = world();
    const earlier = w.old('20261001T000000Z', ['SHA256SUMS', 'MANIFEST.txt']);
    fs.writeFileSync(path.join(w.state, 'fail-dump-spatial'), '');

    const result = w.backup();
    assert.notEqual(result.status, 0);
    assert.deepEqual(w.finished(), ['20261001T000000Z'], 'nothing new looks like a backup');
    assert.equal(
        w.entries().filter((n) => n.endsWith('.incomplete')).length,
        1,
        'the unfinished run is left to look at'
    );
    assert.ok(fs.existsSync(earlier), 'the older backup was not removed by a run that failed');
    assert.doesNotMatch(result.text, /Backup complete/);
});

test('a dump that cannot be read back is not kept as a backup', () => {
    const w = world();
    // pg_dump "succeeds" and writes something pg_restore cannot list.
    const stub = path.join(w.root, 'bin', 'docker');
    fs.writeFileSync(
        stub,
        fs
            .readFileSync(stub, 'utf8')
            .replace('echo "PGDMP fake dump of $last"', 'echo "not an archive"')
    );
    const result = w.backup();
    assert.notEqual(result.status, 0);
    assert.match(result.text, /cannot be read back/);
    assert.deepEqual(w.finished(), []);
});

test('retention removes only old backups this script (or the one before it) made', () => {
    const w = world();
    const mine = w.old('20261001T000000Z', ['SHA256SUMS', 'MANIFEST.txt']);
    const previousScript = w.old('20261002T000000Z', ['SHA256SUMS', 'postgres.sql.gz']);
    const keep = [
        w.old('evidence', ['SHA256SUMS', 'MANIFEST.txt']),
        w.old('blackout-audit-20261125-164215', ['notes.txt']),
        w.old('20261003T000000Z', ['MANIFEST.txt']), // no checksums: not a finished backup
        w.old('20261004T000000Z', ['SHA256SUMS']), // nothing says it is a backup
        w.old('20261005T000000Z.incomplete', ['SHA256SUMS', 'MANIFEST.txt']),
        w.old('20261128T000000Z', ['SHA256SUMS', 'MANIFEST.txt'], 1), // recent
    ];
    fs.mkdirSync(path.join(mine, 'nested'));
    const when = new Date(Date.now() - 30 * DAY);
    fs.utimesSync(mine, when, when);

    // Kept forever when retention is off.
    const fixtures = new Set(w.finished());
    assert.equal(w.backup({ RETENTION_DAYS: '0' }).status, 0);
    assert.ok(fs.existsSync(mine) && fs.existsSync(previousScript));
    // That run's own backup out of the way (the next one may be named for the same second).
    for (const name of w.finished().filter((n) => !fixtures.has(n))) {
        fs.rmSync(path.join(w.backups, name), { recursive: true });
    }

    const result = w.backup();
    assert.equal(result.status, 0, result.text);
    assert.equal(fs.existsSync(mine), false);
    assert.equal(fs.existsSync(previousScript), false);
    for (const dir of keep) assert.ok(fs.existsSync(dir), dir);
    assert.equal(w.finished().length, 4, 'the three kept stamped directories and the new backup');
});

test('it refuses a backup root that could be anywhere, a directory that is not the stack, and a full disk', () => {
    const w = world();
    const earlier = w.old('20261001T000000Z', ['SHA256SUMS', 'MANIFEST.txt']);
    // A name that exists nowhere: if the check under test ever let it through,
    // the script would make an empty directory of that name and nothing else.
    // Never a real system path here; this may run as root.
    const shallow = `/blackout-backup-test-${process.pid}-${Date.now()}`;
    for (const [extra, message] of [
        [{ BACKUP_ROOT: shallow }, /at least two levels deep/],
        [{ BACKUP_ROOT: 'backups' }, /at least two levels deep/],
        [{ STACK_DIR: w.root }, /no docker-compose\.yml/],
        [{ POSTGRES_USER: '' }, /POSTGRES_USER is not set/],
        [{ RETENTION_DAYS: 'two weeks' }, /whole numbers/],
        [{ MIN_FREE_MB: '-1' }, /whole numbers/],
        [{ MIN_FREE_MB: '999999999999' }, /Nothing was written and nothing was deleted/],
        [{ BACKUP_VOLUMES: `${w.root}/a-host-path` }, /not one this script will mount/],
        // A name that is not a volume: mounting it would create an empty one.
        [
            { BACKUP_VOLUMES: 'blackout-synapse-data blackout-synapse-medai' },
            /no volume named 'blackout-synapse-medai'/,
        ],
    ]) {
        const result = w.backup(extra);
        assert.notEqual(result.status, 0, JSON.stringify(extra));
        assert.match(result.text, message, JSON.stringify(extra));
    }
    assert.equal(fs.existsSync(shallow), false, 'nothing was created at the refused root');
    assert.equal(
        w.calls().some((c) => c.startsWith('run ')),
        false,
        'no container was started, so no volume was created by mounting one'
    );
    assert.ok(fs.existsSync(earlier));
    assert.deepEqual(w.finished(), ['20261001T000000Z']);

    // A database whose name is not a file name is a failure, not a skip.
    fs.writeFileSync(path.join(w.state, 'databases'), 'synapse\n../../etc\n');
    const result = w.backup();
    assert.notEqual(result.status, 0);
    assert.match(result.text, /cannot be used as a file name/);
    assert.deepEqual(w.finished(), ['20261001T000000Z']);
});

test(
    'with an age recipient, nothing in the backup can be read without the private key',
    { skip: !has('age') },
    () => {
        const w = world();
        const identity = path.join(w.root, 'backup-key.txt');
        const keygen = spawnSync('age-keygen', ['-o', identity], { encoding: 'utf8' });
        assert.equal(keygen.status, 0, keygen.stderr);
        const recipient = /age1[0-9a-z]+/.exec(
            `${keygen.stdout}${keygen.stderr}${fs.readFileSync(identity, 'utf8')}`
        )[0];
        const privateKey = /AGE-SECRET-KEY-\S+/.exec(fs.readFileSync(identity, 'utf8'))[0];

        // A private key where the public one belongs is refused, and not echoed.
        const wrong = w.backup({ BACKUP_AGE_RECIPIENT: privateKey });
        assert.notEqual(wrong.status, 0);
        assert.match(wrong.text, /must be an age public key/);
        assert.equal(wrong.text.includes(privateKey), false);

        const result = w.backup({ BACKUP_AGE_RECIPIENT: recipient });
        assert.equal(result.status, 0, result.text);
        assert.doesNotMatch(result.text, /not encrypted/);
        const dir = path.join(w.backups, w.finished()[0]);
        const files = fs.readdirSync(dir);
        assert.deepEqual(
            files.filter((f) => !f.endsWith('.age')).sort(),
            ['MANIFEST.txt', 'SHA256SUMS'],
            'everything else is encrypted, and no plain copy is left beside it'
        );
        assert.equal(files.filter((f) => f.endsWith('.age')).length, 10);
        for (const file of files) {
            const body = fs.readFileSync(path.join(dir, file));
            assert.equal(body.includes('the-secret-that-must-not-be-readable'), false, file);
            assert.equal(body.includes('fake dump of'), false, file);
        }
        assert.match(fs.readFileSync(path.join(dir, 'MANIFEST.txt'), 'utf8'), /^encrypted=age$/m);

        // The private key opens it.
        const opened = spawnSync('age', ['-d', '-i', identity, path.join(dir, 'config-.env.age')], {
            encoding: 'utf8',
        });
        assert.equal(opened.stdout, `${SECRET}\n`);

        // restore-check needs the key, and with it restores every database.
        const noKey = w.restoreCheck(dir, { RESTORE_CHECK_IMAGE: 'postgis/postgis:16-3.4-alpine' });
        assert.notEqual(noKey.status, 0);
        assert.match(noKey.text, /set BACKUP_AGE_IDENTITY/);
        const withKey = w.restoreCheck(dir, {
            RESTORE_CHECK_IMAGE: 'postgis/postgis:16-3.4-alpine',
            BACKUP_AGE_IDENTITY: identity,
        });
        assert.equal(withKey.status, 0, withKey.text);
        assert.match(withKey.text, /RESTORE CHECK PASSED/);
    }
);

test('restore-check restores into a container of its own, with no network, and removes it', () => {
    const w = world();
    assert.equal(w.backup().status, 0);
    const dir = path.join(w.backups, w.finished()[0]);
    const before = fs.readdirSync(dir).sort();
    w.clearCalls();

    // It will not guess the image.
    const noImage = w.restoreCheck(dir);
    assert.notEqual(noImage.status, 0);
    assert.match(noImage.text, /set RESTORE_CHECK_IMAGE/);
    assert.deepEqual(w.calls(), []);

    const result = w.restoreCheck(dir, { RESTORE_CHECK_IMAGE: 'postgis/postgis:16-3.4-alpine' });
    assert.equal(result.status, 0, result.text);
    assert.match(result.text, /RESTORE CHECK PASSED/);
    assert.deepEqual(
        fs.readFileSync(path.join(w.state, 'restored-databases'), 'utf8').trim().split('\n'),
        ['blackout_api', 'metabase', 'spatial', 'synapse']
    );
    assert.match(result.text, /volume-blackout-synapse-data\.tgz: [1-9]\d* entries/);

    const calls = w.calls();
    const [start] = calls.filter((c) => c.startsWith('run '));
    assert.match(
        start,
        /^run -d --rm --network none --name (blackout-restore-check-\d+) -e POSTGRES_HOST_AUTH_METHOD=trust postgis\/postgis:16-3\.4-alpine$/
    );
    const name = /--name (\S+)/.exec(start)[1];
    // Every other call is inside that one container, and it is removed at the end.
    for (const call of calls.filter((c) => c !== start)) {
        assert.match(call, new RegExp(`^(exec -i ${name} |rm -f -v ${name}$)`), call);
    }
    assert.equal(calls.at(-1), `rm -f -v ${name}`);
    assert.equal(fs.existsSync(path.join(w.state, 'containers', name)), false);
    // The stack was not touched, and neither was the backup.
    assert.equal(
        calls.some((c) => c.startsWith('compose')),
        false
    );
    assert.deepEqual(fs.readdirSync(dir).sort(), before);
});

test('restore-check fails on a changed file, on a dump that does not restore, and on a directory that is not a backup', () => {
    const w = world();
    assert.equal(w.backup().status, 0);
    const dir = path.join(w.backups, w.finished()[0]);
    const image = { RESTORE_CHECK_IMAGE: 'postgis/postgis:16-3.4-alpine' };

    assert.match(w.restoreCheck(w.stack, image).text, /is not a finished backup/);
    assert.notEqual(w.restoreCheck(path.join(w.backups, 'missing'), image).status, 0);

    // Changed after the backup was written: stopped before anything is started.
    const dump = path.join(dir, 'db-spatial.dump');
    const original = fs.readFileSync(dump);
    fs.writeFileSync(dump, 'not an archive\n');
    w.clearCalls();
    let result = w.restoreCheck(dir, image);
    assert.notEqual(result.status, 0);
    assert.match(result.text, /does not match SHA256SUMS/);
    assert.deepEqual(w.calls(), []);

    // Written broken in the first place (the checksums agree with it).
    spawnSync('bash', ['-c', 'sha256sum -- * > SHA256SUMS.new && mv SHA256SUMS.new SHA256SUMS'], {
        cwd: dir,
    });
    spawnSync('bash', ['-c', "sed -i '/SHA256SUMS/d' SHA256SUMS"], { cwd: dir });
    result = w.restoreCheck(dir, image);
    assert.notEqual(result.status, 0);
    assert.match(result.text, /spatial did not restore/);
    assert.match(result.text, /RESTORE CHECK FAILED/);
    assert.doesNotMatch(result.text, /RESTORE CHECK PASSED/);
    // The other databases were still tried, and the container is gone.
    assert.match(result.text, /restoring synapse/);
    assert.match(w.calls().at(-1), /^rm -f -v blackout-restore-check-\d+$/);

    fs.writeFileSync(dump, original);

    // A volume archive that is not an archive.
    fs.writeFileSync(path.join(dir, 'volume-blackout-synapse-media.tgz'), 'not an archive\n');
    spawnSync(
        'bash',
        ['-c', "sha256sum -- * | sed '/SHA256SUMS/d' > ../sums && mv ../sums SHA256SUMS"],
        {
            cwd: dir,
        }
    );
    result = w.restoreCheck(dir, image);
    assert.notEqual(result.status, 0);
    assert.match(result.text, /volume-blackout-synapse-media\.tgz cannot be read as an archive/);
    assert.doesNotMatch(result.text, /RESTORE CHECK PASSED/);
});

// Against two real servers (one to back up, one to restore into):
//   BLACKOUT_TEST_PG='{"host":"127.0.0.1","port":5544,"user":"...","password":"...","restorePort":5545}'
const realPg = process.env.BLACKOUT_TEST_PG ? JSON.parse(process.env.BLACKOUT_TEST_PG) : null;
test(
    'with real servers: every database is dumped, restored elsewhere and reported',
    { skip: !realPg },
    () => {
        const w = world();
        const real = {
            POSTGRES_USER: realPg.user,
            STUB_PG_HOST: realPg.host,
            STUB_PG_PORT: String(realPg.port),
            STUB_PG_PASSWORD: realPg.password,
            STUB_PG2_PORT: String(realPg.restorePort),
        };
        const result = w.backup(real);
        assert.equal(result.status, 0, result.text);
        const dir = path.join(w.backups, w.finished()[0]);
        const manifest = fs.readFileSync(path.join(dir, 'MANIFEST.txt'), 'utf8');
        const databases = /^databases=(.*)$/m.exec(manifest)[1].split(' ');
        assert.ok(databases.includes('blackout_api') && databases.includes('synapse'), manifest);
        assert.equal(
            fs.readFileSync(path.join(dir, 'db-blackout_api.dump')).subarray(0, 5).toString(),
            'PGDMP'
        );

        const check = w.restoreCheck(dir, {
            ...real,
            RESTORE_CHECK_IMAGE: 'postgis/postgis:16-3.4-alpine',
        });
        assert.equal(check.status, 0, check.text);
        assert.match(check.text, /blackout_api: \d+ tables; migrations applied: \d+, last \d+_\w+/);
        assert.match(check.text, /RESTORE CHECK PASSED/);
        console.log(check.stdout);
    }
);
