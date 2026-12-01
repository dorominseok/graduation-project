package com.fitness.backend.routine.domain;

import com.fitness.backend.analysis.domain.MuscleGroup;
import com.fitness.backend.analysis.domain.VolumeVerdict;
import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * 루틴을 짜는 시점의 한 판정 부위.
 *
 * @param weeklySets  기준일(어제)까지 최근 4주 주당 평균 세트 (분석 API와 같은 값)
 * @param verdict     그 값의 판정
 * @param lastTrained 그 부위에 본세트가 있는 가장 최근 날짜. <b>오늘 포함</b>. 한 번도 안 했으면 null
 * @param lesserSide  밀기/당기기·상체/하체 불균형에서 적은 쪽에만 속하는지. 다른 불균형의 많은 쪽이기도 하면 아니다
 * @param biggerSide  불균형의 많은 쪽에만 속하는지
 * @param recovering  피로가 기준(30%) 이상 남았는지 — 이 부위와 그 묶음을 오늘 뺀다(결정 기록 D-27). 회복 지도와 같은 함수로 정한다
 */
public record MuscleState(MuscleGroup muscle,
                          BigDecimal weeklySets,
                          VolumeVerdict verdict,
                          LocalDate lastTrained,
                          boolean lesserSide,
                          boolean biggerSide,
                          boolean recovering) {
}
