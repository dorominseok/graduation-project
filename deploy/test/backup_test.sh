#!/usr/bin/env bash
# backup.sh · verify-backup.sh 시험. 일회용 DB를 새로 만들어 쓰고 끝나면 지운다. CI가 deploy/가 바뀔 때마다 돌린다.
#   bash deploy/test/backup_test.sh
# shellcheck disable=SC2016,SC2034 # ok()가 조건을 글자로 받아 그때 푼다
set -uo pipefail

SRC="$(cd "$(dirname "$0")/.." && pwd)"
WORK=$(mktemp -d)
# compose.yml의 name(balancefit)보다 앞선다. 같은 컴퓨터에 진짜가 떠 있어도 이름이 달라 섞이지 않는다
export COMPOSE_PROJECT_NAME="backup-test-$$-$RANDOM" HOME="$WORK/home"
mkdir -p "$WORK/deploy" "$WORK/bin" "$HOME"
cp "$SRC"/backup.sh "$SRC"/verify-backup.sh "$SRC"/compose.yml "$WORK/deploy/"
# 서버 자리에는 아무것도 하지 않는 컨테이너를 세운다
printf 'services:\n  backend:\n    build: !reset null\n    image: postgres:16\n    entrypoint: [sleep, infinity]\n' > "$WORK/deploy/compose.override.yml"
env_file() { printf 'POSTGRES_DB=%s\nPOSTGRES_USER=%s\nPOSTGRES_PASSWORD=test\nJWT_SECRET=test\nDOMAIN=localhost\n' "$1" "$2" > "$WORK/deploy/.env"; }
cd "$WORK/deploy" || exit 1
trap 'docker compose down -v > /dev/null 2>&1; rm -rf "$WORK"' EXIT

