-- 몸무게(결정 기록 D-26, 2026-12-02 친구 피드백) — 맨몸 운동에 내 몸무게, 어시스트 머신은 몸무게 − 보조 무게.
--
-- 사용자의 마지막 몸무게(다음 기록에 채운다)와, 세트마다 그때의 몸무게. 세트에 따로 두는 것은 몸무게가 바뀌어도
-- 지난 기록의 무게가 그대로여야 해서다. 맨몸·중량 맨몸·어시스트 종목의 세트만 담는다.
ALTER TABLE users ADD COLUMN body_weight_kg NUMERIC(5,2);
ALTER TABLE users ADD CONSTRAINT ck_users_body_weight CHECK (body_weight_kg BETWEEN 20 AND 300);
ALTER TABLE workout_sets ADD COLUMN body_weight_kg NUMERIC(5,2);
ALTER TABLE workout_sets ADD CONSTRAINT ck_workout_sets_body_weight CHECK (body_weight_kg BETWEEN 20 AND 300);

-- 어시스트 머신 — 무게 칸이 보조 무게다(실제로 드는 무게 = 몸무게 − 보조 무게)
ALTER TABLE exercises DROP CONSTRAINT ck_exercises_measure_type;
ALTER TABLE exercises ADD CONSTRAINT ck_exercises_measure_type
    CHECK (measure_type IN ('WEIGHT_REPS','BODYWEIGHT_REPS','WEIGHTED_BODYWEIGHT','ASSISTED_BODYWEIGHT','TIME'));
