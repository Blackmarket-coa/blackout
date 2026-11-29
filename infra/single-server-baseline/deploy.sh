#!/usr/bin/env bash
# Single-server baseline: build the application images from one named commit,
# and switch a service to them only when told to.
#
#   deploy.sh build    --commit <sha> [--services "api frontend synapse"]
#                      (also "legacy-api": the Python service no stack here runs)
#   deploy.sh plan     --commit <sha> [--services "..."]
#   deploy.sh promote  --commit <sha> --services "..." [--allow-migrations]
#                      [--reload-proxy] [--yes]
#   deploy.sh rollback --services "..." [--schema-reverted] [--reload-proxy] [--yes]
#
# What it will not do, because each was a way to change production without
# deciding to (RUNBOOK section 7, docs/security/release-controls-2026-11-29.md):
#
#   - It never touches the checkout. No fetch, pull, reset, checkout or clean:
#     the images are built from `git archive <sha>`, so uncommitted work in
#     $REPO_DIR is neither used nor lost. The commit must already be there.
#   - It never follows a branch. --commit takes a commit id, not a name.
#   - `build` and `plan` change nothing that runs. `promote` and `rollback`
#     print what they would do and stop, unless --yes is given.
#   - It recreates only the services named, one at a time, with --no-deps.
#     Nothing is force-recreated, pulled, pruned or taken down.
#   - It applies no database migration on its own account, and refuses to
#     promote an API image that would apply one at boot unless told
#     --allow-migrations. It never reverts one.
#   - It refuses to promote an API image that the stack's current settings
#     would stop at boot (the image's own `env:check`, run in a one-off
#     container, where the stack's files let the image be chosen by API_TAG).
#   - It does not roll back by itself. A service that does not come up healthy
#     is left as it is, with the command that points it back.
#   - It keeps the image a service was running, under a name of its own, and
#     writes each switch to $INFRA_DIR/deploy-history.log.
#
# REPO_DIR defaults to the repository this script lives in; INFRA_DIR to
# /opt/blackout-infra, the directory the stack runs from:
#   REPO_DIR=/srv/blackout INFRA_DIR=/etc/blackout-infra ./deploy.sh plan --commit <sha>
set -euo pipefail
export LC_ALL=C

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_DIR="${REPO_DIR:-$(cd "$SCRIPT_DIR/../.." && pwd)}"
INFRA_DIR="${INFRA_DIR:-/opt/blackout-infra}"
HISTORY_FILE="${DEPLOY_HISTORY_FILE:-$INFRA_DIR/deploy-history.log}"
HEALTH_TIMEOUT_SECONDS="${HEALTH_TIMEOUT_SECONDS:-180}"
MIGRATIONS_PATH="packages/api/src/db/migrations"
ALL_SERVICES="frontend api synapse"

die() {
    echo "deploy.sh: $*" >&2
    exit 1
}

indent() { # text, one item per line
    local line
    while IFS= read -r line; do printf '             %s\n' "$line"; done <<<"$1"
}

usage() {
    sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'
    exit "${1:-1}"
}

# The image repository of a service, and the tag a commit's build gets.
repo_of() {
    case "$1" in
        frontend) echo "blackout-frontend" ;;
        api) echo "blackout-api" ;;
        synapse) echo "blackout-synapse" ;;
        legacy-api)
            [ "$COMMAND" = "build" ] || die "legacy-api can be built, not switched: this stack does not run it"
            echo "blackout-api"
            ;;
        *) die "unknown service '$1' (expected: $ALL_SERVICES)" ;;
    esac
}

candidate_of() { # service short-sha
    case "$1" in
        api) echo "blackout-api:hono-$2" ;;
        *) echo "$(repo_of "$1"):$2" ;;
    esac
}

compose() {
    (cd "$INFRA_DIR" && docker compose "$@")
}

# ---------------------------------------------------------------------------
# Arguments
# ---------------------------------------------------------------------------

COMMAND="${1:-}"
[ -n "$COMMAND" ] || usage 1
shift
case "$COMMAND" in
    build | plan | promote | rollback) ;;
    -h | --help | help) usage 0 ;;
    *) die "unknown command '$COMMAND' (expected: build, plan, promote, rollback)" ;;
esac

