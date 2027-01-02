import { differenceInCalendarDays } from 'date-fns'
import { addLocalDays, parseLocalDate, type LocalDateString } from './dates'
import {
  createStrengthGraphPoints,
  type StrengthGraphPoint,
} from './strengthProgress'
import type { WorkoutHistoryStructure as Session } from './historyDisplay'
import type {
  WorkoutHistoryExercise,
  WorkoutHistorySet,
} from '@shared-types/app'
import { progressionKey } from './defaultMachine'

export function liftLabel(e: WorkoutHistoryExercise) {
  return [e.exerciseSnapshot.exerciseName, e.machineLabel?.trim()]
    .filter(Boolean)
    .join(' · ')
}
function working(set: WorkoutHistorySet) {
  return !['warm-up', 'technique set'].includes(set.plannedSet?.kind ?? '')
}
export function totals(sessions: Session[]) {
  let sets = 0,
    reps = 0,
    skips = 0,
    unfinished = 0,
    seconds = 0,
    effort = 0,
    logged = 0
  const loads = new Map<number, number>()
  for (const s of sessions) {
    seconds += s.workout.durationSeconds
    for (const e of s.exercises) {
      if (e.skipped) {
        skips++
      }
      for (const set of s.setsByExercise[e.id] ?? []) {
        if (!working(set)) continue
        if (!set.completed) {
          unfinished++
          continue
        }
        sets++
        if (typeof set.metricValues.reps === 'number')
          reps += set.metricValues.reps
        if (set.rir != null) {
          effort += set.rir
          logged++
        }
        const method = e.exerciseSnapshot.trackingMethodId
        const load =
          method === 'weight_reps'
            ? set.metricValues.weight
            : method === 'added_weight_reps'
              ? set.metricValues.addedWeight
              : null
        if (typeof load === 'number' && load > 0)
          loads.set(load, (loads.get(load) ?? 0) + 1)
      }
    }
  }
  const points = createStrengthGraphPoints(sessions)
  const top = [...loads].sort((a, b) => b[1] - a[1])
  return {
    workouts: sessions.length,
    seconds,
    sets,
    reps,
    skips,
    unfinished,
    rir: logged ? effort / logged : null,
    load: top.length && top[0][1] !== top[1]?.[1] ? top[0][0] : null,
    volume: points.reduce((sum, p) => sum + p.totalVolume, 0),
    points,
  }
}
export function searchStats(
  sessions: Session[],
  matches: Map<string, string[]>,
  today: LocalDateString,
  days: number,
) {
  const selected = sessions
    .filter((s) => matches.has(s.workout.id) && s.workout.localDate <= today)
    .map((s) => {
      const hits = matches.get(s.workout.id)
      return hits?.length
        ? {
            ...s,
            exercises: s.exercises.filter((e) => hits.includes(liftLabel(e))),
          }
        : s
    })
  const start = addLocalDays(today, 1 - days)
  const prior = addLocalDays(start, -days)
  return {
    current: totals(
      days ? selected.filter((s) => s.workout.localDate >= start) : selected,
    ),
    previous: days
      ? totals(
          selected.filter(
            (s) => s.workout.localDate >= prior && s.workout.localDate < start,
          ),
        )
      : null,
  }
}

// Keep one best estimate per local day and machine, even with duplicate slots.
export function series(points: StrengthGraphPoint[]) {
  const groups = new Map<string, Map<LocalDateString, StrengthGraphPoint>>()
  for (const p of points) {
    if (p.estimatedOneRepMax === null) continue
    const days =
      groups.get(p.exerciseId) ?? new Map<LocalDateString, StrengthGraphPoint>()
    if ((days.get(p.localDate)?.estimatedOneRepMax ?? 0) < p.estimatedOneRepMax)
      days.set(p.localDate, p)
    groups.set(p.exerciseId, days)
  }
  return [...groups.values()].map((g) =>
    [...g.values()].sort((a, b) => a.localDate.localeCompare(b.localDate)),
  )
}
export function projection(
  points: StrengthGraphPoint[],
  target: number,
  today: LocalDateString,
) {
  const rows = (series(points)[0] ?? []).slice(-6)
  const last = rows.at(-1)
  if (!last) return null
  const first = rows[0]
  const span = differenceInCalendarDays(
    parseLocalDate(last.localDate),
    parseLocalDate(first.localDate),
  )
  const change = last.estimatedOneRepMax! - first.estimatedOneRepMax!
  const remaining = target - last.estimatedOneRepMax!
  const days = change > 0 ? Math.ceil((remaining * span) / change) : Infinity
  const recent = last.localDate >= addLocalDays(today, -14)
  const projected =
    days > 0 && days <= 365 ? addLocalDays(last.localDate, days) : null
  function reason() {
    if (rows.length < 4)
      return (
        'Log estimates on ' +
        (4 - rows.length) +
        ' more ' +
        (rows.length === 3 ? 'day' : 'days') +
        ' for a trend.'
      )
    if (span < 14) return 'Estimates need to span at least two weeks.'
    if (!recent) return 'Your last estimate is over two weeks old.'
    if (change === 0) return 'Your estimate is unchanged over this period.'
    if (
      change < 0 ||
      rows[rows.length - 1].estimatedOneRepMax! <
        rows[rows.length - 2].estimatedOneRepMax!
    )
      return 'Your estimate needs to trend upward again.'
    if (!projected) return 'The current pace puts this goal over a year away.'
    if (projected < today)
      return 'Log a new estimate to refresh this projection.'
    return null
  }
  const unavailable = reason()
  return {
    unavailable,
    change: span ? change : null,
    remaining,
    latest: last.estimatedOneRepMax!,
    date: remaining > 0 && !unavailable ? projected : null,
    count: rows.length,
  }
}

