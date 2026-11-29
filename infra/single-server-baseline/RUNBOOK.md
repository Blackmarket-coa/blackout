# Blackout single-server production baseline runbook

This runbook provides deployment manifests and operating steps for:

-   Blackout frontend static app
-   Blackout API
-   Synapse
-   PostgreSQL
-   Redis
-   coturn

## 1) Layout and persistence model

## Persistent volumes

| Volume                     | Contents                           | Backup criticality |
| -------------------------- | ---------------------------------- | ------------------ |
| `blackout-postgres-data`   | PostgreSQL data files              | Critical           |
| `blackout-redis-data`      | Redis AOF                          | Medium             |
| `blackout-synapse-data`    | Synapse config/state/keys          | Critical           |
| `blackout-synapse-media`   | Synapse media store                | Critical           |
| `blackout-coturn-data`     | coturn runtime state               | Medium             |
| `blackout-letsencrypt`     | TLS certificates and renewal state | Critical           |
| `blackout-certbot-webroot` | ACME webroot challenge files       | Low                |

## Least-privilege networking

-   `edge` network: externally reachable services (`reverse-proxy`, `coturn`, `certbot`).
-   `app` network (`internal: true`): east-west app traffic (`frontend`, `api`, `synapse`, plus proxy/coturn).
-   `data` network (`internal: true`): only stateful services and consumers (`postgres`, `redis`, `api`, `synapse`).
-   `bmc-bridge` network (external, created `--internal`): cross-stack link
    between `api` and the Free Black Market backend only — see §19.

No database or Redis ports are published to the host.

## Images

The three application images are built on the host by `deploy.sh`; none of
them is pulled from a registry:

| Service    | Image the stack runs       | Built from                                                                                                       |
| ---------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `frontend` | `blackout-frontend:stable` | `apps/blackout-client/Dockerfile` (context: repo root)                                                           |
| `api`      | `blackout-api:hono`        | `infra/single-server-baseline/Dockerfile.blackout-api-hono` (Hono `@blackout/api`, context: repo root)           |
| `synapse`  | `blackout-synapse:stable`  | `apps/blackout-server/docker/Dockerfile` — the Blackout Synapse fork (`1.98.0+blackout.1`), not upstream Synapse |

`docker-compose.yml` defaults to these tags (`FRONTEND_TAG`, `API_TAG`,
`SYNAPSE_TAG` in `.env`).

`deploy.sh build --commit <sha>` builds each image from an export of that one
commit and tags it by the commit: `blackout-frontend:<sha12>`,
`blackout-api:hono-<sha12>`, `blackout-synapse:<sha12>`, each labelled
`org.opencontainers.image.revision=<sha>`. A build changes nothing that runs.
`deploy.sh promote` (section 7) is what points a tag from the table at a
built image. The legacy Python service
(`apps/blackout-server/services/blackout-api`, tags `blackout-api:stable` and
`stable-pg`) is built only on request (`build --services legacy-api`); this
stack does not run it.

