# Deploying, going back and backing up the single-server baseline (2026-11-29)

From the production-readiness handoff of 2026-11-25 (sections C and D:
backups and isolated recovery; pin the commit and image, no unintended
migrations, disable unsafe deploy entrypoints, keep a rollback image). That
handoff describes a server this repository cannot see. Everything below is
about the files in this repository, `infra/single-server-baseline` first;
whether the production host runs them as they are is for the operator to
say. **Nothing here was run on a server, and no Docker daemon was available:**
the scripts were run against a stand-in `docker` that records what it is
asked, and against two real PostgreSQL 16 servers for the database parts.

## Found

### The deploy script changed production without being asked to

`infra/single-server-baseline/deploy.sh`, as it was:

-   `git fetch origin develop && git reset --hard origin/develop` in the
    checkout it lives in. Uncommitted or divergent work there was destroyed,
    and what got deployed was whatever `develop` held at that second: no
    commit was named, and none was recorded.
-   It built over the tags the stack runs (`:stable`, `:hono`), so the image
    that had been running was gone unless someone had tagged it by hand first.
-   It force-recreated five services (`frontend`, `api`, `synapse`,
    `martin`, `reverse-proxy`), Synapse and the proxy among them, every time,
    with no question and no dry run.
-   Recreating `api` with its dependencies ran the `api-migrate` one-shot,
    and the API applies pending migrations at boot besides
    (`BLACKOUT_DB_MIGRATE_ON_START`, on by default). A deploy was a schema
    change whenever `develop` carried a migration.

### An older image does not start once a newer one has migrated

The API checks the applied migrations against the files it ships and, in
production, exits when one is missing. So "keep the previous image" is not a
way back by itself after a migration. Confirmed by running it: the previous
commit's build, in production mode, against a PostgreSQL 16 database at
migration `107`, exits at boot with `applied but missing on disk:
107_deleted_accounts`. And `migrate status` from that same build listed all
107 as applied and exited 0, so the one command an operator would use to
check a rollback image said nothing was wrong.

### The backup missed most of the data, and anyone on the host could read it

`backup/backup.sh`, as it was:

-   It dumped `${POSTGRES_DB}` only. The stack's PostgreSQL holds four
    databases; the API's (`blackout_api`: accounts, coalitions, releases,
    everything the API stores), `spatial` and `metabase` were in no backup,
    and neither were the roles.
-   It wrote with the default umask into a directory it created `0755`: the
    database dump, the Synapse data volume (which holds the **homeserver's
    signing key**) and a copy of `.env` (every secret) were readable by every
    local user. On a host shared with another project that is every process
    of that project.
-   Retention removed (`find ... -type d -mtime ... -exec rm -rf`) any
    directory older than N days directly under `BACKUP_ROOT`, whatever it
    was. A mistyped `BACKUP_ROOT` made that a different directory's children.
-   Nothing checked that a dump could be read back, and nothing restored one.

### The systemd unit pulled, removed and took down

`systemd/blackout-stack.service` ran `docker compose pull` before every
start (the application images exist in no registry, and the third-party tags
move), `up -d --remove-orphans` (removing any container of the project the
files do not define) and `docker compose down` on stop.

### Two settings failed late or silently

-   An unreadable entry in `TRUSTED_PROXY_CIDRS` (added earlier the same day,
    `forwarded-headers-2026-11-29.md`) was dropped without a word; with none
    left the API went back to counting proxy hops.
-   `MAIL_PROVIDER` unset is fatal in production, but from a promise the boot
    does not wait for: the API started listening and then exited. Found by
    booting it.

## Done

