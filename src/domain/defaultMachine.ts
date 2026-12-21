import type { UserSettings, WorkoutExercise } from '@shared-types/app'

export function machineKey(exercise: WorkoutExercise) {
  const { exerciseId, exerciseSnapshot } = exercise
  return JSON.stringify([
    exerciseSnapshot.trackingMethodId,
    exerciseId || null,
    exerciseId ? null : exerciseSnapshot.exerciseName,
  ])
}

export function defaultMachine(
  exercise: WorkoutExercise,
  settings?: UserSettings,
) {
  return settings?.machineDefaults?.[machineKey(exercise)] ?? ''
}