`deploy.sh` runs `docker compose` in `$INFRA_DIR` (default
`/opt/blackout-infra`; the first-install steps below and the systemd units
say `/opt/blackout`: on a host they must be one directory, so set `INFRA_DIR`
or the units' paths to match), so Compose layers that directory's
`docker-compose.override.yml` over `docker-compose.yml`. That host override
is not tracked in git; `docker-compose.override.yml.example` is the committed
copy of what it must contain:

-   the three image pins above, with healthchecks matching each image (the
    Synapse fork ships `curl` but not `wget`; the Hono image is `node:alpine`
    with busybox `wget` and no `python`) — without them a base file from before
    these images landed would start `ghcr.io/blackout/*` and stock Synapse;
-   the Hono API's `blackout_api` database URL and the `api-migrate` one-shot.
    The `blackout` role and `blackout_api` database are not created by
    `postgres/initdb/`; create them once on a fresh volume;
-   the `FREEBLACKMARKET_*` block and `bmc-bridge` attachment (§19).

The Hono API exits at boot in production unless `LOG_HASH_SALT` is set
(`packages/api/src/config/env.ts`); `.env.example` lists it next to
`JWT_SECRET_PRIMARY`, and both compose files pass it to `api`. Use a
high-entropy value and keep it stable (`docs/security/metadata-minimization.md`).

When you change the example, mirror the change into the host override.

## Not part of this stack

There is no rageshake server and no Dimension integration manager in this
stack, and nginx has no `/rageshake/` or `/dimension/` route. A client
`config.json` that sets `bugReportEndpointUrl` or `integrationsUrl` /
`integrationsUiUrl` to `https://matrix.theblackout.app/rageshake/...` or
`/dimension/...` points at endpoints that do not exist here; the committed
client `config.json` drops those keys.

## 2) Pre-deploy checklist

1. DNS records point all required names to this server:
    - `theblackout.app`
    - `chat.theblackout.app`
    - `api.theblackout.app`
    - `matrix.theblackout.app`
    - `turn.theblackout.app`
2. Open firewall ports:
    - `80/tcp`, `443/tcp`
    - `3478/tcp`, `3478/udp`, `5349/tcp`
    - relay range `49160-49200/udp`
    - LiveKit RTC: `7881/tcp`, media range `50100-50200/udp` (the SFU
      websocket itself stays behind nginx at `/livekit/sfu`)
3. Install Docker Engine and Compose plugin.
4. Copy this folder to `/opt/blackout`.
5. Create env file and the host override:

```bash
cd /opt/blackout
cp .env.example .env
chmod 600 .env
# Replace every CHANGE_ME value, including JWT_SECRET_PRIMARY and LOG_HASH_SALT
# (the api container will not start without LOG_HASH_SALT).
cp docker-compose.override.yml.example docker-compose.override.yml
# The override attaches api to the external bmc-bridge network (§19); create it
# once even before the FBM link is live, or compose refuses to start:
docker network create --internal bmc-bridge
```

Build the images (see "Images" above) before the first `docker compose up`;
they are local tags, so `up` has nothing to pull. On a first boot there is no
running service for `deploy.sh promote` to switch, so name the built images
by hand once:

```bash
cd <repo-checkout>
SHA=<the commit to run>            # a commit id, not a branch name
./infra/single-server-baseline/deploy.sh build --commit "$SHA"
docker tag "blackout-frontend:${SHA:0:12}" blackout-frontend:stable
docker tag "blackout-api:hono-${SHA:0:12}" blackout-api:hono
docker tag "blackout-synapse:${SHA:0:12}" blackout-synapse:stable
```

6. Render templated configs:

```bash
set -a
source .env
set +a
envsubst < synapse/homeserver.yaml.template > synapse/homeserver.yaml
envsubst < coturn/turnserver.conf.template > coturn/turnserver.conf
envsubst < livekit/livekit.yaml.template > livekit/livekit.yaml
envsubst < draupnir/production.yaml.template > draupnir/production.yaml
chmod 600 synapse/homeserver.yaml coturn/turnserver.conf livekit/livekit.yaml draupnir/production.yaml
```

MatrixRTC calls need the `LIVEKIT_*` variables set in `.env` (see
`.env.example`) before rendering — the same key pair feeds both the SFU
config and the `lk-jwt` token bridge. After `docker compose up`, verify with
`pnpm guard:call-config` (repo) and check that
`https://theblackout.app/.well-known/matrix/client` returns the
`org.matrix.msc4143.rtc_foci` entry; the client's call UI reports
`healthy` once the focus resolves.

The same key pair signs LiveKit's webhook. The rendered `livekit/livekit.yaml`
sends LiveKit's room events straight to the api container
(`http://api:9000/v1/voice/livekit/webhook`), so that a voice-room mute or
removal that stands is applied to anyone who connects again with a token
issued before it; without them that connection stays until a moderator acts
again (`packages/api/README.md`, "Voice rooms"). The api calls LiveKit back at
`LIVEKIT_INTERNAL_URL` (`http://livekit:7880`, set in `docker-compose.yml`): it
has no route to the public `LIVEKIT_PUBLIC_WS_URL`. LiveKit refuses to start
when `webhook.api_key` is not one of its `keys`, so keep it
`${LIVEKIT_API_KEY}`. After `docker compose up`, check both directions:

```bash
# LiveKit reaches the route: expect "401 Unauthorized" (an unsigned delivery is
# refused); 503 means the api has no LIVEKIT_* values; anything else, no route.
docker compose exec livekit wget -qSO- --post-data='{}' http://api:9000/v1/voice/livekit/webhook
# The api reaches LiveKit's room service: expect "OK".
docker compose exec api wget -qO- http://livekit:7880
# Once someone has joined a call: LiveKit logs "sent webhook" for each delivery
# answered at all, "failed to send webhook" for one it gave up on; the api logs
# livekit_webhook_rejected for each it refused (expect none).
docker compose logs livekit | grep -E 'sent webhook|failed to send webhook'
docker compose logs api | grep livekit_webhook_rejected
```

## 3) Initial TLS bootstrap

Start reverse-proxy first for ACME challenge responses:

```bash
docker compose up -d reverse-proxy
```

Issue certificate once (manual certbot profile):

```bash
docker compose run --rm certbot certonly --webroot \
  -w /var/www/certbot \
  -d theblackout.app \
  -d chat.theblackout.app \
  -d api.theblackout.app \
  -d matrix.theblackout.app \
  -d turn.theblackout.app \
  -m ${LETSENCRYPT_EMAIL} \
  --agree-tos --no-eff-email
```

Then start full stack:

```bash
docker compose up -d
```

## 4) Startup order and dependency graph

Compose startup order (health-gated):

1. `postgres`, `redis`
2. `api`, `synapse` (wait for healthy DB/Redis)
3. `frontend`
4. `reverse-proxy`
5. `coturn`
6. scheduled certbot renewal timer

Validate health:

```bash
docker compose ps
curl -f https://theblackout.app/
curl -f https://api.theblackout.app/health
curl -f https://matrix.theblackout.app/_matrix/client/versions
```

## 5) Systemd integration

Install units:

```bash
sudo cp systemd/blackout-stack.service /etc/systemd/system/
sudo cp systemd/blackout-backup.service /etc/systemd/system/
sudo cp systemd/blackout-backup.timer /etc/systemd/system/
sudo cp systemd/blackout-certbot-renew.service /etc/systemd/system/
sudo cp systemd/blackout-certbot-renew.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now blackout-stack.service
sudo systemctl enable --now blackout-backup.timer
sudo systemctl enable --now blackout-certbot-renew.timer
```

`blackout-stack.service` starts what the compose files define, with the
images already on the host: it does not pull, does not remove containers it
does not know, and stopping it stops the containers without removing them.
It does not deploy; section 7 does.

## 6) Backups and checking them

`backup/backup.sh` writes one directory per run under `BACKUP_ROOT`
(`/var/backups/blackout`), named by UTC time:

| File                         | What                                                                                                                                                                 |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `db-<name>.dump`             | Every database in the stack's PostgreSQL, one file each, in `pg_dump`'s custom format: Synapse's (`POSTGRES_DB`), the API's (`blackout_api`), `spatial`, `metabase`. |
| `globals.sql`                | The roles and their password hashes (`pg_dumpall --globals-only`). Without it a restored `blackout_api` has no owner.                                                |
| `volume-<name>.tgz`          | The named volumes in `BACKUP_VOLUMES`: by default Synapse's data (which holds the **homeserver's signing key**) and its media store.                                 |
| `config-*`                   | `docker-compose.yml`, `docker-compose.override.yml`, `.env`, the rendered Synapse and coturn configuration.                                                          |
| `MANIFEST.txt`, `SHA256SUMS` | What was dumped, which images were running, and a checksum of every file.                                                                                            |