COMMIT_ARG=""
SERVICES=""
YES=0
ALLOW_MIGRATIONS=0
SCHEMA_REVERTED=0
RELOAD_PROXY=0
while [ $# -gt 0 ]; do
    case "$1" in
        --commit)
            [ $# -ge 2 ] || die "--commit needs a commit id"
            COMMIT_ARG="$2"
            shift 2
            ;;
        --services)
            [ $# -ge 2 ] || die "--services needs a list"
            SERVICES="$2"
            shift 2
            ;;
        --yes) YES=1 && shift ;;
        --allow-migrations) ALLOW_MIGRATIONS=1 && shift ;;
        --schema-reverted) SCHEMA_REVERTED=1 && shift ;;
        --reload-proxy) RELOAD_PROXY=1 && shift ;;
        -h | --help) usage 0 ;;
        *) die "unknown argument '$1'" ;;
    esac
done

case "$COMMAND" in
    promote | rollback)
        [ -n "$SERVICES" ] || die "$COMMAND needs --services (one or more of: $ALL_SERVICES)"
        ;;
    *) [ -n "$SERVICES" ] || SERVICES="$ALL_SERVICES" ;;
esac
for service in $SERVICES; do repo_of "$service" >/dev/null; done

SHA=""
SHORT=""
if [ "$COMMAND" != "rollback" ]; then
    [ -n "$COMMIT_ARG" ] || die "$COMMAND needs --commit <sha>"
    # A commit id, not a branch or tag: a name can move between the plan and
    # the build.
    case "$COMMIT_ARG" in
        *[!0-9a-f]* | "") die "--commit takes a commit id (7 to 40 hex digits), not '$COMMIT_ARG'" ;;
    esac
    if [ "${#COMMIT_ARG}" -lt 7 ] || [ "${#COMMIT_ARG}" -gt 40 ]; then
        die "--commit takes a commit id (7 to 40 hex digits), not '$COMMIT_ARG'"
    fi
    SHA="$(git -C "$REPO_DIR" rev-parse --verify --quiet "${COMMIT_ARG}^{commit}" || true)"
    [ -n "$SHA" ] ||
        die "commit $COMMIT_ARG is not in $REPO_DIR. This script does not fetch; bring the commit in yourself (a fetch does not touch the working tree) and run it again."
    SHORT="${SHA:0:12}"
fi

# ---------------------------------------------------------------------------
# build
# ---------------------------------------------------------------------------

build() {
    local export_dir label
    export_dir="$(mktemp -d "${TMPDIR:-/tmp}/blackout-build-${SHORT}.XXXXXX")"
    # shellcheck disable=SC2064  # expand now: the directory this run made
    trap "rm -rf '$export_dir'" EXIT
    echo "==> Exporting $SHA from $REPO_DIR (the checkout itself is not touched)"
    git -C "$REPO_DIR" archive --format=tar "$SHA" | tar -x -C "$export_dir"
    label="org.opencontainers.image.revision=$SHA"

    for service in $SERVICES; do
        local tag
        if [ "$service" = "legacy-api" ]; then
            # The FastAPI service under the Synapse fork, and the image that
            # adds a PostgreSQL driver to it. Only on request, and under the
            # names they always had: Dockerfile.blackout-api-pg builds FROM
            # the first by that name. Nothing in this stack runs either.
            echo "==> Building blackout-api:stable and blackout-api:stable-pg (legacy)"
            (cd "$export_dir" && docker build --label "$label" \
                -f apps/blackout-server/services/blackout-api/Dockerfile \
                -t blackout-api:stable apps/blackout-server/)
            (cd "$export_dir/infra/single-server-baseline" && docker build --label "$label" \
                -f Dockerfile.blackout-api-pg -t blackout-api:stable-pg .)
            continue
        fi
        tag="$(candidate_of "$service" "$SHORT")"
        echo "==> Building $tag"
        case "$service" in
            frontend)
                (cd "$export_dir" && docker build --label "$label" \
                    -f apps/blackout-client/Dockerfile -t "$tag" .)
                ;;
            api)
                (cd "$export_dir" && docker build --label "$label" \
                    --build-arg "BLACKOUT_BUILD_COMMIT=$SHA" \
                    -f infra/single-server-baseline/Dockerfile.blackout-api-hono -t "$tag" .)
                ;;
            synapse)
                (cd "$export_dir/apps/blackout-server" && DOCKER_BUILDKIT=1 docker build \
                    --label "$label" -f docker/Dockerfile -t "$tag" .)
                ;;
        esac
    done
    echo "==> Built. Nothing that runs has changed. Next: $0 plan --commit $SHORT"
}

# ---------------------------------------------------------------------------
# What is running, and what a switch would do to the database
# ---------------------------------------------------------------------------

