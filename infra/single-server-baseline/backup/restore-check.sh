#!/usr/bin/env bash
# Check a backup by restoring it, somewhere that is not the running stack.
#
#   restore-check.sh <backup directory>
#
# It starts one throwaway PostgreSQL container with no network, restores the
# roles and every database dump of the backup into it, reports what came back,
# and removes that container. It reads the backup and writes nothing into it.
# It never connects to, stops or changes the stack's own services or volumes.
#
#   RESTORE_CHECK_IMAGE     the PostgreSQL image to restore into. It must be the
#                           one the stack's database runs (the spatial database
#                           needs PostGIS). Required.
#   BACKUP_AGE_IDENTITY     path to the age private key file, for an encrypted
#                           backup. The key is read by age only.
#   RESTORE_CHECK_TIMEOUT   seconds to wait for the throwaway server (default 90)
#
# The restored copy needs as much disk as the databases themselves, until the
# container is removed at the end. The volume archives are checked against
# their checksums and listed, not unpacked.
set -euo pipefail
umask 077
export LC_ALL=C

die() {
    echo "restore-check.sh: $*" >&2
    exit 1
}

BACKUP_DIR="${1:-}"
if [ -z "$BACKUP_DIR" ] || [ ! -d "$BACKUP_DIR" ]; then
    die "usage: restore-check.sh <backup directory>"
fi
BACKUP_DIR="$(cd "$BACKUP_DIR" && pwd)"
if [ ! -f "$BACKUP_DIR/SHA256SUMS" ] || [ ! -f "$BACKUP_DIR/MANIFEST.txt" ]; then
    die "$BACKUP_DIR is not a finished backup of backup.sh (no SHA256SUMS or MANIFEST.txt)"
fi
IMAGE="${RESTORE_CHECK_IMAGE:-}"
[ -n "$IMAGE" ] || die "set RESTORE_CHECK_IMAGE to the PostgreSQL image the stack's database runs"
IDENTITY="${BACKUP_AGE_IDENTITY:-}"
TIMEOUT="${RESTORE_CHECK_TIMEOUT:-90}"
NAME="blackout-restore-check-$$"

# Prints a backup file's contents, decrypting when it is an encrypted one.
open() { # base name, without .age
    if [ -f "$BACKUP_DIR/$1" ]; then
        cat "$BACKUP_DIR/$1"
    elif [ -f "$BACKUP_DIR/$1.age" ]; then
        [ -n "$IDENTITY" ] || die "$1 is encrypted; set BACKUP_AGE_IDENTITY to the private key file"
        age -d -i "$IDENTITY" "$BACKUP_DIR/$1.age"
    else
        die "the backup has no $1"
    fi
}

echo "==> checksums"
(cd "$BACKUP_DIR" && sha256sum --check --quiet SHA256SUMS) || die "a file does not match SHA256SUMS"

databases="$(sed -n 's/^databases=//p' "$BACKUP_DIR/MANIFEST.txt")"
[ -n "$databases" ] || die "MANIFEST.txt names no databases"
for database in $databases; do
    case "$database" in
        *[!A-Za-z0-9_-]*) die "MANIFEST.txt names a database this script will not create: $database" ;;
    esac
done

echo "==> starting a throwaway PostgreSQL ($NAME, no network)"
# No password: the container has no network, so the only way in is
# `docker exec` on this host.
docker run -d --rm --network none --name "$NAME" \
    -e POSTGRES_HOST_AUTH_METHOD=trust "$IMAGE" >/dev/null
# Remove the one container this run started, with the data volume the image
# gave it, and nothing else.
trap 'docker rm -f -v "$NAME" >/dev/null 2>&1 || true' EXIT

pg() { # command...
    docker exec -i "$NAME" "$@"
}
# Over TCP inside the container: while the image initialises, its temporary
# server answers on the socket only, and is about to restart.
waited=0
until pg pg_isready -h 127.0.0.1 -U postgres -q 2>/dev/null; do
    [ "$waited" -lt "$TIMEOUT" ] || die "the throwaway server did not start within ${TIMEOUT}s"
    sleep 1
    waited=$((waited + 1))
done

echo "==> roles"
globals="$(open globals.sql)" || die "the roles dump cannot be read"
# The dump recreates every role, the throwaway server's own superuser
# included when the names match; that statement is expected to fail. A role
# that is really missing shows up below, when a database it owns is restored.
pg psql -U postgres -d postgres -q >/dev/null 2>&1 <<<"$globals" || true

failed=0
for database in $databases; do
    echo "==> restoring $database"
    pg createdb -U postgres "$database"
    # Not a pipe: pg_restore stops reading once it has restored everything,
    # and a writer cut off by that would be counted as a failure. What decides
    # is pg_restore's own exit status; a dump that could not be opened reaches
    # it as an empty archive, which it refuses.
    if ! pg pg_restore -U postgres -d "$database" --exit-on-error < <(open "db-$database.dump"); then
        echo "!!! $database did not restore" >&2
        failed=1
        continue
    fi
    tables="$(pg psql -U postgres -d "$database" -At -c \
        "SELECT count(*) FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema')")"
    line="    $database: $tables tables"
    # The API's database says which migration it is at: the build that reads
    # this backup must have every one of them (RUNBOOK section 7).
    if [ "$(pg psql -U postgres -d "$database" -At -c "SELECT to_regclass('public.schema_migrations') IS NOT NULL")" = "t" ]; then
        line="$line; migrations applied: $(pg psql -U postgres -d "$database" -At -c \
            "SELECT count(*) || ', last ' || coalesce((SELECT id FROM schema_migrations ORDER BY ordinal DESC LIMIT 1), 'none') FROM schema_migrations")"
    fi
    echo "$line"
done

for archive in "$BACKUP_DIR"/volume-*.tgz "$BACKUP_DIR"/volume-*.tgz.age; do
    [ -f "$archive" ] || continue
    name="$(basename "$archive" .age)"
    echo "==> listing $name"
    entries="$(open "$name" | tar tzf - | wc -l)" || die "$name cannot be read as an archive"
    echo "    $name: $entries entries"
done

[ "$failed" -eq 0 ] || die "RESTORE CHECK FAILED for $BACKUP_DIR"
echo "RESTORE CHECK PASSED for $BACKUP_DIR"
echo "(restored into $NAME, now removed; the running stack was not touched)"