A backup is everything needed to be this server: its secrets, its signing
key, every account's data. The script writes it readable by root only, and
tightens `BACKUP_ROOT` itself to `0700` (the script it replaces left both
open to every local user). Set `BACKUP_AGE_RECIPIENT` to an
[age](https://age-encryption.org) **public** key (in `.env`) and every file
of the backup is encrypted to it; keep the private key off this server.
Without it the script says so at the end of every run.

A run that fails leaves a directory ending `.incomplete` and deletes nothing.
Retention (`RETENTION_DAYS`, default 14; `0` keeps everything) removes only
directories this script made, or the script before it. The script refuses to
start with less than `MIN_FREE_MB` (2048) free under `BACKUP_ROOT`.

Not in a backup, by decision or by omission:

-   The other volumes: `blackout-api-data` (unused while the API runs on
    PostgreSQL; VOD recordings when that is switched on), `blackout-draupnir-data`,
    Redis, coturn, ClickHouse, the certificates. Add names to `BACKUP_VOLUMES`
    to include them.
-   A copy anywhere else. The backups are on the disk the data is on; getting
    them off the host is not something this repository does.
-   One instant across databases: each database is consistent in itself, and
    they are dumped one after another, seconds apart.

Manual run, and the timer (every six hours):

```bash
sudo systemctl start blackout-backup.service
systemctl list-timers blackout-backup.timer
```

### Checking a backup

`pg_dump` succeeding is not a restore. `backup/restore-check.sh` restores a
backup into a PostgreSQL container of its own, with no network, reports what
came back, and removes the container. It does not connect to, stop or change
the running stack, and it writes nothing into the backup.

```bash
sudo RESTORE_CHECK_IMAGE=postgis/postgis:16-3.4-alpine \
    /opt/blackout/backup/restore-check.sh /var/backups/blackout/<STAMP>
# an encrypted backup also needs: BACKUP_AGE_IDENTITY=/path/to/private-key
```

`RESTORE_CHECK_IMAGE` must be the image the stack's `postgres` service runs
(the `spatial` database needs PostGIS). The restored copy needs as much disk
as the databases, until the container is removed at the end. For the API's
database the report names the last migration applied: the build that reads
this backup must have it (section 7).

## 7) Deploying and going back

`deploy.sh` takes a commit id and does one thing at a time:

```bash
cd <repo-checkout>/infra/single-server-baseline
./deploy.sh build   --commit <sha>                      # builds; changes nothing that runs
./deploy.sh plan    --commit <sha>                      # read-only: what a promote would do
./deploy.sh promote --commit <sha> --services "api"     # a dry run
./deploy.sh promote --commit <sha> --services "api" --yes
```

-   It does not touch the checkout: no fetch, pull, reset or clean. The
    images are built from `git archive <sha>`, so uncommitted or divergent
    work in the checkout is neither used nor lost. Bring the commit in
    yourself first; a `git fetch` does not change the working tree.
-   `promote` switches only the services named (`frontend`, `api`,
    `synapse`), one at a time, with `docker compose up -d --no-deps`. Before
    each it keeps the image the service was running as
    `<repository>:rollback-<time>` and writes the switch to
    `$INFRA_DIR/deploy-history.log`.
-   It pulls, prunes, force-recreates and takes down nothing, and it does not
    roll back by itself: a service that does not come up healthy is left as
    it is, with the command that points it back.
-   nginx resolved its upstreams' addresses when it last loaded its
    configuration. Pass `--reload-proxy` to have the script run `nginx -t`
    and `nginx -s reload` in `reverse-proxy` after the switch, or do it
    yourself when requests to a recreated service fail.
-   Martin and the reverse proxy are not recreated. After changing Martin's
    definition or its fonts: `./martin/check-fonts.sh "$INFRA_DIR"`, then
    `docker compose up -d --no-deps martin` from `$INFRA_DIR`.

### Migrations

The API applies its pending migrations when it starts
(`BLACKOUT_DB_MIGRATE_ON_START`, on unless `0`), and the override's
`api-migrate` one-shot does the same when Compose starts `api` with its
dependencies. So switching the API image is also a schema change whenever
the new commit carries a migration the database does not have.

`plan` asks the running API which migrations the database has (`migrate
status`, read-only) and compares them with the commit's files. `promote`
refuses while any are pending unless `--allow-migrations` is passed, refuses
outright when the database has migrations the commit does not, and records
what it was about to apply. Take a backup first.

Synapse upgrades its own schema when it starts and cannot go back by
switching images: back up before promoting `synapse`.

### Settings

A production API exits at boot when its settings are not usable (no
`MAIL_PROVIDER`, an entry of `TRUSTED_PROXY_CIDRS` that is not an address,
and the rest of `config/env.ts`). `plan` starts a one-off container of the
candidate image, beside the running API, to run that validation
(`env:check`) against the stack's current settings, and `promote` refuses a
build they would stop. It can do so where the stack's files name the image
as `blackout-api:${API_TAG:-hono}`, as `docker-compose.yml` and the example
override do; where a file names it outright, `plan` says the check was not
made. `env:check` prints names and validation messages, never a value.

### A) Going back to the previous image

```bash
./deploy.sh rollback --services "frontend"          # a dry run
./deploy.sh rollback --services "frontend" --yes
```

It points the service back at the image the last promote kept. The images
of earlier builds are still on the host under their commit tags
(`docker image ls blackout-api`).

### Going back across a migration

**An older API image does not start against a database a newer one has
migrated.** In production the API checks the applied migrations against the
files it ships and exits when one is missing (`applied but missing on disk`).
So after a promote that applied migrations, the kept image is not a way back
by itself, and `deploy.sh rollback` refuses until told `--schema-reverted`.
The order, each step a decision:

1.  Back up (`backup/backup.sh`). A down migration drops what its up
    migration added, with the data in it.
2.  Stop the API: `docker compose stop api`.
3.  Revert the migrations **from the newer image**, which is the one that has
    their down files. `<N>` is the number of the last migration the older
    image has; `migrate status` run from the older image prints the exact
    command:

    ```bash
    docker compose run --rm --no-deps api \
        pnpm --filter @blackout/api migrate:down -- --target <N>
    ```

4.  `./deploy.sh rollback --services "api" --schema-reverted --yes`.

Migrations below `007` have no down file. `BLACKOUT_DB_VERIFY_CHECKSUMS=0`
switches the check off and lets an older image start against a newer schema;
whether it then works depends on what the migration changed, so it is a
last resort, not a rollback.

### B) Restoring from a backup

Restoring replaces data. Check the backup first (section 6), and restore
into the running stack only as a decision of its own.

1.  Stop what writes: `docker compose stop api synapse`. PostgreSQL stays up.
2.  Roles, if the server is a new one:
    `docker compose exec -T postgres psql -U "$POSTGRES_USER" -d postgres < globals.sql`
3.  Each database, into an empty database of the same name:

    ```bash
    docker compose exec -T postgres createdb -U "$POSTGRES_USER" <name>
    docker compose exec -T postgres pg_restore -U "$POSTGRES_USER" -d <name> --exit-on-error \
        < /var/backups/blackout/<STAMP>/db-<name>.dump
    ```

4.  The Synapse volumes, with Synapse stopped, into the volumes named in the
    archive names. **Restore the signing key in the data volume; never let
    Synapse generate a new one for an existing server name.**
5.  Start an API image that has every migration the restored database has
    (`MANIFEST.txt` names the image that was running), then Synapse.

## 8) Disaster recovery (new host)

1. Provision new host, install Docker + Compose.
2. Restore the stack directory from a backup's `config-*` files (compose
   files, `.env`, the Synapse and coturn configuration).
