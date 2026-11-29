#!/usr/bin/env bash
# A stand-in for `docker`, for the tests of the single-server baseline's
# deploy.sh and backup.sh (tools/ci/baseline-*.test.mjs). It keeps images and
# containers as files under $STUB_STATE and writes every call to
# $STUB_STATE/calls.log. It builds, pulls and runs nothing.
#
# PostgreSQL: by default the stack's `postgres` service and restore-check's
# throwaway server are faked (a list of database names, dumps that are one
# line of text). With STUB_PG_HOST set, `docker compose exec -T postgres
# <command>` runs that command against a real server at
# $STUB_PG_HOST:$STUB_PG_PORT, and `docker exec -i <name> <command>` against a
# second one at $STUB_PG2_PORT, so a test can take a real dump and restore it.
set -euo pipefail
state="${STUB_STATE:?STUB_STATE must be set}"
mkdir -p "$state/images" "$state/containers"
printf '%s\n' "$*" >>"$state/calls.log"

key() { printf '%s' "$1" | tr '/:' '__'; }
image_id_of() { # a reference or an id
    case "$1" in
        sha256:*) printf '%s' "$1" ;;
        *) cat "$state/images/$(key "$1")" 2>/dev/null || return 1 ;;
    esac
}

# A PostgreSQL that is not there: enough of psql, pg_dump, pg_restore,
# pg_dumpall, pg_isready and createdb for the scripts' control flow.
fake_pg() {
    local tool="$1" last="${*: -1}"
    case "$tool" in
        pg_isready) return 0 ;;
        createdb) echo "$last" >>"$state/created-databases" ;;
        pg_dumpall) echo "CREATE ROLE blackout;" ;;
        pg_dump)
            if [ -f "$state/fail-dump-$last" ]; then
                echo "PGDMP cut sh" && echo "pg_dump: error: connection lost" >&2 && return 1
            fi
            # Bigger than a pipe's buffer, like a real dump.
            echo "PGDMP fake dump of $last"
            head -c 200000 /dev/zero | tr '\0' 'x'
            echo
            ;;
        pg_restore)
            # Like the real one, it stops reading once it has what it needs:
            # whatever is writing to it may be cut off, and that is not an error.
            local input
            IFS= read -r input || true
            case "$input" in
                PGDMP\ fake*) ;;
                *) echo "pg_restore: error: input file does not appear to be a valid archive" >&2 && return 1 ;;
            esac
            case " $* " in
                *" --list "*) printf '; Archive\n1; 0 0 TABLE public t owner\n' ;;
                *) echo "${input#PGDMP fake dump of }" >>"$state/restored-databases" ;;
            esac
            ;;
        psql)
            case "$last" in
                *pg_database*) cat "$state/databases" ;;
                *information_schema.tables*) echo 3 ;;
                *to_regclass*) echo f ;;
                *) cat >/dev/null || true ;;
            esac
            ;;
        *) echo "stub: no fake for $tool" >&2 && return 2 ;;
    esac
}

