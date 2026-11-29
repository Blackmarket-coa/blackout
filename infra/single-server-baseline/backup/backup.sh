#!/usr/bin/env bash
# Single-server baseline backup: every database in the stack's PostgreSQL, the
# roles, the Synapse volumes, and the configuration needed to bring them back.
#
#   STACK_DIR     the directory the stack runs from (docker-compose.yml, .env)
#   BACKUP_ROOT   where backups go; one directory per run, named by UTC time
#
# Optional:
#   BACKUP_AGE_RECIPIENT  an age public key. Every file of the backup is then
#                         encrypted to it, and only the holder of the matching
#                         private key can read the backup. Without it the
#                         backup is plain files, readable by root only.
#   BACKUP_VOLUMES        named volumes to archive
#                         (default: blackout-synapse-data blackout-synapse-media)
#   RETENTION_DAYS        delete this script's own backups older than this
#                         (default 14; 0 keeps everything)
#   MIN_FREE_MB           refuse to start with less free space than this under
#                         BACKUP_ROOT (default 2048)
#
# A backup holds the server's secrets (.env), its Matrix signing key (in the
# Synapse data volume) and every account's data. Treat the directory as you
# treat the server. RUNBOOK section 6; restore-check.sh checks a backup by
# restoring it somewhere that is not the running stack.
set -euo pipefail
umask 077
export LC_ALL=C

STACK_DIR="${STACK_DIR:-${INFRA_DIR:-/opt/blackout}}"
BACKUP_ROOT="${BACKUP_ROOT:-/var/backups/blackout}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
MIN_FREE_MB="${MIN_FREE_MB:-2048}"
BACKUP_VOLUMES="${BACKUP_VOLUMES:-blackout-synapse-data blackout-synapse-media}"
AGE_RECIPIENT="${BACKUP_AGE_RECIPIENT:-}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"

die() {
    echo "backup.sh: $*" >&2
    exit 1
}

[ -f "$STACK_DIR/docker-compose.yml" ] ||
    die "no docker-compose.yml in STACK_DIR=$STACK_DIR. Set STACK_DIR to the directory the stack runs from."