3. Build or load the application images for the commit the backup's
   `MANIFEST.txt` names.
4. Start `postgres` alone, then restore the roles and each database as in
   section 7 B.
5. Restore the Synapse volumes, signing key included.
6. Start the stack with `docker compose up -d`.
7. Re-point DNS A records to new host IP.
8. Validate endpoints and federation.

## 9) Post-deploy validation matrix

```bash
docker compose ps
```

Expected: core services `Up` and healthy; `certbot` is a manual profile service used by systemd renewal jobs.

```bash
docker compose logs --tail=100 synapse api reverse-proxy
```

Expected: no crash loops; successful upstream traffic.

```bash
curl -I https://theblackout.app
curl -I https://chat.theblackout.app
curl -I https://api.theblackout.app/health
curl -I https://matrix.theblackout.app/_matrix/client/versions
curl -I https://turn.theblackout.app/healthz
```

Expected: `200`/`204` (or `404` for `/healthz` if coturn metrics disabled).

## 10) Launch security baseline (single-server)

### Security controls table

| Control area                     | Baseline control                                                                                                                           | Implementation location                                                          | Owner                   | Cadence                             |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- | ----------------------- | ----------------------------------- |
| Public surface minimization      | Only `80/443` (web) and TURN listener ports are exposed; DB/Redis stay private on internal networks.                                       | `docker-compose.yml` (`ports`, `expose`, internal networks), Nginx host routing. | Platform Ops            | Continuous                          |
| Admin route lockdown             | Deny `/_synapse/admin` at the reverse proxy so admin APIs are not internet-reachable.                                                      | `nginx/sites-available/theblackout.app.conf`                                     | Platform Ops + Security | Continuous                          |
| Login rate limiting              | Nginx IP-based request throttling on Matrix login API.                                                                                     | `nginx/nginx.conf` + matrix server `location` limits                             | Security Engineering    | Continuous                          |
| Registration rate limiting       | Nginx IP-based throttling on Matrix registration API plus Synapse registration enabled by default with verification requirements enforced. | `nginx/nginx.conf`, `theblackout.app.conf`, `synapse/homeserver.yaml.template`   | Security Engineering    | Continuous                          |
| Media upload rate limiting       | Nginx throttling on media upload route to reduce flood and storage abuse risk.                                                             | `nginx/nginx.conf` + matrix server `location` limits                             | Platform Ops            | Continuous                          |
| Federation ingress rate limiting | Nginx throttling on federation/key ingress endpoints to contain burst abuse from remote homeservers.                                       | `nginx/nginx.conf` + matrix server `location` limits                             | Security Engineering    | Continuous                          |
| Secret rotation policy           | Rotate DB/Redis/Synapse/TURN secrets on a fixed schedule and after incidents; document completion in change log.                           | `.env`, `synapse/homeserver.yaml`, `coturn/turnserver.conf`                      | Security + On-call      | Every 90 days + on incident         |
| TLS expiry alerting              | Weekly certificate expiry check with warning threshold at 21 days; alert on-call if below threshold.                                       | systemd timer + OpenSSL check command                                            | Platform Ops            | Weekly                              |
| Bot abuse mitigation runbook     | Tie launch baseline to bot-abuse incident workflow (detect, contain, challenge, block, review).                                            | `RUNBOOK.md` §11                                                                 | Security On-call        | During incidents + monthly tabletop |

### Implementation checklist

