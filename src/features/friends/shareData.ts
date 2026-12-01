import { z } from 'zod'

import { db } from '@db/database'
import { formatLocalDate } from '@domain/dates'
import {
  remapPeriodizedPlan,
  periodizedPlanSchema,
  resolvePrescription,
  prescriptionKey,
  type PeriodizedPlan,
} from '@domain/periodization'
import { snapshotExercise } from '@domain/snapshots'
import { getTrackingMethod, TRACKING_METHODS } from '@domain/trackingMethods'
import { programRepository } from '@repositories/programRepository'
import { exerciseRepository } from '@repositories/exerciseRepository'
import { workoutRepository } from '@repositories/workoutRepository'
import type { WorkoutHistoryStructure } from '@domain/historyDisplay'
import {
  createStrengthGraphPoints,
  listStrengthExerciseOptions,
  type StrengthGraphPoint,
} from '@domain/strengthProgress'
import type {
  CurrentCycleStructure,
  SelectedDay,
} from '@features/training/types'
import type {
  ExerciseSnapshot,
  TemplateWorkoutExercise,
  ActiveCycleWorkoutExercise,
} from '@shared-types/app'

const name = z.string().trim().min(1).max(160)
const value = z.number().finite()
const target = value.nullable()
const date = z.iso.date()
const exerciseInfo = z.object({
  name,
  builtin: z.string().startsWith('builtin:').nullable(),
  tracking: z.enum(TRACKING_METHODS.map((method) => method.id)),
  rest: z.number().int().nonnegative(),
  loadMode: z
    .enum([
      'external_weight_only',
      'bodyweight_plus_external',
      'bodyweight_percentage_plus_external',
    ])
    .optional(),
  percentage: target.optional(),
  perSide: z.boolean(),
})
const exercise = exerciseInfo.extend({
  source: z.string().optional(),
  key: z.string().optional(),
  sets: z.number().int().nonnegative(),
  weight: target,
  repsMin: target,
  repsMax: target,
  duration: target,
  distance: target,
  rir: target,
  restOverride: target,
})
const plan = z.object({
  days: z
    .array(
      z.object({
        name,
        key: z.string().optional(),
        exercises: z.array(exercise),
      }),
    )
    .min(1),
  weeks: z.number().int().nullable().optional(),
  deload: z.array(z.number().int()).optional(),
  useDeload: z.boolean().optional(),
  rirEverySet: z.boolean().optional(),
  periodization: periodizedPlanSchema.optional(),
  references: z.array(exerciseInfo.extend({ source: z.string() })).optional(),
})
const session = z.object({
  name,
  date,
  exercises: z.array(
    z.object({
      name,
      sets: z.array(
        z.object({
          number: z.number().int().positive(),
          reps: target,
          weight: target,
          assistance: target,
          addedWeight: target,
          duration: target,
          distance: target,
        }),
      ),
    }),
  ),
})

export const shareKinds = z.enum([
  'program',
  'template',
  'workout',
  'history',
  'pr',
  'collection',
])
const individualShare = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('program'), title: name, snapshot: plan }),
  z.object({ kind: z.literal('template'), title: name, snapshot: plan }),
  z.object({ kind: z.literal('workout'), title: name, snapshot: session }),
  z.object({
    kind: z.literal('history'),
    title: name,
    snapshot: z.object({ sessions: z.array(session).min(1) }),
  }),
  z.object({
    kind: z.literal('pr'),
    title: name,
    snapshot: z.object({
      date,
      weight: value,
      reps: value,
      estimated: value,
      unit: z.enum(['lb', 'kg']),
    }),
  }),
])
export const shareSchema = z.discriminatedUnion('kind', [
  individualShare,
  z.object({
    kind: z.literal('collection'),
    title: name,
    snapshot: z.object({ items: z.array(individualShare).min(1) }),
  }),
])
type IndividualShare = z.infer<typeof individualShare>
export type Share = z.infer<typeof shareSchema>
type ShareExercise = z.infer<typeof exercise>
export type SharedPlan = Extract<Share, { kind: 'program' | 'template' }>

