import { History } from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  BottomSheet,
  Card,
  FormField,
  IconButton,
  PrimaryButton,
} from '@components/ui'
import { useLanguage } from '@components/languageContextValue'
import {
  formatHistoryDate,
  formatHistorySetMetric,
  historyMetricsForExercise,
} from '@domain/historyDisplay'
import { defaultMachine, normalizeMachine } from '@domain/defaultMachine'
import { formatWeight } from '@domain/weightUnits'
import { useWeightUnit } from '@hooks/useWeightUnit'
import { settingsRepository } from '@repositories/settingsRepository'
import { workoutRepository } from '@repositories/workoutRepository'
import type { WorkoutExercise } from '@shared-types/app'

type Props = {
  exercise: WorkoutExercise
  onSave: (label: string, makeDefault?: boolean) => Promise<void>
}
type Sessions = Awaited<ReturnType<typeof workoutRepository.exerciseSessions>>

export function ExerciseHistory({ exercise, onSave }: Props) {
  const [open, setOpen] = useState(false)
  const { t } = useLanguage()
  return (
    <>
      <IconButton
        aria-label={t('Exercise history')}
        className="history-trigger"
        onClick={() => setOpen(true)}
      >
        <History size={22} aria-hidden="true" />
      </IconButton>
      <BottomSheet
        isOpen={open}
        onClose={() => setOpen(false)}
        title="Exercise history"
        variant="page"
      >
        {open ? <HistoryContent exercise={exercise} onSave={onSave} /> : null}
      </BottomSheet>
    </>
  )
}

