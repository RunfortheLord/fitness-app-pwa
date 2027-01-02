import { useLiveQuery } from 'dexie-react-hooks'
import { settingsRepository } from '@repositories/settingsRepository'
import { LiftGoal, TrainingReports } from './TrainingInsights'
import { qualifiesForWorkoutHistory } from '@domain/historyDisplay'
import { useState, useEffect, useContext } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { DashboardContext } from '@components/dashboardContextValue'
import {
  nutritionSummaryService,
  type DailyNutritionSummary,
} from '@services/nutritionSummaryService'
import {
  Card,
  LoadingState,
  PageContainer,
  SectionHeader,
  SegmentedControl,
  StatusMessage,
} from '@components/ui'
import { useLanguage } from '@components/languageContextValue'
import {
  formatLocalDate,
  formatSelectedDateLabel,
  type LocalDateString,
} from '@domain/dates'
import {
  latestBodyweight,
  sortBodyweightEntries,
} from '@domain/bodyweightProgress'
import { formatDuration, formatDistance } from '@domain/runFormatting'
import { formatWeight } from '@domain/weightUnits'
import {
  formatTotalVolume,
  formatEstimatedWeight,
  listStrengthExerciseOptions,
  type StrengthGraphPoint,
  type StrengthMetric,
} from '@domain/strengthProgress'
import { reviewTraining, changeBetween } from '@domain/progressReview'
import { useWeightUnit } from '@hooks/useWeightUnit'
import { exerciseRepository } from '@repositories/exerciseRepository'
import { bodyweightRepository } from '@repositories/bodyweightRepository'
import { runRepository } from '@repositories/runRepository'
import { workoutRepository } from '@repositories/workoutRepository'
import {
  calorieHistoryService,
  type DailyCalorieHistory,
} from '@services/calorieHistoryService'
import './progress.css'

async function readReview(today: LocalDateString) {
  const [{ structures, settings }, runs, library, weights, food] =
    await Promise.all([
      workoutRepository.strengthHistory(),
      runRepository.listRecentCompletedRuns(Infinity),
      exerciseRepository.searchExercises({ includeArchived: true }),
      bodyweightRepository.listBodyweightEntries(),
      calorieHistoryService.getHistory(today, '1m', { syncToCloud: false }),
    ])
  return {
    sessions: structures.filter(
      (s) => s.workout.localDate <= today && qualifiesForWorkoutHistory(s),
    ),
    today,
    runs,
    ...reviewTraining(today, structures, runs, library, settings),
    goal: settings?.nutritionGoal,
    weights: sortBodyweightEntries(weights.filter((w) => w.localDate <= today)),
    food,
  }
}
type Review = Awaited<ReturnType<typeof readReview>>

export function Change({
  first,
  last,
  format = String,
}: {
  first: number
  last: number
  format?: (amount: number) => string
}) {
  const { delta, percent } = changeBetween(first, last)
  return (
    <span className="review-change" data-direction={Math.sign(delta)}>
      {delta > 0 ? '↑ +' : delta < 0 ? '↓ −' : '→ '}
      {format(Math.abs(delta))}
      {percent === null ? '' : ' (' + (percent > 0 ? '+' : '') + percent + '%)'}
    </span>
  )
}

export function GraphChange({
  points,
  metric,
}: {
  points: StrengthGraphPoint[]
  metric: StrengthMetric
}) {
  const { t } = useLanguage()
  const unit = useWeightUnit()
  const value = (p: StrengthGraphPoint) =>
    metric === 'volume' ? p.totalVolume : p.estimatedOneRepMax
  if (points.length < 2) return null
  const first = value(points[0]),
    last = value(points[points.length - 1])
  if (first === null || last === null) return null
  return (
    <p className="review-range">
      {t('First to latest')}{' '}
      <Change first={first} last={last} format={(n) => formatWeight(n, unit)} />
    </p>
  )
}

