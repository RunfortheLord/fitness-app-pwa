import { startOfMonth, subMonths } from 'date-fns'
import {
  addLocalDays,
  formatLocalDate,
  parseLocalDate,
  type LocalDateString,
} from './dates'
import { primaryMuscleLabel } from './exerciseSearch'
import {
  qualifiesForWorkoutHistory,
  type WorkoutHistoryStructure,
} from './historyDisplay'
import { createStrengthGraphPoints } from './strengthProgress'
import type { Exercise, Run, UserSettings } from '@shared-types/app'

export function changeBetween(first: number, last: number) {
  const delta = last - first
  return {
    delta,
    percent: first > 0 ? Math.round((delta / first) * 1000) / 10 : null,
  }
}

export function reviewTraining(
  today: LocalDateString,
  structures: WorkoutHistoryStructure[],
  runs: Run[],
  library: Exercise[],
  settings?: UserSettings,
) {
  const sessions = structures.filter(
    (s) => s.workout.localDate <= today && qualifiesForWorkoutHistory(s),
  )
  const points = createStrengthGraphPoints(sessions, settings)
  const groups = new Map(library.map((e) => [e.id, e.primaryMuscleGroups]))
  const muscles = new Map<string, number>()
  const breakdown = new Map<
    string,
    Map<string, { current: number; previous: number; last: LocalDateString }>
  >()
  const weekStart = addLocalDays(today, -6)
  const priorStart = addLocalDays(today, -13)
  for (const s of sessions) {
    const date = s.workout.localDate
    if (date < priorStart) continue
    const period = date < weekStart ? 'previous' : 'current'
    for (const e of s.exercises) {
      const count = (s.setsByExercise[e.id] ?? []).filter(
        (set) =>
          set.completed &&
          !['warm-up', 'technique set'].includes(set.plannedSet?.kind ?? ''),
      ).length
      if (!count) continue
      const labels = groups.get(e.exerciseId ?? '')?.map(primaryMuscleLabel)
      const lift = [e.exerciseSnapshot.exerciseName, e.machineLabel]
        .filter(Boolean)
        .join(' · ')
      for (const name of new Set(labels?.length ? labels : ['Unclassified'])) {
        if (period === 'current')
          muscles.set(name, (muscles.get(name) ?? 0) + count)
        const rows = breakdown.get(name) ?? new Map()
        const row = rows.get(lift) ?? { current: 0, previous: 0, last: date }
        row[period] += count
        if (date > row.last) row.last = date
        rows.set(lift, row)
        breakdown.set(name, rows)
      }
    }
  }
  function summarize(start: LocalDateString, end: LocalDateString) {
    const within = (row: { localDate: string }) =>
      row.localDate >= start && row.localDate <= end
    const workouts = sessions.filter((s) => within(s.workout))
    const seconds = workouts.reduce(
      (sum, s) => sum + s.workout.durationSeconds,
      0,
    )
    const cardio = runs.filter(within)
    return {
      start,
      end,
      count: workouts.length,
      average: workouts.length ? seconds / workouts.length : null,
      volume: points.filter(within).reduce((sum, p) => sum + p.totalVolume, 0),
      runs: cardio.length,
      meters: cardio.reduce((sum, r) => sum + r.distanceMeters, 0),
    }
  }
  const date = parseLocalDate(today)
  const first = startOfMonth(date)
  const previous = subMonths(date, 1)
  return {
    points,
    muscleDetails: [...breakdown]
      .map(([name, rows]) => {
        const lifts = [...rows]
          .map(([exercise, counts]) => ({ exercise, ...counts }))
          .sort((a, b) => b.current - a.current || b.last.localeCompare(a.last))
        return {
          name,
          current: muscles.get(name) ?? 0,
          previous: lifts.reduce((total, lift) => total + lift.previous, 0),
          lifts,
        }
      })
      .sort((a, b) => b.current - a.current || b.previous - a.previous),
    muscles: [...muscles].sort((a, b) => b[1] - a[1]),
    current: summarize(formatLocalDate(first), today),
    prior: summarize(
      formatLocalDate(startOfMonth(previous)),
      formatLocalDate(previous),
    ),
    weeks: [3, 2, 1, 0].map((i) =>
      summarize(addLocalDays(today, -7 * i - 6), addLocalDays(today, -7 * i)),
    ),
  }
}
