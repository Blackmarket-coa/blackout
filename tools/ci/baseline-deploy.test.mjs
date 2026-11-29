// infra/single-server-baseline/deploy.sh, run against a stand-in `docker`
// (fixtures/stub-docker.sh) and a throwaway git repository.
//
// What it replaced reset the checkout to origin/develop, built over the tags
// the stack runs, and force-recreated five services, with no question asked.
// These tests pin what the script must never do and what each command changes.
// docs/security/release-controls-2026-11-29.md

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = path.join(repoRoot, 'infra/single-server-baseline/deploy.sh');
const STUB = path.join(repoRoot, 'tools/ci/fixtures/stub-docker.sh');
const realGit = spawnSync('bash', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();

const sh = (cwd, command) => {
    const result = spawnSync('bash', ['-c', command], { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, `${command}\n${result.stderr}`);
    return result.stdout.trim();
};

// Every throwaway directory a test made, removed when the file is done.
const roots = [];
process.on('exit', () => {
    for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
});

/** A repository shaped like this one where the script looks, a stack directory, and stubs on PATH. */
const world = ({ frozenClock = false } = {}) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'baseline-deploy-'));
    roots.push(root);
    const repo = path.join(root, 'repo');
    const infra = path.join(root, 'infra');
    const state = path.join(root, 'state');
    const bin = path.join(root, 'bin');
    for (const dir of [repo, infra, state, bin]) fs.mkdirSync(dir, { recursive: true });

    // `docker` is the stub. `git` is the real one, with every call written down.
    fs.copyFileSync(STUB, path.join(bin, 'docker'));
    fs.chmodSync(path.join(bin, 'docker'), 0o755);
    fs.writeFileSync(
        path.join(bin, 'git'),
        `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >>"${state}/git.log"\nexec "${realGit}" "$@"\n`,
        { mode: 0o755 }
    );

    // Every switch in the same second, when a test needs that.
    if (frozenClock) {
        fs.writeFileSync(path.join(bin, 'date'), '#!/usr/bin/env bash\necho 20261129T000000Z\n', {
            mode: 0o755,
        });
    }

    const write = (file, body) => {
        fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
        fs.writeFileSync(path.join(repo, file), body);
    };
    write('MARKER', 'committed\n');
    write('apps/blackout-client/Dockerfile', 'FROM scratch\n');
    write('apps/blackout-server/docker/Dockerfile', 'FROM scratch\n');
    write('apps/blackout-server/MARKER', 'committed synapse\n');
    write('infra/single-server-baseline/Dockerfile.blackout-api-hono', 'FROM scratch\n');
    write('packages/api/src/db/migrations/001_one.sql', 'SELECT 1;\n');
    write('packages/api/src/db/migrations/007_seven.up.sql', 'SELECT 1;\n');
    write('packages/api/src/db/migrations/007_seven.down.sql', 'SELECT 1;\n');
    sh(repo, 'git init -q -b develop . && git add -A');
    sh(repo, 'git -c user.name=t -c user.email=t@example.test commit -q -m first');
    const first = sh(repo, 'git rev-parse HEAD');
    write('packages/api/src/db/migrations/008_eight.up.sql', 'SELECT 1;\n');
    write('packages/api/src/db/migrations/008_eight.down.sql', 'SELECT 1;\n');
    write('MARKER', 'second commit\n');
    sh(repo, 'git add -A');
    sh(repo, 'git -c user.name=t -c user.email=t@example.test commit -q -m second');
    const second = sh(repo, 'git rev-parse HEAD');

    // The checkout as the handoff found the production one: on another commit
    // than the one being deployed, with uncommitted and untracked work in it.
    sh(repo, `git checkout -q ${first}`);
    fs.writeFileSync(path.join(repo, 'MARKER'), 'uncommitted work\n');
    fs.writeFileSync(path.join(repo, 'untracked.txt'), 'not in git\n');

    const run = (...args) => {
        const result = spawnSync('bash', [SCRIPT, ...args], {
            encoding: 'utf8',
            env: {
                PATH: `${bin}:${process.env.PATH}`,
                HOME: root,
                REPO_DIR: repo,
                INFRA_DIR: infra,
                STUB_STATE: state,
                TMPDIR: root,
                HEALTH_TIMEOUT_SECONDS: '2',
                HEALTH_POLL_SECONDS: '1',
            },
        });
        return { ...result, text: `${result.stdout}${result.stderr}` };
    };
    const lines = (file) =>
        fs.existsSync(path.join(state, file))
            ? fs.readFileSync(path.join(state, file), 'utf8').split('\n').filter(Boolean)
            : [];
    const key = (ref) => ref.replace(/[/:]/g, '_');
    return {
        root,
        repo,
        infra,
        state,
        first,
        second,
        run,
        short: (sha) => sha.slice(0, 12),
        dockerCalls: () => lines('calls.log'),
        gitCalls: () => lines('git.log'),
        clearCalls: () => {
            for (const file of ['calls.log', 'git.log'])
                fs.rmSync(path.join(state, file), { force: true });
        },
        imageId: (ref) => {
            const file = path.join(state, 'images', key(ref));
            return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
        },
        addImage: (ref, id) => {
            fs.mkdirSync(path.join(state, 'images'), { recursive: true });
            fs.writeFileSync(path.join(state, 'images', key(ref)), id);
        },
        /** A running container of `service`, created from image name `ref`. */
        runContainer(service, ref, id) {
            this.addImage(ref, id);
            fs.mkdirSync(path.join(state, 'containers'), { recursive: true });
            fs.writeFileSync(path.join(state, 'containers', service), `${ref} ${id} healthy\n`);
        },
        container: (service) => {
            const [ref, id, health] = fs
                .readFileSync(path.join(state, 'containers', service), 'utf8')
                .trim()
                .split(' ');
            return { ref, id, health };
        },
        /** What `migrate status` in the running API prints: these ids applied. */
        applied: (ids, exit = 0) => {
            fs.writeFileSync(
                path.join(state, 'migrate-status.txt'),
                [`Applied: ${ids.length}, Pending: 0`]
                    .concat(ids.map((id) => `  [x] ${id} (2026-11-29T00:00:00.000Z)`))
                    .join('\n') + '\n'
            );
            fs.writeFileSync(path.join(state, 'migrate-status.exit'), String(exit));
        },
        contextOf: (ref) => fs.readFileSync(path.join(state, `context-${key(ref)}`), 'utf8'),
        history: () =>
            fs.existsSync(path.join(infra, 'deploy-history.log'))
                ? fs
                      .readFileSync(path.join(infra, 'deploy-history.log'), 'utf8')
                      .split('\n')
                      .filter(Boolean)
                : [],
        checkout: () => ({
            head: sh(repo, `${realGit} rev-parse HEAD`),
            status: sh(repo, `${realGit} status --porcelain`),
            marker: fs.readFileSync(path.join(repo, 'MARKER'), 'utf8'),
            untracked: fs.existsSync(path.join(repo, 'untracked.txt')),
        }),
    };
};

