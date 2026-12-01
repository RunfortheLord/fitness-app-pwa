import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { db } from '@db/database'
import { formatLocalDate } from '@domain/dates'
import { resolvePrescription } from '@domain/periodization'
import { exerciseRepository } from '@repositories/exerciseRepository'
import { programRepository } from '@repositories/programRepository'
import { workoutRepository } from '@repositories/workoutRepository'

import {
  allShares,
  copySharedPlan,
  historyShare,
  programShare,
  shareSchema,
  workoutShare,
} from './shareData'

beforeEach(async () => {
  await db.delete()
  await db.open()
})

afterEach(async () => {
  await db.delete()
})

describe('Friends snapshots', () => {
  it('copies an editable program with new IDs and preserves its week prescriptions without notes', async () => {
    const exercise = await exerciseRepository.createExercise({
      name: 'Tempo bench',
      notes: 'Private exercise note',
      defaultRestSeconds: 90,
      trackingMethodId: 'weight_reps',
    })
    const program = await programRepository.createProgramTemplate({
      name: 'Strength block',
      days: [
        {
          name: 'Upper',
          notes: 'Private day note',
          exercises: [
            {
              exerciseId: exercise.id,
              targetSetCount: 3,
              targetWeight: 150,
              notes: 'Private set note',
            },
          ],
        },
      ],
    })
    const key = program.exercises[0].id
    await db.programTemplates.update(program.template.id, {
      periodization: {
        version: 1,
        enabled: true,
        startDate: '2026-11-08',
        selectedWeek: 2,
        defaults: {
          [key]: {
            included: true,
            optional: false,
            progression: 'double progression',
            notes: 'Private default note',
            referenceExerciseId: exercise.id,
            sets: [
              {
                kind: 'top set',
                count: 1,
                repsMin: 3,
                repsMax: 3,
                rir: 1,
                restSeconds: 180,
                maxExerciseId: exercise.id,
              },
            ],
          },
        },
        phases: [
          { id: 'base', name: 'Base', startWeek: 1, endWeek: 2, overrides: {} },
        ],
        weeks: [
          { phaseId: 'base', overrides: {} },
          {
            phaseId: 'base',
            overrides: {
              [key]: { notes: 'Private week note', optional: true },
            },
          },
        ],
        dayOffsets: { [program.days[0].id]: 1 },
      },
    })
    const share = shareSchema.parse(await programShare(program.template.id))
    expect(share.kind).toBe('program')
    if (share.kind !== 'program') throw new Error('Expected a program share.')
    expect(JSON.stringify(share)).not.toContain('Private')
    expect(JSON.stringify(share)).not.toContain('2026-11-08')

    await copySharedPlan(share)
    const copiedProgram = (await programRepository.listProgramTemplates()).find(
      (item) => item.id !== program.template.id,
    )!
    const structure = await programRepository.getTemplateStructure(
      copiedProgram.id,
    )
    const row = structure.exercisesByDay[structure.days[0].id][0]
    expect(row.id).not.toBe(key)
    expect(row.exerciseId).not.toBe(exercise.id)
    expect(row.targetWeight).toBe(150)
    const copiedPlan = structure.template.periodization!
    expect(copiedPlan.startDate).toBe(formatLocalDate(new Date()))
    expect(copiedPlan.dayOffsets).toEqual({ [structure.days[0].id]: 1 })
    expect(resolvePrescription(copiedPlan, 2, row.id)).toMatchObject({
      notes: '',
      optional: true,
      referenceExerciseId: row.exerciseId,
      sets: [
        expect.objectContaining({ maxExerciseId: row.exerciseId, repsMin: 3 }),
      ],
    })
    await programRepository.updateProgramTemplate(copiedProgram.id, {
      name: 'Edited copy',
    })
    expect(
      (await programRepository.getTemplate(program.template.id))?.name,
    ).toBe('Strength block')
  })

  it('snapshots the selected workout dates and combines every share type without private notes', async () => {
    const exercise = await exerciseRepository.createExercise({
      name: 'Bench',
      defaultRestSeconds: 90,
      trackingMethodId: 'weight_reps',
    })
    const program = await programRepository.createProgramTemplate({
      name: 'Chest',
      days: [
        {
          name: 'Workout',
          exercises: [{ exerciseId: exercise.id, targetSetCount: 1 }],
        },
      ],
    })
    const active = await programRepository.activateTemplate(program.template.id)
    async function complete(
      localDate: '2026-11-20' | '2026-11-22' | '2026-12-01',
      weight: number,
    ) {
      const started = await workoutRepository.startWorkout({
        activeCycleId: active.cycle.id,
        dayId: active.days[0].id,
        localDate,
      })
      await workoutRepository.updateWorkoutSet(started.sets[0].id, {
        metricValues: { weight, reps: 5 },
        completed: true,
      })
      await workoutRepository.updateWorkoutNotes(
        started.workout.id,
        'Private history note',
      )
      await workoutRepository.completeWorkout({
        workoutId: started.workout.id,
      })
      return started.workout.id
    }
    const workoutId = await complete('2026-11-20', 150)
    await complete('2026-11-22', 155)
    const one = await workoutShare(workoutId)
    expect(one).toMatchObject({
      kind: 'workout',
      snapshot: {
        date: '2026-11-20',
        exercises: [
          {
            name: 'Bench',
            sets: [expect.objectContaining({ weight: 150, reps: 5 })],
          },
        ],
      },
    })
    const snapshot = await historyShare({
      start: '2026-11-20',
      end: '2026-11-20',
    })
    await complete('2026-12-01', 165)
    expect(snapshot).toMatchObject({
      kind: 'history',
      snapshot: { sessions: [expect.objectContaining({ date: '2026-11-20' })] },
    })
    const collection = shareSchema.parse(await allShares('kg'))
    expect(collection.kind).toBe('collection')
    if (collection.kind !== 'collection')
      throw new Error('Expected a training collection.')
    expect(collection.snapshot.items.map((item) => item.kind)).toEqual([
      'program',
      'template',
      'pr',
      'history',
    ])
    expect(collection.snapshot.items[2]).toMatchObject({
      kind: 'pr',
      snapshot: { unit: 'kg', date: '2026-12-01', weight: 165 },
    })
    expect(collection.snapshot.items[3]).toMatchObject({
      kind: 'history',
      snapshot: {
        sessions: expect.arrayContaining([
          expect.objectContaining({ date: '2026-12-01' }),
          expect.objectContaining({ date: '2026-11-22' }),
          expect.objectContaining({ date: '2026-11-20' }),
        ]),
      },
    })
    expect(JSON.stringify({ one, collection })).not.toContain(
      'Private history note',
    )
  })
})
