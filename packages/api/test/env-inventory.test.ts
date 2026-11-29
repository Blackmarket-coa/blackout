// `pnpm --filter @blackout/api env:check` (src/scripts/envInventory.ts): the
// environment names the API reads, found in its source, compared with the
// environment it runs in. It exists so an operator can check a deployed
// configuration without anyone printing it, so the one thing it must never do
// is print a value. docs/security/release-controls-2026-11-29.md

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { compareEnv, formatReport, scanEnvNames } from '../src/scripts/envInventory';

const apiDir = fileURLToPath(new URL('..', import.meta.url));

test('the scan finds the names the source reads, in each form the code uses', () => {
    const dir = mkdtempSync(join(tmpdir(), 'env-scan-'));
    mkdirSync(join(dir, 'nested', 'node_modules'), { recursive: true });
    writeFileSync(
        join(dir, 'a.ts'),
        [
            'const a = process.env.DATABASE_URL;',
            "const b = process.env['REDIS_URL'];",
            'export const read = (env: NodeJS.ProcessEnv = process.env) => env.LOG_HASH_SALT;',
            'const c = env["MAIL_PROVIDER"] ?? isSet(\'STEGO_KEY\', env);',
            '// not ours: a property that happens to be called env',
            'const d = c.env.KV_BINDING; const e = import.meta.env.VITE_THING;',
            '// too short to be a name, and lower case',
            'const f = process.env.AB; const g = process.env.lower_case;',
        ].join('\n')
    );
    writeFileSync(
        join(dir, 'nested', 'b.ts'),
        'const again = process.env.DATABASE_URL;\nconst dynamic = process.env[name];\nconst t = process.env[TIERS[tier]];\n'
    );
    writeFileSync(join(dir, 'nested', 'node_modules', 'dep.ts'), 'process.env.FROM_A_DEPENDENCY;');
    writeFileSync(
        join(dir, 'types.d.ts'),
        'declare const x: typeof process.env.FROM_A_DECLARATION;'
    );

    const scan = scanEnvNames(dir);
    assert.deepEqual([...scan.names.keys()].sort(), [
        'DATABASE_URL',
        'LOG_HASH_SALT',
        'MAIL_PROVIDER',
        'REDIS_URL',
        'STEGO_KEY',
    ]);
    assert.deepEqual(scan.names.get('DATABASE_URL'), ['a.ts', join('nested', 'b.ts')]);
    assert.deepEqual(scan.computed, [`${join('nested', 'b.ts')}:2`, `${join('nested', 'b.ts')}:3`]);
});

test('on the real source: the names boot validation and the deploy tooling depend on are all found', () => {
    const scan = scanEnvNames(join(apiDir, 'src'));
    for (const name of [
        'NODE_ENV',
        'DATABASE_URL',
        'BLACKOUT_DB_MODE',
        'BLACKOUT_DB_MIGRATE_ON_START',
        'BLACKOUT_DB_VERIFY_CHECKSUMS',
        'BLACKOUT_BACKGROUND_WORKERS_DISABLED',
        'BLACKOUT_BUILD_COMMIT',
        'JWT_SECRET_PRIMARY',
        'LOG_HASH_SALT',
        'CORS_ALLOWED_ORIGINS',
        'REDIS_URL',
        'MAIL_PROVIDER',
        'TRUSTED_PROXY_CIDRS',
        'TRUSTED_PROXY_HOPS',
        'INTERNAL_METRICS_TOKEN',
        'LINKED_ACCOUNT_ENCRYPTION_KEYS',
    ]) {
        assert.ok(scan.names.has(name), name);
    }
    assert.ok(scan.names.size > 200, `${scan.names.size} names`);
    assert.ok(scan.computed.length > 0, 'reads through a computed name are counted');
    for (const at of scan.computed) assert.match(at, /^[\w./-]+\.ts:\d+$/);
});

test('the comparison separates a typo from what the shell and the runtime set', () => {
    const comparison = compareEnv(
        ['DATABASE_URL', 'TRUSTED_PROXY_CIDRS', 'MAIL_PROVIDER'],
        [
            'DATABASE_URL',
            'TRUSTED_PROXY_CIDR',
            'PATH',
            'HOME',
            'HOSTNAME',
            'npm_config_user_agent',
            'LC_ALL',
            '_',
        ]
    );
    assert.deepEqual(comparison.unread, ['TRUSTED_PROXY_CIDR']);
    assert.deepEqual(comparison.unset, ['MAIL_PROVIDER', 'TRUSTED_PROXY_CIDRS']);
});