/** Calls that would change something that runs, or the host's images. */
const changing = (calls) =>
    calls.filter((c) => /^(tag|build|compose (up|exec -T reverse-proxy))/.test(c));
// As a command word, not as a flag: `docker compose run --rm` removes only the
// one-off container it started.
const NEVER =
    /(?<![-\w])(pull|down|prune|rm|rmi|kill|restart|stop|volume|system)\b|--force-recreate|--remove-orphans/;

test('it refuses anything that is not a commit id, and says it will not fetch', () => {
    const w = world();
    for (const args of [
        [],
        ['deploy'],
        ['build'],
        ['build', '--commit'],
        ['build', '--commit', 'develop'],
        ['build', '--commit', 'origin/develop'],
        ['build', '--commit', 'HEAD'],
        ['build', '--commit', 'abc'],
        // Resolves, and is still too short to name a commit for good.
        ['build', '--commit', w.second.slice(0, 5)],
        ['build', '--commit', `${w.second}0`],
        ['build', '--commit', w.second.toUpperCase()],
        ['build', '--commit', 'deadbeefdeadbeef'],
        ['build', '--commit', w.second, '--services', 'api postgres'],
        ['build', '--commit', w.second, '--force'],
        ['promote', '--commit', w.second],
        ['rollback'],
    ]) {
        const result = w.run(...args);
        assert.notEqual(result.status, 0, args.join(' '));
    }
    assert.match(w.run('build', '--commit', 'develop').text, /takes a commit id/);
    assert.match(w.run('build', '--commit', 'deadbeefdeadbeef').text, /does not fetch/);
    assert.deepEqual(w.dockerCalls(), [], 'docker was never called');
});

