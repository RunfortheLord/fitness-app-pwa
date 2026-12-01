import { z } from 'zod'

import {
  getSupabaseClient,
  isSupabaseConfigured,
} from '@services/supabaseClient'

import { shareKinds, shareSchema, type Share } from './shareData'

import { friendsEnabled } from './friendsEnabled'

const backend = import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/+$/, '')
const isolatedBackend =
  import.meta.env.VITE_FRIENDS_BACKEND_URL?.trim().replace(/\/+$/, '')
export const friendsConfigured = () =>
  friendsEnabled &&
  !!backend &&
  backend === isolatedBackend &&
  isSupabaseConfigured()

export const friendSchema = z.object({
  id: z.uuid(),
  username: z.string(),
  name: z.string(),
  status: z.enum(['friend', 'incoming', 'outgoing', 'blocked', 'available']),
})
export type Friend = z.infer<typeof friendSchema>
export type FriendAction =
  | 'request'
  | 'accept'
  | 'decline'
  | 'cancel'
  | 'remove'
  | 'block'
  | 'unblock'

const overview = z.object({
  profile: z
    .object({ username: z.string(), name: z.string(), invite: z.uuid() })
    .nullable(),
  people: z.array(friendSchema),
})
const post = z.object({
  id: z.uuid(),
  title: z.string(),
  kind: shareKinds,
  name: z.string(),
  created: z.string(),
  mine: z.boolean(),
})
type FriendsAction =
  | FriendAction
  | 'overview'
  | 'profile'
  | 'find'
  | 'feed'
  | 'detail'
  | 'revoke'
  | 'publish'

async function action(
  action: FriendsAction,
  account: string,
  input: Record<string, unknown> = {},
) {
  if (!friendsConfigured())
    throw new Error('Friends is unavailable on this build.')
  const token = await friendsSession(account)
  const response = await fetch(`${backend}/rest/v1/rpc/friendsaction`, {
    method: 'POST',
    cache: 'no-store',
    headers: {
      apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ action, input }),
  })
  const result: unknown = await response.json()
  if (response.ok) return result
  const error = z
    .object({ code: z.string(), message: z.string() })
    .safeParse(result)
  if (error.success) {
    if (error.data.code === '23505')
      throw new Error('That username is already taken.')
    if (error.data.code === 'PGRST202')
      throw new Error('The developer Friends database is not set up yet.')
    if (error.data.code === 'P0001') throw new Error(error.data.message)
  }
  throw new Error(
    'Friends could not complete the request. Check your connection and try again.',
  )
}

export async function friendsSession(account: string) {
  const {
    data: { session },
  } = await getSupabaseClient().auth.getSession()
  if (session?.user.id !== account)
    throw new Error('Your Friends session changed. Sign in again.')
  return session.access_token
}

export function friendsService(account: string) {
  return {
    overview: async () => overview.parse(await action('overview', account)),
    profile: (username: string, name: string) =>
      action('profile', account, { username, name }),
    find: async (search: { username: string } | { invite: string }) =>
      friendSchema.nullable().parse(await action('find', account, search)),
    manage: (command: FriendAction, id: string) =>
      action(command, account, { id }),
    feed: async (before?: Pick<z.infer<typeof post>, 'created' | 'id'>) =>
      z
        .array(post)
        .parse(await action('feed', account, before ? { before } : {})),
    detail: async (id: string) => {
      const raw = await action('detail', account, { id })
      return raw === null
        ? null
        : { post: post.parse(raw), share: shareSchema.parse(raw) }
    },
    publish: (id: string, share: Share, recipients: string[]) => {
      const safe = shareSchema.parse(share)
      if (new Blob([JSON.stringify(safe.snapshot)]).size > 1900000) {
        throw new Error(
          'This share is too large. Share items individually or choose a shorter history range.',
        )
      }
      return action('publish', account, { id, ...safe, recipients })
    },
    revoke: (id: string) => action('revoke', account, { id }),
  }
}

export function friendsError(caught: unknown) {
  return caught instanceof z.ZodError
    ? 'This Friends item uses unsupported data.'
    : caught instanceof Error
      ? caught.message
      : 'Friends could not complete the request.'
}