function sharedExercise(
  source: ExerciseSnapshot,
  id: string,
): z.infer<typeof exerciseInfo> {
  return {
    name: source.exerciseName,
    builtin: id.startsWith('builtin:') ? id : null,
    tracking: source.trackingMethodId,
    rest: source.defaultRestSeconds,
    loadMode: source.bodyweightLoadMode,
    percentage: source.bodyweightPercentage,
    perSide: source.recordsRepsPerSide ?? false,
  }
}

function planExercise(
  item: TemplateWorkoutExercise | ActiveCycleWorkoutExercise,
): ShareExercise {
  return {
    ...sharedExercise(item.exerciseSnapshot, item.exerciseId),
    source: item.exerciseId,
    key: 'sourceTemplateExerciseId' in item ? prescriptionKey(item) : item.id,
    sets: item.targetSetCount,
    weight: item.targetWeight ?? null,
    repsMin: item.targetRepsMin,
    repsMax: item.targetRepsMax,
    duration: item.targetDurationSeconds ?? null,
    distance: item.targetDistance ?? null,
    rir: item.targetRir,
    restOverride: item.restSecondsOverride,
  }
}

export async function programShare(id: string): Promise<IndividualShare> {
  const source = await programRepository.getTemplateStructure(id)
  if (!source?.days.length)
    throw new Error('Add a workout day before sharing this program.')
  return programSnapshot(source)
}

async function programSnapshot(
  source: NonNullable<
    Awaited<ReturnType<typeof programRepository.getTemplateStructure>>
  >,
): Promise<SharedPlan> {
  const { template, days, exercisesByDay } = source
  return {
    kind: 'program',
    title: template.name,
    snapshot: {
      days: days.map((day) => ({
        name: day.name,
        key: day.id,
        exercises: (exercisesByDay[day.id] ?? []).map(planExercise),
      })),
      weeks: template.durationWeeks,
      deload: template.deloadWeekNumbers,
      useDeload: template.deloadSchedulingEnabled,
      rirEverySet: template.trackRirEverySet,
      ...(await sharedPeriodization(
        template.periodization,
        Object.values(exercisesByDay).flat(),
      )),
    },
  }
}

export async function templateShare(day: SelectedDay): Promise<SharedPlan> {
  const defaults: PeriodizedPlan['defaults'] = {}
  for (const item of day.exercises) {
    if (item.plannedGroups?.length) {
      defaults[prescriptionKey(item)] = {
        included: true,
        optional: false,
        notes: '',
        progression: 'double progression',
        sets: item.plannedGroups,
      }
    }
  }
  const periodization = singleWorkoutPlan(defaults)
  return {
    kind: 'template',
    title: day.day.name,
    snapshot: {
      days: [
        { name: day.day.name, exercises: day.exercises.map(planExercise) },
      ],
      weeks: periodization ? 1 : undefined,
      rirEverySet: day.cycle.trackRirEverySet,
      ...(await sharedPeriodization(periodization, day.exercises)),
    },
  }
}

function singleWorkoutPlan(
  defaults: PeriodizedPlan['defaults'],
): PeriodizedPlan | undefined {
  if (!Object.keys(defaults).length) return undefined
  return {
    version: 1,
    enabled: true,
    startDate: '2000-01-03',
    defaults,
    dayOffsets: {},
    phases: [
      {
        id: 'workout',
        name: 'Workout',
        startWeek: 1,
        endWeek: 1,
        overrides: {},
      },
    ],
    weeks: [{ phaseId: 'workout', overrides: {} }],
  }
}