export function ProgressReview() {
  const { t } = useLanguage()
  const [data, setData] = useState<Review | null>()
  const [tab, setTab] = useState('training')
  const today = formatLocalDate(new Date())
  useEffect(() => {
    let active = true
    void readReview(today).then(
      (value) => {
        if (active) setData(value)
      },
      () => {
        if (active) setData(null)
      },
    )
    return () => {
      active = false
    }
  }, [today])
  return (
    <PageContainer>
      <SectionHeader
        title="Progress"
        action={
          <Link className="review-link" to="/">
            {t('Home')}
          </Link>
        }
      />
      <div className="review">
        <SegmentedControl
          label="Progress view"
          options={[
            { label: 'Training', value: 'training' },
            { label: 'Records', value: 'records' },
            { label: 'Nutrition', value: 'nutrition' },
          ]}
          value={tab}
          onChange={setTab}
        />
        {data === undefined ? (
          <LoadingState label="Loading progress" variant="cards" />
        ) : data === null ? (
          <StatusMessage tone="warning">
            {t('Progress could not load. Reopen this page to retry.')}
          </StatusMessage>
        ) : tab === 'training' ? (
          <Training data={data} />
        ) : tab === 'records' ? (
          <Records points={data.points} />
        ) : (
          <Nutrition data={data} />
        )}
      </div>
    </PageContainer>
  )
}

function Training({ data }: { data: Review }) {
  const { current, prior, weeks, muscleDetails } = data
  const { language, t } = useLanguage()
  const unit = useWeightUnit()
  const range = (period: Review['current']) =>
    new Intl.DateTimeFormat(language, {
      month: 'short',
      timeZone: 'UTC',
    }).format(new Date(period.start)) +
    ' 1–' +
    Number(period.end.slice(-2))
  const rows: [string, number, number, (n: number) => string][] = [
    ['Workouts', prior.count, current.count, String],
    ['Volume', prior.volume, current.volume, (n) => formatTotalVolume(n, unit)],
    ['Runs', prior.runs, current.runs, String],
    ['Run distance', prior.meters, current.meters, formatDistance],
  ]
  const max = Math.max(1, ...weeks.map((w) => w.average ?? 0))
  return (
    <>
      <TrainingReports data={data} />
      <Card title="Month to date">
        <p className="muted">
          {t('Compared with last month through the same day or month end.')}
        </p>
        <div className="review-pair">
          <strong>{range(prior)}</strong>
          <strong>{range(current)}</strong>
        </div>
        {rows.map(([label, a, b, format]) => (
          <div key={label} className="review-row">
            <div>
              {t(label)} <Change first={a} last={b} format={format} />
            </div>
            <div className="review-pair">
              <span>{format(a)}</span>
              <strong>{format(b)}</strong>
            </div>
          </div>
        ))}
        {!current.count && !current.runs ? (
          <Link className="review-link" to="/training">
            {t('Open training')}
          </Link>
        ) : null}
      </Card>
      <Card title="Sets by muscle">
        <small>
          {t('Last 7 days')} · {t('Volume')}{' '}
          {formatTotalVolume(weeks[3].volume, unit)}
        </small>
        {muscleDetails.length ? (
          <small>
            Tap a muscle to compare exercises with the previous 7 days.
          </small>
        ) : null}
        {muscleDetails.map(({ name, current: count, previous, lifts }) => (
          <details className="muscle-breakdown" key={name}>
            <summary>
              <span>{t(name)}</span>
              <strong>{count}</strong>
              <progress
                max={Math.max(1, muscleDetails[0].current)}
                value={count}
                aria-label={t(name)}
              />
            </summary>
            <div className="muscle-comparison">
              <span>Working sets</span>
              <span>Prior 7d</span>
              <span>Last 7d</span>
              {lifts.map((lift) => (
                <div key={lift.exercise}>
                  <span>
                    {lift.exercise}
                    <small>
                      Last trained{' '}
                      {formatSelectedDateLabel(lift.last, language)}
                    </small>
                  </span>
                  <span>{lift.previous}</span>
                  <strong>{lift.current}</strong>
                </div>
              ))}
              <div>
                <strong>Total</strong>
                <span>{previous}</span>
                <strong>{count}</strong>
              </div>
            </div>
          </details>
        ))}
        {!muscleDetails.length ? (
          <p>{t('Complete a working set to see your breakdown.')}</p>
        ) : null}
        <details>
          <summary>{t('How sets count')}</summary>
          <p>
            {t(
              'Each completed set counts once for each primary muscle in your current library. Warm-ups and technique sets are excluded.',
            )}
          </p>
        </details>
      </Card>
      <Card title="Average workout time">
        <p className="muted">{t('Four weeks ending today. Runs excluded.')}</p>
        {weeks.map((w) => (
          <div key={w.end} className="review-bar">
            <span>
              {formatSelectedDateLabel(w.start, language)} –{' '}
              {formatSelectedDateLabel(w.end, language)}
            </span>
            <strong>
              {w.average === null ? '—' : formatDuration(w.average)}
            </strong>
            <progress aria-label={w.end} max={max} value={w.average ?? 0} />
          </div>
        ))}
      </Card>
      <Help />
    </>
  )
}

