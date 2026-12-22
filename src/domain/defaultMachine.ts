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


export function normalizeMachine(label?: string) {
  return label?.trim().replace(/\s+/g, ' ').toLowerCase() ?? ''
}

export function progressionKey(id: string, label?: string) {
  const machine = normalizeMachine(label)
  return machine ? JSON.stringify([id, machine]) : id
}
