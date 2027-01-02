#!/usr/bin/env bash
# 운영 DB를 파일로 떠 둔다. DB에서는 읽기만 한다.
#
#   backup.sh                 자동 백업. ~/backups/fitness-<때>.sql.gz
#   backup.sh manual <이름>   배포 전처럼 손으로 뜨는 백업. ~/backups/manual/<이름>-<때>.sql.gz
#   backup.sh list            무엇이 있고 언제 지워지는지 보여 준다. 아무것도 바꾸지 않는다
#   backup.sh clean           지울 때가 된 것을 지우기만 한다. 서버가 며칠 꺼져 있었을 때 쓴다
#
# 자동 백업은 서버의 crontab에 등록해 매일 돌린다:
#   0 4 * * * /home/ubuntu/graduation-project/deploy/backup.sh >> /home/ubuntu/backups/backup.log 2>&1
#
# 이름이 .sql.gz로 끝나는 파일은 검사를 모두 통과한 것뿐이다. 되살아나는지는 verify-backup.sh가 확인한다.
# 되살리는 방법은 docs/백업_복원_안내.md. 이 파일을 쓰고 있는 DB에 그대로 부으면 안 된다 — 오류만 나고 아무것도 되살아나지 않는다.
set -euo pipefail
umask 077 # 이메일과 비밀번호 해시가 들어 있다. 서버의 다른 사용자가 읽지 못하게 한다
cd "$(dirname "$0")"

ROOT="$HOME/backups"
# 개인정보처리방침에 "백업은 7일 동안만 보관하고 지운다"고 적었다. 자동도 수동도, 새 백업이 실패한 날에도 지킨다.
# 하루에 한 번만 도므로 내일이면 7일을 넘길 것을 오늘 지운다. 내일 늦게 돌아도 되게 한 시간을 더 본다
KEEP=$((7 * 24 * 3600)) NEXT=$((25 * 3600))
# 백업의 첫 줄. 이름을 바꾸거나 복사해도 언제 만든 우리 백업인지 알고, 체크섬이 있어야 하는 파일인지도 안다
MARK='^-- balancefit-backup v1 ([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:]{8}[+-][0-9:]{5}) tables=[0-9]+$'
fail() { echo "$(date '+%F %T') 백업 실패: $*" >&2; exit 1; }

MODE="${1:-auto}" NAME="${2:-}"
case "$MODE" in
  auto) DIR="$ROOT"; NAME=fitness ;;
  manual)
    DIR="$ROOT/manual"
    [[ "$NAME" =~ ^[A-Za-z0-9][A-Za-z0-9_-]*$ ]] || fail "이름은 영문 · 숫자 · - · _로 적는다. 예: backup.sh manual before-v30" ;;
  list | clean) ;;
  *) fail "쓰는 법: backup.sh, backup.sh manual <이름>, backup.sh list, backup.sh clean" ;;
esac

# 그 백업을 만든 때(초). 우리 백업인지 모르겠으면 실패한다
born() {
  local first
  first=$(gunzip -c "$1" 2> /dev/null | head -n 1 | tr -d '\0') || true
  if [[ "$first" =~ $MARK ]]; then
    date -d "${BASH_REMATCH[1]}" +%s
  elif [[ "$1" =~ ^"$ROOT"/fitness-([0-9]{8})-([0-9]{2})([0-9]{2})([0-9]{2})?\.sql\.gz$ ]]; then
    date -d "${BASH_REMATCH[1]} ${BASH_REMATCH[2]}:${BASH_REMATCH[3]}" +%s # 첫 줄이 없는 예전 자동 백업
  else
    return 1
  fi 2> /dev/null
}

when() { date -d "@$1" '+%F %H:%M'; }
ago() { echo "$((($(date +%s) - $1) / 86400))일 $((($(date +%s) - $1) % 86400 / 3600))시간"; }

# ~/backups를 훑는다. list는 보여 주기만 하고, clean은 때가 된 것과 그 체크섬을 지운다.
# 지우는 것은 우리 백업이 분명한 파일뿐이다. 모르는 파일은 지우지 않고 알린다
sweep() {
  local act=$1 f t now late bad=0
  now=$(date +%s)
  while IFS= read -r -d '' f; do
    [ -e "$f" ] || continue # 방금 백업과 함께 지운 체크섬
    case "$f" in
      "$ROOT/.lock" | "$ROOT/backup.log") continue ;;
      *.sql.gz.sha256)
        [ ! -e "${f%.sha256}" ] || continue
        # 짝이 없는 체크섬. 지우다가 꺼지면 남는다
        if grep -qxE "[0-9a-f]{64}  $(basename "${f%.sha256}" | sed 's/\./\\./g')" "$f"; then
          if [ "$act" = clean ]; then rm -f -- "$f" || bad=1; else echo "지움    짝이 없는 체크섬  ${f#"$ROOT"/}"; fi
          continue
        fi ;;
    esac
    if ! t=$(born "$f") || [ "$t" -gt $((now + 3600)) ]; then
      echo "모름    백업이면 만든 지 7일 안에 손으로 지운다($(ago "$(stat -c %Y "$f")") 전에 바뀜)  ${f#"$ROOT"/}"
    elif [ $((now - t)) -lt $((KEEP - NEXT)) ]; then
      [ "$act" = clean ] || echo "둔다    $(when "$t")에 만듦, 늦어도 $(when $((t + KEEP)))에 지움, $(du -h "$f" | cut -f1)  ${f#"$ROOT"/}"
    elif [ "$act" = list ]; then
      echo "지움    $(when "$t")에 만듦, 다음에 돌 때  ${f#"$ROOT"/}"
    else
      rm -f -- "$f" "$f.sha256" || bad=1
      if [ -e "$f" ]; then
        bad=1; echo "지우지 못했다. 손으로 지운다: $f" >&2
      else
        late=; [ $((now - t)) -le "$KEEP" ] || late='. 7일을 넘긴 백업이 있었다'
        echo "지웠다  ${f#"$ROOT"/} ($(ago "$t") 됨)$late"
      fi
    fi
  done < <(find "$ROOT" -mindepth 1 -type f -not -name '.*.part' -not -name '.*.part.sha256' -print0 | LC_ALL=C sort -z)
  return $bad
}

