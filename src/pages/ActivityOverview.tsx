import { useEffect, useState } from 'react'
import { useLanguage } from '@components/languageContextValue'
import {
  Card,
  LoadingState,
  SegmentedControl,
  StatusMessage,
} from '@components/ui'
import {
  addLocalDays,
  formatSelectedDateLabel,
  type LocalDateString,
} from '@domain/dates'
import {
  formatDistance,
  formatDuration,
  formatPace,
} from '@domain/runFormatting'
import { runRepository } from '@repositories/runRepository'
import { workoutRepository } from '@repositories/workoutRepository'
import type { DailyCalorieHistory } from '@services/calorieHistoryService'
import type { Run } from '@shared-types/app'
import './activity.css'

async function loadActivity(end: LocalDateString) {
  const start = addLocalDays(end, -27)
  const [sessions, runs] = await Promise.all([
    workoutRepository.listCompletedWorkoutHistoryStructures({ start, end }),
    runRepository.listRecentCompletedRuns(Infinity),
  ])
  const days = Array.from({ length: 28 }, (_, i) => ({
    date: addLocalDays(start, i),
    workouts: 0,
    runs: 0,
    meters: 0,
    seconds: 0,
    sets: 0,
    entries: [] as { id: string; name: string; detail: string }[],
  }))
  const byDate = new Map(days.map((day) => [day.date, day]))
  for (const { workout, setsByExercise } of sessions) {
    const day = byDate.get(workout.localDate)
    if (day) {
      day.workouts++
      day.seconds += workout.durationSeconds
      const sets = Object.values(setsByExercise)
        .flat()
        .filter((set) => set.completed).length
      day.sets += sets
      day.entries.push({
        id: 'workout-' + workout.id,
        name: workout.name,
        detail:
          sets +
          (sets === 1 ? ' set' : ' sets') +
          ' · ' +
          formatDuration(workout.durationSeconds),
      })
    }
  }
  for (const run of runs) {
    const day = byDate.get(run.localDate)
    if (day) {
      day.runs++
      day.meters += run.distanceMeters
      day.seconds += run.elapsedSeconds
      day.entries.push({
        id: 'run-' + run.id,
        name:
          run.trackingMode === 'treadmill'
            ? 'Treadmill run'
            : run.trackingMode === 'manual'
              ? 'Manual run'
              : 'Outdoor run',
        detail:
          formatDistance(run.distanceMeters) +
          ' · ' +
          formatDuration(run.elapsedSeconds),
      })
    }
  }
  return days
}

export function ActivityOverview({
  end,
  history,
}: {
  end: LocalDateString
  history: DailyCalorieHistory[]
}) {
  const { language, t } = useLanguage()
  const [selectedDate, setSelectedDate] = useState<LocalDateString | null>(null)
  const [days, setDays] = useState<Awaited<
    ReturnType<typeof loadActivity>
  > | null>()
  useEffect(() => {
    let current = true
    void loadActivity(end).then(
      (data) => {
        if (current) setDays(data)
      },
      () => {
        if (current) setDays(null)
      },
    )
    return () => {
      current = false
    }
  }, [end])
  if (days === null)
    return (
      <StatusMessage tone="warning">
        {t('Activity could not load.')}
      </StatusMessage>
    )
  if (!days) return <LoadingState label={t('Loading activity')} />
  const selectedDay = days.find((day) => day.date === selectedDate)
  const week = days.slice(-7)
  const logged = history.filter((item) => item.loggedCalories > 0)
  const stats = [
    [t('Workouts'), week.reduce((sum, d) => sum + d.workouts, 0)],
    [t('Completed sets'), week.reduce((sum, d) => sum + d.sets, 0)],
    [t('Runs'), week.reduce((sum, d) => sum + d.runs, 0)],
    [
      t('Run distance'),
      formatDistance(week.reduce((sum, d) => sum + d.meters, 0)),
    ],
    [
      t('Total time'),
      formatDuration(week.reduce((sum, d) => sum + d.seconds, 0)),
    ],
    [
      t('Avg. logged day'),
      logged.length
        ? Math.round(
            logged.reduce((sum, d) => sum + d.loggedCalories, 0) /
              logged.length,
          ) + ' kcal'
        : '—',
    ],
  ]
  return (
    <Card title={t('7-day recap')} className="activity-recap">
      <small>
        {formatSelectedDateLabel(week[0].date, language)} –{' '}
        {formatSelectedDateLabel(end, language)}
      </small>
      <dl>
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="activity-key">
        <strong>{t('28 days')}</strong>
        <span data-kind="lift">{t('Workout')}</span>
        <span data-kind="run">{t('Run')}</span>
        <span data-kind="both">{t('Both')}</span>
      </div>
      <div
        className="activity-days"
        role="list"
        aria-label={t('Activity by day')}
      >
        {days.map((d) => {
          const label =
            formatSelectedDateLabel(d.date, language) +
            ' · ' +
            d.workouts +
            ' ' +
            t('Workouts') +
            ' · ' +
            d.runs +
            ' ' +
            t('Runs')
          return (
            <span key={d.date} role="listitem" aria-label={label}>
              <button
                type="button"
                aria-label={label}
                aria-pressed={selectedDate === d.date}
                onClick={() =>
                  setSelectedDate(selectedDate === d.date ? null : d.date)
                }
                data-kind={
                  d.workouts
                    ? d.runs
                      ? 'both'
                      : 'lift'
                    : d.runs
                      ? 'run'
                      : 'none'
                }
              >
                {Number(d.date.slice(-2))}
              </button>
            </span>
          )
        })}
      </div>
      {selectedDay ? (
        <section
          className="activity-day-detail"
          aria-label="Selected day"
          aria-live="polite"
        >
          <strong>{formatSelectedDateLabel(selectedDay.date, language)}</strong>
          {selectedDay.entries.length ? (
            selectedDay.entries.map((entry) => (
              <div key={entry.id}>
                <span>{entry.name}</span>
                <small>{entry.detail}</small>
              </div>
            ))
          ) : (
            <p>No workouts or runs logged.</p>
          )}
        </section>
      ) : (
        <small className="activity-hint">
          Tap a date to see workouts and runs.
        </small>
      )}
    </Card>
  )
}