test('the report lists unset names only when asked', () => {
    const scan = {
        names: new Map([['MAIL_PROVIDER', ['services/mailer.ts']]]),
        computed: ['x.ts:3'],
    };
    const comparison = { unread: ['TYPO'], unset: ['MAIL_PROVIDER'] };
    const briefLines = formatReport({
        scan,
        comparison,
        fatal: ['one'],
        warnings: [],
        all: false,
        buildCommit: 'a'.repeat(40),
    });
    assert.equal(briefLines[0], `Build: ${'a'.repeat(40)}`, 'the first line names the build');
    const brief = briefLines.join('\n');
    assert.match(brief, /Boot validation: 1 fatal, 0 warning/);
    assert.match(brief, /FATAL {2}one/);
    assert.match(brief, /^ {2}TYPO$/m);
    assert.match(brief, /not set here: 1\./);
    assert.doesNotMatch(brief, /services\/mailer\.ts|x\.ts:3/);
    const full = formatReport({ scan, comparison, fatal: [], warnings: [], all: true }).join('\n');
    assert.match(full, /MAIL_PROVIDER {2}\(services\/mailer\.ts\)/);
    assert.match(full, /x\.ts:3/);
});

test('run in an environment full of secrets, it prints names and no value', () => {
    const marker = (label: string) => `VALUE-${label}-do-not-print-7f3a9c`;
    const env: NodeJS.ProcessEnv = {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NODE_ENV: 'production',
        BLACKOUT_DB_MODE: 'postgres',
        DATABASE_URL: `postgres://user:${marker('dbpass')}@db:5432/blackout_api`,
        JWT_SECRET_PRIMARY: `${marker('jwt')}-Aa1!Bb2@Cc3#Dd4$Ee5%Ff6^Gg7&Hh8*`,
        LOG_HASH_SALT: marker('salt'),
        REDIS_URL: `redis://:${marker('redis')}@cache:6379/0`,
        CORS_ALLOWED_ORIGINS: 'https://chat.example.test',
        INTERNAL_METRICS_TOKEN: marker('metrics'),
        LINKED_ACCOUNT_ENCRYPTION_KEYS: marker('keys'),
        STEGO_KEY: marker('stego'),
        MATRIX_BOT_TOKEN: marker('bot'),
        // A typo of a real name, holding something sensitive.
        JWT_SECRET_PRIMRY: marker('typo'),
        // Deliberately wrong, so validation has something to say about each.
        TRUSTED_PROXY_CIDRS: '172.18.0.0/33',
        BLACKOUT_BUILD_COMMIT: 'c0ffee'.repeat(6) + 'c0ff',
    };
    const run = (...args: string[]) =>
        spawnSync('npx', ['tsx', 'src/scripts/envInventory.ts', ...args], {
            cwd: apiDir,
            env,
            encoding: 'utf8',
        });

    for (const args of [[], ['--all']]) {
        const result = run(...args);
        const output = `${result.stdout}${result.stderr}`;
        assert.equal(result.status, 1, `validation is fatal here\n${output}`);
        assert.equal(result.stdout.split('\n')[0], `Build: ${'c0ffee'.repeat(6)}c0ff`);
        assert.doesNotMatch(output, /do-not-print-7f3a9c/, 'no value of any variable');
        assert.match(output, /FATAL {2}MAIL_PROVIDER must be set in production/);
        assert.match(output, /FATAL {2}TRUSTED_PROXY_CIDRS: 1 entry is not an address/);
        assert.match(output, /read nowhere in the API \(1\)/);
        assert.match(output, /^ {2}JWT_SECRET_PRIMRY$/m);
        assert.doesNotMatch(output, /^ {2}(PATH|HOME)$/m);
        if (args.includes('--all')) {
            assert.match(output, /^ {2}BLACKOUT_DB_MIGRATE_ON_START {2}\(/m);
            assert.match(output, /Reads through a computed name:/);
        } else {
            assert.match(output, /Pass --all to list them/);
            assert.doesNotMatch(output, /BLACKOUT_DB_MIGRATE_ON_START/);
        }
    }
});
