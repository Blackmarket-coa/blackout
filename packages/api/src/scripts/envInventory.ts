// CLI: which environment variables this API reads, taken from its own source,
// and how the environment it is being run in compares. Run it where the
// configuration is, which for a deployed stack is inside the API's container:
//
//   docker compose exec -T api pnpm --silent --filter @blackout/api env:check
//   pnpm --filter @blackout/api env:check -- --all     # also list every unset name
//
// It prints NAMES ONLY. No value of any variable is printed, compared with
// anything outside this process, or written anywhere. What it reports:
//   1. what boot validation (config/env.ts) would refuse or warn about here;
//   2. names set here that nothing in the API reads: a typo, or left over;
//   3. how many names the API reads that are not set here (the list with --all).
//
// The list of names is found by reading the source, so it is as complete as
// the patterns below: a read through a computed name (`process.env[name]`) is
// counted and located, not named.
//
// Exit codes: 0 = nothing fatal, 1 = boot validation has a fatal problem.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const NAME = '[A-Z][A-Z0-9_]{2,}';
// `process.env.NAME`, or `env.NAME` where `env` is the parameter many readers
// take (`env: NodeJS.ProcessEnv = process.env`); not `something.env.NAME`.
const DOTTED = new RegExp(`(?<![\\w.])(?:process\\.)?env\\.(${NAME})\\b`, 'g');
const BRACKETED = new RegExp(`(?<![\\w.])(?:process\\.)?env\\[\\s*['"](${NAME})['"]\\s*\\]`, 'g');
const IS_SET = new RegExp(`\\bisSet\\(\\s*['"](${NAME})['"]`, 'g');
const COMPUTED = /(?<![\w.])process\.env\[\s*[^'"\s\]]/g;

export interface EnvScan {
    /** Each name the source reads, with the files that read it. */
    names: Map<string, string[]>;
    /** `file:line` of each read through a computed name. */
    computed: string[];
}

const sourceFiles = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of readdirSync(dir).sort()) {
        const path = join(dir, entry);
        if (statSync(path).isDirectory()) {
            if (entry !== 'node_modules') out.push(...sourceFiles(path));
        } else if (entry.endsWith('.ts') && !entry.endsWith('.d.ts')) {
            out.push(path);
        }
    }
    return out;
};

/** Read every `.ts` file under `srcDir` and collect the environment names it reads. */
export const scanEnvNames = (srcDir: string): EnvScan => {
    const names = new Map<string, string[]>();
    const computed: string[] = [];
    for (const file of sourceFiles(srcDir)) {
        const rel = relative(srcDir, file);
        const text = readFileSync(file, 'utf8');
        for (const pattern of [DOTTED, BRACKETED, IS_SET]) {
            for (const match of text.matchAll(pattern)) {
                const readers = names.get(match[1]!) ?? [];
                if (!readers.includes(rel)) readers.push(rel);
                names.set(match[1]!, readers);
            }
        }
        for (const match of text.matchAll(COMPUTED)) {
            const line = text.slice(0, match.index).split('\n').length;
            computed.push(`${rel}:${line}`);
        }
    }
    return { names, computed };
};

// Set by the shell, the container runtime, Node or pnpm; not configuration.
const NOT_OURS = new Set([
    'PATH',
    'HOME',
    'HOSTNAME',
    'PWD',
    'OLDPWD',
    'SHLVL',
    'TERM',
    'USER',
    'LOGNAME',
    'SHELL',
    'LANG',
    'TZ',
    'INIT_CWD',
    'NODE',
    'NODE_VERSION',
    'NODE_PATH',
    'NODE_OPTIONS',
    'YARN_VERSION',
    'COLOR',
    'EDITOR',
    'TMPDIR',
]);
const NOT_OURS_PREFIXES = ['npm_', 'PNPM_', 'COREPACK_', 'LC_', 'TSX_', 'XDG_'];

export interface EnvComparison {
    /** Set in the environment, read nowhere in the source. */
    unread: string[];
    /** Read by the source, not set in the environment. */
    unset: string[];
}

/** Compare the names the source reads with the names present. Names in, names out. */
export const compareEnv = (read: Iterable<string>, present: Iterable<string>): EnvComparison => {
    const readSet = new Set(read);
    const presentSet = new Set(present);
    const ours = (name: string) =>
        !NOT_OURS.has(name) &&
        name !== '_' &&
        !NOT_OURS_PREFIXES.some((prefix) => name.startsWith(prefix));
    return {
        unread: [...presentSet].filter((name) => ours(name) && !readSet.has(name)).sort(),
        unset: [...readSet].filter((name) => !presentSet.has(name)).sort(),
    };
};

/** The report, as lines. Takes names and validation text only, so it cannot print a value. */
export const formatReport = (input: {
    scan: EnvScan;
    comparison: EnvComparison;
    fatal: string[];
    warnings: string[];
    all: boolean;
    /** The commit this build was made from, or `'unknown'` (config/env.ts, buildCommitOf). */
    buildCommit?: string;
}): string[] => {
    const { scan, comparison, fatal, warnings, all } = input;
    const lines = [
        // First, and in this form: deploy.sh reads it to know which build answered.
        `Build: ${input.buildCommit ?? 'unknown'}`,
        `The API source reads ${scan.names.size} environment names (${scan.computed.length} more reads use a computed name).`,
        '',
        `Boot validation: ${fatal.length} fatal, ${warnings.length} warning(s).`,
        ...fatal.map((line) => `  FATAL  ${line}`),
        ...warnings.map((line) => `  warn   ${line}`),
        '',
        `Set here and read nowhere in the API (${comparison.unread.length}): a typo, or left over.`,
        ...comparison.unread.map((name) => `  ${name}`),
        '',
        `Read by the API and not set here: ${comparison.unset.length}. Most are optional.` +
            (all ? '' : ' Pass --all to list them.'),
    ];
    if (all) {
        for (const name of comparison.unset) {
            lines.push(`  ${name}  (${scan.names.get(name)!.slice(0, 2).join(', ')})`);
        }
        lines.push('', 'Reads through a computed name:', ...scan.computed.map((at) => `  ${at}`));
    }
    return lines;
};

const isMain = process.argv[1]?.endsWith('envInventory.ts') ?? false;
if (isMain) {
    const srcDir = new URL('..', import.meta.url).pathname;
    const scan = scanEnvNames(srcDir);
    // Imported here, not at the top: the readers it calls cache what they read.
    const { buildCommitOf, validateEnv } = await import('../config/env');
    const validation = validateEnv();
    const report = formatReport({
        buildCommit: buildCommitOf(),
        scan,
        comparison: compareEnv(scan.names.keys(), Object.keys(process.env)),
        fatal: validation.fatal,
        warnings: validation.warnings,
        all: process.argv.includes('--all'),
    });
    for (const line of report) console.log(line);
    process.exitCode = validation.fatal.length > 0 ? 1 : 0;
}