function sessionSnapshot({
  workout,
  exercises,
  setsByExercise,
}: WorkoutHistoryStructure): z.infer<typeof session> {
  return {
    name: workout.name,
    date: workout.localDate,
    exercises: exercises.flatMap((item) => {
      const sets = (setsByExercise[item.id] ?? []).filter(
        (set) => set.completed,
      )
      if (!sets.length) return []
      return [
        {
          name: item.exerciseSnapshot.exerciseName,
          sets: sets.map((set) => {
            const metric = (key: string) => {
              const entry = set.metricValues[key]
              return typeof entry === 'number' && Number.isFinite(entry)
                ? entry
                : null
            }
            return {
              number: set.setNumber,
              reps: metric('reps'),
              weight: metric('weight'),
              assistance: metric('assistedWeight'),
              addedWeight: metric('addedWeight'),
              duration: metric('durationSeconds'),
              distance: metric('distance'),
            }
          }),
        },
      ]
    }),
  }
}

export async function workoutShare(id: string): Promise<IndividualShare> {
  const snapshot = sessionSnapshot(
    await workoutRepository.getWorkoutHistoryStructure(id),
  )
  return { kind: 'workout', title: snapshot.name, snapshot }
}

export async function historyShare(range?: {
  start: string
  end: string
}): Promise<IndividualShare> {
  if (
    range &&
    (!date.safeParse(range.start).success ||
      !date.safeParse(range.end).success ||
      range.start > range.end)
  ) {
    throw new Error('Choose a valid start and end date.')
  }
  const sessions = (
    await workoutRepository.listCompletedWorkoutHistoryStructures(range)
  ).map(sessionSnapshot)
  if (!sessions.length)
    throw new Error('No completed workouts in this selection.')
  return {
    kind: 'history',
    title: range ? 'Workout history' : 'All workout history',
    snapshot: { sessions },
  }
}

export function prShare(
  point: StrengthGraphPoint,
  unit: 'lb' | 'kg',
): IndividualShare {
  if (point.estimatedOneRepMax === null)
    throw new Error('No estimated 1RM for this lift.')
  return {
    kind: 'pr',
    title: point.exerciseName,
    snapshot: {
      date: point.localDate,
      weight: point.weight,
      reps: point.repetitions,
      estimated: point.estimatedOneRepMax,
      unit,
    },
  }
}

export async function activeProgramShare(
  source: CurrentCycleStructure,
): Promise<SharedPlan> {
  const { cycle, days, exercisesByDay } = source
  if (!days.length)
    throw new Error('Add a workout day before sharing this program.')
  return {
    kind: 'program',
    title: cycle.name,
    snapshot: {
      days: days.map((day) => ({
        name: day.name,
        key: day.sourceTemplateDayId ?? day.id,
        exercises: (exercisesByDay[day.id] ?? []).map(planExercise),
      })),
      weeks: cycle.durationWeeks,
      deload: cycle.deloadWeekNumbers,
      useDeload: cycle.deloadSchedulingEnabled,
      rirEverySet: cycle.trackRirEverySet,
      ...(await sharedPeriodization(
        cycle.periodization,
        Object.values(exercisesByDay).flat(),
      )),
    },
  }
}