export function recoverySignals(
  sessions: Session[],
  points: StrengthGraphPoint[],
  today: LocalDateString,
) {
  const byId = new Map(sessions.map((s) => [s.workout.id, s]))
  const latestDeload = sessions
    .filter((s) => s.workout.isDeload)
    .map((s) => s.workout.localDate)
    .sort()
    .at(-1)
  return series(points).flatMap((rows) => {
    const [a, b, c] = rows.slice(-3)
    if (
      !c ||
      a.localDate < addLocalDays(today, -41) ||
      c.localDate < addLocalDays(today, -6) ||
      (latestDeload && latestDeload >= a.localDate)
    )
      return []
    if (
      !(
        a.estimatedOneRepMax! > b.estimatedOneRepMax! &&
        b.estimatedOneRepMax! > c.estimatedOneRepMax! &&
        c.estimatedOneRepMax! <= a.estimatedOneRepMax! * 0.95
      )
    )
      return []
    const flags = [b, c].map((p) => {
      const s = byId.get(p.workoutId)
      return s?.exercises.some(
        (e) =>
          e.exerciseId &&
          progressionKey(e.exerciseId, e.machineLabel) === p.exerciseId &&
          s.setsByExercise[e.id]?.some((set) => {
            const reps = set.metricValues.reps
            const min =
              set.targetSnapshot?.targetRepsMin ?? e.sessionTargetRepsMin
            return (
              set.completed &&
              working(set) &&
              ((set.rir != null && set.rir <= 1) ||
                (typeof reps === 'number' && min != null && reps < min))
            )
          }),
      )
    })
    return flags.every(Boolean)
      ? [{ name: c.exerciseName, rows: [a, b, c] }]
      : []
  })
}
export function blocks(sessions: Session[], weekly: boolean) {
  const groups = new Map<string, Session[]>()
  for (const s of sessions) {
    const w = s.workout
    const id = w.sourceActiveCycleId ?? w.sourceTemplateId
    if (!id || (weekly && !w.programWeekNumber)) continue
    const key = weekly ? id + '#' + w.programWeekNumber : id
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)?.push(s)
  }
  return [...groups]
    .map(([id, items]) => {
      const dates = items.map((s) => s.workout.localDate).sort()
      const w = items[0].workout
      const name =
        w.workoutSnapshot.activeCycleName ||
        w.workoutSnapshot.templateName ||
        w.name
      return {
        id,
        items,
        label:
          name +
          (weekly ? ' · Week ' + w.programWeekNumber : '') +
          ' · ' +
          dates[0],
        end: dates.at(-1)!,
      }
    })
    .sort((a, b) => b.end.localeCompare(a.end))
}

export function durationEstimate(rest: number[], history: number[]) {
  if (!rest.length) return null
  const samples = history
    .filter((n) => n >= 20 && n <= 1200)
    .slice(0, 5)
    .sort((a, b) => a - b)
  const typical = samples.length
    ? samples[Math.floor(samples.length / 2)]
    : null
  const planned =
    rest.slice(0, -1).reduce((a, b) => a + b, 0) + rest.length * 45
  return {
    seconds: Math.round(
      typical ? typical * rest.length * 0.75 + planned * 0.25 : planned,
    ),
    sample: samples.length,
  }
}