function HistoryContent({ exercise, onSave }: Props) {
  const { t } = useLanguage()
  const unit = useWeightUnit()
  const [data, setData] = useState<{
    sessions: Sessions
    limit: number
    isMachine: boolean
  }>()
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const [label, setLabel] = useState(exercise.machineLabel ?? '')
  const [draft, setDraft] = useState(label)
  const [fallback, setFallback] = useState('')
  const [all, setAll] = useState(false)
  useEffect(() => {
    let active = true
    void Promise.all([
      workoutRepository.exerciseSessions(exercise),
      settingsRepository.getSettings(),
      workoutRepository.isMachineExercise(exercise),
    ])
      .then(([sessions, settings, isMachine]) => {
        if (!active) return
        setFallback(isMachine ? defaultMachine(exercise, settings) : '')
        setData({
          sessions,
          isMachine,
          limit: settings?.exerciseHistoryLimit ?? 5,
        })
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [exercise])
  const labels = [
    label,
    fallback,
    ...(data?.sessions ?? []).flatMap((session) =>
      session.entries.map((row) => row.exercise.machineLabel ?? ''),
    ),
  ].filter(
    (name, index, names) =>
      name &&
      names.findIndex(
        (other) => normalizeMachine(other) === normalizeMachine(name),
      ) === index,
  )
  const clean = draft.trim().replace(/\s+/g, ' ')
  const selected =
    labels.find((name) => name.toLowerCase() === clean.toLowerCase()) ?? clean
  async function save(makeDefault = false, name = selected) {
    setSaving(true)
    setSaveError(false)
    try {
      if (makeDefault) {
        await onSave(name, true)
        setFallback(name)
      } else {
        await onSave(name)
      }
      const next = makeDefault ? name : name || fallback
      setLabel(next)
      setDraft(next)
      setAll(false)
    } catch {
      setSaveError(true)
    } finally {
      setSaving(false)
    }
  }
  const visible = data?.sessions
    .map((session) => ({
      ...session,
      entries: session.entries.filter(
        ({ exercise: row }) =>
          !data.isMachine ||
          all ||
          !label ||
          normalizeMachine(row.machineLabel || fallback) ===
            normalizeMachine(label),
      ),
    }))
    .filter((session) => session.entries.length)
    .slice(0, data.limit)
  return (
    <div
      className="machine-history"
      onKeyDown={(event) => event.stopPropagation()}
    >
      <h2>{exercise.exerciseSnapshot.exerciseName}</h2>
      {data?.isMachine ? (
        <>
          {labels.length > 0 ? (
            <FormField id="saved-machine" label="Saved machines">
              <select
                disabled={saving || !data}
                id="saved-machine"
                value={labels.includes(draft) ? draft : ''}
                onChange={(event) => {
                  const name = event.currentTarget.value
                  if (name) void save(false, name)
                  else setDraft('')
                }}
              >
                <option value="">{t('New or unlabeled')}</option>
                {labels.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </FormField>
          ) : null}
          <FormField
            id="machine-name"
            label="Gym or machine for this exercise"
            helpText="Applies to all sets today. Refreshes automatic suggestions and keeps your entries."
          >
            <input
              id="machine-name"
              maxLength={60}
              value={draft}
              disabled={saving || !data}
              onChange={(event) => setDraft(event.currentTarget.value)}
              placeholder={t('Downtown • Pec deck 2')}
            />
          </FormField>
          {fallback ? (
            <p>
              {t('Default machine')}: {fallback}
            </p>
          ) : null}
          {selected !== label && (selected || label !== fallback) ? (
            <PrimaryButton
              type="button"
              disabled={saving || !data}
              onClick={() => void save()}
            >
              {selected
                ? t('Use this machine')
                : fallback
                  ? t('Use default')
                  : t('Remove label')}
            </PrimaryButton>
          ) : null}
          {selected !== fallback ? (
            <>
              <PrimaryButton
                type="button"
                disabled={saving || !data}
                onClick={() => void save(true)}
              >
                {selected
                  ? t('Use today and set as default')
                  : t('Clear default and label')}
              </PrimaryButton>
              <p>
                {t(
                  'The default applies to future workouts and all past unlabeled sets of this exercise. Labeled sets keep their machine.',
                )}
              </p>
            </>
          ) : null}
          {saveError ? (
            <p role="alert">{t('Could not save machine.')}</p>
          ) : null}
          <h3>{label && !all ? label : t('All machines')}</h3>
          {label ? (
            <label className="history-toggle">
              <input
                type="checkbox"
                checked={all}
                onChange={(event) => setAll(event.currentTarget.checked)}
              />
              {t('Show all machines')}
            </label>
          ) : null}
        </>
      ) : null}
      {failed ? (
        <p role="alert">{t('Could not load history. Reopen to retry.')}</p>
      ) : !visible ? (
        <p role="status">{t('Loading…')}</p>
      ) : !visible.length ? (
        <p>{t('No completed sets yet.')}</p>
      ) : (
        visible.map(({ workout, entries }) => (
          <Card key={workout.id}>
            <strong>{formatHistoryDate(workout.localDate)}</strong>
            {entries.map(({ exercise: row, sets }) => (
              <div key={row.id}>
                {data?.isMachine ? (
                  <p className="history-label">
                    {row.machineLabel || fallback || t('Unlabeled')}
                  </p>
                ) : null}
                {sets.map((set) => {
                  const values = historyMetricsForExercise(row)
                    .map((metric) => {
                      const value = set.metricValues[metric.key]
                      if (typeof value === 'boolean')
                        return value ? t(metric.label) : null
                      if (metric.unit === 'lb' && typeof value === 'number')
                        return (
                          (metric.key === 'weight'
                            ? ''
                            : t(metric.label) + ' ') + formatWeight(value, unit)
                        )
                      return formatHistorySetMetric(
                        { ...metric, label: t(metric.label) },
                        value,
                      )
                    })
                    .filter(Boolean)
                  if (set.rir != null) values.push('RIR ' + set.rir)
                  return (
                    <p key={set.id}>
                      {set.setNumber}. {values.join(' · ') || t('Completed')}
                    </p>
                  )
                })}
                {row.notes ? <p>{row.notes}</p> : null}
              </div>
            ))}
          </Card>
        ))
      )}
    </div>
  )
}
