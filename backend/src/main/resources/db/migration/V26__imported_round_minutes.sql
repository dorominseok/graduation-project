-- 가져온 회차의 운동 시간(결정 기록 D-29, 2026-12-25).
--
-- 가져온 세트의 저장 시각은 지어낸 값(정오부터 1초씩)이라 회차 시간을 재면 "오후 12:00 시작 · 1분"이 된다. 일지에 적힌
-- "N분"을 회차마다 "회차:분"으로 둔다. 하루 시간은 직접 기록한 세트로 잰 시간에 이것을 더한다.
ALTER TABLE workout_sessions ADD COLUMN imported_minutes TEXT[];

-- 지금까지는 빈 날에 가져온 "N분"을 하루 보정값(duration_override_sec)에 넣었다. 가져온 회차가 1회차 하나뿐이면 그 회차의
-- 시간이 분명하므로 옮긴다. 가져온 회차가 여럿이면 누구의 시간인지(또는 합인지) 알 수 없어 그대로 둔다 — 하루 시간은 지금과 같다.
-- 가져온 세트는 client_set_id가 UUID 버전 5다(화면이 만든 것은 4).
UPDATE workout_sessions s
   SET imported_minutes = ARRAY['1:' || (s.duration_override_sec / 60)],
       duration_override_sec = NULL
 WHERE s.duration_override_sec >= 60
   AND s.duration_override_sec % 60 = 0
   AND (SELECT array_agg(DISTINCT w.round_no)
          FROM workout_sets w
         WHERE w.session_id = s.id
           AND substring(w.client_set_id::text FROM 15 FOR 1) = '5') = ARRAY[1]::SMALLINT[];