case "${1:-}" in
    run)
        shift
        name="" volume="" detached=0 command=()
        while [ $# -gt 0 ]; do
            case "$1" in
                -d) detached=1 && shift ;;
                --rm) shift ;;
                --network | -e) shift 2 ;;
                --name) name="$2" && shift 2 ;;
                -v) volume="${2%%:*}" && shift 2 ;;
                *) shift && command=("$@") && break ;; # the image, then the command
            esac
        done
        if [ "$detached" -eq 1 ]; then
            echo started >"$state/containers/$name"
        else
            # docker run --rm ... -v VOLUME:/from:ro IMAGE tar czf - -C /from .
            [ "${command[0]:-}" = "tar" ] || { echo "stub: docker run ${command[*]}" >&2 && exit 2; }
            tar czf - -C "$state/volumes/$volume" .
        fi
        ;;
    exec)
        # docker exec -i NAME COMMAND...
        name="$3"
        shift 3
        [ -f "$state/containers/$name" ] || { echo "No such container: $name" >&2 && exit 1; }
        if [ -n "${STUB_PG2_PORT:-}" ]; then
            PGHOST="${STUB_PG_HOST:?}" PGPORT="$STUB_PG2_PORT" exec "$@"
        fi
        fake_pg "$@"
        ;;
    rm)
        # docker rm -f -v NAME
        rm -f "$state/containers/${*: -1}"
        ;;
    volume)
        # docker volume inspect NAME
        [ "${2:-}" = "inspect" ] || { echo "stub: docker volume $2 is not something these scripts may run" >&2 && exit 2; }
        [ -d "$state/volumes/${3:?}" ] || { echo "Error response from daemon: get $3: no such volume" >&2 && exit 1; }
        ;;
    build)
        shift
        tag="" context=""
        while [ $# -gt 0 ]; do
            case "$1" in
                -t) tag="$2" && shift 2 ;;
                -f | --label | --build-arg) shift 2 ;;
                *) context="$1" && shift ;;
            esac
        done
        # What the build was given: where it ran, and the marker file there.
        (cd "$context" && pwd && { cat MARKER 2>/dev/null || true; } && ls) >"$state/context-$(key "$tag")"
        printf 'sha256:%s' "$(printf '%s' "$tag" | sha256sum | cut -c1-24)" >"$state/images/$(key "$tag")"
        ;;
    tag)
        id="$(image_id_of "$2")" || { echo "No such image: $2" >&2 && exit 1; }
        printf '%s' "$id" >"$state/images/$(key "$3")"
        ;;
    image)
        # docker image inspect --format '{{.Id}}' REF
        image_id_of "${5:?}" || { echo "No such image: $5" >&2 && exit 1; }
        echo
        ;;
    inspect)
        # docker inspect --format FORMAT CONTAINER
        format="$3" container="$state/containers/$4"
        [ -f "$container" ] || { echo "No such object: $4" >&2 && exit 1; }
        read -r ref id health <"$container"
        case "$format" in
            *.Config.Image*) echo "$ref" ;;
            *.State.Health*) echo "$health" ;;
            *.Image*) echo "$id" ;;
            *) echo "stub: unknown format $format" >&2 && exit 2 ;;
        esac
        ;;
    compose)
        shift
        case "${1:-}" in
            ps)
                # docker compose ps -q SERVICE: the container is named after the service.
                [ -f "$state/containers/$3" ] && echo "$3"
                exit 0
                ;;
            up)
                service="${*: -1}"
                read -r ref _ _ <"$state/containers/$service"
                id="$(image_id_of "$ref")"
                health="$(cat "$state/health-after-up" 2>/dev/null || echo healthy)"
                echo "$ref $id $health" >"$state/containers/$service"
                ;;
            run)
                # docker compose run --rm --no-deps -T api pnpm ... env:check:
                # the report a test wrote, as the candidate image would print it.
                echo "API_TAG=${API_TAG:-}" >>"$state/env-check.calls"
                [ -f "$state/env-check.txt" ] || { echo "ERR_PNPM_NO_SCRIPT Missing script: env:check" >&2 && exit 1; }
                cat "$state/env-check.txt"
                exit "$(cat "$state/env-check.exit" 2>/dev/null || echo 0)"
                ;;
            exec)
                # docker compose exec -T SERVICE COMMAND...
                service="$3"
                shift 3
                case "$service" in
                    api)
                        cat "$state/migrate-status.txt" 2>/dev/null || exit 1
                        exit "$(cat "$state/migrate-status.exit" 2>/dev/null || echo 0)"
                        ;;
                    postgres)
                        if [ -n "${STUB_PG_HOST:-}" ]; then
                            PGHOST="$STUB_PG_HOST" PGPORT="${STUB_PG_PORT:?}" \
                                PGPASSWORD="${STUB_PG_PASSWORD:?}" exec "$@"
                        fi
                        fake_pg "$@"
                        ;;
                    *) : ;; # logged above; nothing to do
                esac
                ;;
            *) echo "stub: docker compose $* is not something these scripts may run" >&2 && exit 2 ;;
        esac
        ;;
    *) echo "stub: docker $* is not something these scripts may run" >&2 && exit 2 ;;
esac