export async function allShares(unit: 'lb' | 'kg'): Promise<Share> {
  const [templates, active, workouts] = await Promise.all([
    programRepository.listProgramTemplates(),
    programRepository.getCurrentActiveCycleStructure(),
    workoutRepository.listCompletedWorkoutHistoryStructures(),
  ])
  const structure = await Promise.all(
    templates
      .filter((template) => !template.isBuiltIn && template.status === 'active')
      .map((template) => programRepository.getTemplateStructure(template.id)),
  )
  const items: IndividualShare[] = await Promise.all(
    structure.flatMap((source) =>
      source?.days.length ? [programSnapshot(source)] : [],
    ),
  )
  if (active?.days.length) items.unshift(await activeProgramShare(active))
  for (const entry of [...items]) {
    if (entry.kind !== 'program') continue
    const source = entry.snapshot
    for (const day of source.days) {
      const defaults: PeriodizedPlan['defaults'] = {}
      const exercises = day.exercises.filter((item) => {
        const target =
          source.periodization?.enabled && item.key
            ? resolvePrescription(source.periodization, 1, item.key)
            : undefined
        if (!target) return true
        if (!target.included || !target.sets.length) return false
        defaults[item.key!] = target
        return true
      })
      if (!exercises.length) continue
      const periodization = singleWorkoutPlan(defaults)
      items.push({
        kind: 'template',
        title: day.name,
        snapshot: {
          days: [{ ...day, exercises }],
          weeks: periodization ? 1 : undefined,
          rirEverySet: source.rirEverySet,
          periodization,
          references: periodization
            ? [
                ...(source.references ?? []),
                ...source.days
                  .filter((other) => other !== day)
                  .flatMap((other) =>
                    other.exercises.flatMap((exercise) =>
                      exercise.source
                        ? [
                            exerciseInfo
                              .extend({ source: z.string() })
                              .parse(exercise),
                          ]
                        : [],
                    ),
                  ),
              ]
            : undefined,
        },
      })
    }
  }
  items.push(
    ...listStrengthExerciseOptions(createStrengthGraphPoints(workouts)).map(
      (result) => prShare(result.allTimeBest, unit),
    ),
  )
  if (workouts.length)
    items.push({
      kind: 'history',
      title: 'All workout history',
      snapshot: { sessions: workouts.map(sessionSnapshot) },
    })
  if (!items.length)
    throw new Error(
      'There are no programs, workout templates, PRs, or completed workouts to share yet.',
    )
  return {
    kind: 'collection',
    title: 'Training collection',
    snapshot: { items },
  }
}

function remapReferences(
  plan: PeriodizedPlan,
  lookup: (id: string) => string | undefined,
) {
  function prescriptions<
    T extends PeriodizedPlan['weeks'][number]['overrides'],
  >(rows: T): T {
    return Object.fromEntries(
      Object.entries(rows).map(([key, item]) => {
        const { substitutionId, referenceExerciseId, sets, ...fields } = item
        const substitution = substitutionId && lookup(substitutionId)
        const reference = referenceExerciseId && lookup(referenceExerciseId)
        return [
          key,
          {
            ...fields,
            notes: '',
            ...(substitution ? { substitutionId: substitution } : {}),
            ...(reference ? { referenceExerciseId: reference } : {}),
            ...(sets
              ? {
                  sets: sets.map(({ maxExerciseId, ...set }) => ({
                    ...set,
                    maxExerciseId: maxExerciseId
                      ? lookup(maxExerciseId)
                      : undefined,
                  })),
                }
              : {}),
          },
        ]
      }),
    ) as T
  }
  return {
    ...plan,
    defaults: prescriptions(plan.defaults),
    phases: plan.phases.map((phase) => ({
      ...phase,
      overrides: prescriptions(phase.overrides),
    })),
    weeks: plan.weeks.map((week) => ({
      ...week,
      overrides: prescriptions(week.overrides),
    })),
  }
}

async function sharedPeriodization(
  source: PeriodizedPlan | undefined,
  exercises: (TemplateWorkoutExercise | ActiveCycleWorkoutExercise)[],
) {
  if (!source) return {}
  const used = new Set(exercises.map((item) => item.exerciseId))
  const extra = new Set<string>()
  const periodization = remapReferences(source, (id) => {
    if (!used.has(id)) extra.add(id)
    return id
  })
  const available = await db.exercises.bulkGet([...extra])
  const references = available.flatMap((item) =>
    item
      ? [
          {
            ...sharedExercise(snapshotExercise(item), item.id),
            source: item.id,
          },
        ]
      : [],
  )
  return {
    periodization: {
      ...periodization,
      startDate: '2000-01-03',
      pausedOn: undefined,
      selectedWeek: undefined,
    },
    references,
  }
}

