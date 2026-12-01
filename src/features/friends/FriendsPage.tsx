import { useEffect, useState, type FormEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { z } from 'zod'

import {
  Card,
  FormField,
  PageContainer,
  PrimaryButton,
  SecondaryButton,
} from '@components/ui'
import { useAuth } from '@hooks/useAuth'
import { useWeightUnit } from '@hooks/useWeightUnit'

import {
  friendsConfigured,
  friendsError,
  friendsService,
  friendsSession,
  type Friend,
  type FriendAction,
} from './friendsService'
import { allShares, copySharedPlan, shareKindLabel } from './shareData'
import { ShareButton, SharePreview } from './ShareButton'

type Service = ReturnType<typeof friendsService>
type Overview = Awaited<ReturnType<Service['overview']>>
type Feed = Awaited<ReturnType<Service['feed']>>
type Detail = NonNullable<Awaited<ReturnType<Service['detail']>>>

const commands: Record<
  Friend['status'],
  { action: FriendAction; label: string }[]
> = {
  available: [
    { action: 'request', label: 'Send request' },
    { action: 'block', label: 'Block' },
  ],
  incoming: [
    { action: 'accept', label: 'Accept' },
    { action: 'decline', label: 'Decline' },
    { action: 'block', label: 'Block' },
  ],
  outgoing: [
    { action: 'cancel', label: 'Cancel request' },
    { action: 'block', label: 'Block' },
  ],
  friend: [
    { action: 'remove', label: 'Remove' },
    { action: 'block', label: 'Block' },
  ],
  blocked: [{ action: 'unblock', label: 'Unblock' }],
}

export function FriendsPage() {
  const { user, status } = useAuth()
  const { postId } = useParams()
  const [search] = useSearchParams()
  const invite = search.get('invite')
  return (
    <PageContainer>
      {!friendsConfigured() ? (
        <Card title="Friends">
          <p>The developer Friends database is unavailable.</p>
        </Card>
      ) : status === 'loading' ? (
        <p role="status">Checking your sign-in…</p>
      ) : !user ? (
        <Card title="Sign in to use Friends">
          <p>
            Use your account to connect and share selected training activity.
          </p>
          <Link to="/settings">Open sign-in settings</Link>
          {invite || postId ? <p>Reopen this link after signing in.</p> : null}
        </Card>
      ) : postId ? (
        <SharedPost
          key={`${user.id}/${postId}`}
          account={user.id}
          id={postId}
        />
      ) : (
        <FriendsDashboard
          key={`${user.id}/${invite ?? ''}`}
          account={user.id}
          invite={invite}
        />
      )}
    </PageContainer>
  )
}

function PeopleRows({
  people,
  manage,
  busy,
}: {
  people: Friend[]
  manage: (action: FriendAction, person: Friend) => void
  busy: boolean
}) {
  return people.map((person) => (
    <div className="friends-person" key={person.id}>
      <span>
        <strong>{person.name}</strong>
        <small>@{person.username}</small>
      </span>
      <div className="button-row">
        {commands[person.status].map(({ action, label }) => (
          <SecondaryButton
            key={action}
            type="button"
            disabled={busy}
            aria-label={`${label} ${person.name}`}
            onClick={() => manage(action, person)}
          >
            {label}
          </SecondaryButton>
        ))}
      </div>
    </div>
  ))
}

function FriendsDashboard({
  account,
  invite,
}: {
  account: string
  invite: string | null
}) {
  const unit = useWeightUnit()
  const [overview, setOverview] = useState<Overview | null>(null)
  const [feed, setFeed] = useState<Feed>([])
  const [more, setMore] = useState(false)
  const [tab, setTab] = useState<'feed' | 'people' | 'requests'>(
    invite ? 'people' : 'feed',
  )
  const [username, setUsername] = useState('')
  const [name, setName] = useState('')
  const [search, setSearch] = useState('')
  const [found, setFound] = useState<Friend | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [revision, refresh] = useState(0)
  const [editing, setEditing] = useState(false)
  const [confirm, setConfirm] = useState<{
    action: FriendAction
    person: Friend
  } | null>(null)
  const service = friendsService(account)

  useEffect(() => {
    let live = true
    const service = friendsService(account)
    async function load() {
      try {
        const data = await service.overview()
        const posts = data.profile ? await service.feed() : []
        const invited =
          data.profile && invite && z.uuid().safeParse(invite).success
            ? await service.find({ invite })
            : null
        if (!live) return
        setOverview(data)
        setFeed(posts)
        setMore(posts.length === 100)
        if (invite) {
          setFound(invited)
          setNotice(
            invited || !data.profile ? '' : 'This invitation is unavailable.',
          )
        }
      } catch (caught) {
        if (live) {
          setFeed([])
          setError(friendsError(caught))
        }
      }
    }
    function resume() {
      if (document.visibilityState === 'visible') {
        setFeed([])
        void load()
      }
    }
    void load()
    document.addEventListener('visibilitychange', resume)
    return () => {
      live = false
      document.removeEventListener('visibilitychange', resume)
    }
  }, [account, invite, revision])

  async function run(task: () => Promise<void>) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await task()
    } catch (caught) {
      setError(friendsError(caught))
    } finally {
      setBusy(false)
    }
  }

  function saveProfile(event: FormEvent) {
    event.preventDefault()
    void run(async () => {
      await service.profile(username, name)
      setEditing(false)
      refresh((value) => value + 1)
    })
  }

  function find(event: FormEvent) {
    event.preventDefault()
    void run(async () => {
      setFound(null)
      const person = await service.find({ username: search.trim() })
      setFound(person)
      if (!person) setNotice('No available profile matches that username.')
    })
  }

  function manage(action: FriendAction, person: Friend) {
    if ((action === 'remove' || action === 'block') && !confirm) {
      setConfirm({ action, person })
      return
    }
    void run(async () => {
      await service.manage(action, person.id)
      setConfirm(null)
      setFound(null)
      setFeed([])
      refresh((value) => value + 1)
    })
  }

  const profile = overview?.profile
  return (
    <div className="friends-stack">
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      {!overview ? (
        error ? (
          <SecondaryButton
            type="button"
            onClick={() => {
              setError('')
              refresh((value) => value + 1)
            }}
          >
            Retry
          </SecondaryButton>
        ) : (
          <p role="status">Loading Friends…</p>
        )
      ) : !profile || editing ? (
        <Card
          title={editing ? 'Edit Friends profile' : 'Create a Friends profile'}
        >
          <form className="friends-stack" onSubmit={saveProfile}>
            <FormField id="friends-name" label="Display name">
              <input
                id="friends-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
                maxLength={50}
              />
            </FormField>
            <FormField
              id="friends-username"
              label="Username"
              helpText="Use 3–24 letters, numbers, periods, or hyphens. Start with a letter or number."
            >
              <input
                id="friends-username"
                value={username}
                onChange={(event) =>
                  setUsername(event.target.value.toLowerCase())
                }
                required
                minLength={3}
                maxLength={24}
                pattern={'[a-z0-9][a-z0-9.\\-]{2,23}'}
                autoCapitalize="none"
                autoComplete="off"
              />
            </FormField>
            <PrimaryButton type="submit" disabled={busy || !name.trim()}>
              Save profile
            </PrimaryButton>
            {editing ? (
              <SecondaryButton type="button" onClick={() => setEditing(false)}>
                Cancel
              </SecondaryButton>
            ) : null}
          </form>
        </Card>
      ) : (
        <>
          <div
            className="friends-tabs"
            role="group"
            aria-label="Friends sections"
          >
            <SecondaryButton
              type="button"
              aria-pressed={tab === 'feed'}
              onClick={() => setTab('feed')}
            >
              Activity
            </SecondaryButton>
            <SecondaryButton
              type="button"
              aria-pressed={tab === 'people'}
              onClick={() => setTab('people')}
            >
              Friends
            </SecondaryButton>
            <SecondaryButton
              type="button"
              aria-pressed={tab === 'requests'}
              onClick={() => setTab('requests')}
            >
              Requests
              {overview.people.some((person) => person.status === 'incoming')
                ? ' •'
                : ''}
            </SecondaryButton>
          </div>
          {confirm ? (
            <Card
              title={
                confirm.action === 'block'
                  ? 'Block this person?'
                  : 'Remove this friend?'
              }
            >
              <p>
                {confirm.person.name} and you will lose access to shared posts
                between your accounts.
              </p>
              <div className="button-row">
                <SecondaryButton
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirm(null)}
                >
                  Cancel
                </SecondaryButton>
                <PrimaryButton
                  type="button"
                  disabled={busy}
                  onClick={() => manage(confirm.action, confirm.person)}
                >
                  Confirm
                </PrimaryButton>
              </div>
            </Card>
          ) : null}
          {tab === 'feed' ? (
            <Card title="Shared activity">
              <ShareButton
                label="Share all"
                previewLabel="Preview training collection"
                load={() => allShares(unit)}
              />
              {feed.length ? (
                feed.map((post) => (
                  <Link
                    key={post.id}
                    className="friends-feed-item"
                    to={`/friends/${post.id}`}
                  >
                    <strong>{post.title}</strong>
                    <small>
                      {post.mine ? 'You' : post.name} ·{' '}
                      {shareKindLabel[post.kind]} ·{' '}
                      {new Date(post.created).toLocaleDateString()}
                    </small>
                  </Link>
                ))
              ) : (
                <p>Shared workouts, programs, and PRs will appear here.</p>
              )}
              {more ? (
                <SecondaryButton
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const last = feed.at(-1)
                      if (!last) return
                      const older = await service.feed({
                        id: last.id,
                        created: last.created,
                      })
                      setFeed((items) => [...items, ...older])
                      setMore(older.length === 100)
                    })
                  }
                >
                  Load older posts
                </SecondaryButton>
              ) : null}
            </Card>
          ) : null}
          {tab === 'people' ? (
            <>
              <Card title="Find a friend">
                <form className="friends-stack" onSubmit={find}>
                  <FormField id="friends-search" label="Exact username">
                    <input
                      id="friends-search"
                      value={search}
                      maxLength={24}
                      onChange={(event) => setSearch(event.target.value)}
                      required
                      autoCapitalize="none"
                    />
                  </FormField>
                  <SecondaryButton type="submit" disabled={busy}>
                    Find friend
                  </SecondaryButton>
                </form>
                {found ? (
                  <PeopleRows people={[found]} busy={busy} manage={manage} />
                ) : null}
              </Card>
              <Card title="Your friends">
                {overview.people.some(
                  (person) => person.status === 'friend',
                ) ? (
                  <PeopleRows
                    people={overview.people.filter(
                      (person) => person.status === 'friend',
                    )}
                    busy={busy}
                    manage={manage}
                  />
                ) : (
                  <p>
                    No friends yet. Find someone by username or send your invite
                    link.
                  </p>
                )}
              </Card>
              <Card title="Your profile">
                <p>
                  {profile.name} · @{profile.username}
                </p>
                <div className="button-row">
                  <SecondaryButton
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await navigator.clipboard.writeText(
                          new URL(
                            `/friends?invite=${profile.invite}`,
                            window.location.origin,
                          ).href,
                        )
                        setNotice('Invite link copied.')
                      })
                    }
                  >
                    Copy invite link
                  </SecondaryButton>
                  <SecondaryButton
                    type="button"
                    onClick={() => {
                      setUsername(profile.username)
                      setName(profile.name)
                      setEditing(true)
                    }}
                  >
                    Edit profile
                  </SecondaryButton>
                </div>
                <PeopleRows
                  people={overview.people.filter(
                    (person) => person.status === 'blocked',
                  )}
                  busy={busy}
                  manage={manage}
                />
              </Card>
            </>
          ) : null}
          {tab === 'requests' ? (
            <Card title="Friend requests">
              {overview.people.some(
                (person) =>
                  person.status === 'incoming' || person.status === 'outgoing',
              ) ? (
                <PeopleRows
                  people={overview.people.filter(
                    (person) =>
                      person.status === 'incoming' ||
                      person.status === 'outgoing',
                  )}
                  busy={busy}
                  manage={manage}
                />
              ) : (
                <p>No pending friend requests.</p>
              )}
            </Card>
          ) : null}
        </>
      )}
    </div>
  )
}