-   **`deploy.sh` does one thing at a time, for one named commit.**
    `build --commit <sha>` builds from `git archive <sha>` into a temporary
    directory and tags each image by the commit, labelled with it; it never
    fetches, resets or otherwise touches the checkout, and takes a commit id,
    not a branch name. `plan` is read-only. `promote --services "..."` is a
    dry run until `--yes`; it then keeps the running image under a name of
    its own, points the stack's tag at the build, and recreates that one
    service with `--no-deps`. `rollback` points a service back at the kept
    image. Nothing is pulled, pruned, force-recreated or taken down, nothing
    is rolled back automatically, and every switch is written to
    `deploy-history.log`. The proxy is reloaded only with `--reload-proxy`
    (after `nginx -t`). Martin and the proxy are no longer recreated.
-   **Migrations are a decision.** `plan` reads the applied migrations from
    the running API and compares them with the commit's files. `promote`
    refuses a commit that would apply any, unless `--allow-migrations`;
    refuses outright a commit older than the database; and records what it
    was about to apply. `rollback` across a recorded migration refuses until
    told `--schema-reverted`. The script itself never runs a migration.
-   **`migrate status` tells an older build the truth:** migrations the build
    does not have are marked `[?]`, the exit code is 4, and it prints the
    `migrate down --target` that reverts them from the newer build.
-   **The API image carries its commit** (`BLACKOUT_BUILD_COMMIT`, the
    `org.opencontainers.image.revision` label) and the API logs it at boot.
    It is not on `/health`, which stays coarse for anonymous callers.
-   **`backup.sh` dumps every database** (custom format, each checked with
    `pg_restore --list`) and the roles; writes as `0600`/`0700` and tightens
    an existing `BACKUP_ROOT`; encrypts every file to an age public key when
    `BACKUP_AGE_RECIPIENT` is set, and says so at the end of every run when
    it is not; writes under `.incomplete` until finished; records which
    images were running; refuses a shallow `BACKUP_ROOT`, a directory that is
    not the stack, a full disk, and a volume name that does not exist (mounting
    one would create it, empty); and prunes only directories it (or its
    predecessor) made.
-   **`backup/restore-check.sh` restores a backup somewhere else:** a
    PostgreSQL container of its own with no network, removed at the end. It
    reports the tables that came back and the API database's last migration.
    It does not touch the stack.
-   **The stack unit** starts what is defined with the images on the host,
    and stops without removing. **The backup unit** sets `UMask=0077`.
-   **The settings are checked before the switch.** `env:check`
    (`packages/api/src/scripts/envInventory.ts`) reads the API's own source
    for the environment names it uses (236), and reports what boot validation
    would refuse and the names set that nothing reads. It prints names and
    validation messages, never a value. `deploy.sh plan` runs it in a one-off
    container of the candidate image with the stack's current settings, and
    `promote` refuses a build they would stop at boot.
-   **Three workflows no longer deploy on their own.** Pushing a `v*` tag
    asked a production webhook to deploy (`release.yml`): now only when the
    repository variable `RELEASE_TAG_DEPLOYS_PRODUCTION` is `true`, and the
    release notice says which happened. A push to `main` ran the full
    production rollout (`deploy-compose-prod.yml`) and deployed the web
    client (`deploy-web.yml`): both are now started by a person. None of the
    three had ever run; there is no `main` branch and no tag.
-   **Boot validation** refuses a production start with an unreadable
    trusted-proxy entry or without a usable `MAIL_PROVIDER`, before anything
    listens, and warns when the list is unset or the provider is `console`.
-   `RUNBOOK.md` sections 1, 2, 5, 6, 7 and 8 say all of this, including the
    order for going back across a migration.

## Operator action

1.  **Do not run a copy of the old `deploy.sh`.** If the host has one outside
    the checkout, it still resets and force-recreates.
2.  **Existing backups are readable by every local user** until the new
    script has run once (it tightens `BACKUP_ROOT`), or until
    `chmod -R go-rwx` on that directory. They hold a copy of `.env`.
3.  **Existing backups do not contain the API's database.** Take one with
    the new script before the next deploy, and check it with
    `restore-check.sh`.
4.  Choose an age key pair for backups, keep the private key off the server,
    and decide where copies of the backups go; they are on the data's disk.