export async function copySharedPlan(
  share: Extract<Share, { kind: 'program' | 'template' }>,
) {
  const { snapshot } = share
  await db.transaction(
    'rw',
    [
      db.exercises,
      db.programTemplates,
      db.templateWorkoutDays,
      db.templateWorkoutExercises,
    ],
    async () => {
      const local = new Map<string, string>()
      const sources = new Map<string, string>()
      const rows = new Map<string, string>()
      async function copyExercise(
        item: z.infer<typeof exerciseInfo> & { source?: string },
      ) {
        const {
          name: exerciseName,
          tracking,
          rest,
          builtin,
          loadMode,
          percentage,
          perSide,
        } = item
        const key =
          item.source ??
          JSON.stringify([
            exerciseName,
            tracking,
            rest,
            builtin,
            loadMode,
            percentage,
            perSide,
          ])
        let id = local.get(key)
        if (!id) {
          const existing = builtin
            ? await exerciseRepository.getExercise(builtin)
            : undefined
          if (
            existing?.status === 'active' &&
            existing.name === exerciseName &&
            existing.trackingMethodId === tracking &&
            existing.defaultRestSeconds === rest &&
            existing.recordsRepsPerSide === perSide &&
            (existing.bodyweightLoadMode ?? 'external_weight_only') ===
              (loadMode ?? 'external_weight_only') &&
            (existing.bodyweightPercentage ?? null) === (percentage ?? null)
          ) {
            id = existing.id
          } else {
            const method = getTrackingMethod(tracking)
            if (!method)
              throw new Error(
                'This exercise uses an unsupported tracking method.',
              )
            const created = await exerciseRepository.createExercise({
              name: exerciseName,
              trackingMethodId: tracking,
              defaultRestSeconds: rest,
              bodyweightLoadMode: loadMode,
              bodyweightPercentage: percentage,
              recordsRepsPerSide: perSide,
            })
            id = created.id
          }
          local.set(key, id)
        }
        if (item.source) sources.set(item.source, id)
        return id
      }
      const days = []
      for (const day of snapshot.days) {
        const exercises = []
        for (const item of day.exercises) {
          const id = await copyExercise(item)
          exercises.push({
            exerciseId: id,
            targetSetCount: item.sets,
            targetWeight: item.weight,
            targetDurationSeconds: item.duration,
            targetDistance: item.distance,
            targetRepsMin: item.repsMin,
            targetRepsMax: item.repsMax,
            targetRir: item.rir,
            restSecondsOverride: item.restOverride,
          })
        }
        days.push({ name: day.name, exercises })
      }
      const copy = await programRepository.createProgramTemplate({
        name: share.title,
        days,
        durationWeeks: snapshot.weeks,
        deloadWeekNumbers: snapshot.deload,
        deloadSchedulingEnabled: snapshot.useDeload,
        trackRirEverySet: snapshot.rirEverySet,
      })
      if (snapshot.periodization) {
        for (const item of snapshot.references ?? []) await copyExercise(item)
        snapshot.days.forEach((day, index) => {
          const stored = copy.days[index]
          if (day.key) rows.set(day.key, stored.id)
          const prescriptions = copy.exercises.filter(
            (item) => item.dayId === stored.id,
          )
          day.exercises.forEach((exercise, position) => {
            if (exercise.key) rows.set(exercise.key, prescriptions[position].id)
          })
        })
        await db.programTemplates.update(copy.template.id, {
          periodization: periodizedPlanSchema.parse({
            ...remapPeriodizedPlan(
              remapReferences(snapshot.periodization, (id) => sources.get(id)),
              rows,
            ),
            startDate: formatLocalDate(new Date()),
          }),
        })
      }
    },
  )
}
export const shareKindLabel: Record<Share['kind'], string> = {
  program: 'Program',
  template: 'Workout template',
  history: 'Workout history',
  workout: 'Completed workout',
  pr: 'PR',
  collection: 'Training collection',
}
