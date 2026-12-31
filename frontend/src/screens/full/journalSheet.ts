import type { ExerciseGroup, SetInGroup } from '../../api/types.ts'

type SheetExercise = Omit<ExerciseGroup, 'sets'> & {
  sets: Pick<SetInGroup, 'weightKg' | 'reps' | 'durationSec' | 'isWarmup' | 'targetReps'>[]
}

/**
 * 저장할 이미지에 그릴 종목. 그리는 데 쓰는 칸만 골라 담는다(결정 기록 D-49). 이미지는 단체방에 올라가므로, 나만 보는 RIR을 그리지 않을 뿐
 * 아니라 자료에도 두지 않는다. 세트에 새 칸이 생겨도 여기에 적기 전에는 나가지 않는다.
 */
export function sheetExercises(exercises: ExerciseGroup[]): SheetExercise[] {
  return exercises.map((exercise) => ({
    ...exercise,
    sets: exercise.sets.map(({ weightKg, reps, durationSec, isWarmup, targetReps }) => ({ weightKg, reps, durationSec, isWarmup, targetReps })),
  }))
}
