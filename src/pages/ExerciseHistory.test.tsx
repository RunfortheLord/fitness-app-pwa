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
    const equipment = await database.exercises.toCollection().first()
    if (!equipment) throw new Error('Missing exercise')
    await database.exercises.update(equipment.id, { equipmentType: 'machine' })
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
    for (const [index, label] of ['', 'Travel'].entries()) {
      const session = await start()
      await workouts.saveMachineLabel(
        session.exercises[0].id,
        ' ' + label + ' ',
      )
      expect(
        (await workouts.getActiveWorkoutStructure())?.exercises[0].machineLabel,
      ).toBe(label || undefined)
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
    const save = vi.fn((label: string, makeDefault?: boolean) =>
      workouts.saveMachineLabel(current.id, label, makeDefault),
    )
    vi.spyOn(workoutRepository, 'isMachineExercise').mockImplementation(
      workouts.isMachineExercise,
    )
    vi.spyOn(workoutRepository, 'exerciseSessions').mockResolvedValue(sessions)
    vi.spyOn(settingsRepository, 'getSettings').mockImplementation(() =>
      settings.getSettings(),
    )
    render(<ExerciseHistory exercise={current} onSave={save} />)
    fireEvent.click(screen.getByRole('button', { name: 'Exercise history' }))
    expect(await screen.findByText(/120 lb/)).toBeTruthy()
    expect(screen.queryByText(/100 lb/)).toBeNull()
    fireEvent.change(
      screen.getByLabelText('Gym or machine for this exercise'),
      {
        target: { value: 'Home' },
      },
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'Use today and set as default' }),
    )
    expect(await screen.findByText(/100 lb/)).toBeTruthy()
    expect(save).toHaveBeenCalledWith('Home', true)
    expect(
      (await workouts.getActiveWorkoutStructure())?.exercises[0].machineLabel,
    ).toBe('Home')
    fireEvent.click(screen.getByLabelText('Show all machines'))
    expect(screen.getByText(/120 lb/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Saved machines'), {
      target: { value: 'Travel' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Use this machine' }))
    expect(await screen.findByRole('heading', { name: 'Travel' })).toBeTruthy()
    expect(save).toHaveBeenCalledWith('Travel')
    cleanup()
    for (const equipmentType of [
      'dumbbell',
      'barbell',
      'bodyweight',
      'cable',
    ] as const) {
      await database.exercises.update(equipment.id, { equipmentType })
      await expect(
        workouts.saveMachineLabel(current.id, 'Other', true),
      ).rejects.toThrow(/Only machine/)
      render(<ExerciseHistory exercise={current} onSave={save} />)
      fireEvent.click(screen.getByRole('button', { name: 'Exercise history' }))
      expect(await screen.findByText(/120 lb/)).toBeTruthy()
      expect(
        screen.queryByLabelText('Gym or machine for this exercise'),
      ).toBeNull()
      expect(screen.queryByText('All machines')).toBeNull()
      expect(screen.queryByText('Travel')).toBeNull()
      cleanup()
    }
    await database.exercises.update(equipment.id, { equipmentType: 'machine' })
    await workouts.discardWorkout(current.workoutId)
    const next = await start()
    expect(
      (await workouts.getActiveWorkoutStructure())?.exercises[0].machineLabel,
    ).toBe('Home')
    await workouts.updateWorkoutSet(next.sets[0].id, {
      metricValues: { weight: 90, reps: 10 },
      completed: true,
    })
    await workouts.completeWorkout({ workoutId: next.workout.id })
    const last = (await start()).exercises[0]
    await workouts.saveMachineLabel(last.id, 'Gym B', true)
    const copy = await createBackupService(database).createJsonBackup()
    const result = validateBackup(copy.backup, copy.filename)
    if (!result.ok) throw new Error('Backup did not validate')
    expect(
      result.backup.data.workoutHistoryExercises
        .map((row) => row.machineLabel)
        .sort(),
    ).toEqual(['Home', 'Travel', undefined])
    expect(
      Object.values(result.backup.data.userSettings[0].machineDefaults ?? {}),
    ).toEqual(['Gym B'])
    await workouts.saveMachineLabel(last.id, '', true)
    expect(
      (await workouts.getActiveWorkoutStructure())?.exercises[0].machineLabel,
    ).toBeUndefined()
    expect(result.backup.data.userSettings[0].exerciseHistoryLimit).toBe(1)
  } finally {
    cleanup()
    vi.restoreAllMocks()
    await destroyTestDatabase(database)
  }
})