[ -n "${POSTGRES_USER:-}" ] || die "POSTGRES_USER is not set (the unit reads it from $STACK_DIR/.env)"
case "$BACKUP_ROOT" in
    /*/*) ;;
    *) die "BACKUP_ROOT=$BACKUP_ROOT must be an absolute path at least two levels deep" ;;
esac
case "$RETENTION_DAYS$MIN_FREE_MB" in
    *[!0-9]*) die "RETENTION_DAYS and MIN_FREE_MB must be whole numbers" ;;
esac
# Volume names only: a path here would be mounted from the host.
for volume in $BACKUP_VOLUMES; do
    case "$volume" in
        *[!A-Za-z0-9_.-]* | "") die "volume name '$volume' is not one this script will mount" ;;
    esac
done
if [ -n "$AGE_RECIPIENT" ]; then
    command -v age >/dev/null || die "BACKUP_AGE_RECIPIENT is set and age is not installed"
    case "$AGE_RECIPIENT" in
        age1*) ;;
        *) die "BACKUP_AGE_RECIPIENT must be an age public key (age1...), never a private key" ;;
    esac
fi

# Each volume must exist: `docker run -v <name>:...` on a name that does not
# exist creates an empty volume of that name and archives nothing.
for volume in $BACKUP_VOLUMES; do
    docker volume inspect "$volume" >/dev/null 2>&1 ||
        die "there is no volume named '$volume' (BACKUP_VOLUMES). Nothing was written."
done

mkdir -p "$BACKUP_ROOT"
chmod 700 "$BACKUP_ROOT"
free_mb="$(df -Pm "$BACKUP_ROOT" | awk 'NR==2 {print $4}')"
[ "$free_mb" -ge "$MIN_FREE_MB" ] ||
    die "only ${free_mb} MB free under $BACKUP_ROOT (MIN_FREE_MB=$MIN_FREE_MB). Nothing was written and nothing was deleted."

# Written under a name that says it is not finished, and renamed at the end:
# a run that stops half-way never looks like a backup.
TARGET_DIR="$BACKUP_ROOT/$TIMESTAMP"
WORK_DIR="$TARGET_DIR.incomplete"
if [ -e "$TARGET_DIR" ] || [ -e "$WORK_DIR" ]; then die "$TARGET_DIR already exists"; fi
mkdir "$WORK_DIR"

compose() {
    (cd "$STACK_DIR" && docker compose "$@")
}
psql_in() { # database, sql
    compose exec -T postgres psql -U "$POSTGRES_USER" -d "$1" -v ON_ERROR_STOP=1 -At -c "$2"
}

# Encrypts a finished file in place when a recipient is set.
seal() { # file
    [ -n "$AGE_RECIPIENT" ] || return 0
    age -r "$AGE_RECIPIENT" -o "$1.age" "$1"
    rm -f "$1"
}

# 1) Every database, each in PostgreSQL's custom format, checked before it is
#    kept. The stack's one server holds Synapse's database, the API's
#    (blackout_api), the spatial layer's and Metabase's; a dump of
#    POSTGRES_DB alone is one of them.
databases="$(psql_in postgres "SELECT datname FROM pg_database WHERE datallowconn AND NOT datistemplate AND datname <> 'postgres' ORDER BY datname")"
[ -n "$databases" ] || die "the server lists no databases; refusing to write an empty backup"
dumped=""
while IFS= read -r database; do
    case "$database" in
        *[!A-Za-z0-9_-]* | "") die "database name '$database' cannot be used as a file name; back it up by hand" ;;
    esac
    file="$WORK_DIR/db-$database.dump"
    echo "==> dumping $database"
    compose exec -T postgres pg_dump -U "$POSTGRES_USER" --format=custom "$database" >"$file"
    # A dump pg_restore cannot read the contents list of is not a backup. This
    # reads the archive's header and list only; restore-check.sh restores it.
    listing="$(compose exec -T postgres pg_restore --list <"$file")" ||
        die "the dump of $database cannot be read back (pg_restore --list failed)"
    echo "    $(grep -c '^[0-9]' <<<"$listing" || true) entries, $(wc -c <"$file") bytes"
    dumped="$dumped $database"
    seal "$file"
done <<<"$databases"

# 2) Roles and their password hashes. Without them a restored blackout_api has
#    no owner to belong to.
echo "==> dumping roles"
compose exec -T postgres pg_dumpall -U "$POSTGRES_USER" --globals-only >"$WORK_DIR/globals.sql"
grep -q 'ROLE' "$WORK_DIR/globals.sql" || die "the roles dump is empty"
seal "$WORK_DIR/globals.sql"

# 3) The named volumes. Synapse's data volume holds the homeserver's signing
#    key: restore it, never regenerate it.
helper_image="${BACKUP_HELPER_IMAGE:-$(docker inspect --format '{{.Config.Image}}' "$(compose ps -q postgres | head -n 1)")}"
for volume in $BACKUP_VOLUMES; do
    echo "==> archiving volume $volume"
    file="$WORK_DIR/volume-$volume.tgz"
    if [ -n "$AGE_RECIPIENT" ]; then
        docker run --rm --network none -v "$volume":/from:ro "$helper_image" \
            tar czf - -C /from . | age -r "$AGE_RECIPIENT" -o "$file.age"
    else
        docker run --rm --network none -v "$volume":/from:ro "$helper_image" \
            tar czf - -C /from . >"$file"
    fi
done

# 4) Configuration: what the stack was started with. .env holds every secret.
for config in docker-compose.yml docker-compose.override.yml .env \
    synapse/homeserver.yaml coturn/turnserver.conf; do
    [ -f "$STACK_DIR/$config" ] || continue
    name="config-$(echo "$config" | tr '/' '_')"
    cp "$STACK_DIR/$config" "$WORK_DIR/$name"
    seal "$WORK_DIR/$name"
done

# 5) What this backup is, and which build wrote the data in it: a dump taken
#    after a migration needs a build that has that migration (RUNBOOK section 7).
{
    echo "timestamp_utc=$TIMESTAMP"
    echo "databases=${dumped# }"
    echo "volumes=$BACKUP_VOLUMES"
    echo "encrypted=$([ -n "$AGE_RECIPIENT" ] && echo "age" || echo "no")"
    for service in api synapse frontend; do
        cid="$(compose ps -q "$service" 2>/dev/null | head -n 1 || true)"
        [ -n "$cid" ] || continue
        echo "image_$service=$(docker inspect --format '{{.Config.Image}}' "$cid") $(docker inspect --format '{{.Image}}' "$cid")"
    done
} >"$WORK_DIR/MANIFEST.txt"
(cd "$WORK_DIR" && sha256sum -- * >SHA256SUMS)

mv "$WORK_DIR" "$TARGET_DIR"
echo "Backup complete: $TARGET_DIR"
[ -n "$AGE_RECIPIENT" ] ||
    echo "NOTE: this backup is not encrypted. It holds the server's secrets; set BACKUP_AGE_RECIPIENT."

# 6) Retention: only directories this script made (its timestamp for a name,
#    its manifest inside), only directly under BACKUP_ROOT, never the one just
#    written. Unfinished runs are left for a person to look at.
if [ "$RETENTION_DAYS" -gt 0 ]; then
    find "$BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -mtime +"$RETENTION_DAYS" \
        -name '[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]T[0-9][0-9][0-9][0-9][0-9][0-9]Z' |
        while IFS= read -r old; do
            [ "$old" != "$TARGET_DIR" ] || continue
            [ -f "$old/SHA256SUMS" ] || continue
            # This script's manifest, or the dump the script before it wrote.
            [ -f "$old/MANIFEST.txt" ] || [ -f "$old/postgres.sql.gz" ] || continue
            echo "==> removing backup older than $RETENTION_DAYS days: $old"
            rm -rf -- "$old"
        done
fi
