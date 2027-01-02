import { useLiftGoal } from '@hooks/useLiftGoal'
import { differenceInCalendarDays } from 'date-fns'
import { useState, useEffect, useRef } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { SecondaryButton } from '@components/ui'
import { useWeightUnit } from '@hooks/useWeightUnit'
import { settingsRepository } from '@repositories/settingsRepository'
import { workoutRepository } from '@repositories/workoutRepository'
import { programRepository } from '@repositories/programRepository'
import {
  formatLocalDate,
  parseLocalDate,
  addLocalDays,
  type LocalDateString,
} from '@domain/dates'
import { resolvePeriodizedExercise, scheduledDate } from '@domain/periodization'
import {
  formatEstimatedWeight,
  formatTotalVolume,
  type StrengthGraphPoint,
} from '@domain/strengthProgress'
import {
  weightInputToLb,
  weightInputValue,
  formatWeight,
} from '@domain/weightUnits'
import type { WorkoutHistoryStructure as Session } from '@domain/historyDisplay'
import {
  blocks,
  totals,
  projection,
  recoverySignals,
  searchStats,
  series,
} from '@domain/trainingInsights'
import { changeBetween } from '@domain/progressReview'
import type { BodyweightEntry, Run } from '@shared-types/app'
import type { DailyCalorieHistory } from '@services/calorieHistoryService'
import './insights.css'