5.  `/opt/blackout` (first-install steps, systemd units) and
    `/opt/blackout-infra` (`deploy.sh`'s default `INFRA_DIR`) are two names
    in this repository for what must be one directory on a host.
6.  The first `promote` of a build made by the new script has no recorded
    commit to compare with. `plan` still reads the database's migrations.
7.  A production API with no `MAIL_PROVIDER` already exits; one with an
    unreadable trusted-proxy entry will now refuse to start. The example
    override sets `MAIL_PROVIDER=console`, which sends no mail: e-mail
    verification, password reset and deletion confirmation cannot be
    completed by mail on a stack that runs it.

## Checked

-   `tools/ci/baseline-deploy.test.mjs` (11), against a throwaway git
    repository whose checkout is on another commit and has uncommitted and
    untracked files: the checkout is byte-for-byte as it was after a build;
    git is only read (`rev-parse`, `archive`, `ls-tree`); the build context is
    the commit's files, outside the checkout; each refusal; the dry runs; one
    service recreated alone; the kept image; no automatic rollback; the
    migration rules both ways; two switches in the same second. All eight
    that existed then fail against the previous script. A mutation pass of 42
    mutants: each fails a test. It found one real fault on the way: two
    switches in the same second reused one name for the kept image, and the
    second overwrote the first.
-   `tools/ci/baseline-backup.test.mjs` (9): every database and the roles;
    permissions, including an existing open `BACKUP_ROOT`; a failed dump; a
    dump that cannot be read back; retention; each refusal; encryption with
    age (nothing readable without the private key, no plain copy left);
    restore-check's own container, its failures and its clean-up. Mutation
    passes of 30 (backup) and 12 (restore-check), run as an unprivileged
    user: each fails a test.
-   **With real servers** (PostgreSQL 16.15; one to back up, a second to
    restore into): the four databases dumped; restored elsewhere;
    `blackout_api` came back with 165 tables and 107 migrations, the last
    `107_deleted_accounts`. That run found a false failure the faked server
    could not: `pg_restore` stops reading before the end of a piped archive,
    and the writer's broken pipe was being counted as a failed restore. The
    faked `pg_restore` now stops early too.
-   An empty database dumps to an archive with no entries that still lists
    cleanly; a truncated or garbage archive does not (`pg_restore --list`).
-   All 107 migrations apply to an empty PostgreSQL 16 database. Reverting
    the last one and applying it again works through pnpm, with and without
    `--` before `--target`.
-   `packages/api/test/env-inventory.test.ts` (5): the scan on a fixture and
    on the real source; and the command run in an environment full of
    marked secrets, one of them under a mistyped name: the name is reported,
    no marked value appears anywhere in its output.
-   The three workflows parse, and their triggers are what is written above.
-   `shellcheck` on the three scripts and the stand-in.

## Not checked

-   **Docker itself.** No daemon was available. Every Docker and Compose
    command in the scripts is one whose arguments were checked against the
    stand-in, not one that was executed. The first run on a host should be
    `build` and `plan`, which change nothing.
-   The systemd units: not loaded anywhere.
-   The workflows: not run. GitHub evaluates `vars.` conditions; nothing
    here does.
-   The one-off container `plan` starts for the environment check: that
    command line was checked against the stand-in like the others.
-   The volume archives beyond listing them; restoring Synapse's volumes;
    a restore into the running stack.
-   Whether a Compose pull fails on the local-only image names, as expected.
    The unit no longer runs one either way.

## Still open

-   **Off-host copies** of backups, and their encryption by default.
-   **Which deploy path is the one.** The three workflows describe other ways
    of deploying than the host's local builds. They no longer start by
    themselves; whether to keep, retarget or remove them is undecided.
-   `deploy/docker/production/scripts/backup.sh` (another stack) has the same
    one-database dump and default permissions.
-   The `blackout_api` database and its role are still created by hand on a
    fresh volume (`RUNBOOK.md`, "Images").
