#!/usr/bin/env bash
# 백업 파일이 정말 되살아나는지 확인한다. 운영 DB에는 닿지 않는다.
#
#   verify-backup.sh                 가장 최근의 자동 백업
#   verify-backup.sh <파일>          그 파일
#   verify-backup.sh --old [파일]    체크섬 없이 만들던 때(2027-01-02까지)의 백업
#
# 네트워크가 없는 임시 컨테이너를 만들어 그 안의 빈 DB에 되살려 보고, 끝나면 컨테이너째 버린다.
# 운영 DB의 주소도 비밀번호도 쓰지 않는다. 그래서 무엇을 잘못 적어도 운영 DB가 바뀌지 않는다.
set -euo pipefail
umask 077
cd "$(dirname "$0")"

ROOT="$HOME/backups"
fail() { echo "확인 실패: $*" >&2; exit 1; }

OLD=
if [ "${1:-}" = --old ]; then OLD=1; shift; fi
mkdir -p "$ROOT"
# 확인하는 동안 백업이 그 파일을 지우지 않게 차례를 기다린다
exec 9> "$ROOT/.lock" || fail "$ROOT에 쓸 수 없다"
flock -w 300 9 || fail "다른 백업이나 확인이 5분 넘게 끝나지 않는다"

FILE="${1:-$(find "$ROOT" -maxdepth 1 -type f -name 'fitness-*.sql.gz' 2> /dev/null | LC_ALL=C sort | tail -n 1)}"
[ -n "$FILE" ] || fail "$ROOT에 자동 백업이 없다"
if [ ! -f "$FILE" ]; then
  [ ! -f "$FILE.sha256" ] || fail "체크섬만 있고 백업 파일이 없다: $FILE"
  fail "파일이 없다: $FILE"
fi

# backup.sh가 만든 파일은 첫 줄에 만든 때와 표의 수가 적혀 있다. 예전 파일에는 없다
first=$(gunzip -c "$FILE" 2> /dev/null | head -n 1 | tr -d '\0') || true
made=$(stat -c %Y "$FILE") tables=
if [[ "$first" =~ ^--\ balancefit-backup\ v1\ ([0-9T:+-]+)\ tables=([0-9]+)$ ]]; then
  made=$(date -d "${BASH_REMATCH[1]}" +%s) tables=${BASH_REMATCH[2]}