function Help() {
  const { t } = useLanguage()
  return (
    <details className="card">
      <summary>{t('RIR, estimated 1RM and volume')}</summary>
      <p>
        {t(
          'RIR is reps in reserve. A set at 2 RIR means you could have done two more reps.',
        )}
      </p>
      <p>
        {t(
          'Estimated 1RM predicts a single lift from a weighted set of 1–12 reps. It is an estimate.',
        )}
      </p>
      <p>
        {t(
          'Volume adds weight × reps for eligible weighted sets. Records and volume exclude warm-ups, technique sets and deload workouts.',
        )}
      </p>
    </details>
  )
}

function Records({ points }: { points: StrengthGraphPoint[] }) {
  const { t } = useLanguage()
  const unit = useWeightUnit()
  const [metric, setMetric] = useState<StrengthMetric>('estimated_1rm')
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<string[]>([])
  const options = listStrengthExerciseOptions(points, metric)
  const [goalsOnly, setGoalsOnly] = useState(false)
  const goals = useLiveQuery(
    async () => (await settingsRepository.getSettings())?.strengthGoals ?? [],
    [],
  )
  const targets = new Map(goals?.map((g) => [g.exerciseId, g.targetLb]))
  const saved = options.filter((o) => targets.has(o.exerciseId)).length
  const filtering = metric === 'estimated_1rm' && goalsOnly && saved > 0
  const shown = options.filter(
    (o) =>
      (!filtering || targets.has(o.exerciseId)) &&
      o.exerciseName.toLowerCase().includes(query.toLowerCase().trim()),
  )
  return (
    <>
      <Card title="Personal records">
        <SegmentedControl
          label="Record type"
          value={metric}
          onChange={(v) =>
            setMetric(v === 'volume' ? 'volume' : 'estimated_1rm')
          }
          options={[
            { label: 'Estimated 1RM', value: 'estimated_1rm' },
            { label: 'Volume', value: 'volume' },
          ]}
        />
        {options.length ? (
          <input
            type="search"
            aria-label={t('Find an exercise')}
            placeholder={t('Find an exercise')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        ) : (
          <>
            <p>
              {t(
                'Log a weighted workout to get started. For higher reps, try Volume.',
              )}
            </p>
            <Link className="review-link" to="/training">
              {t('Open training')}
            </Link>
          </>
        )}
        {metric === 'estimated_1rm' && saved > 0 ? (
          <button
            type="button"
            className="button button-secondary goal-filter"
            aria-pressed={filtering}
            onClick={() => setGoalsOnly(!goalsOnly)}
          >
            Saved goals ({saved})
          </button>
        ) : null}
        {options.length && !shown.length ? (
          <p>{t('No matching exercises')}</p>
        ) : null}
        {shown.map((o) => (
          <details
            key={metric + o.exerciseId}
            className="review-record"
            onToggle={(e) => {
              const open = e.currentTarget.open
              setExpanded((old) =>
                open
                  ? [...new Set([...old, o.exerciseId])]
                  : old.filter((x) => x !== o.exerciseId),
              )
            }}
          >
            <summary>
              <span>
                {o.exerciseName}
                <small>{o.allTimeBest.localDate}</small>
                {metric === 'estimated_1rm' && targets.has(o.exerciseId) ? (
                  <small className="goal-tag">
                    Goal ·{' '}
                    {formatEstimatedWeight(targets.get(o.exerciseId)!, unit)}
                  </small>
                ) : null}
              </span>
              <strong>
                {metric === 'volume'
                  ? formatTotalVolume(o.allTimeBest.totalVolume, unit)
                  : formatEstimatedWeight(
                      o.allTimeBest.estimatedOneRepMax!,
                      unit,
                    )}
              </strong>
            </summary>
            {expanded.includes(o.exerciseId) ? (
              <>
                {metric === 'estimated_1rm' ? (
                  <LiftGoal id={o.exerciseId} points={points} />
                ) : null}
                <Compare id={o.exerciseId} points={points} metric={metric} />
                <Link
                  className="review-link"
                  to="/history?view=graphs"
                  state={{
                    recordPointId: o.allTimeBest.id,
                    recordMetric: metric,
                  }}
                >
                  View graph
                </Link>
              </>
            ) : null}
          </details>
        ))}
      </Card>
      <Help />
    </>
  )
}

function Compare({
  id,
  points,
  metric,
}: {
  id: string
  points: StrengthGraphPoint[]
  metric: StrengthMetric
}) {
  const { t } = useLanguage()
  const unit = useWeightUnit()
  const rows = points.filter((p) => p.exerciseId === id)
  const value = (point: StrengthGraphPoint) =>
    metric === 'volume' ? point.totalVolume : point.estimatedOneRepMax
  // Keep every session available for manual selection, even high-rep days.
  const eligible = rows
    .map((_, index) => index)
    .filter((index) => value(rows[index]) !== null)
  const latest = eligible.at(-1) ?? rows.length - 1
  const previous = eligible.at(-2)
  const [a, setA] = useState(previous ?? Math.max(0, rows.length - 2))
  const [b, setB] = useState(previous === undefined ? rows.length - 1 : latest)
  if (rows.length < 2)
    return (
      <>
        <p>
          {metric === 'volume'
            ? rows[0].completedSetCount +
              (rows[0].completedSetCount === 1
                ? ' working set'
                : ' working sets')
            : formatWeight(rows[0].weight, unit) +
              ' × ' +
              rows[0].repetitions +
              ' reps'}
        </p>
        <p>{t('Log this exercise again to compare sessions.')}</p>
      </>
    )
  const first = value(rows[a])
  const second = value(rows[b])
  const priorBest = eligible
    .slice(0, -1)
    .reduce(
      (best, index) =>
        (value(rows[index]) ?? 0) >= (value(rows[best]) ?? 0) ? index : best,
      eligible[0],
    )
  function compareWith(index: number) {
    setA(index)
    setB(latest)
  }
  return (
    <>
      {previous !== undefined && eligible.length > 2 && (
        <div className="review-shortcuts">
          <small>
            {latest === rows.length - 1
              ? 'Compare latest with'
              : 'Compare latest eligible session with'}
          </small>
          <div>
            <button type="button" onClick={() => compareWith(previous)}>
              Previous
            </button>
            <button type="button" onClick={() => compareWith(priorBest)}>
              Prior best
            </button>
            <button type="button" onClick={() => compareWith(eligible[0])}>
              First
            </button>
          </div>
        </div>
      )}
      <div className="review-range review-difference" role="status">
        <span>
          {metric === 'volume' ? 'Volume' : 'Estimated 1RM'} · #{a + 1} → #
          {b + 1}
        </span>
        {first === null || second === null ? (
          <small>Estimates require a set of 1–12 reps. Try Volume.</small>
        ) : (
          <Change
            first={first}
            last={second}
            format={(amount) =>
              metric === 'volume'
                ? formatTotalVolume(amount, unit)
                : formatEstimatedWeight(amount, unit)
            }
          />
        )}
      </div>
      <div className="review-pair">
        {[a, b].map((index, i) => {
          const point = rows[index]
          return (
            <div key={i}>
              <label>
                {t(i ? 'Second session' : 'First session')}
                <select
                  value={index}
                  onChange={(e) => {
                    const next = Number(e.target.value)
                    if (next === (i ? a : b)) (i ? setA : setB)(index)
                    ;(i ? setB : setA)(next)
                  }}
                >
                  {rows.map((r, j) => (
                    <option key={r.id} value={j}>
                      #{j + 1} · {r.localDate.slice(5).replace('-', '/')}
                    </option>
                  ))}
                </select>
              </label>
              <small>
                {point.localDate} · {point.completedSetCount}{' '}
                {point.completedSetCount === 1 ? 'set' : 'sets'}
                <br />
                {t('Recorded set')}
              </small>
              <strong>
                {formatWeight(point.weight, unit)} × {point.repetitions}
              </strong>
              <small>{t('Estimated 1RM')}</small>
              <strong>
                {point.estimatedOneRepMax === null
                  ? '—'
                  : formatEstimatedWeight(point.estimatedOneRepMax, unit)}
              </strong>
              <small>{t('Volume')}</small>
              <strong>{formatTotalVolume(point.totalVolume, unit)}</strong>
            </div>
          )
        })}
      </div>
    </>
  )
}

function DayMacros({ date }: { date: LocalDateString }) {
  const [summary, setSummary] = useState<DailyNutritionSummary | null>()
  useEffect(() => {
    let active = true
    void nutritionSummaryService.getDailySummary(date).then(
      (result) => {
        if (active) setSummary(result)
      },
      () => {
        if (active) setSummary(null)
      },
    )
    return () => {
      active = false
    }
  }, [date])
  if (summary === undefined) return <small>Loading macros…</small>
  if (summary === null)
    return (
      <small>Macros unavailable. Open the daily log to check this date.</small>
    )
  const { totals } = summary
  return (
    <dl className="calendar-macros" aria-label="Logged macros">
      {(
        [
          ['Protein', totals.proteinGrams],
          ['Carbs', totals.carbohydrateGrams],
          ['Fat', totals.fatGrams],
        ] as const
      ).map(([name, grams]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{Math.round(grams * 10) / 10} g</dd>
        </div>
      ))}
    </dl>
  )
}

function Nutrition({ data }: { data: Review }) {
  const { t, language } = useLanguage()
  const dashboard = useContext(DashboardContext)
  const navigate = useNavigate()
  const { food, goal, weights } = data
  const unit = useWeightUnit()
  const [selected, setSelected] = useState(food.length - 1)
  const entry = food[selected]
  const last = latestBodyweight(weights)
  const start = goal?.calculationWeightLb ?? weights[0]?.weight
  const weight = (n: number) => formatWeight(n, unit, 'bodyweight')
  const target = goal?.goalWeightLb
  const ratio =
    last && target && start && target !== start
      ? (last.weight - start) / (target - start)
      : null
  const logged = food.filter((d) => d.loggedCalories > 0)
  const within = logged.filter(
    (d) => d.targetCalories > 0 && d.loggedCalories <= d.targetCalories,
  )
  return (
    <>
      <Card title="Nutrition calendar">
        <strong>
          {logged.length} / {food.length} {t('Days logged')}
        </strong>
        <p>
          {within.length} {t('at or below target')} ·{' '}
          {
            logged.filter(
              (d) =>
                d.targetCalories > 0 && d.loggedCalories > d.targetCalories,
            ).length
          }{' '}
          {t('above target')}
        </p>
        <div className="review-calendar">
          {food.map((d, i) => (
            <button
              key={d.localDate}
              type="button"
              aria-label={d.localDate + ' · ' + t(dayStatus(d))}
              aria-pressed={i === selected}
              data-level={dayStatus(d)}
              onClick={() => setSelected(i)}
            >
              {d.localDate.slice(5).replace('-', '/')}
            </button>
          ))}
        </div>
        {entry ? (
          <p aria-live="polite">
            {entry.localDate} · {t(dayStatus(entry))}
            <br />
            {Math.round(entry.loggedCalories)} kcal /{' '}
            {entry.targetCalories > 0
              ? Math.round(entry.targetCalories) + ' kcal'
              : t('Target not set')}
          </p>
        ) : null}
        {entry && entry.loggedCalories > 0 ? (
          <DayMacros key={entry.localDate} date={entry.localDate} />
        ) : null}
        {entry && (
          <button
            type="button"
            className="review-link calendar-open-day"
            onClick={() => {
              dashboard?.setSelectedDate(entry.localDate)
              void navigate('/nutrition?tab=day')
            }}
          >
            Open nutrition ·{' '}
            {formatSelectedDateLabel(entry.localDate, language)}
          </button>
        )}
      </Card>
      <Card title="Bodyweight milestones">
        {last && start ? (
          <>
            <small>
              {t(goal ? 'Plan baseline' : 'First entry')} → {last.localDate}
            </small>
            <h3>
              {weight(start)} → {weight(last.weight)}
            </h3>
            <Change first={start} last={last.weight} format={weight} />
            {target ? (
              <p>
                {t('Goal')} · {weight(target)}
              </p>
            ) : (
              <Link to="/nutrition?tab=targets" className="review-link">
                {t('Set Goal')}
              </Link>
            )}
            {ratio !== null ? (
              <>
                <progress
                  aria-label={t('Goal progress')}
                  max={1}
                  value={Math.max(0, Math.min(1, ratio))}
                />
                <p>
                  {ratio >= 1
                    ? t('Goal reached')
                    : Math.max(0, Math.floor(ratio * 100)) +
                      '% · ' +
                      t('Next milestone') +
                      ' ' +
                      weight(
                        start +
                          ((target! - start) *
                            Math.max(1, Math.floor(ratio * 4) + 1)) /
                            4,
                      )}
                </p>
              </>
            ) : null}
          </>
        ) : (
          <p>{t('Log your first weigh-in to track change.')}</p>
        )}
        <Link to="/history?view=bodyweight" className="review-link">
          {t('Bodyweight')}
        </Link>
      </Card>
    </>
  )
}

function dayStatus(day: DailyCalorieHistory) {
  return day.loggedCalories <= 0
    ? 'No log'
    : day.targetCalories <= 0
      ? 'Logged'
      : day.loggedCalories <= day.targetCalories
        ? 'At or below target'
        : 'Above target'
}
