# Blackout production readiness: what the repository gives each stage

For the operator working through the production-readiness handoff of
2026-11-25 (stages A to F). That handoff is written for the server. This is
its other half: for each stage, what this repository provides, what it
changes, and what it cannot tell you.

**Everything here describes files in this repository, not the server.**
Nobody with access to this repository has seen the production host. Where the
host differs (another proxy, other paths, an edited compose file), the host
is right and this document is the thing to correct.

The stack meant throughout is `infra/single-server-baseline`. Its own
procedures are in its [`RUNBOOK.md`](../../infra/single-server-baseline/RUNBOOK.md);
this page points into it and does not repeat it.

## Never paste, anywhere

These contain credentials or other people's data. Summarise them; do not copy
them into a chat, a ticket or a pull request.

| What                                      | Why                                                                   |
| ----------------------------------------- | --------------------------------------------------------------------- |
| `.env`, any `config-.env` in a backup     | Every secret the stack has.                                           |
| `docker inspect <container>`              | Prints the container's environment, secrets included.                 |
| `docker compose config`                   | Prints the compose model with every `${SECRET}` filled in.            |
| `globals.sql` in a backup                 | Every database role's password hash.                                  |
| A backup directory, or any file in it     | Secrets, the Matrix signing key, every account's data.                |
| Container logs, unfiltered                | Synapse and nginx log client addresses; the API's logs name accounts. |
| `homeserver.yaml` as rendered on the host | Registration, macaroon and form secrets.                              |

What is safe to share, because it was built to be: the output of
`deploy.sh plan`, of `migrate:status`, of `env:check` (names only, no
values), of `restore-check.sh`, and a backup's `MANIFEST.txt`.

## A. Inventory (read-only)

What the repository says should be there, to compare with what is.

-   **Services, networks, volumes:** `docker-compose.yml`. Three networks
    (`blackout-edge`; `blackout-app` and `blackout-data`, both internal) and,
    through the host's override, the external `bmc-bridge`, shared with the
    Free Black Market backend. Twelve named volumes; the state that cannot be rebuilt is in
    `blackout-postgres-data`, `blackout-synapse-data` (the homeserver's
    signing key) and `blackout-synapse-media`.
-   **Published ports:** 80 and 443 (nginx), 3478 and 5349 and a UDP relay
    range (coturn), 7881 and a UDP media range (LiveKit). Each is published
    on every interface of the host. Behind a tunnel, 80 and 443 answering on
    the host's own address is a second way in that skips the tunnel; whether
    that is wanted is a firewall decision the repository does not make.
-   **Databases:** one PostgreSQL holds four: Synapse's (`POSTGRES_DB`), the
    API's (`blackout_api`, owned by the role `blackout`, both created by
    hand on a fresh volume), `spatial` and `metabase`.
-   **Images:** three are built on the host by `deploy.sh` and exist in no
    registry (`blackout-frontend`, `blackout-api`, `blackout-synapse`);
    Compose builds `perturbation` from `services/perturbation`; the rest are
    pinned by tag, not by digest.
-   **Which commit is running:** an image built by the current `deploy.sh`
    carries it as a label (below), the API logs it at boot
    (`env_validation_summary`, `buildCommit`), and each switch is in
    `deploy-history.log` in the stack's directory. An image built before
    2026-11-29 carries no record: it reports `unknown`.

    ```bash
    docker image inspect <image> \
        --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}'
    ```

-   **Which migrations the database has:**
    `docker compose exec -T api pnpm --silent --filter @blackout/api migrate:status`.
    Read-only. Exit code 3 means an applied migration's file was edited;
    4 means the database is ahead of the running build (a build from before
    2026-11-29 exits 0 there, and lists everything as applied).
-   **Whether the environment is what the code needs:**
    `docker compose exec -T api pnpm --silent --filter @blackout/api env:check`,
    once the running build has it (2026-11-29 on). It reads the API's own
    source for the names it uses, and reports what boot validation would
    refuse, and names set that nothing reads (a typo). It prints no value.
    Before that, `deploy.sh plan` asks the candidate image the same question
    (stage D).

## B. Security and application review

What has been reviewed in the repository against that stage's list, and
where the answer is written down:

| Topic                                              | State                                                                                                                                                                                                                                                                                                                                                 | Record                                                                     |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Trusted proxy, forwarded headers, client addresses | Fixed in the repository's nginx and in the API. **Needs two settings on the host in the same change as the new nginx files**, or every visitor behind a tunnel is one address.                                                                                                                                                                        | [forwarded-headers](../security/forwarded-headers-2026-11-29.md)           |
| Host-derived URLs, CORS, cookies, CSRF             | Checked: links come from configuration; CORS is an exact allowlist, required in production; the API sets no cookies.                                                                                                                                                                                                                                  | same                                                                       |
| Token issuer and audience                          | Checked: every access token carries both and is refused when either differs (`services/auth.ts`). Unset, they default to fixed strings (`JWT_ISSUER`, `JWT_AUDIENCE`), so two deployments must never share a signing secret.                                                                                                                          | (this page)                                                                |
| Shouts: who may read, answer, vote, formalize      | Fixed (acceptance findings F6-022 to F6-025, and graduation without consent). Two readings were chosen for the operator to confirm.                                                                                                                                                                                                                   | [shouts-authorization](../security/shouts-authorization-2026-11-29.md)     |
| Access tokens of a deleted account                 | Fixed: refused on every route and after a restart.                                                                                                                                                                                                                                                                                                    | [deleted-account-tokens](../security/deleted-account-tokens-2026-11-29.md) |
| Other Den links (topics, entries, Matches, feed)   | **Open:** any signed-in person may attach any room id.                                                                                                                                                                                                                                                                                                | shouts-authorization, "Still true"                                         |
| TURN relay peers                                   | **Open:** `0.0.0.0/8`, `100.64.0.0/10` and `169.254.0.0/16` are not denied.                                                                                                                                                                                                                                                                           | forwarded-headers, "Still open"                                            |
| Secrets in the browser bundle                      | **Open:** nothing scans the built JavaScript.                                                                                                                                                                                                                                                                                                         | same                                                                       |
| Matrix registration, guests, federation, retention | The template takes registration from the environment (`SYNAPSE_ENABLE_REGISTRATION`, `SYNAPSE_REGISTRATION_REQUIRES_TOKEN`; the example enables it with a token required). One listener serves client and federation. Media has a retention policy; messages have none. `matrix.org` is the trusted key server. What the host renders is what counts. | `synapse/homeserver.yaml.template`                                         |

`KNOWN_LIMITATIONS.md` is the standing list of what is not true yet.

## C. Backups and isolated recovery

-   **Take:** `backup/backup.sh`. Every database, the roles, the Synapse
    volumes, the configuration. RUNBOOK section 6 says what is in a backup
    and what is not.
-   **Check:** `backup/restore-check.sh <backup>` restores into a PostgreSQL
    container of its own, with no network, and removes it. It does not touch
    the stack. A backup that has not been through it is a hope.
-   **Before the first backup with the new script:** the script it replaced
    dumped Synapse's database only and left its output readable by every
    local user. Backups made before 2026-11-29 do not contain the API's
    database, and do contain a copy of `.env`.

### Running a recovered copy of the API

A copy of production's database is production's data with yesterday's clock.
Started with default settings, a copy of the API:

-   **runs the dead-man sweep.** Every armed switch whose owner checked in
    after the backup was taken looks overdue. The sweep gives a switch it
    reaches more than fifteen minutes late one grace window, and then fires
    it;
-   **runs the scheduled-message dispatcher**, which sends any message that
    came due in the last fifteen minutes and expires older ones;
-   starts the other loops its environment enables (coalition cross-posting,
    the Free Black Market dispatchers, the pollers).

So a recovered copy is started with:

| Setting                                     | Why                                                                                       |
| ------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `BLACKOUT_BACKGROUND_WORKERS_DISABLED=1`    | No loop runs in the API. Do not start the `worker` process either.                        |
| `BLACKOUT_DB_MIGRATE_ON_START=0`            | The copy is looked at as it is. A build newer than the backup would otherwise migrate it. |
| `NODE_ENV=production`                       | Otherwise a `demo` account with a known password is created.                              |
| `MAIL_PROVIDER=console`                     | No mail leaves.                                                                           |
| No `MATRIX_*`, `FREEBLACKMARKET_*`, `FBM_*` | Or values that point at the copy's own services, never at production's.                   |
| Its own network, its own `REDIS_URL`        | Not `blackout-data`, not `bmc-bridge`.                                                    |

The same applies to **a real restore** (RUNBOOK section 7 B): start the API
with the loops off, and decide what the lost check-ins mean for people's
dead-man switches before turning them back on. The repository has no tool for
that decision.

A recovered Synapse must not federate or reach a push gateway with the real
server's signing key. The repository has no ready-made isolated Synapse
configuration.

## D. Candidate and release controls

-   **Pin the commit and the image:** `deploy.sh build --commit <sha>`
    (RUNBOOK section 7). A commit id, never a branch. It does not touch the
    checkout, so it is safe to run in one that is dirty or divergent; the
    commit only has to be in it.
