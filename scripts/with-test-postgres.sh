#!/usr/bin/env bash
# Runs a command with a throwaway PostgreSQL 16 for the integration tests (SUITE §3: tests run against a real
# PostgreSQL 16, never SQLite). If BACKSTAGE_TEST_DATABASE_POSTGRES16_CONNECTION_STRING is already set (CI service
# container), runs the command as is. Otherwise starts a local cluster in a temporary directory on a free port, exports
# the variable (read by @backstage/backend-test-utils TestDatabases), runs the command, stops and deletes the cluster.
# Usage: scripts/with-test-postgres.sh <command> [args...]
# Exit: the command's status; 75 (EX_TEMPFAIL) when no PostgreSQL 16 binaries are found (INCOMPLETE, never OK).
set -uo pipefail
[ $# -ge 1 ] || { echo "usage: $0 <command> [args...]" >&2; exit 64; }
if [ -n "${BACKSTAGE_TEST_DATABASE_POSTGRES16_CONNECTION_STRING:-}" ]; then
  GCP_CORE_REQUIRE_PG=1 exec "$@"
fi
BIN=""
for dir in "${PG16_BIN:-}" /usr/lib/postgresql/16/bin /usr/local/opt/postgresql@16/bin /opt/homebrew/opt/postgresql@16/bin; do
  if [ -n "$dir" ] && [ -x "$dir/pg_ctl" ]; then BIN="$dir"; break; fi
done
if [ -z "$BIN" ]; then
  echo "with-test-postgres: no PostgreSQL 16 binaries found (set PG16_BIN): integration tests cannot run" >&2
  exit 75
fi
DIR="$(mktemp -d "${TMPDIR:-/tmp}/gcp-core-pg.XXXXXX")"
PORT="$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1]); s.close()')"
AS=()
if [ "$(id -u)" = 0 ]; then
  # initdb refuses to run as root: run the server as the `postgres` system user.
  chown postgres "$DIR" && AS=(runuser -u postgres --)
fi
cleanup() {
  "${AS[@]}" "$BIN/pg_ctl" -D "$DIR/data" -m immediate stop >/dev/null 2>&1
  rm -rf "$DIR"
}
trap cleanup EXIT
"${AS[@]}" "$BIN/initdb" -D "$DIR/data" -U postgres --auth=trust >/dev/null || exit 1
"${AS[@]}" "$BIN/pg_ctl" -D "$DIR/data" -o "-p $PORT -k $DIR -c listen_addresses=127.0.0.1" -l "$DIR/log" -w start >/dev/null || {
  cat "$DIR/log" >&2
  exit 1
}
export BACKSTAGE_TEST_DATABASE_POSTGRES16_CONNECTION_STRING="postgresql://postgres@127.0.0.1:$PORT"
export GCP_CORE_REQUIRE_PG=1
"$@"
