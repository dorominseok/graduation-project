import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ExerciseGroup } from '../../api/types.ts'
import { sheetExercises } from './journalSheet.ts'

const GROUP: ExerciseGroup = {
  exerciseId: 5,
  round: 2,
  exerciseName: '바벨 벤치프레스',
  exerciseNameEn: 'Barbell Bench Press',
  measureType: 'WEIGHT_REPS',
  sets: [
    {
      id: 11,
      clientSetId: 'a',
      setNo: 1,
      weightKg: 80,
      reps: 9,
      durationSec: null,
      isWarmup: false,
      targetReps: 10,
      bodyWeightKg: 75,
      manualRir: 2,
      toFailure: true,
      effectiveRir: 0,
      recordedAt: '2026-12-31T19:00:00+09:00',
    },
  ],
}

test('저장할 이미지에는 그리는 데 쓰는 칸만 넘긴다. RIR 세 칸은 자료에도 없다', () => {
  assert.deepEqual(sheetExercises([GROUP]), [
    {
      exerciseId: 5,
      round: 2,
      exerciseName: '바벨 벤치프레스',
      exerciseNameEn: 'Barbell Bench Press',
      measureType: 'WEIGHT_REPS',
      sets: [{ weightKg: 80, reps: 9, durationSec: null, isWarmup: false, targetReps: 10 }],
    },
  ])
})

test('화면이 쓰는 자료는 건드리지 않는다', () => {
  const before = structuredClone(GROUP)
  sheetExercises([GROUP])
  assert.deepEqual(GROUP, before)
})