-   [ ] Confirm host firewall allows only required ingress: `80/tcp`, `443/tcp`, TURN (`3478/tcp+udp`, `5349/tcp`, relay UDP range).
-   [ ] Deploy latest Nginx config with rate-limit zones and admin API deny rule.
-   [ ] Confirm Synapse launch posture matches intended registration posture (open by default, or explicitly disabled for invite-only cohorts). For the invite-only / one-time-token flow see [`synapse/ENABLE_REGISTRATION.md`](synapse/ENABLE_REGISTRATION.md).
-   [ ] Set and store strong unique secrets in `.env` for DB/Redis/Synapse/TURN.
-   [ ] Execute secret rotation procedure (generate new secrets, update templates, restart impacted services, revoke old material).
-   [ ] Install weekly TLS expiry alert via systemd timer or cron (21-day warning threshold).
-   [ ] Wire alerts to on-call channel (email/PagerDuty/Slack webhook) and record test alert evidence.
-   [ ] Review bot-abuse mitigation runbook with on-call before launch.
-   [ ] Run verification commands in §12 and attach outputs to launch ticket.

## 11) Bot abuse mitigation runbook integration

When abuse indicators spike (signup bursts, login spray, upload floods, federation spam), follow this sequence:

1. **Detect**: verify with Nginx and Synapse logs (`429`, repeated auth failures, media burst anomalies).
2. **Contain**: temporarily tighten Nginx/Synapse limits and, if needed, set registration to invite-only/closed.
3. **Challenge**: route suspicious traffic through upstream anti-bot controls (WAF/challenge at CDN if present).
4. **Block**: apply IP/ASN temporary deny rules with expiry notes.
5. **Recover**: normalize limits after attack subsides; monitor for 24h.
6. **Review**: publish incident notes, add IoCs, and update limit thresholds/runbook.

## 11.1) Draupnir moderation sidecar

The `draupnir` service enforces policy lists, protections, and raid
lockdowns; the Blackout client's moderation console
(`features/moderation/draupnir`) is a front-end for the same management
room. One-time bootstrap:

1. Register a dedicated bot account (e.g. `@draupnir:theblackout.app`)
   using a registration token or the admin API, and mint it a
   non-expiring access token:

```bash
curl -s -XPOST https://matrix.theblackout.app/_matrix/client/v3/login \
  -d '{"type":"m.login.password","identifier":{"type":"m.id.user","user":"draupnir"},"password":"<bot password>"}' | jq -r .access_token
```

2. Create a **private** management room, invite the bot and your
   moderators, and give the bot moderator power (PL 50+) there and in
   every room it should protect.
3. Set `DRAUPNIR_ACCESS_TOKEN` and `DRAUPNIR_MANAGEMENT_ROOM` in `.env`,
   render the config (step 6 in the pre-deploy checklist), and
   `docker compose up -d draupnir`.
4. Point the client console at the same room: each moderator sets the
   `co.bmc.draupnir` account-data event to
   `{"managementRoomId": "!...:theblackout.app"}` (or
   `managementRoomAlias`) — the console's setup screen does this.
5. Verify: send `!draupnir status` in the management room; the bot
   should reply. `docker logs blackout-draupnir` shows enforcement
   decisions.

Draupnir state lives in the `blackout-draupnir-data` volume; include it
in the backup schedule alongside the Synapse volumes.

## 12) Verification steps with commands

Run these after any baseline change.

```bash
# 1) Validate rendered Compose model
cd /opt/blackout && docker compose config >/tmp/blackout.compose.rendered.yaml

# 2) Validate Nginx syntax inside the running reverse-proxy container
docker compose exec reverse-proxy nginx -t

# 3) Confirm admin route lockdown (expect 403)
curl -I https://matrix.theblackout.app/_synapse/admin/v1/server_version

# 4) Confirm login endpoint is reachable and rate-limited under burst
auth_payload='{"type":"m.login.password","identifier":{"type":"m.id.user","user":"probe"},"password":"bad"}'
for i in $(seq 1 20); do
  curl -s -o /dev/null -w "%{http_code}
"     -H 'Content-Type: application/json'     -d "$auth_payload"     https://matrix.theblackout.app/_matrix/client/v3/login
 done | sort | uniq -c

# 5) Confirm registration endpoint throttles (expect some 429s)
for i in $(seq 1 20); do
  curl -s -o /dev/null -w "%{http_code}
"     -H 'Content-Type: application/json'     -d '{"username":"probe'$i'","password":"x","auth":{"type":"m.login.dummy"}}'     https://matrix.theblackout.app/_matrix/client/v3/register
done | sort | uniq -c

# 6) Check federation ingress endpoint availability
curl -I https://matrix.theblackout.app/_matrix/federation/v1/version

# 7) TLS expiry check (warn if <21 days)
DOMAIN=matrix.theblackout.app
end_date=$(echo | openssl s_client -servername "$DOMAIN" -connect "$DOMAIN:443" 2>/dev/null | openssl x509 -noout -enddate | cut -d= -f2)
end_epoch=$(date -d "$end_date" +%s)
now_epoch=$(date +%s)
days_left=$(( (end_epoch - now_epoch) / 86400 ))
echo "TLS days remaining: $days_left"
[ "$days_left" -lt 21 ] && echo "ALERT: certificate expires in <21 days" && exit 2 || true

# 8) Secret age review evidence (example using file mtime)
stat -c '%n %y' .env synapse/homeserver.yaml coturn/turnserver.conf

# 9) Chat panel framing (docs/black-mask-chat-panel-and-account-link.md, step 2)
curl -sI https://theblackout.app/embed | grep -iE '^(x-frame-options|content-security-policy)'
curl -sI https://theblackout.app/ | grep -iE '^(x-frame-options|content-security-policy)'
```

Expected outcomes:

-   Nginx config test passes.
-   Admin API returns `403`/`401` at edge (not open access).
-   Burst login/registration tests produce `429` responses.
-   TLS check reports >=21 days remaining (or triggers alert path).
-   `/` carries `X-Frame-Options: DENY` and `frame-ancestors 'none'`. So does
    `/embed` (one `X-Frame-Options`, from `frontend`, and `'none'` from both
    `frontend` and `reverse-proxy`), unless `BLACK_MASK_FRAME_ANCESTORS` is
    set on the `frontend` service, for example in the `environment:` of the
    host's `docker-compose.override.yml`. With a valid list there, `/embed`
    carries no `X-Frame-Options` and `frame-ancestors <the list>` twice: the
    frontend sends it and `reverse-proxy` repeats it. `reverse-proxy` does
    this only on `/embed` and `/embed/*`, only for the list the frontend image
    writes, and only after reading the frontend's complete header block; when
    `frontend` is down, too slow or sends a broken header block, it keeps its
    usual headers.
-   Setting, changing or removing `BLACK_MASK_FRAME_ANCESTORS` takes effect
    only when the container is recreated: `docker compose up -d --no-deps
frontend` (Compose recreates a container whose environment changed).
    `docker compose restart frontend` keeps the environment the container was
    created with. After removing the variable, `/embed` must show
    `X-Frame-Options: DENY` and `frame-ancestors 'none'` again; if it still
    shows the list, the container was not recreated.

## 13) Capacity telemetry

Synapse exposes Prometheus metrics on a dedicated internal listener on
port 9101 at path `/_synapse/metrics`. The listener is configured in
`synapse/homeserver.yaml.template` (the `type: metrics` listener and
`enable_metrics: true` toggle); the docker-compose service exposes
9101 only inside the `app`/`data` networks, never to the host.

The matching Prometheus scrape job is defined in
`deploy/docker/production/monitoring/prometheus/prometheus.yml.example`
under the `synapse` job. The Grafana dashboard that consumes these
metrics is `docs/operations/dashboards/synapse_capacity_dashboard.json`.

The dashboard covers the §4.1 watch-items from
`docs/AGGRESSIVE_OPERATIONS_GUIDE.md`: federation outbound queue
(PDUs and EDUs), media-store growth proxies, state-group count,
request-time p95, background DB transaction p95, and process resource
use.

Postgres-side panels (autovacuum lag on Synapse state tables, connection
pool utilisation, buffer-cache hit ratio) are fed by the
`postgres-exporter` service in `docker-compose.yml`, scraped by the
`postgres` job in
`deploy/docker/production/monitoring/prometheus/prometheus.yml.example`.

The exporter currently connects as `POSTGRES_USER` (the application
superuser) for simplicity. The recommended upgrade is a dedicated
read-only role:

```sql
CREATE USER postgres_exporter WITH PASSWORD '<secret>';
GRANT pg_monitor TO postgres_exporter;
```

Then update `DATA_SOURCE_NAME` on the exporter and the secret in the
secrets manager. Tracked here because it is a low-priority hardening
step rather than a Foundation gate.

Capacity bands are deliberately not set; per §4.1, they require
operating telemetry that does not yet exist. The dashboard is the
substrate for setting them once the data is in.

## 14) Media store lifecycle

Media retention is configured under the `media_retention:` block in
`synapse/homeserver.yaml.template`:

| Class                               | Retained for | Why                                                     |
| ----------------------------------- | ------------ | ------------------------------------------------------- |
| Local media (uploaded by our users) | 365 days     | Cannot be re-fetched from elsewhere; treat as user data |
| Remote media (federation-cached)    | 30 days      | Re-fetchable from the originating homeserver on demand  |

To widen retention, increase the values; to tighten, decrease and run
a manual GC pass through the Synapse admin API. Synapse runs a media
retention background task automatically after the values are set;
no separate cron is required.

The media-store volume (`blackout-synapse-media`, mounted at `/media`)
is in the §1 backup-criticality "Critical" tier. Retention only
controls Synapse's GC cadence; backups are independent and continue to
hold media beyond the retention window.

## 15) Postgres baseline tuning

The Postgres container runs with the config file at
`postgres/postgresql.conf` (mounted at `/etc/postgresql/postgresql.conf`
inside the container). Tuning rationale and re-evaluation triggers
live as comments in the config file itself.

Headlines:

-   **Memory**: `shared_buffers=8GB`, `effective_cache_size=24GB`,
    `work_mem=32MB`, `maintenance_work_mem=2GB`. Conservative for the
    consolidated DL360; widen once telemetry shows the planner spilling.
-   **Autovacuum**: more aggressive than Postgres defaults
    (`autovacuum_vacuum_scale_factor=0.05`,
    `autovacuum_analyze_scale_factor=0.025`,
    `autovacuum_max_workers=4`). Synapse state-table churn is the
    rationale.
-   **WAL**: `wal_level=replica` plus `wal_compression=on`, ready for
    the Differentiation milestone streaming-replication deliverable.
-   **Observability**: `pg_stat_statements` preloaded;
    `track_io_timing=on`; `log_autovacuum_min_duration=1s` so autovacuum
    starvation surfaces in logs.

Reload non-restart parameters with `pg_ctl reload` from inside the
postgres container; restart the service for memory-related changes.

## 16) Worker-mode references

Synapse runs as a single process by default. Worker-mode artifacts are
pre-staged but not enabled:

-   Worker config files: `synapse/workers/{federation_sender,generic_worker,background_worker}.yaml`.
-   Commented-in main-process stanzas: bottom of
    `synapse/homeserver.yaml.template`.
-   Enablement runbook (when, how, validation, rollback):
    `docs/runbooks/SYNAPSE_WORKER_ENABLEMENT.md`.