-   **No unintended migrations:** `deploy.sh plan` lists what a commit would
    apply; `promote` refuses them without `--allow-migrations`. The API also
    applies pending migrations by itself at boot unless
    `BLACKOUT_DB_MIGRATE_ON_START=0`.
-   **No unintended seeds:** in production the `demo` account exists only if
    `BLACKOUT_DEMO_PASSWORD` is set, and coalition demo data only if
    `BLACKOUT_SEED_DEMO_DATA` is. Neither belongs in a production `.env`.
-   **Environment requirements from the code:** `deploy.sh plan` starts a
    one-off container of the candidate image, beside the running API, to run
    `env:check` with the stack's current settings, and `promote` refuses a
    build those settings would stop at boot. This works where the stack's
    files name the API image as `blackout-api:${API_TAG:-hono}` (the example
    override now does); where they name it outright, `plan` says the check
    could not be made.
-   **Keep a rollback image:** `promote` keeps the running image as
    `<repository>:rollback-<time>`. **It is not a way back across a
    migration by itself:** an older API image does not start against a
    database a newer one has migrated. RUNBOOK section 7, "Going back across
    a migration", is the order.
-   **Deploy entrypoints that used to act unasked, and now do not:**

    | Entrypoint                                  | Was                                                                                 | Is                                                                          |
    | ------------------------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
    | `infra/single-server-baseline/deploy.sh`    | Reset the checkout to `origin/develop`, rebuilt, force-recreated five services.     | One named commit, one step at a time, dry run by default.                   |
    | `systemd/blackout-stack.service`            | Pulled before every start, removed unknown containers, took the stack down on stop. | Starts and stops what is defined.                                           |
    | `.github/workflows/release.yml`             | Pushing a `v*` tag asked the production webhook to deploy.                          | Only if the repository variable `RELEASE_TAG_DEPLOYS_PRODUCTION` is `true`. |
    | `.github/workflows/deploy-compose-prod.yml` | A push to `main` ran the full rollout, no canary.                                   | Started by a person, with a mode.                                           |
    | `.github/workflows/deploy-web.yml`          | A push to `main` deployed the web client.                                           | Started by a person.                                                        |

    A copy of the old `deploy.sh` or the old unit on the host still does what
    it did.

## E. Controlled cutover

The repository's part of the order. Each line is a decision; none follows
automatically from the one before.

1.  Back up with the new script; `restore-check.sh` it.
2.  `deploy.sh build --commit <sha>`, then `plan`. Read what it says about
    migrations.
3.  If the commit includes the forwarded-header change (2026-11-29): put the
    new nginx files, a `trusted-proxies.d/` file naming the tunnel connector,
    and `TRUSTED_PROXY_CIDRS` for the API in place **in the same change**,
    then `nginx -t` and reload. Its record has the four steps and the check
    from outside.
4.  `deploy.sh plan` again, with the new settings in place: it must not say
    `BLOCKED`. A production API refuses to start with an unreadable
    `TRUSTED_PROXY_CIDRS` entry or without a `MAIL_PROVIDER`, and `plan`
    finds that out from the candidate image before anything is switched.
5.  `deploy.sh promote --commit <sha> --services "api"`, read the dry run,
    then `--yes` (with `--allow-migrations` if step 2 listed any and that is
    intended).
6.  The frontend the same way. Synapse only when its image changed, after a
    backup: it upgrades its own schema and does not go back.

Going back: `deploy.sh rollback`, and RUNBOOK section 7 when a migration was
applied.

## F. Acceptance

Checks whose expected result the repository defines:

-   `curl -f https://api.<domain>/health`: `status: ok`, and booleans only.
-   The API's first log lines: `env_validation_summary` with
    `fatalCount: 0`, the expected `buildCommit`, `trustedProxies` above 0
    behind a proxy, and no `env_validation_warning` that was not expected.
-   `migrate:status`: exit 0, nothing pending, nothing marked `[?]`.
-   From outside, a request carrying `X-Forwarded-For: 203.0.113.99` does not
    make that address appear in nginx's access log or in a Synapse session.
-   The four Shouts findings and graduation, as the record's "Done" lists
    them: a response's author cannot vote for it; a Shout naming a Den its
    author is not in is refused; a Den's Shouts are 404 to non-members and to
    signed-out callers; graduating sends a challenge the other person must
    accept, once.
-   After deleting a test account from one device, a token held by a second
    device gets 401.

What acceptance on the server still has to establish, because nothing in the
repository can: concurrency, behaviour across a restart, a real homeserver
behind the Den membership check, and that the host runs these files at all.