B="$HOME/backups"
pass=0 failed=0
ok() { if eval "$2"; then pass=$((pass + 1)); echo "  ok    $1"; else failed=$((failed + 1)); echo "  실패  $1"; sed 's/^/        /' "$WORK/out" | tail -5; fi; }
run() { "$@" > "$WORK/out" 2>&1; code=$?; }
said() { grep -q -- "$1" "$WORK/out"; }
count() { find "$B" -maxdepth "${2:-1}" -type f -name "$1" 2> /dev/null | wc -l; }
sums_ok() { (cd "$B" && sha256sum -c ./*.sha256 && cd manual && sha256sum -c ./*.sha256) > /dev/null 2>&1; }
newest() { find "$B" -maxdepth 1 -name 'fitness-*.sql.gz' | sort | tail -n 1; }
fingerprint() { find "$B" -type f -name '*.sql.gz' -exec sha256sum {} + | sort | sha256sum; }
db() { docker compose exec -T postgres psql -U fitness -d fitness -X -q -At -v ON_ERROR_STOP=1 "$@"; }
# 가짜 명령을 앞에 세운다: fake <명령> <내용>
fake() { printf '#!/usr/bin/env bash\n%s\n' "$2" > "$WORK/bin/$1"; chmod +x "$WORK/bin/$1"; }
faked() { PATH="$WORK/bin:$PATH" "$@"; }
real_docker=$(command -v docker) real_date=$(command -v date) real_rm=$(command -v rm)
# pg_dump만 바꿔치기한다. 나머지 도커 명령은 진짜다
fake_dump() { fake docker "case \"\$*\" in *pg_dump*) $1 ;; *) exec $real_docker \"\$@\" ;; esac"; }
# 그때인 것처럼 돌린다: at <때> <명령…>. 시계가 서 있어 시각을 기다리는 곳에서는 끝나지 않으므로 1분이면 실패로 끝낸다
at() { local t=$1; shift; fake date "for a; do [ \"\$a\" != -d ] || exec $real_date \"\$@\"; done; exec $real_date -d '$t' \"\$@\""; faked timeout 60 "$@"; local c=$?; rm "$WORK/bin/date"; return $c; }
# 그때 만든 백업: made <때> [manual <이름>]. 만든 파일을 돌려준다
made() { at "$1" ./backup.sh "${@:2}" 2> /dev/null | awk '/sql\.gz .* 표 /{ print $3 }'; }
# 예전 방식의 백업: 첫 줄의 표시도 체크섬도 없다. legacy <원본> <새 파일>
legacy() { gunzip -c "$1" | sed '1{/^-- balancefit-backup/d}' | gzip > "$2"; }
# 내용을 고친 백업에 맞는 체크섬을 붙인다
seal() { (cd "$(dirname "$1")" && sha256sum "$(basename "$1")" > "$1.sha256"); }

env_file fitness fitness
docker compose up -d --wait postgres backend > "$WORK/out" 2>&1 || { cat "$WORK/out"; exit 1; }
db > /dev/null << 'SQL'
create table flyway_schema_history (installed_rank int primary key, version text, success boolean not null);
insert into flyway_schema_history values (1, '1', true), (2, '2', true);
create table users (id bigint generated always as identity primary key, email text not null unique, created_at timestamptz not null default now());
create table sets (id bigint generated always as identity primary key, user_id bigint not null references users, memo text);
insert into users (email) select 'u' || n || '@example.test' from generate_series(1, 20) n;
insert into sets (user_id, memo) select 1 + n % 20, case when n % 7 = 0 then E'줄\n바꿈\t탭 \\.' else '가나다' end from generate_series(1, 5000) n;
SQL
before=$(db -c "select md5(string_agg(t::text, '' order by id)) from sets t" < /dev/null)

echo "1. 정상"
run ./backup.sh
ok "자동 백업이 성공한다" '[ $code = 0 ] && [ "$(count "fitness-*.sql.gz")" = 1 ]'
ok "체크섬이 맞다" '(cd "$B" && sha256sum -c ./*.sha256 > /dev/null)'
ok "나만 읽는다(폴더 700, 파일 600)" '[ "$(stat -c %a "$B")" = 700 ] && [ "$(stat -c %a "$(newest)")" = 600 ]'
anonymous() { docker volume ls -q --filter label=com.docker.volume.anonymous | sort; }
leftovers() { docker ps -aq --filter name=balancefit-verify-; }
volumes=$(anonymous)
run ./verify-backup.sh
ok "되살아난다: 표 3개, 5022행" '[ $code = 0 ] && said "표 3개, 5022행" && said "Flyway V2, 실패 0"'
ok "임시 컨테이너와 볼륨이 남지 않는다" '[ -z "$(leftovers)" ] && [ "$volumes" = "$(anonymous)" ]'
run ./backup.sh manual before-v3
ok "수동 백업은 따로 둔다" '[ $code = 0 ] && [ "$(find "$B/manual" -name "before-v3-*.sql.gz" | wc -l)" = 1 ]'
run ./backup.sh manual "../../etc/x"
ok "이름에 경로를 넣으면 거절한다" '[ $code != 0 ] && said "이름은 영문"'
run ./backup.sh manaul x
ok "잘못 적은 명령은 거절한다" '[ $code != 0 ] && said "쓰는 법"'

echo "2. 만들다가 실패 — 온전한 이름의 파일도, 쓰다 만 파일도 남지 않고 있던 것은 그대로다"
kept=$(fingerprint)
clean() { [ "$code" != 0 ] && [ "$kept" = "$(fingerprint)" ] && [ "$(count '.*.part*' 2)" = 0 ] && said "백업 실패"; }
fake_dump 'printf "COPY public.users (id) FROM stdin;\n1\n2\n"; exit 1'
run faked ./backup.sh; ok "덤프 도중 실패" 'clean && said "DB를 읽다가"'
fake_dump 'printf "COPY public.users (id) FROM stdin;\n1\n2\n"; exit 0'
run faked ./backup.sh; ok "끝까지 못 썼는데 성공이라고 답함" 'clean && said "끝까지 쓰이지"'
fake_dump 'printf -- "--\n-- PostgreSQL database dump complete\n--\n"'
run faked ./backup.sh; ok "빈 DB" 'clean && said "마이그레이션 기록이 없다"'
fake_dump "$real_docker \"\$@\" | sed '/^COPY public.sets/,/^\\\\\\.\$/d'"
run faked ./backup.sh; ok "표 하나가 빠짐" 'clean && said "표는 3개인데 파일에는 2개"'
docker compose exec -T postgres psql -U fitness -d fitness -q -c 'create database other' < /dev/null
docker compose exec -T postgres psql -U fitness -d other -q -c 'create table t (id int)' < /dev/null
rm "$WORK/bin/docker"; env_file other fitness; docker compose up -d --wait postgres > /dev/null 2>&1
run ./backup.sh; ok "다른 DB를 골랐다(표가 있어도 거절한다)" 'clean && said "다른 DB를 뜬 것 같다"'
env_file fitness fitness; docker compose up -d --wait postgres > /dev/null 2>&1
docker compose exec -T postgres psql -U fitness -d fitness -q -c 'drop database other' < /dev/null
fake gzip 'if [ "$1" = -t ]; then exec /usr/bin/gzip "$@"; fi; head -c 100; exit 1'
run faked ./backup.sh; ok "압축 도중 실패" 'clean && said "파일을 쓰다가"'
rm "$WORK/bin/gzip"
run bash -c 'ulimit -f 1; exec ./backup.sh'; ok "더 쓸 수 없음(디스크가 찬 것과 같다)" 'clean && said "파일을 쓰다가"'
fake sha256sum 'exit 1'
run faked ./backup.sh; ok "체크섬을 만들지 못함" clean
rm "$WORK/bin/sha256sum"
env_file nope fitness; docker compose up -d postgres > /dev/null 2>&1
run ./backup.sh; ok "없는 DB 이름" clean
env_file fitness nobody; docker compose up -d postgres > /dev/null 2>&1
run ./backup.sh; ok "없는 DB 사용자" clean
env_file fitness fitness; docker compose stop -t 5 postgres > /dev/null 2>&1
run ./backup.sh; ok "DB가 꺼져 있음" clean
docker compose up -d --wait postgres > /dev/null 2>&1
fake_dump 'printf "COPY public.users (id) FROM stdin;\n"; sleep 30'
PATH="$WORK/bin:$PATH" setsid ./backup.sh > "$WORK/out" 2>&1 & pid=$!; sleep 1
ok "쓰는 동안에는 다른 이름이다" '[ "$(count ".*.part")" = 1 ] && [ "$kept" = "$(fingerprint)" ]'
kill -KILL -- "-$pid"; wait "$pid" 2> /dev/null
rm "$WORK/bin/docker"
echo x > "$B/.fitness-20261201-040001.sql.gz.part.sha256"; echo x > "$B/manual/.before-v9-20261201-040001.sql.gz.part"; echo x > "$B/.mine.part"
echo "$(sha256sum < /dev/null | cut -d' ' -f1)  fitness-20261201-040001.sql.gz" > "$B/fitness-20261201-040001.sql.gz.sha256"
run ./backup.sh; ok "갑자기 꺼지며 남긴 파일은 다음 백업이 치운다. 수동 백업의 것, 체크섬의 것, 짝을 잃은 체크섬까지" '[ $code = 0 ] && [ "$(count ".*.sql.gz.part*" 2)" = 0 ] && [ ! -e "$B/fitness-20261201-040001.sql.gz.sha256" ]'
ok "이름이 비슷할 뿐인 숨은 파일은 그대로다" '[ -f "$B/.mine.part" ]'; rm "$B/.mine.part"
mv "$B" "$B.keep"; touch "$B"
run ./backup.sh; ok "폴더를 만들 수 없음" '[ $code != 0 ] && said "백업 실패"'
rm "$B"; mv "$B.keep" "$B"

echo "3. 겹침"
n=$(count 'fitness-*.sql.gz')
./backup.sh > "$WORK/o1" 2>&1 & p1=$!; ./backup.sh > "$WORK/o2" 2>&1 & p2=$!; ./backup.sh manual same > "$WORK/o3" 2>&1 & p3=$!
wait $p1; c1=$?; wait $p2; c2=$?; wait $p3; c3=$?; cat "$WORK"/o[123] > "$WORK/out"
ok "자동 둘과 수동 하나를 함께 불러도 모두 성공하고 덮어쓰지 않는다" '[ $c1$c2$c3 = 000 ] && [ "$(count "fitness-*.sql.gz")" = $((n + 2)) ] && sums_ok'
aged=$(made "8 days ago" manual aged)
./verify-backup.sh "$aged" > "$WORK/out" 2>&1 & v=$!; sleep 0.5; ./backup.sh clean > "$WORK/o1" 2>&1; kill -0 $v 2> /dev/null; still=$?; wait $v; code=$?
ok "확인하는 중인 파일은 정리가 기다렸다가 지운다" '[ $code = 0 ] && said "정상" && [ $still != 0 ] && [ ! -e "$aged" ]'

echo "4. 보관 기간 — 개인정보처리방침의 7일"
# 만든 지 정확히 그만큼 지난 때에 정리를 돌린다
edge=$(made "2026-12-01 12:00:00" manual edge); t0=$(date -d '2026-12-01 12:00:00' +%s)
run at "@$((t0 + 143 * 3600 - 1))" ./backup.sh clean; ok "내일 새벽에도 7일이 안 될 것은 둔다(143시간 되기 1초 전)" '[ -f "$edge" ] && [ -f "$edge.sha256" ]'
run at "@$((t0 + 143 * 3600))" ./backup.sh list; ok "list는 지울 것을 보여 주기만 한다" 'said "^지움 .*manual/edge-" && [ -f "$edge" ]'
run at "@$((t0 + 143 * 3600))" ./backup.sh clean; ok "내일까지 두면 7일을 넘길 것은 오늘 지운다(143시간). 체크섬도 함께" '[ ! -e "$edge" ] && [ ! -e "$edge.sha256" ] && ! said "7일을 넘긴"'
edge=$(made "2026-12-01 12:00:00" manual edge); run at "@$((t0 + 7 * 86400 + 1))" ./backup.sh clean; ok "이미 7일을 넘긴 것은 넘겼다고 적고 지운다" '[ ! -e "$edge" ] && said "7일을 넘긴 백업이 있었다"'
edge=$(made "2026-12-01 12:00:00"); TZ=America/New_York at "@$((t0 + 143 * 3600 - 1))" ./backup.sh clean > "$WORK/out" 2>&1; a=$(ls "$edge"); TZ=Pacific/Auckland at "@$((t0 + 143 * 3600))" ./backup.sh clean > "$WORK/out" 2>&1
ok "서버의 시간대가 바뀌어도 같은 때에 지운다" '[ "$a" = "$edge" ] && [ ! -e "$edge" ]'

f=$(made "8 days ago" manual copied); cp "$f" "$B/manual/내 사본.sql.gz"; mv "$f" "$B/renamed.sql.gz"; mv "$f.sha256" "$B/renamed.sql.gz.sha256"
run ./backup.sh clean; ok "복사하거나 이름을 바꿔도 만든 때를 안다" '[ ! -e "$B/manual/내 사본.sql.gz" ] && [ ! -e "$B/renamed.sql.gz" ] && [ ! -e "$B/renamed.sql.gz.sha256" ]'

good=$(newest); n8=$B/fitness-$(date -d '8 days ago' +%Y%m%d)-0400.sql.gz n3=$B/fitness-$(date -d '3 days ago' +%Y%m%d)-0400.sql.gz
legacy "$good" "$n8"; legacy "$good" "$n3"; mkdir -p "$B/before-deploy" "$B/other"; legacy "$good" "$B/before-deploy/before-v29-20261201-050000.sql.gz"
for f in notes.txt fitness-notes.txt other/fitness-x.sql.gz manual/before-v1-x.sql.gz; do echo x > "$B/$f"; touch -d "30 days ago" "$B/$f"; done
echo 밖 > "$WORK/outside"; ln -s "$WORK/outside" "$B/fitness-20261201-0400.sql.gz"
run ./backup.sh clean
ok "예전 이름의 자동 백업도 이름의 날짜로 지운다. 3일 된 것은 둔다" '[ $code = 0 ] && [ ! -e "$n8" ] && [ -f "$n3" ]'
ok "우리 백업인지 모르는 것과 상관없는 파일은 지우지 않는다" '[ -f "$B/manual/before-v1-x.sql.gz" ] && [ -f "$B/notes.txt" ] && [ -f "$B/fitness-notes.txt" ] && [ -f "$B/other/fitness-x.sql.gz" ] && [ -f "$B/before-deploy/before-v29-20261201-050000.sql.gz" ] && [ -f "$WORK/outside" ] && [ -L "$B/fitness-20261201-0400.sql.gz" ]'
ok "그 대신 하나하나 알린다. 예전의 before-deploy 폴더도" '[ "$(grep -c "^모름 " "$WORK/out")" = 5 ] && said "^모름 .*before-deploy/before-v29"'
rm -r "$B/before-deploy" "$B/other" "$B/notes.txt" "$B/fitness-notes.txt" "$B/manual/before-v1-x.sql.gz" "$B/fitness-20261201-0400.sql.gz" "$n3"

f=$(made "8 days ago"); fake rm "for a; do [[ \"\$a\" != *.sql.gz ]] || exit 1; done; exec $real_rm \"\$@\""
run faked ./backup.sh clean; ok "지우지 못하면 실패로 끝나고 알린다" '[ $code != 0 ] && said "지우지 못했다"'; rm "$WORK/bin/rm"
env_file nope fitness; docker compose up -d --wait postgres > /dev/null 2>&1
f7=$(made "6 days ago"); [ -z "$f7" ]; run ./backup.sh
ok "백업이 실패한 날에도 기한이 된 것은 지우고, 마지막 백업이 언제 지워지는지 알린다" '[ $code != 0 ] && [ ! -e "$f" ] && [ -f "$good" ] && said "마지막 백업은 0일 0시간 전 것이다"'
env_file fitness fitness; docker compose up -d --wait postgres > /dev/null 2>&1

# 보름을 흉내 낸다. 새벽 4시대의 아무 때나 돌고(늦게 도는 날도 있다), 낮에는 손으로 뜬다. 돌 때마다 그 직전에 가장 오래된 것의 나이를 잰다
mv "$B" "$B.keep"
fake_dump 'printf -- "COPY public.flyway_schema_history (v) FROM stdin;\nCOPY public.users (v) FROM stdin;\nCOPY public.sets (v) FROM stdin;\n-- PostgreSQL database dump complete\n"'
sed -i "s|) exec $real_docker \"\$@\" ;; esac|psql*) echo 3 ;; esac|" "$WORK/bin/docker"
oldest=0
look() { local f m; for f in "$B"/*.sql.gz "$B"/manual/*.sql.gz; do [ -e "$f" ] || continue; m=$(gunzip -c "$f" | head -n 1 | cut -d' ' -f4); m=$(($1 - $(date -d "$m" +%s))); [ "$m" -le "$oldest" ] || oldest=$m; done; }
day() { date -d "$(date -d "2026-11-01 +$1 days" +%F) $2" +%s; }
for d in $(seq 0 15); do
  now=$(day "$d" "04:$((10 + d * 13 % 50)):0$((d % 7))"); look "$now"; at "@$now" ./backup.sh > /dev/null 2>&1
  for h in 03:59:59 05:01:00 05:59:30 23:59:00; do [ $((d % 3)) != 0 ] || at "@$(day "$d" $h)" ./backup.sh manual m > /dev/null 2>&1; done
done
ok "매일 돌면 한 시간까지 늦어도 무엇도 7일을 넘기지 않는다(가장 오래된 것 $((oldest / 3600))시간)" '[ "$oldest" -gt $((6 * 86400)) ] && [ "$oldest" -le $((7 * 86400)) ]'
ok "그러면서 날마다의 백업이 여섯 남는다" '[ "$(count "fitness-*.sql.gz")" = 6 ]'
rm "$B"/manual/*; oldest=0
now=$(day 17 04:59:00); look "$now"; at "@$now" ./backup.sh > "$WORK/out" 2>&1
ok "하루를 건너뛰면 자동 백업은 늦은 만큼만 넘기고($((oldest / 60 - 7 * 1440))분), 넘겼다고 적는다" '[ "$oldest" -gt $((7 * 86400)) ] && [ "$oldest" -lt $((7 * 86400 + 3600)) ] && said "7일을 넘긴 백업이 있었다"'
fake docker 'exit 1'
for d in $(seq 18 24); do run at "@$(day "$d" 04:00:01)" ./backup.sh; done
ok "백업이 이레 내리 실패하면 마지막 백업까지 지워지고, 하나도 없다고 알린다" '[ $code != 0 ] && [ "$(count "*.sql.gz" 2)" = 0 ] && said "남은 백업이 하나도 없다"'
rm "$WORK/bin/docker"; rm -r "$B"; mv "$B.keep" "$B"

echo "5. 깨진 파일은 되살리기 전에 거른다"
bad="$WORK/bad.sql.gz"; good=$(newest)
head -c 3000 "$good" > "$bad"; seal "$bad"; run ./verify-backup.sh "$bad"; ok "잘린 파일" '[ $code != 0 ] && said "압축 파일이 깨졌다"'
gunzip -c "$good" | head -n 200 | gzip > "$bad"; seal "$bad"; run ./verify-backup.sh "$bad"; ok "압축은 멀쩡한데 내용이 잘림" '[ $code != 0 ] && said "끝이 잘린"'
cp "$good" "$bad"; printf 'XXXX' | dd of="$bad" bs=1 seek=2000 conv=notrunc 2> /dev/null; run ./verify-backup.sh "$bad"; ok "가운데가 깨짐" '[ $code != 0 ] && said "깨졌다"'
gunzip -c "$good" | sed 's/u1@example/u1@changed/' | gzip > "$bad"; cp "$good.sha256" "$bad.sha256"; run ./verify-backup.sh "$bad"; ok "체크섬이 다름" '[ $code != 0 ] && said "체크섬이 다르다"'
n=0; for x in '' 'not-a-checksum' "$(head -c 40 "$good.sha256")"; do printf '%s' "$x" > "$bad.sha256"; run ./verify-backup.sh "$bad"; if [ $code != 0 ] && said "체크섬 파일이 깨졌다"; then n=$((n + 1)); fi; done
ok "체크섬 파일이 비었거나 글이 아니거나 잘림" '[ $n = 3 ]'
rm "$bad.sha256"; cp "$good" "$bad"
run ./verify-backup.sh "$bad"; ok "새 방식의 백업인데 체크섬이 사라짐 — 예전 백업으로 보지 않는다" '[ $code != 0 ] && said "체크섬이 사라졌다"'
run ./verify-backup.sh --old "$bad"; ok "--old를 붙여도 넘어가지 않는다" '[ $code != 0 ] && said "체크섬이 사라졌다"'
legacy "$good" "$bad"; run ./verify-backup.sh "$bad"; ok "예전 백업인지 알 수 없으면 멈추고 방법을 알려 준다" '[ $code != 0 ] && said "--old를 붙여"'
run ./verify-backup.sh --old "$bad"; ok "--old면 예전 백업을 확인하고, 모르는 것을 모른다고 적는다" '[ $code = 0 ] && said "5022행" && said "만든 그대로인지는 모른다"'
seal "$bad"; run ./verify-backup.sh "$bad"; ok "예전 백업이라도 체크섬이 있으면 그것으로 본다" '[ $code = 0 ] && said "체크섬    맞다"'
rm "$bad"; run ./verify-backup.sh "$bad"; ok "체크섬만 남음" '[ $code != 0 ] && said "체크섬만 있고"'
run ./verify-backup.sh "$B/none.sql.gz"; ok "없는 파일" '[ $code != 0 ] && said "파일이 없다"'
gunzip -c "$good" | sed '1s/tables=3/tables=4/' | gzip > "$bad"; seal "$bad"; run ./verify-backup.sh "$bad"; ok "백업할 때보다 표가 적음" '[ $code != 0 ] && said "표가 4개였는데 3개만"'
gunzip -c "$good" | awk '/^COPY public.flyway/ { print; skip = 1; next } skip && /^\\\.$/ { skip = 0 } !skip' | gzip > "$bad"; seal "$bad"; run ./verify-backup.sh "$bad"; ok "마이그레이션 기록이 비었음" '[ $code != 0 ] && said "기록이 비어 있다"'

echo "6. 되살리다가 실패"
gunzip -c "$good" | sed '/^COPY public.users/a x-person@example.test\tsecret@example.test\t2026-01-01' | gzip > "$bad"; seal "$bad"; run ./verify-backup.sh "$bad"; ok "SQL 오류는 줄과 번호만 남긴다. 행의 내용(이메일)은 적지 않는다" '[ $code != 0 ] && said "SQL 오류로 멈췄다(파일의 [0-9]*번째 줄, 오류 번호 22P02)" && ! said "@"'
fake docker "if [ \"\$1\" = create ]; then echo 'no space left on device' >&2; exit 125; fi; exec $real_docker \"\$@\""
run faked ./verify-backup.sh; ok "임시 DB를 만들지 못함" '[ $code != 0 ] && said "임시 컨테이너를 만들지 못했다"'
fake docker "if [ \"\$1\" = rm ]; then exit 1; fi; exec $real_docker \"\$@\""
run faked ./verify-backup.sh; ok "임시 DB를 지우지 못하면 알려 준다" '[ $code != 0 ] && said "지우지 못했다"'
rm "$WORK/bin/docker"; leftovers | xargs -r docker rm -fv > /dev/null
fake df 'echo "a b c 1000 e f"'; run faked ./verify-backup.sh; ok "디스크가 모자라면 운영 DB를 위해 시작하지 않는다" '[ $code != 0 ] && said "1GB도 남지"'; rm "$WORK/bin/df"
fake docker "a=(); for x; do [ \"\$x\" = 900 ] && x=6; a+=(\"\$x\"); done; exec $real_docker \"\${a[@]}\""
PATH="$WORK/bin:$PATH" setsid ./verify-backup.sh > "$WORK/out" 2>&1 & pid=$!
for _ in $(seq 40); do [ -z "$(leftovers)" ] || break; sleep 0.1; done; sleep 1; kill -KILL -- "-$pid"; wait "$pid" 2> /dev/null; rm "$WORK/bin/docker"; a=$(leftovers | wc -l)
for _ in $(seq 20); do [ -n "$(leftovers)" ] || break; sleep 1; done
ok "확인이 갑자기 꺼져도 되살린 DB는 스스로 사라진다(시험에서는 15분 대신 6초)" '[ "$a" = 1 ] && [ -z "$(leftovers)" ] && [ "$volumes" = "$(anonymous)" ]'

echo "7. 이 모든 일을 하는 동안 쓰던 DB는 그대로다"
sets() { db -c "select md5(string_agg(t::text, '' order by id)) from sets t" < /dev/null; }
databases() { db -c "select count(*) from pg_database" < /dev/null; }
ok "내용도 DB의 수도 같다" '[ "$before" = "$(sets)" ] && [ "$(databases)" = 4 ]'

echo "8. 되살리는 안내(docs/백업_복원_안내.md)에 적힌 명령을 그대로 꺼내 실행한다"
# 표시(<!-- 시험:이름 -->) 바로 뒤의 명령 덩이
step() { awk -v m="<!-- 시험:$1 -->" 'index($0, m) { on = 1; next } on == 1 && /```bash/ { on = 2; next } on == 2 && /```/ { exit } on == 2' "$SRC/../docs/백업_복원_안내.md"; }
steps() { : > "$WORK/out"; for s in "$@"; do [ -n "$(step "$s")" ] || { echo "문서에 $s 단계가 없다" >> "$WORK/out"; return 1; }; eval "$(step "$s")" >> "$WORK/out" 2>&1; done; }
FILE=$(newest)
db -c "delete from sets where id <= 1000; update users set email = 'changed@example.test' where id = 2; insert into users (email) values ('late@example.test')" < /dev/null > /dev/null
db -c "delete from sets where user_id = 3; delete from users where id = 3" < /dev/null > /dev/null
changed=$(sets)
gunzip -c "$FILE" | docker compose exec -T postgres psql -U fitness -d fitness > "$WORK/out" 2>&1; code=$?
ok "쓰고 있는 DB에 그대로 부으면 성공한 척하고 아무것도 되살아나지 않는다(전의 안내)" '[ $code = 0 ] && said ERROR && [ "$changed" = "$(sets)" ]'
steps 확인 멈춤 이름 되살리기 켜기; db -c "insert into sets (user_id, memo) values (1, '번호가 이어진다')" < /dev/null > /dev/null && db -c "delete from sets where memo = '번호가 이어진다'" < /dev/null > /dev/null; seq=$?
ok "안내대로 하면 백업한 때의 내용이 모두 돌아온다" 'said "되살리기 성공" && [ "$before" = "$(sets)" ] && [ $seq = 0 ]'
ok "옛 DB는 이름만 바뀐 채 남고, 되살리기 직전의 백업도 있다" '[ "$(databases)" = 5 ] && ls "$B"/manual/before-restore-*.sql.gz > /dev/null'
steps 탈퇴; ok "그사이 탈퇴한 사람의 번호를 찾아 준다" '[ "$(cat "$WORK/out")" = 3 ]'
steps 되돌아가기; ok "되돌아가면 되살리기 전의 내용이다" '[ "$changed" = "$(sets)" ]'
FILE="$bad"; steps 이름 되살리기
ok "되살리다가 실패하면 빈 DB로 남는다(반만 되살아나지 않는다)" 'said "되살리기 실패" && [ "$(db -c "select count(*) from pg_class where relnamespace = '"'public'::regnamespace"'" < /dev/null)" = 0 ]'
steps 되돌아가기; ok "그때도 되돌아간다" '[ "$changed" = "$(sets)" ]'
OLD=$(docker compose exec -T postgres psql -U fitness -d postgres -X -At -c "select datname from pg_database where datname like 'fitness_old_%' limit 1" < /dev/null); n=$(databases)
steps 지우기; ok "옛 DB 하나만 지운다" '[ "$(databases)" = $((n - 1)) ] && [ "$changed" = "$(sets)" ]'

echo; echo "통과 $pass, 실패 $failed"
[ "$failed" = 0 ]