# Sets RUNNING_REF (the image name the service was created from, e.g.
# blackout-api:hono) and RUNNING_ID (that image's id). Empty when not running.
running_image() {
    local cid
    RUNNING_REF=""
    RUNNING_ID=""
    cid="$(compose ps -q "$1" 2>/dev/null | head -n 1 || true)"
    [ -n "$cid" ] || return 0
    RUNNING_REF="$(docker inspect --format '{{.Config.Image}}' "$cid")"
    RUNNING_ID="$(docker inspect --format '{{.Image}}' "$cid")"
}

image_id() {
    docker image inspect --format '{{.Id}}' "$1" 2>/dev/null || true
}

# The migrations the candidate commit ships, one id per line.
candidate_migrations() {
    git -C "$REPO_DIR" ls-tree --name-only "$SHA:$MIGRATIONS_PATH" |
        grep -E '\.sql$' | grep -Ev '\.down\.sql$' | sed -E 's/(\.up)?\.sql$//' | sort
}

# The migrations the database has, as the running API reports them. Read-only
# (migrate status). Sets APPLIED (ids, one per line) and returns 1 when the
# state cannot be read.
APPLIED=""
applied_migrations() {
    local out
    APPLIED=""
    # status exits 3 or 4 when it has something to report; its listing is
    # still complete, so the exit code is not what decides.
    out="$(compose exec -T api pnpm --silent --filter @blackout/api migrate:status 2>/dev/null || true)"
    grep -q '^Applied: [0-9]' <<<"$out" || return 1
    APPLIED="$(sed -nE 's/^ +\[[x?]\] ([^ ]+).*/\1/p' <<<"$out" | sort)"
}

# Sets PENDING (the candidate would apply these at boot) and AHEAD (the
# database has these and the candidate does not: it would refuse to start).
# Returns 1 when the database's state is unknown.
PENDING=""
AHEAD=""
migration_delta() {
    local candidate
    PENDING=""
    AHEAD=""
    applied_migrations || return 1
    candidate="$(candidate_migrations)"
    PENDING="$(comm -23 <(echo "$candidate") <(echo "$APPLIED") | sed '/^$/d')"
    AHEAD="$(comm -13 <(echo "$candidate") <(echo "$APPLIED") | sed '/^$/d')"
}

# What boot validation says about the stack's configuration, asked of the
# candidate image itself: a one-off container of the API service, started
# from the candidate, running `env:check` in place of the API. It listens on
# nothing, connects to nothing, and prints no value of any setting.
# Sets ENV_FATAL (the FATAL lines) and returns: 0 checked, 1 the candidate
# has no such command or it could not run, 2 the stack's files pin the API
# image so another build answered.
ENV_FATAL=""
candidate_env_check() {
    local out
    ENV_FATAL=""
    out="$(
        cd "$INFRA_DIR" || exit 0
        API_TAG="hono-$SHORT" docker compose run --rm --no-deps -T api \
            pnpm --silent --filter @blackout/api env:check 2>/dev/null || true
    )"
    grep -q '^Build: ' <<<"$out" || return 1
    grep -q "^Build: $SHA\$" <<<"$out" || return 2
    ENV_FATAL="$(sed -n 's/^  FATAL  //p' <<<"$out")"
}

# ---------------------------------------------------------------------------
# plan
# ---------------------------------------------------------------------------