test('build exports the named commit and leaves a dirty, divergent checkout exactly as it was', () => {
    const w = world();
    const before = w.checkout();
    assert.equal(before.head, w.first, 'the checkout is on another commit than the one deployed');
    assert.match(before.status, /M MARKER/);

    const result = w.run('build', '--commit', w.second);
    assert.equal(result.status, 0, result.text);
    assert.deepEqual(
        w.checkout(),
        before,
        'HEAD, the uncommitted change and the untracked file are untouched'
    );

    // git was only read from.
    const verbs = new Set(w.gitCalls().map((call) => call.replace(/^-C \S+ /, '').split(' ')[0]));
    assert.deepEqual([...verbs].sort(), ['archive', 'rev-parse']);

    // The three images, tagged by commit, built from the commit's files.
    const short = w.short(w.second);
    const builds = w.dockerCalls().filter((c) => c.startsWith('build'));
    assert.equal(builds.length, 3);
    for (const tag of [
        `blackout-frontend:${short}`,
        `blackout-api:hono-${short}`,
        `blackout-synapse:${short}`,
    ]) {
        const build = builds.find((c) => c.includes(`-t ${tag} `));
        assert.ok(build, tag);
        assert.match(
            build,
            new RegExp(`--label org\\.opencontainers\\.image\\.revision=${w.second}`)
        );
        assert.ok(w.imageId(tag));
    }
    assert.match(
        builds.find((c) => c.includes('blackout-api:hono-')),
        new RegExp(`--build-arg BLACKOUT_BUILD_COMMIT=${w.second}`)
    );
    const context = w.contextOf(`blackout-frontend:${short}`);
    assert.match(context, /^second commit$/m, 'the commit, not the checkout');
    assert.doesNotMatch(context, /uncommitted work|untracked\.txt/);
    assert.ok(!context.split('\n')[0].startsWith(w.repo), 'built outside the checkout');
    assert.match(w.contextOf(`blackout-synapse:${short}`), /^committed synapse$/m);

    // Nothing running was touched, and the export was cleaned up.
    assert.deepEqual(
        w.dockerCalls().filter((c) => !c.startsWith('build')),
        []
    );
    assert.deepEqual(
        fs.readdirSync(w.root).filter((name) => name.startsWith('blackout-build-')),
        []
    );
    assert.match(result.text, /Nothing that runs has changed/);

    // One service only, by abbreviated id.
    w.clearCalls();
    assert.equal(w.run('build', '--commit', w.second.slice(0, 9), '--services', 'api').status, 0);
    assert.equal(w.dockerCalls().length, 1);
    assert.match(w.dockerCalls()[0], /-t blackout-api:hono-/);
});