export function LiftGoal({
  id,
  points,
}: {
  id: string
  points: StrengthGraphPoint[]
}) {
  const unit = useWeightUnit()
  const today = formatLocalDate(new Date())
  const goal = useLiftGoal(id)
  const dueInput = useRef<HTMLInputElement>(null)
  const until = goal?.due
    ? differenceInCalendarDays(parseLocalDate(goal.due), parseLocalDate(today))
    : null

  const [editing, edit] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const progress =
    goal &&
    projection(
      points.filter((p) => p.exerciseId === id),
      goal.targetLb,
      today,
    )
  const weight = (n: number) => formatEstimatedWeight(n, unit)
  async function save(input: FormData | null) {
    setBusy(true)
    setError(false)
    try {
      const due = String(input?.get('due') ?? '')
      const value = String(input?.get('load'))
      const targetLb =
        goal && value === weightInputValue(goal.targetLb, unit)
          ? goal.targetLb
          : weightInputToLb(Number(value), unit)
      await settingsRepository.setStrengthGoal(
        id,
        input ? { targetLb, due: due ? (due as LocalDateString) : null } : null,
      )
      edit(false)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="insight strength-goal">
      {goal && progress && !editing ? (
        <>
          <strong>Estimated max goal · {weight(goal.targetLb)}</strong>
          <progress
            aria-label="Goal progress"
            max={goal.targetLb}
            value={Math.min(goal.targetLb, progress.latest)}
          />
          <p>
            {weight(progress.latest)} ·{' '}
            {Math.floor((progress.latest / goal.targetLb) * 1000) / 10}% ·{' '}
            {progress.remaining > 0
              ? weight(progress.remaining) + ' remaining'
              : 'Estimate reached'}
          </p>
          {goal.due && until !== null ? (
            <small>
              Target date · {goal.due}
              {progress.remaining > 0
                ? ' · ' +
                  (until === 0
                    ? 'Today'
                    : until < 0
                      ? 'Date passed'
                      : until === 1
                        ? '1 day left'
                        : until + ' days left')
                : null}
            </small>
          ) : null}
          {progress.change !== null ? (
            <small>
              Last {progress.count} training days ·{' '}
              {progress.change === 0
                ? 'No change'
                : (progress.change > 0 ? '+' : '−') +
                  weight(Math.abs(progress.change))}
            </small>
          ) : null}
          {progress.remaining > 0 ? (
            <small>
              {progress.date
                ? 'If this pace continues · ' + progress.date
                : 'No projection yet. ' + progress.unavailable}
            </small>
          ) : null}
        </>
      ) : null}
      {editing ? (
        <form
          key={unit}
          onSubmit={(e) => {
            e.preventDefault()
            void save(new FormData(e.currentTarget))
          }}
        >
          <label>
            Target estimated max ({unit})
            <input
              name="load"
              required
              type="number"
              step="any"
              min="0.01"
              max="10000"
              inputMode="decimal"
              defaultValue={weightInputValue(goal?.targetLb, unit)}
            />
          </label>
          <label>
            Target date (optional)
            <input
              name="due"
              ref={dueInput}
              type="date"
              max="9999-12-31"
              defaultValue={goal?.due ?? ''}
            />
          </label>
          <div className="goal-actions">
            <SecondaryButton
              type="button"
              disabled={busy}
              onClick={() => {
                if (dueInput.current) dueInput.current.value = ''
              }}
            >
              Clear date
            </SecondaryButton>
            <SecondaryButton disabled={busy} type="submit">
              Save goal
            </SecondaryButton>
            <SecondaryButton
              disabled={busy}
              type="button"
              onClick={() => edit(false)}
            >
              Cancel
            </SecondaryButton>
          </div>
          {goal ? (
            <SecondaryButton
              disabled={busy}
              type="button"
              onClick={() => save(null)}
            >
              Remove goal
            </SecondaryButton>
          ) : null}
        </form>
      ) : (
        <SecondaryButton type="button" onClick={() => edit(true)}>
          {goal ? 'Edit goal' : 'Set strength goal'}
        </SecondaryButton>
      )}
      {error ? <p role="alert">Could not save this goal. Try again.</p> : null}
    </div>
  )
}

export function HistoryStats({ matches }: { matches: Map<string, string[]> }) {
  const [open, setOpen] = useState(false)
  return (
    <details
      className="insight"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>Search statistics</summary>
      {open ? <SearchRows matches={matches} /> : null}
    </details>
  )
}
function SearchRows({ matches }: { matches: Map<string, string[]> }) {
  const [days, setDays] = useState(0)
  const unit = useWeightUnit()
  const [rows, setRows] = useState<Session[] | null>()
  useEffect(() => {
    let active = true
    void workoutRepository
      .listCompletedWorkoutHistoryStructures(undefined, 5000)
      .then(
        (s) => {
          if (active) setRows(s)
        },
        () => {
          if (active) setRows(null)
        },
      )
    return () => {
      active = false
    }
  }, [])
  if (!rows)
    return (
      <p>
        {rows === null
          ? 'Statistics unavailable. Reopen to retry.'
          : 'Loading statistics…'}
      </p>
    )
  const { current, previous } = searchStats(
    rows,
    matches,
    formatLocalDate(new Date()),
    days,
  )
  const change = previous
    ? changeBetween(previous.volume, current.volume)
    : null
  return (
    <>
      <label>
        Statistics period
        <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
          <option value="0">All matches</option>
          {[7, 30, 90].map((n) => (
            <option key={n} value={n}>
              Last {n} days
            </option>
          ))}
        </select>
      </label>
      <dl>
        {Object.entries({
          'Matching workouts': current.workouts,
          'Working sets': current.sets,
          Reps: current.reps,
          'Weighted volume': formatTotalVolume(current.volume, unit),
          'Most frequent load': current.load
            ? formatWeight(current.load, unit)
            : '—',
        }).map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {previous && change ? (
        <p>
          Prior {days} days · {formatTotalVolume(previous.volume, unit)}{' '}
          {change.percent === null
            ? ''
            : '(' + (change.percent > 0 ? '+' : '') + change.percent + '%)'}
        </p>
      ) : null}
      <small>
        Matching lifts only when a lift matches. Runs excluded. Volume follows
        Records rules and excludes deloads. A tie has no most frequent load.
      </small>
    </>
  )
}

type Report = {
  sessions: Session[]
  points: StrengthGraphPoint[]
  today: LocalDateString
  food: DailyCalorieHistory[]
  weights: BodyweightEntry[]
  runs: Run[]
}
type Row = [string, string | number, string | number]
function Table({ rows, labels }: { rows: Row[]; labels: [string, string] }) {
  return (
    <table>
      <thead>
        <tr>
          <th>Metric</th>
          {labels.map((l, i) => (
            <th key={i}>{l}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, a, b]) => (
          <tr key={label}>
            <th scope="row">{label}</th>
            <td>{a}</td>
            <td>{b}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
function minutes(n: number) {
  return Math.round(n / 60) + ' min'
}
function completion(t: ReturnType<typeof totals>) {
  return t.sets + t.unfinished
    ? Math.round((100 * t.sets) / (t.sets + t.unfinished)) + '%'
    : '—'
}
function useRows(
  a: ReturnType<typeof totals>,
  b: ReturnType<typeof totals>,
): Row[] {
  const unit = useWeightUnit()
  return [
    ['Workouts', a.workouts, b.workouts],
    ['Working sets', a.sets, b.sets],
    [
      'Volume',
      formatTotalVolume(a.volume, unit),
      formatTotalVolume(b.volume, unit),
    ],
    ['Lifting time', minutes(a.seconds), minutes(b.seconds)],
    [
      'Avg workout',
      a.workouts ? minutes(a.seconds / a.workouts) : '—',
      b.workouts ? minutes(b.seconds / b.workouts) : '—',
    ],
    ['Set completion', completion(a), completion(b)],
    ['Skipped lifts', a.skips, b.skips],
    ['Unfinished sets', a.unfinished, b.unfinished],
    ['Avg RIR', a.rir?.toFixed(1) ?? '—', b.rir?.toFixed(1) ?? '—'],
  ]
}
function ProgramComparison({ sessions }: { sessions: Session[] }) {
  const [weekly, setWeekly] = useState(false)
  const groups = blocks(sessions, weekly)
  const [left, setLeft] = useState('')
  const [right, setRight] = useState('')
  const a = groups.find((g) => g.id === left) ?? groups[1]
  const b = groups.find((g) => g.id === right) ?? groups[0]
  const x = totals(a?.items ?? []),
    y = totals(b?.items ?? [])
  const rows = useRows(x, y)
  const unit = useWeightUnit()
  const changes = (t: typeof x) =>
    new Map(
      series(t.points).map((g) => [
        g[0].exerciseId,
        {
          name: g[0].exerciseName,
          delta:
            g.length > 1
              ? g.at(-1)!.estimatedOneRepMax! - g[0].estimatedOneRepMax!
              : null,
        },
      ]),
    )
  const first = changes(x),
    last = changes(y)
  const signed = (n: number) =>
    (n >= 0 ? '+' : '−') + formatEstimatedWeight(Math.abs(n), unit)
  for (const [id, lift] of first) {
    const second = last.get(id)
    if (lift.delta != null && second?.delta != null)
      rows.push([lift.name, signed(lift.delta), signed(second.delta)])
  }
  return (
    <>
      <label>
        Compare by
        <select
          value={weekly ? 'week' : 'cycle'}
          onChange={(e) => {
            setWeekly(e.target.value === 'week')
            setLeft('')
            setRight('')
          }}
        >
          <option value="cycle">Program cycle</option>
          <option value="week">Program week</option>
        </select>
      </label>
      {!a || !b ? (
        <p>
          Log workouts in two {weekly ? 'numbered weeks' : 'program cycles'} to
          compare them.
        </p>
      ) : (
        <>
          {[a, b].map((g, i) => (
            <label key={i}>
              Program {i ? 'B' : 'A'}
              <select
                value={g.id}
                onChange={(e) => (i ? setRight : setLeft)(e.target.value)}
              >
                {groups.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
          {a.id === b.id ? (
            <p>Choose two different periods.</p>
          ) : (
            <>
              <Table labels={['A', 'B']} rows={rows} />
              <small>
                Totals cover logged workouts. Set completion uses recorded
                working sets. Lift changes compare first and last daily
                estimated maxes when both periods have two days for that lift
                and machine.
              </small>
            </>
          )}
        </>
      )}
    </>
  )
}
async function plannedDays(today: LocalDateString) {
  const current = await programRepository.getCurrentActiveCycleStructure(today)
  const plan = current?.cycle.periodization
  if (!current || !plan?.enabled || plan.pausedOn) return null
  const { days, exercisesByDay } =
    await programRepository.getActiveCycleStructure(current.cycle.id)
  const dates: LocalDateString[] = []
  const start = addLocalDays(today, -13)
  const activation = formatLocalDate(new Date(current.cycle.activatedAt))
  plan.weeks.forEach((_, i) => {
    for (const day of days) {
      const date = scheduledDate(plan, i + 1, day.sourceTemplateDayId ?? day.id)
      if (
        date >= start &&
        date >= activation &&
        date <= today &&
        exercisesByDay[day.id].some((e) =>
          resolvePeriodizedExercise(plan, i + 1, e),
        )
      )
        dates.push(date)
    }
  })
  return dates
}
function WeeklyReport({ data }: { data: Report }) {
  const unit = useWeightUnit()
  const planned = useLiveQuery(
    () => plannedDays(data.today).catch(() => null),
    [data.today],
  )
  function week(offset: number) {
    const end = addLocalDays(data.today, -offset)
    const start = addLocalDays(end, -6)
    const within = (d: string) => d >= start && d <= end
    const stats = totals(
      data.sessions.filter((s) => within(s.workout.localDate)),
    )
    const food = data.food.filter(
      (f) => within(f.localDate) && f.loggedCalories > 0,
    )
    const weights = data.weights.filter((w) => within(w.localDate))
    const last = weights.at(-1)
    const cardio = data.runs.filter((r) => within(r.localDate))
    const best = new Map<string, number>()
    const records = new Set<string>()
    for (const point of data.points) {
      if (!point.estimatedOneRepMax || point.localDate > end) continue
      const prev = best.get(point.exerciseId)
      if (prev && within(point.localDate) && point.estimatedOneRepMax > prev)
        records.add(point.exerciseId)
      best.set(point.exerciseId, Math.max(prev ?? 0, point.estimatedOneRepMax))
    }
    return {
      stats,
      start,
      end,
      planned: planned?.filter(within).length ?? '—',
      time: minutes(
        stats.seconds + cardio.reduce((n, r) => n + r.elapsedSeconds, 0),
      ),
      records: records.size,
      food: food.length
        ? Math.round(
            food.reduce((n, r) => n + r.loggedCalories, 0) / food.length,
          ) + ' kcal'
        : '—',
      days: food.length,
      weight: last ? formatWeight(last.weight, unit, 'bodyweight') : '—',
    }
  }
  const a = week(7),
    b = week(0)
  const rows = useRows(a.stats, b.stats)
  return (
    <>
      <p>
        {b.start} – {b.end} vs. {a.start} – {a.end}
      </p>
      <Table
        labels={['Prior 7d', 'Last 7d']}
        rows={[
          ['Current plan days', a.planned, b.planned],
          ...rows,
          ['Time incl. runs', a.time, b.time],
          ['Lifts with new PRs', a.records, b.records],
          ['Food days', a.days, b.days],
          ['Avg logged day', a.food, b.food],
          ['Last weigh-in', a.weight, b.weight],
        ]}
      />
      <small>
        Plan days use the current dated schedule when available. Workouts
        include all completed lifting sessions. PRs count improved estimated
        maxes. Set completion excludes warm-ups and technique work. See Sets by
        muscle below for the split.
      </small>
    </>
  )
}
export function TrainingReports({ data }: { data: Report }) {
  const unit = useWeightUnit()
  const [week, showWeek] = useState(false)
  const [compare, showCompare] = useState(false)
  const signals = recoverySignals(data.sessions, data.points, data.today)
  return (
    <div className="insight">
      <details onToggle={(e) => showWeek(e.currentTarget.open)}>
        <summary>Weekly report</summary>
        {week ? <WeeklyReport data={data} /> : null}
      </details>
      <details onToggle={(e) => showCompare(e.currentTarget.open)}>
        <summary>Compare programs</summary>
        {compare ? <ProgramComparison sessions={data.sessions} /> : null}
      </details>
      <details>
        <summary>
          Deload review
          {signals.length ? ' · ' + signals.length + ' flagged' : ''}
        </summary>
        <p>
          {signals.length
            ? 'Consider reviewing a lighter week. Check for changes in equipment or technique first. Your plan stays unchanged.'
            : 'No recent pattern flagged. Sparse logs can limit this check.'}
        </p>
        {signals.map((s) => (
          <div key={s.rows[0].exerciseId}>
            <strong>{s.name}</strong>
            {s.rows.map((p) => (
              <p key={p.id}>
                {p.localDate} ·{' '}
                {formatEstimatedWeight(p.estimatedOneRepMax!, unit)}
              </p>
            ))}
          </div>
        ))}
        <small>
          Looks for three declining daily estimated maxes on the same lift and
          machine within six weeks, down at least 5% overall. The last two days
          must each include RIR 0–1 or a missed rep minimum. The latest must be
          within seven days. A logged deload resets the check.
        </small>
      </details>
    </div>
  )
}
