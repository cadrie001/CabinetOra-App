#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

SOURCE_PROJECT="loyal-lead-5hh41"
DEST_PROJECT="cabinetora-4849c"
NAMED_DB="ai-studio-builtindesigner-2aeb8043-fe2b-40fb-9c42-730f179841e5"
export SOURCE_DATABASE_ID="${SOURCE_DATABASE_ID:-$NAMED_DB}"
export DEST_DATABASE_ID="${DEST_DATABASE_ID:-$NAMED_DB}"

if [[ "$SOURCE_DATABASE_ID" == "(default)" || -z "$SOURCE_DATABASE_ID" ]]; then
  echo "ERROR: SOURCE_DATABASE_ID must target named Enterprise DB '$NAMED_DB', never '(default)'." >&2
  exit 1
fi
if [[ "$DEST_DATABASE_ID" == "(default)" || -z "$DEST_DATABASE_ID" ]]; then
  echo "ERROR: DEST_DATABASE_ID must target named Enterprise DB '$NAMED_DB', never '(default)'." >&2
  exit 1
fi

SKIP_SWITCH=false
for arg in "$@"; do
  case "$arg" in
    --skip-switch) SKIP_SWITCH=true ;;
  esac
done

if [[ -z "${SOURCE_SERVICE_ACCOUNT:-}" || -z "${DEST_SERVICE_ACCOUNT:-}" ]]; then
  cat <<EOF
Usage (Enterprise edition, us-west1, named DB: $NAMED_DB):
  SOURCE_SERVICE_ACCOUNT=./migration/keys/${SOURCE_PROJECT}-sa.json \\
  DEST_SERVICE_ACCOUNT=./migration/keys/${DEST_PROJECT}-sa.json \\
  DEST_WEB_CONFIG=./migration/keys/${DEST_PROJECT}-web.json \\
  ./migration/run-migration.sh [--skip-switch]

Optional to preserve Email/Password hashes during Auth import:
  HASH_SIGNER_KEY=... HASH_SALT_SEPARATOR=... HASH_ROUNDS=... HASH_MEM_COST=...
EOF
  exit 1
fi

mkdir -p "$SCRIPT_DIR/backups"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

echo "Source:      $SOURCE_PROJECT / db=$SOURCE_DATABASE_ID (Enterprise, us-west1)"
echo "Destination: $DEST_PROJECT / db=$DEST_DATABASE_ID (Enterprise, us-west1)"

echo "=== 1/7 Install isolated migration dependencies ==="
if [[ ! -d "$SCRIPT_DIR/node_modules" ]]; then
  npm --prefix "$SCRIPT_DIR" install
fi

echo "=== 2/7 Backup Firebase Auth users from $SOURCE_PROJECT (read-only) ==="
AUTH_BACKUP="$SCRIPT_DIR/backups/auth-${SOURCE_PROJECT}-${STAMP}.json"
firebase auth:export "$AUTH_BACKUP" --format=JSON --project "$SOURCE_PROJECT"
echo "Saved Auth backup to $AUTH_BACKUP"

echo "=== 3/7 Backup Cloud Firestore from $SOURCE_PROJECT (db: $SOURCE_DATABASE_ID) ==="
node "$SCRIPT_DIR/migrate-firestore.mjs" --mode=backup

echo "=== 4/7 Dry-run & Migrate Cloud Firestore to $DEST_PROJECT (db: $DEST_DATABASE_ID) ==="
node "$SCRIPT_DIR/migrate-firestore.mjs" --mode=migrate --dry-run
node "$SCRIPT_DIR/migrate-firestore.mjs" --mode=migrate

echo "=== 5/7 Import Firebase Auth users into $DEST_PROJECT ==="
if [[ -n "${HASH_SIGNER_KEY:-}" && -n "${HASH_SALT_SEPARATOR:-}" && -n "${HASH_ROUNDS:-}" && -n "${HASH_MEM_COST:-}" ]]; then
  firebase auth:import "$AUTH_BACKUP" \
    --project "$DEST_PROJECT" \
    --hash-algo=SCRYPT \
    --hash-key="$HASH_SIGNER_KEY" \
    --salt-separator="$HASH_SALT_SEPARATOR" \
    --rounds="$HASH_ROUNDS" \
    --mem-cost="$HASH_MEM_COST"
else
  echo "SKIPPED automatic Auth import (provide HASH_SIGNER_KEY, HASH_SALT_SEPARATOR, HASH_ROUNDS, HASH_MEM_COST from Firebase Console -> Authentication -> Users -> Password hash parameters to preserve Email/Password hashes)."
fi

echo "=== 6/7 Deploy Firestore rules & indexes to $DEST_PROJECT (named db: $DEST_DATABASE_ID) ==="
firebase deploy --config "$ROOT_DIR/firebase.json" --only firestore --project "$DEST_PROJECT"

echo "=== 7/7 Verify Firestore counts & Auth UIDs ==="
node "$SCRIPT_DIR/migrate-firestore.mjs" --mode=verify
node "$SCRIPT_DIR/verify-auth.mjs" || true

if [[ "$SKIP_SWITCH" == "true" ]]; then
  echo "Skipped live app config switch (--skip-switch). Run switch-config.mjs once verified."
elif [[ -n "${DEST_WEB_CONFIG:-}" ]]; then
  node "$SCRIPT_DIR/switch-config.mjs" --config="$DEST_WEB_CONFIG" --database-id="$DEST_DATABASE_ID"
  echo "=== Rebuild web app ==="
  npm --prefix "$ROOT_DIR" run build
  echo "Remember to repackage public/cabinetora-flutter-client.zip if distributing the Flutter client."
else
  echo "DEST_WEB_CONFIG not set — live app config was NOT modified."
fi

echo "Migration script complete. Source project $SOURCE_PROJECT was never modified or deleted."