function SharedPost({ account, id }: { account: string; id: string }) {
  const [entry, setEntry] = useState<Detail | null>(null)
  const [status, setStatus] = useState('Loading share…')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState<number[]>([])
  const [confirm, setConfirm] = useState(false)
  const service = friendsService(account)

  useEffect(() => {
    let live = true
    let sequence = 0
    function load() {
      const request = ++sequence
      setEntry(null)
      if (!z.uuid().safeParse(id).success) {
        setStatus('This share is unavailable.')
        return
      }
      setStatus('Loading share…')
      void friendsService(account)
        .detail(id)
        .then((result) => {
          if (live && request === sequence) {
            setEntry(result)
            setStatus(result ? '' : 'This share is unavailable.')
          }
        })
        .catch((caught) => {
          if (live && request === sequence) setStatus(friendsError(caught))
        })
    }
    function onVisibility() {
      if (document.visibilityState === 'visible') load()
      else {
        sequence++
        setEntry(null)
      }
    }
    load()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      live = false
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [account, id])

  async function change(action: 'copy' | 'revoke', index = -1) {
    if (!entry) return
    setBusy(true)
    setStatus('')
    try {
      if (action === 'revoke') {
        await service.revoke(id)
        setEntry(null)
        setStatus('Share revoked.')
      } else {
        const fresh = await service.detail(id)
        if (!fresh) {
          setEntry(null)
          setStatus('This share is unavailable.')
          return
        }
        const item =
          fresh.share.kind === 'collection'
            ? fresh.share.snapshot.items[index]
            : fresh.share
        if (item?.kind === 'program' || item?.kind === 'template') {
          await friendsSession(account)
          await copySharedPlan(item)
          setSaved((copies) => [...copies, index])
          setStatus('Saved an editable copy to Training.')
        }
      }
    } catch (caught) {
      setStatus(friendsError(caught))
    } finally {
      setBusy(false)
    }
  }

  function copyButton(index = -1) {
    const copied = saved.includes(index)
    return (
      <PrimaryButton
        type="button"
        disabled={copied || busy}
        onClick={() => void change('copy', index)}
      >
        {copied ? 'Saved to Training' : 'Copy to Training'}
      </PrimaryButton>
    )
  }

  return (
    <div className="friends-stack">
      <Link to="/friends">Back to Friends</Link>
      {entry ? (
        <Card title={entry.share.title}>
          <div className="friends-stack">
            <p>
              {shareKindLabel[entry.share.kind]} ·{' '}
              {entry.post.mine ? 'You' : entry.post.name}
            </p>
            <SharePreview
              share={entry.share}
              copyAction={entry.post.mine ? undefined : copyButton}
            />
            {!entry.post.mine &&
            (entry.share.kind === 'program' || entry.share.kind === 'template')
              ? copyButton()
              : null}
            {entry.post.mine ? (
              confirm ? (
                <div className="friends-stack">
                  <p>
                    Friends will lose access to this post. Copies they saved
                    stay in their Training library.
                  </p>
                  <div className="button-row">
                    <SecondaryButton
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirm(false)}
                    >
                      Cancel
                    </SecondaryButton>
                    <PrimaryButton
                      type="button"
                      disabled={busy}
                      onClick={() => void change('revoke')}
                    >
                      Revoke access
                    </PrimaryButton>
                  </div>
                </div>
              ) : (
                <SecondaryButton type="button" onClick={() => setConfirm(true)}>
                  Revoke share
                </SecondaryButton>
              )
            ) : null}
          </div>
        </Card>
      ) : null}
      {status ? <p role="status">{status}</p> : null}
    </div>
  )
}
