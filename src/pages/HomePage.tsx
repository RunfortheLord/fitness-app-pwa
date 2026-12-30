import { ActivityOverview } from './ActivityOverview'
import { Dumbbell, History, LineChart, Scale, Trophy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import {
  Card,
  DateSelector,
  LoadingState,
  MetricCard,
  PageContainer,
  PrimaryButton,
  SecondaryButton,
  SegmentedControl,
  StatusMessage,
} from '@components/ui'
import { CalorieHistoryChart } from '@components/CalorieHistoryChart'
import { useLanguage } from '@components/languageContextValue'
import {
  addLocalDays,
  formatLocalDate,
  formatSelectedDateLabel,
  type LocalDateString,
} from '@domain/dates'
import { currentTimeAwareTrendWeight } from '@domain/bodyweightTrend'
import { formatProgramWeekLabel } from '@domain/programWeeks'
import { formatWeight as formatWeightWithUnit } from '@domain/weightUnits'
import type { BodyweightEntry } from '@shared-types/app'
import { useDashboardContext } from '@hooks/useDashboardContext'
import { useStartQuickWorkout } from '@hooks/useStartQuickWorkout'
import { useWeightUnit } from '@hooks/useWeightUnit'
import { workoutRepository } from '@repositories/workoutRepository'
import {
  dashboardService,
  type DashboardData,
} from '@services/dashboardService'
import {
  calorieHistoryService,
  type CalorieHistoryRange,
  type DailyCalorieHistory,
} from '@services/calorieHistoryService'

type DashboardLoadState =
  | { status: 'loading'; selectedDate: null }
  | { status: 'error'; selectedDate: LocalDateString }
  | {
      status: 'ready'
      selectedDate: LocalDateString
      dashboard: DashboardData
    }

type HomeCalorieRange = Extract<CalorieHistoryRange, '1w' | '1m'>

type ExtendedCalorieHistoryState =
  | {
      status: 'ready'
      selectedDate: LocalDateString
      revision: number
      history: DailyCalorieHistory[]
    }
  | {
      status: 'error'
      selectedDate: LocalDateString
      revision: number
    }
  | null

export function HomePage() {
  const { language, t } = useLanguage()
  const {
    dashboardRevision,
    openBodyweightSheet,
    selectedDate,
    setSelectedDate,
  } = useDashboardContext()
  const navigate = useNavigate()
  const { startQuickWorkout, isStarting: isStartingQuickWorkout } =
    useStartQuickWorkout()
  const today = formatLocalDate(new Date())
  const [dashboardState, setDashboardState] = useState<DashboardLoadState>(
    () => {
      const cached = dashboardService.getCachedDashboardData(selectedDate)
      return cached
        ? { status: 'ready', selectedDate, dashboard: cached }
        : { status: 'loading', selectedDate: null }
    },
  )
  const [isStartingWorkout, setIsStartingWorkout] = useState(false)
  const [calorieRange, setCalorieRange] = useState<HomeCalorieRange>('1w')
  const [extendedCalorieHistory, setExtendedCalorieHistory] =
    useState<ExtendedCalorieHistoryState>(null)
  const [startWorkoutError, setStartWorkoutError] = useState<string | null>(
    null,
  )

  useEffect(() => {
    let isCurrent = true

    void dashboardService
      .getDashboardData(selectedDate)
      .then((dashboard) => {
        if (!isCurrent) {
          return
        }

        setDashboardState({
          status: 'ready',
          selectedDate,
          dashboard,
        })
      })
      .catch(() => {
        if (!isCurrent) {
          return
        }

        setDashboardState({
          status: 'error',
          selectedDate,
        })
      })

    return () => {
      isCurrent = false
    }
  }, [dashboardRevision, selectedDate])

  useEffect(() => {
    if (calorieRange !== '1m') {
      return
    }

    let isCurrent = true
    void calorieHistoryService
      .getHistory(selectedDate, calorieRange)
      .then((history) => {
        if (isCurrent) {
          setExtendedCalorieHistory({
            status: 'ready',
            selectedDate,
            revision: dashboardRevision,
            history,
          })
        }
      })
      .catch(() => {
        if (isCurrent) {
          setExtendedCalorieHistory({
            status: 'error',
            selectedDate,
            revision: dashboardRevision,
          })
        }
      })

    return () => {
      isCurrent = false
    }
  }, [calorieRange, dashboardRevision, selectedDate])

  const dashboard =
    dashboardState.status === 'ready' &&
    dashboardState.selectedDate === selectedDate
      ? dashboardState.dashboard
      : dashboardService.getCachedDashboardData(selectedDate)
  const isDashboardLoading = !dashboard

  const caloriesConsumed = Math.round(dashboard?.nutrition.totals.calories ?? 0)
  const calorieTarget = Math.round(dashboard?.nutrition.targets.calories ?? 0)
  const caloriesRemaining = Math.round(
    dashboard?.nutrition.remainingCalories ?? 0,
  )
  const proteinConsumed = Math.round(
    dashboard?.nutrition.totals.proteinGrams ?? 0,
  )
  const proteinTarget = Math.round(
    dashboard?.nutrition.targets.proteinGrams ?? 0,
  )
  const carbsConsumed = Math.round(
    dashboard?.nutrition.totals.carbohydrateGrams ?? 0,
  )
  const carbsTarget = Math.round(
    dashboard?.nutrition.targets.carbohydrateGrams ?? 0,
  )
  const fatConsumed = Math.round(dashboard?.nutrition.totals.fatGrams ?? 0)
  const fatTarget = Math.round(dashboard?.nutrition.targets.fatGrams ?? 0)
  const trendWeight = dashboard
    ? currentTimeAwareTrendWeight(dashboard.bodyweightEntries)
    : null
  const extendedHistoryMatches =
    extendedCalorieHistory?.selectedDate === selectedDate &&
    extendedCalorieHistory.revision === dashboardRevision
  const calorieHistory =
    calorieRange === '1w'
      ? (dashboard?.calorieHistory ?? [])
      : extendedHistoryMatches && extendedCalorieHistory?.status === 'ready'
        ? extendedCalorieHistory.history
        : null
  const calorieHistoryError =
    calorieRange === '1m' &&
    extendedHistoryMatches &&
    extendedCalorieHistory?.status === 'error'

  async function startNextWorkout() {
    const activeProgram = dashboard?.activeProgram
    if (!activeProgram?.nextDay) {
      return
    }
    setIsStartingWorkout(true)
    setStartWorkoutError(null)
    try {
      await workoutRepository.startWorkout({
        activeCycleId: activeProgram.cycle.id,
        dayId: activeProgram.nextDay.id,
        localDate: selectedDate,
      })
      await navigate('/workout')
    } catch (caught) {
      setStartWorkoutError(
        caught instanceof Error ? caught.message : 'Workout could not start.',
      )
      setIsStartingWorkout(false)
    }
  }

  return (
    <PageContainer>
      <DateSelector
        dateLabel={formatSelectedDateLabel(selectedDate, language)}
        onNext={() => setSelectedDate(addLocalDays(selectedDate, 1))}
        onPrevious={() => setSelectedDate(addLocalDays(selectedDate, -1))}
        onToday={() => setSelectedDate(today)}
      />

      {isDashboardLoading ? (
        <LoadingState label="Loading dashboard" variant="cards" />
      ) : null}
      {dashboard ? (
        <div
          aria-label="Dashboard ready"
          className="visually-hidden"
          role="status"
        >
          {t('Dashboard ready')}
        </div>
      ) : null}
      {dashboardState.status === 'error' ? (
        <StatusMessage tone="warning">
          Dashboard data could not be loaded.
        </StatusMessage>
      ) : null}
      {startWorkoutError ? (
        <StatusMessage tone="warning">{startWorkoutError}</StatusMessage>
      ) : null}

      {dashboard ? (
        <>
          <Card
            className="home-action-card home-workout-card"
            title={
              dashboard?.activeWorkout
                ? 'Workout in progress'
                : (dashboard?.activeProgram?.cycle.name ?? 'No active program')
            }
          >
            <div className="dashboard-shortcuts">
              <div className="home-workout-actions">
                {dashboard?.activeWorkout ? (
                  <PrimaryButton
                    type="button"
                    onClick={() => void navigate('/workout')}
                  >
                    Resume workout
                  </PrimaryButton>
                ) : dashboard.activeProgram?.nextDay ? (
                  <PrimaryButton
                    disabled={isStartingWorkout}
                    type="button"
                    onClick={() => void startNextWorkout()}
                  >
                    {isStartingWorkout
                      ? t('Starting...')
                      : t('Start {day}', {
                          day: dashboard.activeProgram.nextDay.name,
                        })}
                  </PrimaryButton>
                ) : (
                  <PrimaryButton
                    type="button"
                    onClick={() => void navigate('/training?createProgram=1')}
                  >
                    Create program
                  </PrimaryButton>
                )}
                <button
                  className="home-quick-workout-tile"
                  type="button"
                  aria-label={t('Start quick workout')}
                  title={t('Start quick workout')}
                  disabled={isStartingQuickWorkout}
                  onClick={() => void startQuickWorkout()}
                >
                  <Dumbbell aria-hidden="true" size={22} />
                  <span>{t('Quick workout')}</span>
                </button>
              </div>
              {dashboard?.activeWorkout ? (
                <p className="home-action-meta">
                  {dashboard.activeWorkout.name} -{' '}
                  {t('Started {date}', {
                    date: dashboard.activeWorkout.localDate,
                  })}
                </p>
              ) : dashboard.activeProgram?.nextDay ? (
                <p className="home-action-meta">
                  {formatProgramWeekLabel(
                    dashboard.activeProgram.weekNumber,
                    dashboard.activeProgram.cycle.deloadSchedulingEnabled
                      ? dashboard.activeProgram.cycle.deloadWeekNumbers
                      : [],
                  )}{' '}
                  · {t('Next workout')}
                </p>
              ) : null}
            </div>
          </Card>

          <section
            className="home-utility-nav home-progress-nav"
            aria-label="Home shortcuts"
          >
            <SecondaryButton
              type="button"
              onClick={() => void navigate('/history?source=home')}
            >
              <History aria-hidden="true" size={18} />
              View all history
            </SecondaryButton>
            <SecondaryButton
              type="button"
              onClick={() => void navigate('/history?view=graphs')}
            >
              <LineChart aria-hidden="true" size={18} />
              {t('Graphs')}
            </SecondaryButton>
            <SecondaryButton
              type="button"
              onClick={() => void navigate('/history?view=bodyweight')}
            >
              <Scale aria-hidden="true" size={18} />
              {t('Bodyweight')}
            </SecondaryButton>
            <SecondaryButton
              type="button"
              onClick={() => void navigate('/history?view=progress')}
            >
              <Trophy aria-hidden="true" size={18} />
              {t('Progress')}
            </SecondaryButton>
          </section>

          <section className="metric-grid" aria-label="Daily summary">
            <HomeBodyweightSummary
              trendWeight={trendWeight}
              lastRecorded={dashboard?.currentBodyweight}
              onLog={() => openBodyweightSheet(selectedDate)}
              onView={() => void navigate('/history?view=bodyweight')}
            />
            <div className="home-nutrition-summary">
              <MetricCard
                label={
                  !calorieTarget && caloriesConsumed > 0
                    ? 'Calories logged'
                    : calorieTarget > 0 && caloriesRemaining < 0
                      ? 'Calories over target'
                      : 'Calories remaining'
                }
                onClick={() => void navigate('/nutrition?tab=day')}
                value={
                  calorieTarget > 0
                    ? String(Math.abs(caloriesRemaining))
                    : String(caloriesConsumed)
                }
                detail={
                  calorieTarget > 0
                    ? `${calorieTarget} kcal target`
                    : 'Target not set'
                }
              />
              <section
                aria-label={t('Daily macros')}
                className="card home-macro-summary-card"
              >
                <dl>
                  {(
                    [
                      ['Protein', proteinConsumed, proteinTarget],
                      ['Carbs', carbsConsumed, carbsTarget],
                      ['Fat', fatConsumed, fatTarget],
                    ] as const
                  ).map(([label, consumed, target]) => (
                    <div key={label}>
                      <dt>{t(label)}</dt>
                      <dd>
                        {consumed} / {target} g
                        {target > 0 ? (
                          <span className="macro-meter" aria-hidden="true">
                            <i
                              style={{
                                width:
                                  Math.min(
                                    100,
                                    Math.max(0, (consumed / target) * 100),
                                  ) + '%',
                              }}
                            />
                          </span>
                        ) : null}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            </div>
          </section>

          <Card className="home-calories-card" title="Calories">
            <SegmentedControl
              label={t('Home calorie range')}
              onChange={(value) => setCalorieRange(value as HomeCalorieRange)}
              options={[
                { label: '1W', value: '1w' },
                { label: '1M', value: '1m' },
              ]}
              value={calorieRange}
            />
            {calorieHistory ? (
              <CalorieHistoryChart compact history={calorieHistory} />
            ) : null}
            {!calorieHistory && !calorieHistoryError ? (
              <LoadingState label={t('Loading calorie history')} />
            ) : null}
            {calorieHistoryError ? (
              <StatusMessage tone="warning">
                {t('Calorie history could not load.')}
              </StatusMessage>
            ) : null}
            <div className="button-row home-calorie-actions">
              <SecondaryButton
                type="button"
                onClick={() => void navigate('/nutrition?logFood=1')}
              >
                Log food
              </SecondaryButton>
              <SecondaryButton
                type="button"
                onClick={() =>
                  void navigate(
                    `/calories?range=${calorieRange}&end=${selectedDate}`,
                  )
                }
              >
                {t('View more')}
              </SecondaryButton>
            </div>
          </Card>

          <ActivityOverview
            key={selectedDate + '-' + dashboardRevision}
            end={selectedDate}
            history={dashboard.calorieHistory}
          />
          {dashboard.metadata ? (
            <div className="visually-hidden">
              Local database schema {dashboard.metadata.databaseSchemaVersion};
              backup schema {dashboard.metadata.backupSchemaVersion}.
            </div>
          ) : null}
        </>
      ) : null}
    </PageContainer>
  )
}

function HomeBodyweightSummary({
  trendWeight,
  lastRecorded,
  onLog,
  onView,
}: {
  trendWeight: number | null
  lastRecorded: BodyweightEntry | undefined
  onLog: () => void
  onView: () => void
}) {
  const { t } = useLanguage()
  const weightUnit = useWeightUnit()
  return (
    <Card
      aria-label={t('Bodyweight')}
      className="metric-card home-bodyweight-summary"
    >
      <div className="home-bw-metric">
        <div className="home-bw-stat">
          <span className="home-bw-value">
            {trendWeight !== null
              ? formatWeightWithUnit(trendWeight, weightUnit, 'bodyweight')
              : '—'}
          </span>
          <span className="home-bw-caption">{t('Trend weight')}</span>
        </div>
        <div className="home-bw-stat">
          <span className="home-bw-value home-bw-value-secondary">
            {lastRecorded
              ? formatWeightWithUnit(
                  lastRecorded.weight,
                  weightUnit,
                  'bodyweight',
                )
              : t('No entry')}
          </span>
          <span className="home-bw-caption">{t('Last recorded')}</span>
        </div>
      </div>
      <div className="button-row home-bodyweight-actions">
        <PrimaryButton type="button" onClick={onLog}>
          Log bodyweight
        </PrimaryButton>
        <SecondaryButton type="button" onClick={onView}>
          View graph
        </SecondaryButton>
      </div>
    </Card>
  )
}