test('plan changes nothing and says what promote would refuse', () => {
    const w = world();
    const short = w.short(w.second);
    w.runContainer('api', 'blackout-api:hono', 'sha256:old-api');
    w.applied(['001_one', '007_seven']);

    // Not built yet.
    let result = w.run('plan', '--commit', w.second, '--services', 'api');
    assert.equal(result.status, 3);
    assert.match(result.text, /NOT BUILT/);

    w.addImage(`blackout-api:hono-${short}`, 'sha256:new-api');
    w.clearCalls();
    result = w.run('plan', '--commit', w.second, '--services', 'api');
    assert.equal(result.status, 3, result.text);
    assert.match(result.text, /the candidate applies these when it starts:\s+008_eight/);
    assert.match(result.text, /BLOCKED: pass --allow-migrations/);
    assert.deepEqual(changing(w.dockerCalls()), []);
    assert.deepEqual(w.history(), []);

    // The same commit against a database that already has 008: nothing pending.
    w.applied(['001_one', '007_seven', '008_eight']);
    result = w.run('plan', '--commit', w.second, '--services', 'api');
    assert.equal(result.status, 0, result.text);
    assert.match(result.text, /migrations: none pending/);

    // An older commit against that database: it would not start, whatever is passed.
    w.addImage(`blackout-api:hono-${w.short(w.first)}`, 'sha256:older-api');
    for (const extra of [[], ['--allow-migrations']]) {
        result = w.run('plan', '--commit', w.first, '--services', 'api', ...extra);
        assert.equal(result.status, 3, result.text);
        assert.match(result.text, /the database has migrations this commit does not:\s+008_eight/);
        assert.match(result.text, /refuses to start/);
    }

    // The database's state cannot be read: unknown is not "none".
    fs.rmSync(path.join(w.state, 'migrate-status.txt'));
    result = w.run('plan', '--commit', w.second, '--services', 'api');
    assert.equal(result.status, 3);
    assert.match(result.text, /could not read the database's state/);
    assert.equal(
        w.run('plan', '--commit', w.second, '--services', 'api', '--allow-migrations').status,
        0
    );

    // `migrate status` exiting non-zero with a full listing (drift, or a
    // database ahead of the running build) is still a listing.
    w.applied(['001_one', '007_seven', '008_eight'], 4);
    assert.equal(w.run('plan', '--commit', w.second, '--services', 'api').status, 0);

    // A service that is not running has no tag to move.
    result = w.run('plan', '--commit', w.second, '--services', 'frontend');
    assert.equal(result.status, 3);
    assert.deepEqual(changing(w.dockerCalls()), []);
});

test('promote is a dry run until --yes, then switches the named service alone and keeps the old image', () => {
    const w = world();
    const short = w.short(w.second);
    w.runContainer('api', 'blackout-api:hono', 'sha256:old-api');
    w.runContainer('frontend', 'blackout-frontend:stable', 'sha256:old-frontend');
    w.applied(['001_one', '007_seven']);
    w.addImage(`blackout-api:hono-${short}`, 'sha256:new-api');

    // Refused: a pending migration nobody asked for.
    let result = w.run('promote', '--commit', w.second, '--services', 'api', '--yes');
    assert.notEqual(result.status, 0);
    assert.match(result.text, /Nothing was changed/);
    assert.deepEqual(changing(w.dockerCalls()), []);
    assert.equal(w.container('api').id, 'sha256:old-api');

    // Allowed, but not confirmed: still nothing.
    result = w.run('promote', '--commit', w.second, '--services', 'api', '--allow-migrations');
    assert.equal(result.status, 0, result.text);
    assert.match(result.text, /This was a dry run\. Nothing was changed/);
    assert.deepEqual(changing(w.dockerCalls()), []);
    assert.deepEqual(w.history(), []);

    w.clearCalls();
    result = w.run(
        'promote',
        '--commit',
        w.second,
        '--services',
        'api',
        '--allow-migrations',
        '--yes'
    );
    assert.equal(result.status, 0, result.text);

    // The API runs the new image, under the name the stack already used.
    assert.deepEqual(w.container('api'), {
        ref: 'blackout-api:hono',
        id: 'sha256:new-api',
        health: 'healthy',
    });
    // The image it ran before is kept, and written down with what was applied.
    const [entry] = w.history();
    assert.match(entry, / service=api ref=blackout-api:hono from=sha256:old-api /);
    assert.match(entry, new RegExp(` to=sha256:new-api commit=${w.second} migrations=008_eight$`));
    const kept = / kept=(\S+)/.exec(entry)[1];
    assert.match(kept, /^blackout-api:rollback-\d{8}T\d{6}Z(-\d+)?$/);
    assert.equal(w.imageId(kept), 'sha256:old-api');
    // Only that service was recreated, without its dependencies.
    const calls = w.dockerCalls();
    assert.deepEqual(
        calls.filter((c) => c.startsWith('compose up')),
        ['compose up -d --no-deps api']
    );
    assert.equal(w.container('frontend').id, 'sha256:old-frontend');
    for (const call of calls) assert.doesNotMatch(call, NEVER, call);
    // The proxy is left alone unless asked.
    assert.equal(
        calls.some((c) => c.includes('reverse-proxy')),
        false
    );
    assert.match(result.text, /nginx -s reload/);

    // Promoting what already runs does nothing.
    w.clearCalls();
    w.applied(['001_one', '007_seven', '008_eight']);
    result = w.run('promote', '--commit', w.second, '--services', 'api', '--yes');
    assert.equal(result.status, 0, result.text);
    assert.match(result.text, /no change: this image is already running/);
    assert.deepEqual(
        w.dockerCalls().filter((c) => /^(tag|compose up)/.test(c)),
        []
    );
    assert.equal(w.history().length, 1);
});

test('--reload-proxy checks the proxy configuration, then reloads it; nothing is recreated', () => {
    const w = world();
    const short = w.short(w.second);
    w.runContainer('frontend', 'blackout-frontend:stable', 'sha256:old-frontend');
    w.addImage(`blackout-frontend:${short}`, 'sha256:new-frontend');
    const result = w.run(
        'promote',
        '--commit',
        w.second,
        '--services',
        'frontend',
        '--reload-proxy',
        '--yes'
    );
    assert.equal(result.status, 0, result.text);
    const proxy = w.dockerCalls().filter((c) => c.includes('reverse-proxy'));
    assert.deepEqual(proxy, [
        'compose exec -T reverse-proxy nginx -t',
        'compose exec -T reverse-proxy nginx -s reload',
    ]);
    // The frontend has no migrations to ask about.
    assert.equal(
        w.dockerCalls().some((c) => c.includes('migrate:status')),
        false
    );
});

test('a service that does not come up healthy is left as it is: no automatic rollback', () => {
    const w = world();
    const short = w.short(w.second);
    w.runContainer('api', 'blackout-api:hono', 'sha256:old-api');
    w.applied(['001_one', '007_seven', '008_eight']);
    w.addImage(`blackout-api:hono-${short}`, 'sha256:new-api');
    fs.writeFileSync(path.join(w.state, 'health-after-up'), 'unhealthy');

    const result = w.run(
        'promote',
        '--commit',
        w.second,
        '--services',
        'api',
        '--reload-proxy',
        '--yes'
    );
    assert.equal(result.status, 1);
    assert.match(result.text, /did not come up healthy/);
    assert.match(result.text, /Nothing was rolled back/);
    assert.match(result.text, /rollback --services api/);
    assert.equal(w.container('api').id, 'sha256:new-api', 'still the new image');
    assert.equal(w.dockerCalls().filter((c) => c.startsWith('compose up')).length, 1);
    assert.equal(
        w.dockerCalls().some((c) => c.includes('reverse-proxy')),
        false,
        'the proxy is not reloaded after a failure'
    );
});

test('rollback points a service back at the kept image, and stops at a migration it cannot undo', () => {
    const w = world();
    const short = w.short(w.second);
    assert.notEqual(
        w.run('rollback', '--services', 'api', '--yes').status,
        0,
        'nothing promoted yet'
    );

    w.runContainer('api', 'blackout-api:hono', 'sha256:old-api');
    w.runContainer('frontend', 'blackout-frontend:stable', 'sha256:old-frontend');
    w.applied(['001_one', '007_seven']);
    w.addImage(`blackout-api:hono-${short}`, 'sha256:new-api');
    w.addImage(`blackout-frontend:${short}`, 'sha256:new-frontend');
    assert.equal(
        w.run(
            'promote',
            '--commit',
            w.second,
            '--services',
            'frontend api',
            '--allow-migrations',
            '--yes'
        ).status,
        0
    );
    assert.equal(w.container('api').id, 'sha256:new-api');
    assert.equal(w.container('frontend').id, 'sha256:new-frontend');

    // The frontend goes back: dry run first.
    w.clearCalls();
    let result = w.run('rollback', '--services', 'frontend');
    assert.equal(result.status, 0, result.text);
    assert.match(result.text, /This was a dry run/);
    assert.equal(w.container('frontend').id, 'sha256:new-frontend');
    result = w.run('rollback', '--services', 'frontend', '--yes');
    assert.equal(result.status, 0, result.text);
    assert.equal(w.container('frontend').id, 'sha256:old-frontend');
    assert.equal(w.container('frontend').ref, 'blackout-frontend:stable');
    assert.match(w.history().at(-1), / service=frontend .* to=sha256:old-frontend rollback=1$/);
    for (const call of w.dockerCalls()) assert.doesNotMatch(call, NEVER, call);

    // Asking again does not swing it forward to the image just left.
    const afterRollback = w.history().length;
    w.clearCalls();
    result = w.run('rollback', '--services', 'frontend', '--yes');
    assert.equal(result.status, 0, result.text);
    assert.match(result.text, /already runs/);
    assert.equal(w.container('frontend').id, 'sha256:old-frontend');
    assert.equal(w.history().length, afterRollback);
    assert.deepEqual(changing(w.dockerCalls()), []);

    // The API's promote applied a migration: the script will not go back over
    // it, and never runs a migration itself.
    w.clearCalls();
    result = w.run('rollback', '--services', 'api', '--yes');
    assert.notEqual(result.status, 0);
    assert.match(result.text, /the promote being undone applied: 008_eight/);
    assert.match(result.text, /BLOCKED: pass --schema-reverted/);
    assert.equal(w.container('api').id, 'sha256:new-api');
    assert.equal(
        w.dockerCalls().some((c) => /migrate:(up|down)|migrate (up|down)/.test(c)),
        false
    );
    result = w.run('rollback', '--services', 'api', '--schema-reverted', '--yes');
    assert.equal(result.status, 0, result.text);
    assert.equal(w.container('api').id, 'sha256:old-api');

    // A kept image that has been removed from the host: refused, nothing changed.
    const kept = / kept=(\S+)/.exec(
        w.history().find((line) => line.includes('service=frontend'))
    )[1];
    fs.rmSync(path.join(w.state, 'images', kept.replace(/[/:]/g, '_')));
    const beforeRefusal = w.history().length;
    w.clearCalls();
    result = w.run('rollback', '--services', 'frontend', '--yes');
    assert.notEqual(result.status, 0);
    assert.match(result.text, /no longer on this host/);
    assert.match(result.text, /Nothing was changed/);
    assert.equal(w.history().length, beforeRefusal);
    assert.deepEqual(changing(w.dockerCalls()), []);
});

test('switches in the same second keep their images under different names', () => {
    const w = world({ frozenClock: true });
    const short = w.short(w.second);
    w.runContainer('frontend', 'blackout-frontend:stable', 'sha256:old-frontend');
    w.addImage(`blackout-frontend:${short}`, 'sha256:new-frontend');
    assert.equal(
        w.run('promote', '--commit', w.second, '--services', 'frontend', '--yes').status,
        0
    );
    assert.equal(w.run('rollback', '--services', 'frontend', '--yes').status, 0);

    const kept = w.history().map((line) => / kept=(\S+)/.exec(line)[1]);
    assert.deepEqual(kept, [
        'blackout-frontend:rollback-20261129T000000Z',
        'blackout-frontend:rollback-20261129T000000Z-2',
    ]);
    assert.equal(
        w.imageId(kept[0]),
        'sha256:old-frontend',
        'what the promote kept is still that image'
    );
    assert.equal(w.imageId(kept[1]), 'sha256:new-frontend');
    assert.equal(w.container('frontend').id, 'sha256:old-frontend');

    // And a rollback asked for again still finds the image the promote kept.
    const result = w.run('rollback', '--services', 'frontend', '--yes');
    assert.equal(result.status, 0, result.text);
    assert.match(result.text, /already runs/);
    assert.equal(w.container('frontend').id, 'sha256:old-frontend');
});

test("plan asks the candidate image whether the stack's settings would let it start, and promote refuses if not", () => {
    const w = world();
    const short = w.short(w.second);
    w.runContainer('api', 'blackout-api:hono', 'sha256:old-api');
    w.applied(['001_one', '007_seven', '008_eight']);
    w.addImage(`blackout-api:hono-${short}`, 'sha256:new-api');
    const report = (build, fatal = []) =>
        fs.writeFileSync(
            path.join(w.state, 'env-check.txt'),
            [`Build: ${build}`, 'The API source reads 236 environment names.', '']
                .concat(`Boot validation: ${fatal.length} fatal, 0 warning(s).`)
                .concat(fatal.map((line) => `  FATAL  ${line}`))
                .join('\n') + '\n'
        );
    const plan = (...extra) => w.run('plan', '--commit', w.second, '--services', 'api', ...extra);

    // A commit from before the command existed: said, and not a reason to refuse.
    let result = plan();
    assert.equal(result.status, 0, result.text);
    assert.match(
        result.text,
        /environment: not checked \(the image that answered has no env:check/
    );

    // The candidate answers, and has nothing against the settings.
    report(w.second);
    result = plan();
    assert.equal(result.status, 0, result.text);
    assert.match(result.text, /environment: boot validation passes in the candidate/);
    // It was asked in a one-off container of the candidate, beside the running API.
    assert.ok(
        w
            .dockerCalls()
            .includes(
                'compose run --rm --no-deps -T api pnpm --silent --filter @blackout/api env:check'
            )
    );
    const asked = fs.readFileSync(path.join(w.state, 'env-check.calls'), 'utf8').trim().split('\n');
    assert.equal(asked.at(-1), `API_TAG=hono-${short}`);
    assert.deepEqual(changing(w.dockerCalls()), []);

    // The settings would stop it at boot: refused, whatever else is allowed.
    report(w.second, [
        'MAIL_PROVIDER must be set in production (resend, smtp).',
        'TRUSTED_PROXY_CIDRS: 1 entry is not an address',
    ]);
    fs.writeFileSync(path.join(w.state, 'env-check.exit'), '1');
    for (const extra of [[], ['--allow-migrations']]) {
        result = plan(...extra);
        assert.equal(result.status, 3, result.text);
        assert.match(
            result.text,
            /BLOCKED: with the stack's current settings this build refuses to start:/
        );
        assert.match(result.text, /^ +MAIL_PROVIDER must be set in production/m);
        assert.match(result.text, /^ +TRUSTED_PROXY_CIDRS: 1 entry/m);
    }
    w.clearCalls();
    result = w.run(
        'promote',
        '--commit',
        w.second,
        '--services',
        'api',
        '--allow-migrations',
        '--yes'
    );
    assert.notEqual(result.status, 0);
    assert.match(result.text, /Nothing was changed/);
    assert.deepEqual(changing(w.dockerCalls()), []);
    assert.equal(w.container('api').id, 'sha256:old-api');

    // The stack's files pin the image: the answer came from the running build,
    // so it says nothing about the candidate. Said, and not a reason to refuse.
    report(w.first, ['something only the old build minds']);
    result = plan();
    assert.equal(result.status, 0, result.text);
    assert.match(
        result.text,
        /environment: not checked\. The stack's files name the API image outright/
    );
    assert.doesNotMatch(result.text, /something only the old build minds/);

    // Only the API is asked.
    w.runContainer('frontend', 'blackout-frontend:stable', 'sha256:old-frontend');
    w.addImage(`blackout-frontend:${short}`, 'sha256:new-frontend');
    fs.rmSync(path.join(w.state, 'env-check.calls'));
    assert.equal(w.run('plan', '--commit', w.second, '--services', 'frontend').status, 0);
    assert.equal(fs.existsSync(path.join(w.state, 'env-check.calls')), false);
});

test('the script itself contains none of the commands that used to change the checkout or the whole stack', () => {
    const body = fs
        .readFileSync(SCRIPT, 'utf8')
        .split('\n')
        .filter((line) => !line.trim().startsWith('#'))
        .join('\n');
    for (const forbidden of [
        /git[^\n|]*\b(fetch|pull|reset|checkout|clean|stash|merge|rebase)\b/,
        /--force-recreate/,
        /docker (compose )?(pull|down)\b/,
        /\bprune\b/,
        /migrate:?(up|down)/,
    ]) {
        assert.doesNotMatch(body, forbidden);
    }
});

test('the legacy Python image is built only when asked for, and can never be switched to', () => {
    const w = world();
    // Not part of a default build (the earlier test counts three builds).
    const result = w.run('build', '--commit', w.second, '--services', 'legacy-api');
    assert.equal(result.status, 0, result.text);
    const builds = w.dockerCalls().filter((c) => c.startsWith('build'));
    assert.equal(builds.length, 2);
    assert.match(
        builds[0],
        /-f apps\/blackout-server\/services\/blackout-api\/Dockerfile -t blackout-api:stable /
    );
    assert.match(builds[1], /-f Dockerfile\.blackout-api-pg -t blackout-api:stable-pg /);
    for (const build of builds) {
        assert.match(
            build,
            new RegExp(`--label org\\.opencontainers\\.image\\.revision=${w.second}`)
        );
    }
    // The names the stack runs are untouched by it.
    assert.equal(w.imageId('blackout-api:hono'), undefined);

    w.clearCalls();
    for (const command of ['plan', 'promote']) {
        const refused = w.run(command, '--commit', w.second, '--services', 'legacy-api', '--yes');
        assert.notEqual(refused.status, 0, command);
        assert.match(refused.text, /can be built, not switched/);
    }
    assert.notEqual(w.run('rollback', '--services', 'legacy-api', '--yes').status, 0);
    assert.deepEqual(w.dockerCalls(), []);
});