The triggers that justify enabling workers are panels on the
`synapse_capacity` dashboard (§13 above); the runbook lists the
specific thresholds. Until those triggers fire, leave workers
disabled. The §9.2 tracker row in the operations guide is satisfied
by the artifacts existing in a clearly enable-able state, not by them
being live.

## 17) Spatial layer base (PostGIS + Martin + PMTiles)

The single Postgres instance carries the spatial layer in addition to
Synapse and the application schema. The image is the upstream
`postgis/postgis:16-3.4-alpine` — binary-compatible with vanilla
Postgres for non-spatial consumers, with the PostGIS extension
available for the dedicated `spatial` database created by
`postgres/initdb/01-spatial-database.sql`.

Tile serving is via MapLibre Martin
(`ghcr.io/maplibre/martin:v0.14.2`), config-only-adopted via
`martin/martin.yaml`. Martin reads the `coalition` schema from the
spatial database, any `.pmtiles` archives dropped under
`martin/pmtiles/`, and the label fonts checked in under `martin/fonts/`.
Public access is via the nginx `/tiles/` location on the chat origin
and on `api.theblackout.app`. The client's coalition map draws its
background from `basemap.pmtiles` only, which `martin/fetch-basemap.sh`
downloads; without it the map shows its pins on a plain background.
`martin/check-fonts.sh "$INFRA_DIR"` checks that Martin's fonts are in the
stack's directory and mounted; run it before recreating Martin. `deploy.sh`
does not recreate Martin (section 7). After a new basemap, from `$INFRA_DIR`:
`docker compose up -d --no-deps --force-recreate martin`.

Bootstrap, basemap download, and the existing-volume migration path
live in `docs/runbooks/SPATIAL_LAYER_BASE.md`.

Hardening backlog:

-   **Read-only `martin` Postgres role.** Currently Martin connects as
    `POSTGRES_USER` (the app superuser) for first-deploy simplicity. The
    upgrade path to a dedicated read-only role is in
    `docs/runbooks/SPATIAL_LAYER_BASE.md` §3 and parallels the
    `pg_monitor` upgrade for the postgres-exporter (§13 above).
-   **Cert SAN for `tiles.theblackout.app`.** The Differentiation
    milestone (17 heatmap layers + flash mob layer) may want tiles on a
    dedicated hostname for cache-header divergence and observability
    separation. Path-based routing is fine until then.

## 18) Analytics warehouse (ClickHouse + Cube + Metabase)

The Foundation milestone analytics consolidation (AOG §9.3) ships
three OSS services on the same host:

-   **ClickHouse** (`clickhouse/clickhouse-server:24.3-alpine`) — OLAP
    store. Memory cap 8 GB via `clickhouse/config.d/blackout.xml`.
    Schemas `analytics` and `analytics_raw` created by initdb.
-   **Cube** (`cubejs/cube:v0.36.0`) — semantic layer reading from
    ClickHouse. One seed model in `cube/schema/Events.yml`.
-   **Metabase** (`metabase/metabase:v0.50.0`) — BI / dashboarding,
    AGPL-3.0 Community Edition. App data in the `metabase` Postgres
    database created by `postgres/initdb/02-metabase-database.sql`.
    Listens on 3001 (3000 is taken by Martin per §17).

All three are internal-only at this milestone. Maintainer access to
Metabase is via SSH tunnel (`ssh -L 3001:localhost:3001`). Public
exposure is deferred to the Differentiation milestone — see
`docs/runbooks/ANALYTICS_WAREHOUSE.md` §0 for the rationale (SSO
wiring + AGPL-3.0 modification posture both want resolving first).

Bootstrap, smoke test, schema patterns, and the existing-volume
migration path live in `docs/runbooks/ANALYTICS_WAREHOUSE.md`.

Hardening backlog:

-   **Dedicated read-only ClickHouse users** for Cube and Metabase
    (currently both connect as `default`). Parallels the `pg_monitor`
    upgrade for postgres-exporter (§13) and the read-only `martin`
    role (§17).
-   **clickhouse-backup cron** integrated into
    `infra/single-server-baseline/backup/`. Skip until the analytics
    workload becomes load-bearing.
-   **Metabase SSO** against the Matrix/Keycloak surface so admin
    access stops depending on a separate password store.

## 19) Free Black Market marketplace link (cross-stack networking)

The Blackout marketplace ("The Black Market" in the client) sources its
catalog from a Free Black Market (FBM) backend running as a _separate_
Compose project on the same host (`~/free-black-market`, container
`free-black-market-backend-1`). The two stacks are joined by a dedicated
bridge network so the link survives container recreates — never by a manual
`docker network connect`, which is runtime-only state that silently
disappears on the next `--force-recreate`.

Note on paths: this section uses `/opt/blackout-infra` for the live deploy
directory; §2 says `/opt/blackout`. Some deployments copied this folder to
`/opt/blackout-infra` — use whatever directory holds your live
`docker-compose.yml` + `docker-compose.override.yml`.

Topology rules:

-   The shared network is created **once**, out of band, and declared
    `external: true` in both stacks' override files.
-   It is created with `--internal`. This is load-bearing: `api` otherwise
    sits only on `internal: true` networks, and a plain bridge would grant it
    NAT egress to the internet. `--internal` still allows container-to-container
    traffic and DNS on that network.
-   Only two containers join it: `blackout-api` and the FBM `backend`. FBM's
    postgres/redis/minio stay on FBM's own default network, unreachable from
    Blackout.
-   `FREEBLACKMARKET_BASE_URL` targets the container directly
    (`http://free-black-market-backend-1:9000`). Do not point it at the
    public `https://api.freeblackmarket.com` — that hairpins out through
    Cloudflare and back into the same host.
