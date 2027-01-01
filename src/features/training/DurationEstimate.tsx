import { useEffect, useState } from 'react'
import { durationEstimate } from '@domain/trainingInsights'
import { workoutElapsedSeconds } from '@domain/workoutTiming'
import { workoutRepository } from '@repositories/workoutRepository'
import type { Workout, WorkoutExercise, WorkoutSet } from '@shared-types/app'
import type { SelectedDay } from './types'

export function DayEstimate({ day }: { day: SelectedDay }) {
  const rest = day.exercises.flatMap((e) =>
    e.plannedGroups?.length
      ? e.plannedGroups.flatMap((g) =>
          Array<number>(g.count).fill(g.restSeconds),
        )
      : Array<number>(e.targetSetCount).fill(
          e.restSecondsOverride ?? e.exerciseSnapshot.defaultRestSeconds,
        ),
  )
  return <Estimate dayId={day.day.id} rest={rest} />
}
export function LiveEstimate({
  workout,
  exercises,
  setsByExercise,
}: {
  workout: Workout
  exercises: WorkoutExercise[]
  setsByExercise: Record<string, WorkoutSet[]>
}) {
  const sets = exercises
    .filter((e) => !e.skipped)
    .flatMap((e) =>
      (setsByExercise[e.id] ?? []).map((s) => ({
        rest:
          s.plannedSet?.restSeconds ?? e.exerciseSnapshot.defaultRestSeconds,
        done: s.completed,
      })),
    )
  if (!workout.sourceDayId || !sets.length) return null
  return (
    <Estimate
      dayId={workout.sourceDayId}
      workout={workout}
      rest={sets.map((s) => s.rest)}
      done={sets.filter((s) => s.done).length}
    />
  )
}
function Estimate({
  dayId,
  rest,
  workout,
  done = 0,
}: {
  dayId: string
  rest: number[]
  workout?: Workout
  done?: number
}) {
  const [history, setHistory] = useState<number[]>([])
  const [now, tick] = useState(() => new Date())
  useEffect(() => {
    let active = true
    void workoutRepository.dayPace(dayId).then(
      (rows) => {
        if (active) setHistory(rows)
      },
      () => {
        if (active) setHistory([])
      },
    )
    const timer = setInterval(() => tick(new Date()), 15000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [dayId])
  const prediction = durationEstimate(rest, history)
  if (!prediction || done === rest.length) return null
  const elapsed = workout ? workoutElapsedSeconds(workout, now) : 0
  const left = Math.max(
    prediction.seconds - elapsed,
    (((rest.length - done) * prediction.seconds) / rest.length) * 0.5,
  )
  const finish = new Date(now.getTime() + left * 1000)
  return (
    <small
      className="muted"
      style={{
        display: 'block',
        textAlign: 'center',
        lineHeight: 1.5,
        marginBlock: '6px',
      }}
    >
      {workout ? 'About ' : 'Estimate · '}
      {Math.ceil(left / 60)} min{workout ? ' left' : ''} ·{' '}
      {workout?.pausedAt
        ? 'Paused'
        : 'Finish ~' +
          finish.toLocaleTimeString(undefined, {
            hour: 'numeric',
            minute: '2-digit',
          })}
      {!workout ? (
        <>
          <br />
          {prediction.sample
            ? 'Based on ' +
              prediction.sample +
              ' previous ' +
              (prediction.sample === 1 ? 'session' : 'sessions') +
              ' and planned rest'
            : 'Based on planned rest and 45 seconds per set'}
        </>
      ) : null}
    </small>
  )
}
