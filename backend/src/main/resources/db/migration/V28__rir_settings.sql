-- 기록 화면의 RIR 설정 두 가지(결정 기록 D-48). 무엇을 보일지만 정하고, 적은 RIR은 건드리지 않는다.
--
-- rir_quick_input:    쉬는 동안 휴식 타이머 위에서 방금 한 세트의 RIR을 적는다. 기본 켬
-- rir_last_reference: RIR을 고르는 자리에 지난번 같은 순서 세트의 RIR을 함께 보인다. 기본 끔
--
-- 기본값은 DB가 갖는다. 있던 계정에 그대로 들어가고, 이 칸을 모르는 서버의 가입도 된다.
ALTER TABLE users
    ADD COLUMN rir_quick_input    BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN rir_last_reference BOOLEAN NOT NULL DEFAULT false;
