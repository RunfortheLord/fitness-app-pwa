import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { createProgramRepository } from '@repositories/programRepository'
import {
  createSettingsRepository,
  settingsRepository,
} from '@repositories/settingsRepository'
import {
  createWorkoutRepository,
  workoutRepository,
} from '@repositories/workoutRepository'
import { createBackupService, validateBackup } from '@services/backupService'
import { createTestDatabase, destroyTestDatabase } from '@test/database'
import { seedProgram, testLocalDate } from '@test/seedFactories'
import { ExerciseHistory } from './ExerciseHistory'

it('retains machine labels through completion and backup and filters before limiting history', async () => {
  const database = createTestDatabase()
  try {
    const program = await seedProgram(database)
    const active = await createProgramRepository(database).activateTemplate(
      program.template.id,
    )
    const workouts = createWorkoutRepository(database)
    const settings = createSettingsRepository(database)
    await settings.saveExerciseHistoryLimit(1)
    await expect(settings.saveExerciseHistoryLimit(11)).rejects.toThrow()
    const start = () =>
      workouts.startWorkout({
        activeCycleId: active.cycle.id,
        dayId: active.days[0].id,
        localDate: testLocalDate,
      })
    for (const [index, label] of ['Home', 'Travel'].entries()) {
      const session = await start()
      await workouts.saveMachineLabel(
        session.exercises[0].id,
        ' ' + label + ' ',
      )
      expect(
        (await workouts.getActiveWorkoutStructure())?.exercises[0].machineLabel,
      ).toBe(label)
      await workouts.updateWorkoutSet(session.sets[0].id, {
        metricValues: { weight: 100 + index * 20, reps: 8 },
        completed: true,
      })
      await workouts.completeWorkout({
        workoutId: session.workout.id,
        completedAt: new Date(Date.now() + 1000 * (index + 1)).toISOString(),
      })
    }
    const current = (await start()).exercises[0]
    expect(current.machineLabel).toBeUndefined()
    const sessions = await workouts.exerciseSessions(current)
    expect(sessions.map((row) => row.entries[0].sets.length)).toEqual([1, 1])
    const copy = await createBackupService(database).createJsonBackup()
    const result = validateBackup(copy.backup, copy.filename)
    if (!result.ok) throw new Error('Backup did not validate')
    expect(
      result.backup.data.workoutHistoryExercises
        .map((row) => row.machineLabel)
        .sort(),
    ).toEqual(['Home', 'Travel'])
    expect(result.backup.data.userSettings[0].exerciseHistoryLimit).toBe(1)
    vi.spyOn(workoutRepository, 'exerciseSessions').mockResolvedValue(sessions)
    vi.spyOn(settingsRepository, 'getSettings').mockResolvedValue(
      await settings.getSettings(),
    )
    const save = vi.fn(async (label: string) =>
      workouts.saveMachineLabel(current.id, label),
    )
    render(<ExerciseHistory exercise={current} onSave={save} />)
    fireEvent.click(screen.getByRole('button', { name: 'Exercise history' }))
    expect(await screen.findByText(/120 lb/)).toBeTruthy()
    expect(screen.queryByText(/100 lb/)).toBeNull()
    fireEvent.change(screen.getByLabelText('Saved machines'), {
      target: { value: 'Home' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Use this machine' }))
    expect(await screen.findByText(/100 lb/)).toBeTruthy()
    expect(save).toHaveBeenCalledWith('Home')
    fireEvent.click(screen.getByLabelText('Show all machines'))
    expect(screen.getByText(/120 lb/)).toBeTruthy()
  } finally {
    cleanup()
    vi.restoreAllMocks()
    await destroyTestDatabase(database)
  }
})
