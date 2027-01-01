#!/usr/bin/env bash
# 백업 파일이 정말 되살아나는지 확인한다. 운영 DB에는 닿지 않는다.
#
#   verify-backup.sh          가장 최근의 자동 백업
#   verify-backup.sh <파일>   그 파일
#
# 네트워크가 없는 임시 컨테이너를 만들어 그 안의 빈 DB에 되살려 보고, 끝나면 컨테이너째 버린다.
# 운영 DB의 주소도 비밀번호도 쓰지 않는다. 그래서 무엇을 잘못 적어도 운영 DB가 바뀌지 않는다.
set -euo pipefail
umask 077
cd "$(dirname "$0")"

ROOT="$HOME/backups"
fail() { echo "확인 실패: $*" >&2; exit 1; }

FILE="${1:-$(find "$ROOT" -maxdepth 1 -type f -name 'fitness-*.sql.gz' 2> /dev/null | sort | tail -n 1)}"
[ -n "$FILE" ] || fail "$ROOT에 자동 백업이 없다"
[ -f "$FILE" ] || fail "파일이 없다: $FILE"
hours=$((($(date +%s) - $(stat -c %Y "$FILE")) / 3600))
echo "파일      $FILE ($(du -h "$FILE" | cut -f1), ${hours}시간 전)"
if [ $# = 0 ] && [ "$hours" -ge 26 ]; then
  echo "주의      가장 최근 백업이 하루가 넘었다. ~/backups/backup.log를 본다"
fi

# 1. 파일 자체
if [ -f "$FILE.sha256" ]; then
  [ "$(sha256sum < "$FILE" | cut -d' ' -f1)" = "$(cut -d' ' -f1 "$FILE.sha256")" ] || fail "체크섬이 다르다. 만든 뒤에 바뀌거나 깨진 파일이다"
  echo "체크섬    맞다"
else
  echo "체크섬    없다(예전 방식으로 만든 파일)"
fi
gzip -t "$FILE" || fail "압축 파일이 깨졌다"
gunzip -c "$FILE" | tail -n 20 | grep -q '^-- PostgreSQL database dump complete' || fail "끝이 잘린 파일이다"

# 2. 되살려 본다. 표마다 파일에 적힌 행 수와 되살아난 행 수를 견준다
NAME="balancefit-verify-$$-$RANDOM"
TMP=$(mktemp -d)
cleanup() {
  code=$?
  rm -rf "$TMP"
  docker rm -fv "$NAME" > /dev/null 2>&1 || true
  if docker ps -a --format '{{.Names}}' | grep -qx "$NAME"; then
    echo "임시 컨테이너를 지우지 못했다. 손으로 지운다: docker rm -fv $NAME" >&2
    code=1
  fi
  exit "$code"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

docker run -d --name "$NAME" --network none --memory 400m --cpus 1 \
  -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=verify postgres:16 > /dev/null || fail "임시 컨테이너를 만들지 못했다"
# 처음 켜질 때 준비용으로 한 번 떴다 꺼진다. 그때는 소켓만 열리므로 TCP로 물어야 진짜 준비를 안다
for _ in $(seq 60); do
  docker exec "$NAME" pg_isready -q -h 127.0.0.1 -U postgres -d verify 2> /dev/null && break
  sleep 1
done
sql() { docker exec -i "$NAME" psql -h 127.0.0.1 -U postgres -d verify -X -q -At -v ON_ERROR_STOP=1 "$@"; }
[ "$(sql -c 'select 1' < /dev/null 2> /dev/null)" = 1 ] || fail "임시 DB가 1분 안에 켜지지 않았다"

gunzip -c "$FILE" | sql --single-transaction > /dev/null 2> "$TMP/err" || { grep -m 3 -E 'ERROR|FATAL' "$TMP/err" | cut -c1-200 >&2; fail "되살리다가 SQL 오류로 멈췄다"; }

gunzip -c "$FILE" | awk '
  /^COPY public\./ { t = $2; sub(/^public\./, "", t); n = 0; on = 1; next }
  on && /^\\\.$/   { print t, n; on = 0; next }
  on               { n++ }' | LC_ALL=C sort > "$TMP/file"
sql > "$TMP/db" << 'SQL'
select format('select %L || '' '' || count(*) from public.%I;', relname, relname)
  from pg_class where relkind = 'r' and relnamespace = 'public'::regnamespace \gexec
SQL
LC_ALL=C sort -o "$TMP/db" "$TMP/db"
[ -s "$TMP/file" ] || fail "파일에 표가 없다"
diff "$TMP/file" "$TMP/db" > "$TMP/diff" || { cat "$TMP/diff" >&2; fail "되살아난 행 수가 파일과 다르다"; }
echo "되살리기  표 $(wc -l < "$TMP/db")개, $(awk '{ s += $2 } END { print s }' "$TMP/db")행. 파일과 같다"
flyway=$(sql -c "select 'V' || (select version from flyway_schema_history where version is not null order by installed_rank desc limit 1) || ', 실패 ' || count(*) filter (where not success) from flyway_schema_history" < /dev/null) || fail "마이그레이션 기록이 없다"
echo "스키마    Flyway $flyway"
[[ "$flyway" == *"실패 0" ]] || fail "실패한 마이그레이션이 들어 있다"
echo "정상      이 파일로 되살릴 수 있다"