const runTypes = {
  gps: 'Outdoor GPS',
  treadmill: 'Treadmill',
  manual: 'Manual',
}

export function RunningChart() {
  const { language, t } = useLanguage()
  const [runs, setRuns] = useState<Run[] | null>()
  const [mode, setMode] = useState('all')
  const [metric, setMetric] = useState('distance')
  useEffect(() => {
    let current = true
    void runRepository.listRecentCompletedRuns(Infinity).then(
      (data) => {
        if (current) setRuns(data)
      },
      () => {
        if (current) setRuns(null)
      },
    )
    return () => {
      current = false
    }
  }, [])
  if (runs === null)
    return (
      <StatusMessage tone="warning">{t('Runs could not load.')}</StatusMessage>
    )
  if (!runs) return <LoadingState label={t('Loading runs')} />
  const recent = runs
    .filter((run) => mode === 'all' || (run.trackingMode ?? 'gps') === mode)
    .slice(0, 10)
  return (
    <Card title={t('Running')}>
      {!runs.length ? (
        <p>{t('Finish or log a run to see your progress.')}</p>
      ) : (
        <>
          <SegmentedControl
            label="Run metric"
            options={[
              { label: 'Distance', value: 'distance' },
              { label: 'Pace', value: 'pace' },
              { label: 'Duration', value: 'time' },
            ]}
            value={metric}
            onChange={setMetric}
          />
          <label className="run-type-filter">
            Run type
            <select
              value={mode}
              onChange={(event) => setMode(event.target.value)}
            >
              <option value="all">All runs</option>
              {Object.entries(runTypes).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {recent.length ? (
            <>
              <p className="muted">
                Latest {recent.length} {recent.length === 1 ? 'run' : 'runs'} ·
                Tap for details
                {metric === 'pace' ? ' · ' + t('Shorter is faster') : null}
              </p>
              <RunBars
                key={mode}
                runs={recent}
                metric={metric}
                language={language}
              />
            </>
          ) : (
            <p role="status">
              No runs of this type yet. Choose All runs to see your history.
            </p>
          )}
        </>
      )}
    </Card>
  )
}

function RunBars({
  runs,
  metric,
  language,
}: {
  runs: Run[]
  metric: string
  language: 'en' | 'es'
}) {
  const values = runs.map((run) =>
    metric === 'distance'
      ? run.distanceMeters
      : metric === 'time'
        ? run.elapsedSeconds
        : run.averageMovingPaceSecondsPerMile,
  )
  const max = Math.max(1, ...values.map((value) => value ?? 0))
  return (
    <ol className="run-bars">
      {runs.map((run, i) => {
        const value = values[i]
        return (
          <li key={run.id}>
            <details>
              <summary>
                <span>{formatSelectedDateLabel(run.localDate, language)}</span>
                <strong>
                  {value === null
                    ? '—'
                    : metric === 'distance'
                      ? formatDistance(value)
                      : metric === 'time'
                        ? formatDuration(value)
                        : formatPace(value)}
                </strong>
                <span className="run-track" aria-hidden="true">
                  <i style={{ width: ((value ?? 0) / max) * 100 + '%' }} />
                </span>
              </summary>
              <strong>
                {runTypes[run.trackingMode ?? 'gps']} · {run.localDate}
              </strong>
              <dl>
                <dt>Distance</dt>
                <dd>{formatDistance(run.distanceMeters)}</dd>
                <dt>Elapsed</dt>
                <dd>{formatDuration(run.elapsedSeconds)}</dd>
                <dt>Moving</dt>
                <dd>{formatDuration(run.movingSeconds)}</dd>
                <dt>Moving pace</dt>
                <dd>{formatPace(run.averageMovingPaceSecondsPerMile)}</dd>
              </dl>
            </details>
          </li>
        )
      })}
    </ol>
  )
}