if [ "$MODE" = list ]; then
  [ -d "$ROOT" ] || fail "$ROOT 폴더가 없다"
  sweep list
  exit
fi

mkdir -p "$ROOT/manual" || fail "$ROOT 폴더를 만들 수 없다"
chmod 700 "$ROOT" "$ROOT/manual" || fail "$ROOT의 권한을 바꿀 수 없다"

# 백업 · 정리 · 확인이 겹치면 앞의 것이 끝나기를 기다린다
exec 9> "$ROOT/.lock" || fail "$ROOT에 쓸 수 없다"
flock -w 300 9 || fail "다른 백업이나 확인이 5분 넘게 끝나지 않는다"

# 이 줄 뒤로는 혼자다. 앞에서 갑자기 꺼지며 남긴 쓰다 만 파일을 치운다
find "$ROOT" "$ROOT/manual" -maxdepth 1 -type f \( -name '.*.sql.gz.part' -o -name '.*.sql.gz.part.sha256' \) -delete

PART='' FILE=''
# 어떻게 끝나든 쓰다 만 것을 치우고 때가 된 것을 지운다. 백업이 실패한 날에도 지운다
finish() {
  code=$?
  trap - EXIT
  set +e
  [ -z "$PART" ] || rm -f "$PART" "$PART.sha256"
  sweep clean || { [ "$code" != 0 ] || code=1; }
  if [ "$code" != 0 ] && [ "$MODE" != clean ]; then
    last=$(find "$ROOT" -type f -name '*.sql.gz' -print0 | while IFS= read -r -d '' f; do t=$(born "$f") && echo "$t $f"; done | sort -n | tail -n 1)
    if [ -n "$last" ]; then
      echo "마지막 백업은 $(ago "${last%% *}") 전 것이다. $(when $((${last%% *} + KEEP)))이 되기 전에 지워진다: ${last#* }" >&2
    else
      echo "남은 백업이 하나도 없다" >&2
    fi
  fi
  exit "$code"
}
trap finish EXIT
trap 'exit 1' HUP INT TERM

[ "$MODE" != clean ] || exit 0

while FILE="$DIR/$NAME-$(date +%Y%m%d-%H%M%S).sql.gz"; [ -e "$FILE" ]; do sleep 1; done
PART="$DIR/.$(basename "$FILE").part"

# 표의 수를 먼저 물어 둔다. 파일에 든 표의 수와 견준다
tables=$(docker compose exec -T postgres sh -c \
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -X -At -c "select count(*) from pg_tables where schemaname = \$\$public\$\$"' < /dev/null) || fail "DB에 묻지 못했다"
[[ "$tables" =~ ^[0-9]+$ ]] || fail "DB에 묻지 못했다"

# 다 쓰고 검사까지 마친 뒤에야 제 이름을 준다
set +e
{
  echo "-- balancefit-backup v1 $(date +%Y-%m-%dT%H:%M:%S%:z) tables=$tables"
  docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --lock-wait-timeout=60s' < /dev/null
} | gzip > "$PART"
codes=("${PIPESTATUS[@]}")
set -e
# 쓰기가 막히면 읽던 쪽도 따라 멈춘다. 그래서 쓰기를 먼저 본다
[ "${codes[1]}" = 0 ] || fail "파일을 쓰다가 멈췄다(gzip 종료 코드 ${codes[1]}). 디스크가 찼는지 본다"
[ "${codes[0]}" = 0 ] || fail "DB를 읽다가 멈췄다(pg_dump 종료 코드 ${codes[0]})"
gzip -t "$PART" || fail "압축 파일이 깨졌다"
gunzip -c "$PART" | tail -n 20 | grep -q '^-- PostgreSQL database dump complete' || fail "덤프가 끝까지 쓰이지 않았다"
found=$(gunzip -c "$PART" | grep '^COPY public\.' | cut -d' ' -f2 || true)
grep -qx 'public\.flyway_schema_history' <<< "$found" || fail "마이그레이션 기록이 없다. 다른 DB를 뜬 것 같다. .env의 POSTGRES_DB를 본다"
[ "$(wc -l <<< "$found")" = "$tables" ] || fail "DB의 표는 ${tables}개인데 파일에는 $(wc -l <<< "$found")개다. 배포와 겹쳤으면 다시 해 본다"

sum=$(sha256sum < "$PART" | cut -d' ' -f1) || true
[[ "$sum" =~ ^[0-9a-f]{64}$ ]] || fail "체크섬을 만들지 못했다"
echo "$sum  $(basename "$FILE")" > "$PART.sha256"
sync "$PART" "$PART.sha256"
mv "$PART.sha256" "$FILE.sha256"
mv "$PART" "$FILE"
echo "$(date '+%F %T') $FILE $(du -h "$FILE" | cut -f1) 표 ${tables}개"