# Prints what promoting would do. Returns 1 when promote must refuse.
PLAN_MIGRATIONS=""
plan() {
    local blocked=0
    PLAN_MIGRATIONS=""
    echo "Commit:    $SHA"
    echo "Stack:     $INFRA_DIR"
    for service in $SERVICES; do
        local candidate candidate_id
        candidate="$(candidate_of "$service" "$SHORT")"
        candidate_id="$(image_id "$candidate")"
        running_image "$service"
        echo
        echo "[$service]"
        echo "  running:   ${RUNNING_REF:-not running} ${RUNNING_ID:+($RUNNING_ID)}"
        if [ -z "$candidate_id" ]; then
            echo "  candidate: $candidate is NOT BUILT. Run: $0 build --commit $SHORT --services $service"
            blocked=1
            continue
        fi
        echo "  candidate: $candidate ($candidate_id)"
        if [ -z "$RUNNING_REF" ]; then
            echo "  BLOCKED: the service is not running, so there is no tag to move. Start it by hand."
            blocked=1
            continue
        fi
        if [ "$RUNNING_ID" = "$candidate_id" ]; then
            echo "  no change: this image is already running"
            continue
        fi
        echo "  promote would: keep the running image as $(repo_of "$service"):rollback-<time>,"
        echo "                 point $RUNNING_REF at the candidate, recreate $service alone"

        if [ "$service" = "synapse" ]; then
            echo "  NOTE: Synapse upgrades its own database schema when it starts and cannot go"
            echo "        back by switching images. Take a backup first (backup/backup.sh)."
        fi
        if [ "$service" = "api" ]; then
            if ! migration_delta; then
                echo "  MIGRATIONS: could not read the database's state from the running API."
                echo "              The API applies pending migrations when it starts."
                if [ "$ALLOW_MIGRATIONS" -ne 1 ]; then
                    echo "  BLOCKED: pass --allow-migrations to promote without knowing."
                    blocked=1
                fi
            elif [ -n "$AHEAD" ]; then
                echo "  BLOCKED: the database has migrations this commit does not:"
                indent "$AHEAD"
                echo "           In production the API refuses to start in that state."
                echo "           See RUNBOOK section 7, 'Going back across a migration'."
                blocked=1
            elif [ -n "$PENDING" ]; then
                PLAN_MIGRATIONS="$(paste -sd, - <<<"$PENDING")"
                echo "  MIGRATIONS: the candidate applies these when it starts:"
                indent "$PENDING"
                echo "              After that the image running now will not start against the"
                echo "              database until they are reverted. Take a backup first."
                if [ "$ALLOW_MIGRATIONS" -ne 1 ]; then
                    echo "  BLOCKED: pass --allow-migrations once that is what you intend."
                    blocked=1
                fi
            else
                echo "  migrations: none pending"
            fi

            local checked=0
            candidate_env_check || checked=$?
            if [ "$checked" -eq 1 ]; then
                echo "  environment: not checked (the image that answered has no env:check, or it could not run)"
            elif [ "$checked" -eq 2 ]; then
                echo "  environment: not checked. The stack's files name the API image outright, so"
                echo "               the check ran in the image that is running, not the candidate."
                echo "               With image: blackout-api:\${API_TAG:-hono} it can."
            elif [ -n "$ENV_FATAL" ]; then
                echo "  BLOCKED: with the stack's current settings this build refuses to start:"
                indent "$ENV_FATAL"
                blocked=1
            else
                echo "  environment: boot validation passes in the candidate"
            fi
        fi
    done
    echo
    return "$blocked"
}

# ---------------------------------------------------------------------------
# promote / rollback
# ---------------------------------------------------------------------------

wait_healthy() { # service
    local cid status waited=0
    while [ "$waited" -lt "$HEALTH_TIMEOUT_SECONDS" ]; do
        cid="$(compose ps -q "$1" 2>/dev/null | head -n 1 || true)"
        status=""
        if [ -n "$cid" ]; then
            status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null || true)"
        fi
        case "$status" in
            healthy | running) return 0 ;;
            unhealthy | exited | dead) return 1 ;;
        esac
        sleep "${HEALTH_POLL_SECONDS:-5}"
        waited=$((waited + ${HEALTH_POLL_SECONDS:-5}))
    done
    return 1
}

reload_proxy() {
    # nginx resolved its upstreams' addresses when it loaded its configuration;
    # a recreated container can come back on another address.
    if [ "$RELOAD_PROXY" -eq 1 ]; then
        echo "==> Checking and reloading the reverse proxy's configuration"
        compose exec -T reverse-proxy nginx -t
        compose exec -T reverse-proxy nginx -s reload
    else
        echo "NOTE: the reverse proxy still holds the addresses it resolved at its last"
        echo "      load. If requests to a recreated service fail, reload it:"
        echo "        (cd $INFRA_DIR && docker compose exec -T reverse-proxy nginx -t &&"
        echo "         docker compose exec -T reverse-proxy nginx -s reload)"
        echo "      or pass --reload-proxy next time."
    fi
}

