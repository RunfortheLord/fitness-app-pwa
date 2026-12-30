import { runRepository, type RunStructure } from '@repositories/runRepository'
import { workoutRepository } from '@repositories/workoutRepository'
import type {
  Run,
  WorkoutHistoryEntry,
  WorkoutHistoryExercise,
  WorkoutHistorySet,
} from '@shared-types/app'

export type HistoryPageState =
  | { status: 'loading' }
  | { status: 'empty' }
  | {
      status: 'ready'
      workouts: WorkoutHistoryEntry[]
      exerciseLabels: Map<string, string[]>
      runs: Run[]
      selected: WorkoutHistoryEntry | null
      selectedRun: RunStructure | null
      exercises: WorkoutHistoryExercise[]
      setsByExercise: Record<string, WorkoutHistorySet[]>
    }
  | { status: 'error'; message: string }

let cachedHistoryPageData: HistoryPageState | undefined

export function getCachedHistoryPageData() {
  return cachedHistoryPageData
}

export function setCachedHistoryPageData(state: HistoryPageState) {
  cachedHistoryPageData = state
}

export function clearCachedHistoryPageData() {
  cachedHistoryPageData = undefined
}

export async function loadHistoryWorkouts() {
  const structures =
    await workoutRepository.listCompletedWorkoutHistoryStructures(
      undefined,
      5000,
    )
  // Keep only searchable labels in the page cache, not every workout's sets.
  const exerciseLabels = new Map<string, string[]>()
  for (const { workout, exercises, setsByExercise } of structures) {
    const labels = exercises
      .filter(
        (exercise) =>
          !exercise.skipped &&
          setsByExercise[exercise.id]?.some((set) => set.completed),
      )
      .map((exercise) =>
        [exercise.exerciseSnapshot.exerciseName, exercise.machineLabel?.trim()]
          .filter(Boolean)
          .join(' · '),
      )
    exerciseLabels.set(workout.id, [...new Set(labels)])
  }
  return { workouts: structures.map((entry) => entry.workout), exerciseLabels }
}

export async function preloadHistoryPageData() {
  const [{ workouts, exerciseLabels }, runs] = await Promise.all([
    loadHistoryWorkouts(),
    runRepository.listRecentCompletedRuns(5000),
  ])
  const state: HistoryPageState =
    !workouts.length && !runs.length
      ? { status: 'empty' }
      : {
          status: 'ready',
          workouts,
          exerciseLabels,
          runs,
          selected: null,
          selectedRun: null,
          exercises: [],
          setsByExercise: {},
        }
  setCachedHistoryPageData(state)
  return state
}
