-- 세트별 RIR(결정 기록 D-44) — 그 세트에서 몇 번 더 할 수 있었는지. 0~4이고 4는 "4회 이상", NULL은 적지 않은 것이다(0과 다르다).
--
-- manual_rir: 직접 적은 값. 실패 · 워밍업 세트로 바꿔도 지우지 않는다(일반 세트로 되돌리면 돌아와야 한다). 그래서 워밍업이나
--             실패 세트에 값이 있는 것을 막지 않는다.
-- to_failure: 실패 세트에 RIR 0을 저절로 적용하는지. 실패 세트인지는 target_reps가 정한다.
--
-- 이미 있는 행은 고치지 않는다. 전의 실패 세트가 정말 한계까지 한 것인지 알 수 없어 0으로 채우지 않는다.
ALTER TABLE workout_sets
    ADD COLUMN manual_rir SMALLINT,
    ADD COLUMN to_failure BOOLEAN NOT NULL DEFAULT false,
    ADD CONSTRAINT ck_workout_sets_manual_rir
        CHECK (manual_rir BETWEEN 0 AND 4);