switch_service() { # service new-image-id note
    local service="$1" new_id="$2" note="$3" stamp keep
    running_image "$service"
    [ -n "$RUNNING_REF" ] || die "$service is not running; nothing was changed for it"
    stamp="$(date -u +%Y%m%dT%H%M%SZ)"
    keep="$(repo_of "$service"):rollback-$stamp"
    # Never reuse a name: a second switch in the same second would point the
    # first one's kept image at something else.
    local n=1
    while [ -n "$(image_id "$keep")" ]; do
        n=$((n + 1))
        keep="$(repo_of "$service"):rollback-$stamp-$n"
    done
    echo "==> [$service] keeping $RUNNING_ID as $keep"
    docker tag "$RUNNING_ID" "$keep"
    echo "$stamp service=$service ref=$RUNNING_REF from=$RUNNING_ID kept=$keep to=$new_id $note" \
        >>"$HISTORY_FILE"
    echo "==> [$service] pointing $RUNNING_REF at $new_id"
    docker tag "$new_id" "$RUNNING_REF"
    echo "==> [$service] recreating it alone"
    compose up -d --no-deps "$service"
    if wait_healthy "$service"; then
        echo "==> [$service] is up"
    else
        echo "!!! [$service] did not come up healthy within ${HEALTH_TIMEOUT_SECONDS}s." >&2
        echo "!!! Nothing was rolled back. Look at: (cd $INFRA_DIR && docker compose logs --tail=100 $service)" >&2
        echo "!!! To point it back at the image it ran before: $0 rollback --services $service" >&2
        exit 1
    fi
}

promote() {
    if ! plan; then
        die "not promoting: see BLOCKED above. Nothing was changed."
    fi
    if [ "$YES" -ne 1 ]; then
        echo "This was a dry run. Nothing was changed. Run it again with --yes to do it."
        return 0
    fi
    for service in $SERVICES; do
        local candidate_id note
        candidate_id="$(image_id "$(candidate_of "$service" "$SHORT")")"
        running_image "$service"
        [ "$RUNNING_ID" != "$candidate_id" ] || continue
        note="commit=$SHA"
        if [ "$service" = "api" ] && [ -n "$PLAN_MIGRATIONS" ]; then
            note="$note migrations=$PLAN_MIGRATIONS"
        fi
        switch_service "$service" "$candidate_id" "$note"
    done
    reload_proxy
    echo "==> Done. History: $HISTORY_FILE"
}

rollback() {
    [ -f "$HISTORY_FILE" ] || die "no $HISTORY_FILE: this script has promoted nothing here"
    local blocked=0
    for service in $SERVICES; do
        local line kept migrations
        line="$(grep " service=$service " "$HISTORY_FILE" | grep -v ' rollback=1' | tail -n 1 || true)"
        echo "[$service]"
        if [ -z "$line" ]; then
            echo "  BLOCKED: no promote of $service is recorded"
            blocked=1
            continue
        fi
        kept="$(echo "$line" | sed -nE 's/.* kept=([^ ]+).*/\1/p')"
        migrations="$(echo "$line" | sed -nE 's/.* migrations=([^ ]+).*/\1/p')"
        running_image "$service"
        echo "  running:  ${RUNNING_REF:-not running} ${RUNNING_ID:+($RUNNING_ID)}"
        echo "  go back to: $kept"
        if [ -z "$(image_id "$kept")" ]; then
            echo "  BLOCKED: that image is no longer on this host"
            blocked=1
        fi
        if [ -n "$migrations" ]; then
            echo "  MIGRATIONS: the promote being undone applied: $migrations"
            echo "              The older image will not start in production until they are"
            echo "              reverted FROM THE IMAGE RUNNING NOW. This script does not do"
            echo "              that. See RUNBOOK section 7, 'Going back across a migration'."
            if [ "$SCHEMA_REVERTED" -ne 1 ]; then
                echo "  BLOCKED: pass --schema-reverted once you have done it."
                blocked=1
            fi
        fi
    done
    [ "$blocked" -eq 0 ] || die "not rolling back: see BLOCKED above. Nothing was changed."
    if [ "$YES" -ne 1 ]; then
        echo "This was a dry run. Nothing was changed. Run it again with --yes to do it."
        return 0
    fi
    for service in $SERVICES; do
        local line kept kept_id
        line="$(grep " service=$service " "$HISTORY_FILE" | grep -v ' rollback=1' | tail -n 1)"
        kept="$(echo "$line" | sed -nE 's/.* kept=([^ ]+).*/\1/p')"
        kept_id="$(image_id "$kept")"
        running_image "$service"
        if [ "$RUNNING_ID" = "$kept_id" ]; then
            echo "==> [$service] already runs $kept; nothing to do"
            continue
        fi
        switch_service "$service" "$kept_id" "rollback=1"
    done
    reload_proxy
    echo "==> Done. History: $HISTORY_FILE"
}

case "$COMMAND" in
    build) build ;;
    plan) plan || { echo "Promote would refuse: see BLOCKED above." && exit 3; } ;;
    promote) promote ;;
    rollback) rollback ;;
esac
