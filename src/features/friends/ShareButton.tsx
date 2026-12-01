import { useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

import {
  BottomSheet,
  FormField,
  PrimaryButton,
  SecondaryButton,
} from '@components/ui'
import { formatEstimatedWeight } from '@domain/strengthProgress'
import { formatLocalDate } from '@domain/dates'
import { scheduledPrescription, weekLabel } from '@domain/periodization'
import { useAuth } from '@hooks/useAuth'
import { useWeightUnit } from '@hooks/useWeightUnit'

import {
  friendsConfigured,
  friendsError,
  friendsService,
  type Friend,
} from './friendsService'
import { friendsEnabled } from './friendsEnabled'
import {
  historyShare,
  shareKindLabel,
  shareSchema,
  type Share,
  type SharedPlan,
} from './shareData'

export function SharePreview({
  share,
  copyAction,
}: {
  share: Share
  copyAction?: (index: number) => ReactNode
}) {
  const unit = useWeightUnit()
  const weight = (value: number | null) =>
    value === null ? '' : formatEstimatedWeight(value, unit)
  if (share.kind === 'collection') {
    return (
      <div className="friends-stack">
        <p>{share.snapshot.items.length} items</p>
        {share.snapshot.items.map((item, index) => (
          <details key={index}>
            <summary>
              {item.title} · {shareKindLabel[item.kind]}
            </summary>
            <SharePreview share={item} />
            {item.kind === 'program' || item.kind === 'template'
              ? copyAction?.(index)
              : null}
          </details>
        ))}
      </div>
    )
  }
  if (share.kind === 'pr') {
    const { snapshot } = share
    return (
      <p>
        {snapshot.date} ·{' '}
        {formatEstimatedWeight(snapshot.weight, snapshot.unit)} ×{' '}
        {snapshot.reps} reps ·{' '}
        {formatEstimatedWeight(snapshot.estimated, snapshot.unit)} estimated 1RM
      </p>
    )
  }
  if (share.kind === 'program' || share.kind === 'template') {
    if (share.snapshot.periodization?.enabled) {
      return (
        <PeriodizedPreview
          snapshot={share.snapshot}
          plan={share.snapshot.periodization}
        />
      )
    }
    return (
      <div className="friends-stack">
        {share.snapshot.weeks ? <p>{share.snapshot.weeks} weeks</p> : null}
        {share.snapshot.days.map((day, index) => (
          <details key={index} open={share.snapshot.days.length === 1}>
            <summary>
              {day.name} · {day.exercises.length} exercises
            </summary>
            <ul>
              {day.exercises.map((item, exerciseIndex) => (
                <li key={exerciseIndex}>
                  {item.name} · {item.sets} sets
                  {item.repsMin !== null &&
                    ` · ${item.repsMin}${item.repsMax !== null && item.repsMax !== item.repsMin ? `–${item.repsMax}` : ''} reps`}
                  {item.weight !== null && ` · ${weight(item.weight)}`}
                  {item.duration !== null && ` · ${item.duration} s`}
                  {item.distance !== null && ` · ${item.distance} distance`}
                  {item.rir !== null && ` · ${item.rir} RIR`}
                  {item.restOverride !== null &&
                    ` · ${item.restOverride} s rest`}
                </li>
              ))}
            </ul>
          </details>
        ))}
      </div>
    )
  }
  const sessions =
    share.kind === 'history' ? share.snapshot.sessions : [share.snapshot]
  return (
    <div className="friends-stack">
      <p>
        {sessions.length} {sessions.length === 1 ? 'session' : 'sessions'} ·
        Exercises, completed sets, and recorded results
      </p>
      {sessions.map((session, index) => (
        <details key={index} open={sessions.length === 1}>
          <summary>
            {session.date} · {session.name}
          </summary>
          {session.exercises.map((exercise, exerciseIndex) => (
            <div key={exerciseIndex}>
              <strong>{exercise.name}</strong>
              <ul>
                {exercise.sets.map((set) => (
                  <li key={set.number}>
                    Set {set.number}
                    {[
                      set.reps === null ? '' : `${set.reps} reps`,
                      weight(set.weight),
                      set.assistance === null
                        ? ''
                        : `${weight(set.assistance)} assistance`,
                      set.addedWeight === null
                        ? ''
                        : `${weight(set.addedWeight)} added`,
                      set.duration === null ? '' : `${set.duration} s`,
                      set.distance === null ? '' : `${set.distance} distance`,
                    ]
                      .filter(Boolean)
                      .map((metric) => ` · ${metric}`)
                      .join('')}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </details>
      ))}
    </div>
  )
}

function PeriodizedPreview({
  snapshot,
  plan,
}: {
  snapshot: SharedPlan['snapshot']
  plan: NonNullable<SharedPlan['snapshot']['periodization']>
}) {
  const unit = useWeightUnit()
  const [week, setWeek] = useState(1)
  const phase = plan.phases.find(
    (item) => item.id === plan.weeks[week - 1]?.phaseId,
  )
  const names = new Map(
    [
      ...(snapshot.references ?? []),
      ...snapshot.days.flatMap((day) => day.exercises),
    ].map((item) => [item.source, item.name]),
  )

  return (
    <div className="friends-stack">
      <label>
        Program week{' '}
        <select
          value={week}
          onChange={(event) => setWeek(Number(event.target.value))}
        >
          {plan.weeks.map((_, index) => (
            <option key={index} value={index + 1}>
              {weekLabel(plan, index + 1)}
            </option>
          ))}
        </select>
      </label>
      {snapshot.days.map((day, index) => (
        <details key={index} open={snapshot.days.length === 1}>
          <summary>
            {(day.key && phase?.dayNames?.[day.key]) || day.name}
          </summary>
          <ul>
            {day.exercises.map((item, position) => {
              const target = item.key
                ? scheduledPrescription(
                    plan,
                    week,
                    item.key,
                    Boolean(
                      snapshot.useDeload && snapshot.deload?.includes(week),
                    ),
                  )
                : undefined
              if (target && (!target.included || !target.sets.length))
                return null
              const exercise =
                (target?.substitutionId && names.get(target.substitutionId)) ||
                item.name
              return (
                <li key={position}>
                  <strong>{exercise}</strong>
                  {target?.optional ? ' (optional)' : ''}
                  {target ? (
                    <ul>
                      {target.sets.map((set, setIndex) => (
                        <li key={setIndex}>
                          {set.kind} · {set.count} × {set.repsMin}
                          {set.repsMax !== set.repsMin
                            ? `–${set.repsMax}`
                            : ''}{' '}
                          reps
                          {set.loadMode === 'percent' && set.percent
                            ? ` · ${Math.round(set.percent * 100)}% of reference max`
                            : set.startingWeight !== undefined
                              ? ` · ${formatEstimatedWeight(set.startingWeight, unit)}`
                              : ''}
                          {set.rir === null ? '' : ` · ${set.rir} RIR`}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <> · {item.sets} sets</>
                  )}
                </li>
              )
            })}
          </ul>
        </details>
      ))}
    </div>
  )
}

export function ShareButton({
  label = 'Share',
  load,
  className,
  accessibleLabel,
  previewLabel,
}: {
  label?: string
  className?: string
  accessibleLabel?: string
  previewLabel?: string
  load?: () => Share | Promise<Share>
}) {
  const [open, setOpen] = useState(false)
  if (!friendsEnabled) return null
  return (
    <>
      <SecondaryButton
        type="button"
        className={className}
        aria-label={accessibleLabel}
        onClick={() => setOpen(true)}
      >
        {label}
      </SecondaryButton>
      {open ? (
        <ShareSheet
          load={load}
          previewLabel={previewLabel}
          close={() => setOpen(false)}
        />
      ) : null}
    </>
  )
}

function ShareSheet({
  load,
  close,
  previewLabel,
}: {
  load?: () => Share | Promise<Share>
  close: () => void
  previewLabel?: string
}) {
  const { user, status } = useAuth()
  let content: ReactNode
  if (!friendsConfigured())
    content = <p>Friends requires a separate developer database.</p>
  else if (status === 'loading')
    content = <p role="status">Checking your sign-in…</p>
  else if (!user)
    content = (
      <Link to="/settings" onClick={close}>
        Sign in in Settings
      </Link>
    )
  else
    content = (
      <ShareForm
        key={user.id}
        account={user.id}
        load={load}
        previewLabel={previewLabel}
      />
    )
  return (
    <BottomSheet title="Share with friends" isOpen onClose={close}>
      {content}
    </BottomSheet>
  )
}

function ShareForm({
  account,
  load,
  previewLabel = 'Preview share',
}: {
  account: string
  load?: () => Share | Promise<Share>
  previewLabel?: string
}) {
  const [postId] = useState(() => crypto.randomUUID())
  const [start, setStart] = useState<string>(() => formatLocalDate(new Date()))
  const [end, setEnd] = useState(start)
  const [preview, setPreview] = useState<Share | null>(null)
  const [people, setPeople] = useState<Friend[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [shared, setShared] = useState(false)
  const service = friendsService(account)

  async function prepare(allHistory = false) {
    setBusy(true)
    setNotice('')
    setPreview(null)
    setSelected([])
    try {
      const overview = await service.overview()
      if (!overview.profile)
        throw new Error('Create a profile on Friends before sharing.')
      const snapshot = shareSchema.parse(
        await (load
          ? load()
          : historyShare(allHistory ? undefined : { start, end })),
      )
      setPeople(overview.people.filter((person) => person.status === 'friend'))
      setPreview(snapshot)
    } catch (caught) {
      setNotice(friendsError(caught))
    } finally {
      setBusy(false)
    }
  }

  async function publish(event: FormEvent) {
    event.preventDefault()
    if (!preview || !selected.length || busy) return
    setBusy(true)
    setNotice('')
    try {
      await service.publish(postId, preview, selected)
      setShared(true)
    } catch (caught) {
      setNotice(friendsError(caught))
    } finally {
      setBusy(false)
    }
  }

  if (shared)
    return (
      <p role="status">
        Shared. <Link to={`/friends/${postId}`}>Open shared post</Link>
      </p>
    )
  return (
    <div className="friends-stack">
      {!load ? (
        <>
          <div className="friends-dates">
            <FormField id="share-start" label="From">
              <input
                id="share-start"
                type="date"
                value={start}
                disabled={busy}
                onChange={(event) => {
                  setStart(event.target.value)
                  setPreview(null)
                }}
              />
            </FormField>
            <FormField id="share-end" label="Through">
              <input
                id="share-end"
                type="date"
                value={end}
                disabled={busy}
                onChange={(event) => {
                  setEnd(event.target.value)
                  setPreview(null)
                }}
              />
            </FormField>
          </div>
          <div className="button-row">
            <SecondaryButton
              type="button"
              disabled={busy}
              onClick={() => void prepare()}
            >
              Preview date range
            </SecondaryButton>
            <SecondaryButton
              type="button"
              disabled={busy}
              onClick={() => void prepare(true)}
            >
              Share all history
            </SecondaryButton>
          </div>
        </>
      ) : !preview ? (
        <SecondaryButton
          type="button"
          disabled={busy}
          onClick={() => void prepare()}
        >
          {previewLabel}
        </SecondaryButton>
      ) : null}
      {busy ? <p role="status">Working…</p> : null}
      {notice ? (
        <p role="alert">
          {notice} <Link to="/friends">Open Friends</Link>
        </p>
      ) : null}
      {preview ? (
        <form
          className="friends-stack"
          onSubmit={(event) => void publish(event)}
        >
          <h3>{preview.title}</h3>
          <SharePreview share={preview} />
          {people.length ? (
            <fieldset disabled={busy} className="friends-audience">
              <legend>Who can see this?</legend>
              <SecondaryButton
                type="button"
                onClick={() => setSelected(people.map((person) => person.id))}
              >
                Select all friends
              </SecondaryButton>
              {people.map((person) => (
                <label key={person.id}>
                  <input
                    type="checkbox"
                    checked={selected.includes(person.id)}
                    onChange={(event) =>
                      setSelected((ids) =>
                        event.target.checked
                          ? [...ids, person.id]
                          : ids.filter((id) => id !== person.id),
                      )
                    }
                  />
                  <span>
                    {person.name} · @{person.username}
                  </span>
                </label>
              ))}
            </fieldset>
          ) : (
            <p>
              Add a friend before posting.{' '}
              <Link to="/friends">Open Friends</Link>
            </p>
          )}
          <p>
            You can revoke the post later. Copies friends save to Training stay
            in their libraries.
          </p>
          <PrimaryButton type="submit" disabled={!selected.length || busy}>
            {selected.length
              ? `Share with ${selected.length === people.length ? 'all ' : ''}${selected.length} ${selected.length === 1 ? 'friend' : 'friends'}`
              : 'Share'}
          </PrimaryButton>
        </form>
      ) : null}
    </div>
  )
}
