#!/usr/bin/env bash
# backup.sh · verify-backup.sh 시험. 일회용 DB를 새로 만들어 쓰고 끝나면 지운다. CI가 deploy/가 바뀔 때마다 돌린다.
#   bash deploy/test/backup_test.sh
# shellcheck disable=SC2016,SC2034 # ok()가 조건을 글자로 받아 그때 푼다
set -uo pipefail

SRC="$(cd "$(dirname "$0")/.." && pwd)"
WORK=$(mktemp -d)
# compose.yml의 name(balancefit)보다 앞선다. 같은 컴퓨터에 진짜가 떠 있어도 이름이 달라 섞이지 않는다
export COMPOSE_PROJECT_NAME="backup-test-$$" HOME="$WORK/home"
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
said() { grep -q "$1" "$WORK/out"; }
count() { find "$B" -maxdepth "${2:-1}" -type f -name "$1" 2> /dev/null | wc -l; }
sums_ok() { (cd "$B" && sha256sum -c ./*.sha256 && cd manual && sha256sum -c ./*.sha256) > /dev/null 2>&1; }
newest() { find "$B" -maxdepth 1 -name 'fitness-*.sql.gz' | sort | tail -n 1; }
fingerprint() { find "$B" -type f -name '*.sql.gz' -exec sha256sum {} + | sort | sha256sum; }
db() { docker compose exec -T postgres psql -U fitness -d fitness -X -q -At -v ON_ERROR_STOP=1 "$@"; }
# 가짜 명령을 앞에 세운다: fake <명령> <내용>
fake() { printf '#!/usr/bin/env bash\n%s\n' "$2" > "$WORK/bin/$1"; chmod +x "$WORK/bin/$1"; }
faked() { PATH="$WORK/bin:$PATH" "$@"; }
real_docker=$(command -v docker)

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
volumes=$(anonymous)
run ./verify-backup.sh
ok "되살아난다: 표 3개, 5022행" '[ $code = 0 ] && said "표 3개, 5022행" && said "Flyway V2, 실패 0"'
ok "임시 컨테이너와 볼륨이 남지 않는다" '[ -z "$(docker ps -aq --filter name=balancefit-verify-)" ] && [ "$volumes" = "$(anonymous)" ]'
run ./backup.sh manual before-v3
ok "수동 백업은 따로 둔다" '[ $code = 0 ] && [ "$(find "$B/manual" -name "before-v3-*.sql.gz" | wc -l)" = 1 ]'
run ./backup.sh manual "../../etc/x"
ok "이름에 경로를 넣으면 거절한다" '[ $code != 0 ] && said "이름은 영문"'
run ./backup.sh manaul x
ok "잘못 적은 명령은 거절한다" '[ $code != 0 ] && said "쓰는 법"'

echo "2. 만들다가 실패 — 온전한 이름의 파일도, 쓰다 만 파일도 남지 않고 있던 것은 그대로다"
kept=$(fingerprint)
clean() { [ "$code" != 0 ] && [ "$kept" = "$(fingerprint)" ] && [ "$(count '.*.part*' 2)" = 0 ] && said "백업 실패"; }
fake docker 'printf "COPY public.users (id) FROM stdin;\n1\n2\n"; exit 1'
run faked ./backup.sh; ok "덤프 도중 실패" 'clean && said "DB를 읽다가"'
fake docker 'printf "COPY public.users (id) FROM stdin;\n1\n2\n"; exit 0'
run faked ./backup.sh; ok "끝까지 못 썼는데 성공이라고 답함" 'clean && said "끝까지 쓰이지"'
fake docker 'printf -- "--\n-- PostgreSQL database dump complete\n--\n"'
run faked ./backup.sh; ok "빈 DB" 'clean && said "표가 하나도 없다"'
rm "$WORK/bin/docker"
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
fake docker 'printf "COPY public.users (id) FROM stdin;\n"; sleep 30'
PATH="$WORK/bin:$PATH" setsid ./backup.sh > "$WORK/out" 2>&1 & pid=$!; sleep 1
ok "쓰는 동안에는 다른 이름이다" '[ "$(count ".*.part")" = 1 ] && [ "$kept" = "$(fingerprint)" ]'
kill -KILL -- "-$pid"; wait "$pid" 2> /dev/null
rm "$WORK/bin/docker"
run ./backup.sh; ok "갑자기 꺼지며 남긴 파일은 다음 백업이 치운다" '[ $code = 0 ] && [ "$(count ".*.part")" = 0 ]'
mv "$B" "$B.keep"; touch "$B"
run ./backup.sh; ok "폴더를 만들 수 없음" '[ $code != 0 ] && said "백업 실패"'
rm "$B"; mv "$B.keep" "$B"

echo "3. 겹침"
n=$(count 'fitness-*.sql.gz')
./backup.sh > "$WORK/o1" 2>&1 & p1=$!; ./backup.sh > "$WORK/o2" 2>&1 & p2=$!; ./backup.sh manual same > "$WORK/o3" 2>&1 & p3=$!
wait $p1; c1=$?; wait $p2; c2=$?; wait $p3; c3=$?; cat "$WORK"/o[123] > "$WORK/out"
ok "자동 둘과 수동 하나를 함께 불러도 모두 성공하고 덮어쓰지 않는다" '[ $c1$c2$c3 = 000 ] && [ "$(count "fitness-*.sql.gz")" = $((n + 2)) ] && sums_ok'

echo "4. 보관 기간"
age() { touch -d "$2" "$1"; }
# 이름의 날짜까지 옛것으로 만든다
old() { local f; f="$B/fitness-$(date -d "$1" +%Y%m%d-%H%M).sql.gz"; cp "$(newest)" "$f"; cp "$(newest).sha256" "$f.sha256"; age "$f" "$1"; age "$f.sha256" "$1"; echo "$f"; }
day6=$(old "6 days ago") day7=$(old "7 days ago") day8=$(old "8 days ago")
mkdir -p "$B/other"; for f in notes.txt fitness-notes.txt other/fitness-x.sql.gz manual/before-v1-x.sql.gz; do echo x > "$B/$f"; age "$B/$f" "30 days ago"; done
env_file nope fitness; docker compose up -d postgres > /dev/null 2>&1; run ./backup.sh
ok "백업이 실패한 날에는 아무것도 지우지 않는다" '[ $code != 0 ] && [ -f "$day7" ] && [ -f "$day8" ]'
env_file fitness fitness; docker compose up -d --wait postgres > /dev/null 2>&1; run ./backup.sh
ok "7일이 지난 자동 백업과 그 체크섬만 지운다" '[ $code = 0 ] && [ ! -e "$day8" ] && [ ! -e "$day8.sha256" ] && [ ! -e "$day7" ] && [ -f "$day6" ] && [ -f "$day6.sha256" ]'
ok "수동 백업과 상관없는 파일은 그대로다" '[ -f "$B/manual/before-v1-x.sql.gz" ] && [ -f "$B/notes.txt" ] && [ -f "$B/fitness-notes.txt" ] && [ -f "$B/other/fitness-x.sql.gz" ]'
ok "오래된 수동 백업은 알려 준다" 'said "7일이 지난 수동 백업.*before-v1-x"'

echo "5. 깨진 파일은 되살리기 전에 거른다"
bad="$WORK/bad.sql.gz"; good=$(newest)
head -c 3000 "$good" > "$bad"; run ./verify-backup.sh "$bad"; ok "잘린 파일" '[ $code != 0 ] && said "압축 파일이 깨졌다"'
gunzip -c "$good" | head -n 200 | gzip > "$bad"; run ./verify-backup.sh "$bad"; ok "압축은 멀쩡한데 내용이 잘림" '[ $code != 0 ] && said "끝이 잘린"'
cp "$good" "$bad"; printf 'XXXX' | dd of="$bad" bs=1 seek=2000 conv=notrunc 2> /dev/null; run ./verify-backup.sh "$bad"; ok "가운데가 깨짐" '[ $code != 0 ] && said "깨졌다"'
gunzip -c "$good" | sed 's/u1@example/u1@changed/' | gzip > "$bad"; cp "$good.sha256" "$bad.sha256"; run ./verify-backup.sh "$bad"; ok "체크섬이 다름" '[ $code != 0 ] && said "체크섬이 다르다"'
rm "$bad.sha256"
run ./verify-backup.sh "$B/none.sql.gz"; ok "없는 파일" '[ $code != 0 ] && said "파일이 없다"'

echo "6. 되살리다가 실패"
gunzip -c "$good" | sed '/^COPY public.users/i insert into no_such_table values (1);' | gzip > "$bad"; run ./verify-backup.sh "$bad"; ok "SQL 오류" '[ $code != 0 ] && said "no_such_table" && said "SQL 오류로 멈췄다"'
fake docker "if [ \"\$1\" = run ]; then echo 'no space left on device' >&2; exit 125; fi; exec $real_docker \"\$@\""
run faked ./verify-backup.sh; ok "임시 DB를 만들지 못함" '[ $code != 0 ] && said "임시 컨테이너를 만들지 못했다"'
fake docker "if [ \"\$1\" = rm ]; then exit 1; fi; exec $real_docker \"\$@\""
run faked ./verify-backup.sh; ok "임시 DB를 지우지 못하면 알려 준다" '[ $code != 0 ] && said "지우지 못했다"'
rm "$WORK/bin/docker"; docker ps -aq --filter name=balancefit-verify- | xargs -r docker rm -fv > /dev/null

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