fi
hours=$((($(date +%s) - made) / 3600))
echo "파일      $FILE ($(du -h "$FILE" | cut -f1), ${hours}시간 전)"
if [ $# = 0 ] && [ "$hours" -ge 26 ]; then
  echo "주의      가장 최근 백업이 하루가 넘었다. ~/backups/backup.log를 본다"
fi

# 1. 파일 자체
gzip -t "$FILE" 2> /dev/null || fail "압축 파일이 깨졌다"
level='이 파일로 되살릴 수 있다'
if [ -f "$FILE.sha256" ]; then
  sum=$(cut -d' ' -f1 "$FILE.sha256")
  [[ "$sum" =~ ^[0-9a-f]{64}$ ]] || fail "체크섬 파일이 깨졌다. 백업 파일이 만든 그대로인지 알 수 없다"
  [ "$(sha256sum < "$FILE" | cut -d' ' -f1)" = "$sum" ] || fail "체크섬이 다르다. 만든 뒤에 바뀌거나 깨진 파일이다"
  echo "체크섬    맞다"
elif [ -n "$tables" ]; then
  fail "체크섬이 사라졌다. backup.sh가 함께 만든 $(basename "$FILE").sha256이 있어야 한다"
elif [ -z "$OLD" ]; then
  fail "체크섬이 없고, 예전 방식의 백업인지 체크섬을 잃은 것인지 알 수 없다. 2027-01-02까지 만든 백업이 맞으면 --old를 붙여 다시 한다"
else
  echo "체크섬    없다(예전 방식). 만든 뒤에 내용이 바뀌었는지는 확인하지 못한다"
  level='이 파일로 되살릴 수 있다. 다만 체크섬이 없어 만든 그대로인지는 모른다'
fi
gunzip -c "$FILE" | tail -n 20 | grep -q '^-- PostgreSQL database dump complete' || fail "끝이 잘린 파일이다"

# 2. 되살려 본다. 표마다 파일에 적힌 행 수와 되살아난 행 수를 견준다
free=$(df -Pk "$ROOT" | awk 'END { print $4 }')
[ "$free" -ge 1048576 ] || fail "디스크가 1GB도 남지 않았다. 운영 DB와 같은 디스크라 되살려 보지 않는다"
TMP=$(mktemp -d) CID=
cleanup() {
  code=$?
  trap - EXIT
  rm -rf "$TMP"
  if [ -n "$CID" ]; then
    docker rm -fv "$CID" > /dev/null 2>&1 || true
    for _ in 1 2 3 4 5; do docker inspect "$CID" > /dev/null 2>&1 || exit "$code"; sleep 1; done
    echo "임시 컨테이너를 지우지 못했다. 손으로 지운다: docker rm -fv ${CID:0:12}" >&2
    exit 1
  fi
  exit "$code"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

# 이 스크립트가 갑자기 꺼져도 15분이면 컨테이너가 스스로 끝나고 지워진다(--rm). 되살린 DB에는 개인정보가 들어 있다
CID=$(docker create --rm --name "balancefit-verify-$$-$RANDOM" --network none --memory 400m --cpus 1 \
  -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=verify --entrypoint timeout postgres:16 \
  -s INT -k 30 900 docker-entrypoint.sh postgres) || { CID=; fail "임시 컨테이너를 만들지 못했다"; }
docker start "$CID" > /dev/null || fail "임시 컨테이너를 켜지 못했다"
# 처음 켜질 때 준비용으로 한 번 떴다 꺼진다. 그때는 소켓만 열리므로 TCP로 물어야 진짜 준비를 안다
for _ in $(seq 120); do
  docker exec "$CID" pg_isready -q -h 127.0.0.1 -U postgres -d verify 2> /dev/null && break
  sleep 0.5
done
sql() { docker exec -i "$CID" psql -h 127.0.0.1 -U postgres -d verify -X -q -At -v ON_ERROR_STOP=1 "$@"; }
[ "$(sql -c 'select 1' < /dev/null 2> /dev/null)" = 1 ] || fail "임시 DB가 1분 안에 켜지지 않았다"

# 오류의 글에는 행의 내용(이메일 따위)이 섞여 나온다. 줄 번호와 오류 번호만 남긴다
gunzip -c "$FILE" | sql -v VERBOSITY=sqlstate --single-transaction -f - > /dev/null 2> "$TMP/err" \
  || fail "되살리다가 SQL 오류로 멈췄다($(grep -m 1 -oE '[0-9]+: (ERROR|FATAL): +[0-9A-Z]{5}' "$TMP/err" | sed -E 's/^([0-9]+): [A-Z]+: +/파일의 \1번째 줄, 오류 번호 /'))"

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
[ -z "$tables" ] || [ "$tables" = "$(wc -l < "$TMP/db")" ] || fail "백업할 때 표가 ${tables}개였는데 $(wc -l < "$TMP/db")개만 들어 있다"
echo "되살리기  표 $(wc -l < "$TMP/db")개, $(awk '{ s += $2 } END { print s }' "$TMP/db")행. 파일과 같다"
flyway=$(sql -F ' ' -c "select count(*), count(*) filter (where not success), coalesce('V' || (select version from flyway_schema_history where version is not null order by installed_rank desc limit 1), '-') from flyway_schema_history" < /dev/null 2> /dev/null) \
  || fail "마이그레이션 기록이 없다"
read -r rows broken version <<< "$flyway"
if [ "$rows" = 0 ] || [ "$version" = - ]; then fail "마이그레이션 기록이 비어 있다"; fi
[ "$broken" = 0 ] || fail "실패한 마이그레이션이 들어 있다"
echo "스키마    Flyway $version, 실패 0"
echo "정상      $level"