-   FBM mounts the commerce surface at `/v1/integrations/blackout/commerce`,
    which is the provider's default path prefix. `FREEBLACKMARKET_API_PREFIX`
    exists as an override if FBM ever moves that mount (a path packed into
    the base URL would be discarded by URL resolution).
-   The reverse direction uses the same bridge. FBM signs its outbound
    webhooks (purchases, membership sync, ledger) with
    `FREEBLACKMARKET_WEBHOOK_SECRET` and POSTs them to
    `${BLACKOUT_API_BASE}/v1/marketplace/webhooks/freeblackmarket`. On the FBM
    backend set:

    ```
    BLACKOUT_API_BASE=http://blackout-api:9000
    ```

    `blackout-api` is the api container name (resolvable on `bmc-bridge`) and
    9000 is its listen port (`PORT=9000` in `docker-compose.yml`, the port
    nginx's `blackout_api` upstream uses; the `EXPOSE 3001` in
    `Dockerfile.blackout-api-hono` is not what it listens on). Give the bare
    origin: FBM appends `/v1/marketplace/webhooks/freeblackmarket` itself. With
    `BLACKOUT_API_BASE` unset FBM's emitter treats the channel as unconfigured
    and sends nothing — FBM's config does not require the variable, so the
    gap is silent. FBM also reads `BLACKOUT_API_BASE` for its spatial
    consumer (`FBM_BLACKOUT_SPATIAL`, server-to-server, fine over the bridge)
    and for the scaffolded Blackout content-platform provider, whose OAuth
    authorize URL is a browser redirect and would not resolve at the bridge
    address; that provider is unimplemented today.

### FBM service-token integration (default off)

`docker-compose.override.yml.example` and `.env.example` carry commented
entries for the second FBM link. Leave them commented until you roll it out:

-   `FBM_ENTITLEMENTS_BASE_URL` — FBM origin over the bridge,
    `http://free-black-market-backend-1:9000`. The API also accepts
    `…:9000/v1/integrations/blackout`; both resolve to the same integration
    root (`packages/api/src/integrations/fbm/integrationRoot.ts`).
-   `FBM_ENTITLEMENTS_SERVICE_TOKEN` — must equal FBM's
    `ENTITLEMENTS_SERVICE_TOKEN`. With either of these two unset, entitlement
    reads, coalition pushes and reputation events no-op.
-   `FBM_MATRIX_BRIDGE_ENABLED=0` — FBM → Matrix room bridge and its sweepers.
-   `FBM_ACL_SYNC_ENABLED=0` — entitlements → Matrix ACL sync and its
    reconcile loop.

The two worker gates are on only when set to `1` or `true`.

### One-time prerequisite

```bash
docker network create --internal bmc-bridge
```

### Rollout

```bash
# 1) Rebuild the api image from a repo checkout whose provider targets the
#    FBM commerce mount (context is the repo root; the checkout lives
#    wherever this host keeps it, e.g. ~/blackout-new on the current
#    production host).
cd <your-blackout-repo-checkout>
docker build -f infra/single-server-baseline/Dockerfile.blackout-api-hono -t blackout-api:hono .

# 2) FBM side: pull the override that attaches the backend to bmc-bridge.
cd ~/free-black-market
git pull
docker compose config >/dev/null   # validate merge before touching containers
docker compose up -d backend
# FBM env prerequisites (already-live deployments have these):
#   FBM_BLACKOUT_INTEGRATION=1 and FREEBLACKMARKET_API_KEY matching
#   Blackout's — otherwise the commerce surface answers 503/401, which
#   Blackout's logs still report as marketplace.catalog.fetch_failed.
#   For FBM -> Blackout webhooks, also FREEBLACKMARKET_WEBHOOK_SECRET matching
#   Blackout's and BLACKOUT_API_BASE=http://blackout-api:9000 (see above).

# 3) Blackout side: back up, then mirror the FREEBLACKMARKET_* environment
#    block and the api networks list from docker-compose.override.yml.example
#    into the live override, and add the two secrets to .env.
cd /opt/blackout-infra
cp docker-compose.override.yml docker-compose.override.yml.bak.$(date +%Y%m%d-%H%M%S)
# edit docker-compose.override.yml per the .example (env block + networks +
# top-level bmc-bridge declaration); then append to .env (chmod 600):
#   FREEBLACKMARKET_API_KEY=...
#   FREEBLACKMARKET_WEBHOOK_SECRET=...
docker compose config >/dev/null   # validate before recreating
docker compose up -d --force-recreate api
```

### Acceptance checks

```bash
# 1) Catalog reachable end to end (expect the seeded listings, not [])
curl -s 'https://chat.theblackout.app/v1/marketplace/listings' | head -c 400

# 2) No fetch failures; no provider silently dropped (provider_init_failed
#    means the FBM secrets are missing/empty in the api environment)
docker logs blackout-api --since 10m 2>&1 | grep -Ei 'fetch_failed|provider_init_failed' || echo OK

# 3) Wiring survives recreate (the whole point of the declarative setup)
docker compose up -d --force-recreate api
docker inspect blackout-api -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}'
#   expect bmc-bridge alongside blackout-app/blackout-data, and NOT
#   free-black-market_default (the old manual connect must be gone)
docker exec blackout-api wget -qO- http://free-black-market-backend-1:9000/health

# 4) Still no internet egress from the api container (must FAIL)
docker exec blackout-api wget -qO- --timeout=5 https://api.github.com \
  && echo 'ALERT: api has internet egress' || echo OK

# 5) Shared network exists and is internal (expect: true)
docker network inspect bmc-bridge -f '{{.Internal}}'

# 6) FBM can reach the webhook target named by its BLACKOUT_API_BASE (expect 200)
docker exec free-black-market-backend-1 node -e \
  "fetch('http://blackout-api:9000/health').then(r => console.log(r.status))"
```
