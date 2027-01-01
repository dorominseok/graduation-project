#!/usr/bin/env bash
# 운영 DB를 파일로 떠 둔다. DB에서는 읽기만 한다.
#
#   backup.sh                 자동 백업. ~/backups/fitness-<때>.sql.gz, 7일이 지나면 지운다
#   backup.sh manual <이름>   배포 전처럼 손으로 뜨는 백업. ~/backups/manual/<이름>-<때>.sql.gz, 저절로 지우지 않는다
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
fail() { echo "$(date '+%F %T') 백업 실패: $*" >&2; exit 1; }

case "${1:-auto}" in
  auto) DIR="$ROOT"; NAME=fitness ;;
  manual)
    DIR="$ROOT/manual"; NAME="${2:-}"
    [[ "$NAME" =~ ^[A-Za-z0-9][A-Za-z0-9_-]*$ ]] || fail "이름은 영문 · 숫자 · - · _로 적는다. 예: backup.sh manual before-v30" ;;
  *) fail "쓰는 법: backup.sh 또는 backup.sh manual <이름>" ;;
esac
mkdir -p "$DIR" || fail "$DIR 폴더를 만들 수 없다"
chmod 700 "$ROOT" "$DIR"

# 자동과 수동이 겹치면 앞의 것이 끝나기를 기다린다
exec 9> "$ROOT/.lock" || fail "$ROOT에 쓸 수 없다"
flock -w 300 9 || fail "다른 백업이 5분 넘게 끝나지 않는다"

# 이 줄 뒤로는 혼자다. 앞에서 갑자기 꺼지며 남긴 쓰다 만 파일을 치우고, 있는 이름은 피한다
find "$DIR" -maxdepth 1 -type f -name '.*.part' -delete
while FILE="$DIR/$NAME-$(date +%Y%m%d-%H%M%S).sql.gz"; [ -e "$FILE" ]; do sleep 1; done
PART="$DIR/.$(basename "$FILE").part"
trap 'rm -f "$PART" "$PART.sha256"' EXIT
trap 'exit 1' HUP INT TERM

# 다 쓰고 검사까지 마친 뒤에야 제 이름을 준다
set +e
docker compose exec -T postgres sh -c \
  'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --lock-wait-timeout=60s' < /dev/null | gzip > "$PART"
codes=("${PIPESTATUS[@]}")
set -e
# 쓰기가 막히면 읽던 쪽도 따라 멈춘다. 그래서 쓰기를 먼저 본다
[ "${codes[1]}" = 0 ] || fail "파일을 쓰다가 멈췄다(gzip 종료 코드 ${codes[1]}). 디스크가 찼는지 본다"
[ "${codes[0]}" = 0 ] || fail "DB를 읽다가 멈췄다(pg_dump 종료 코드 ${codes[0]})"
gzip -t "$PART" || fail "압축 파일이 깨졌다"
gunzip -c "$PART" | tail -n 20 | grep -q '^-- PostgreSQL database dump complete' || fail "덤프가 끝까지 쓰이지 않았다"
tables=$(gunzip -c "$PART" | grep -c '^COPY public\.' || true)
[ "$tables" -gt 0 ] || fail "표가 하나도 없다. DB 이름을 확인한다"

(cd "$DIR" && sha256sum "$(basename "$PART")" | sed "s| .*| $(basename "$FILE")|") > "$PART.sha256" || fail "체크섬을 쓰지 못했다"
sync "$PART" "$PART.sha256"
mv "$PART.sha256" "$FILE.sha256"
mv "$PART" "$FILE"
echo "$(date '+%F %T') $FILE $(du -h "$FILE" | cut -f1) 표 ${tables}개"

# 새 백업이 성공한 뒤에만, 자동 백업만 지운다. 7일은 개인정보처리방침에 적은 기간이다.
# 매일 같은 때 도므로 한 시간을 빼야 7일째에 지워진다
old=(-type f -mmin "+$((7 * 24 * 60 - 60))")
find "$ROOT" -maxdepth 1 "${old[@]}" \( -name 'fitness-*.sql.gz' -o -name 'fitness-*.sql.gz.sha256' \) -delete
if [ -d "$ROOT/manual" ]; then
  find "$ROOT/manual" -maxdepth 1 "${old[@]}" -name '*.sql.gz' -printf '7일이 지난 수동 백업이 남아 있다. 확인하고 손으로 지운다: %p\n'
fi
