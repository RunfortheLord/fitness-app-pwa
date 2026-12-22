import { CloudConflictError } from './cloudConflictError'
import { db, DATABASE_SCHEMA_VERSION } from '@db/database'
import {
  backupService,
  validateCloudSnapshot,
  type JsonBackup,
} from '@services/backupService'
import { authService } from '@services/authService'
import { getSupabaseClient } from '@services/supabaseClient'
import { appMetadataRepository } from '@repositories/appMetadataRepository'

export type CloudBackupInfo = {
  versions?: string[]
  versionCounts?: Record<string, number>
  databaseSchemaVersion: number
  exportedAt: string
  recordCount: number
  updatedAt: string
}

type BackupRow = {
  schema_version: number
  snapshot: unknown
  updated_at: string
}

type BackupMetadataRow = {
  updated_at: string
}

export const MAX_CLOUD_BACKUP_BYTES = 8 * 1024 * 1024

export class CloudBackupTooLargeError extends Error {
  readonly byteSize: number
  readonly maxByteSize: number

  constructor(byteSize: number, maxByteSize = MAX_CLOUD_BACKUP_BYTES) {
    super(
      `Cloud backup is ${formatMegabytes(byteSize)} MB, above the ${formatMegabytes(maxByteSize)} MB safety limit. Local data was unchanged.`,
    )
    this.name = 'CloudBackupTooLargeError'
    this.byteSize = byteSize
    this.maxByteSize = maxByteSize
  }
}

type Version = { exportedAt: string; snapshot: Record<string, unknown> }

function versionsOf(value: unknown): Version[] {
  if (
    !value ||
    typeof value !== 'object' ||
    !('previousVersions' in value) ||
    !Array.isArray(value.previousVersions)
  )
    return []
  return value.previousVersions.slice(0, 3).flatMap((snapshot: unknown) => {
    if (
      !snapshot ||
      typeof snapshot !== 'object' ||
      !('exportedAt' in snapshot) ||
      typeof snapshot.exportedAt !== 'string' ||
      !Number.isFinite(Date.parse(snapshot.exportedAt))
    )
      return []
    return [{ exportedAt: snapshot.exportedAt, snapshot: { ...snapshot } }]
  })
}

function versionInfo(snapshot: unknown) {
  const versions = versionsOf(snapshot)
  const versionCounts: Record<string, number> = {}
  for (const version of versions) {
    const result = validateCloudSnapshot(version.snapshot, 'cloud backup')
    if (result.ok)
      versionCounts[version.exportedAt] = infoFromBackup(
        result.backup,
        version.exportedAt,
      ).recordCount
  }
  return {
    versions: versions.map((version) => version.exportedAt),
    versionCounts,
  }
}

export const cloudSyncService = {
  async backupToCloud(expected?: string | null): Promise<CloudBackupInfo> {
    const session = await requireOnlineSession()
    const exportResult = await backupService.createCloudBackup()
    const row: BackupRow & { user_id: string } = {
      user_id: session.user.id,
      snapshot: exportResult.backup,
      schema_version: exportResult.backup.databaseSchemaVersion,
      updated_at: exportResult.backup.exportedAt,
    }
    const serializedBytes = new TextEncoder().encode(
      JSON.stringify(row),
    ).byteLength
    if (serializedBytes > MAX_CLOUD_BACKUP_BYTES) {
      throw new CloudBackupTooLargeError(serializedBytes)
    }

    const current = await fetchBackupRow(session.user.id, {
      allowMissing: true,
    })
    if (expected !== undefined && (current?.updated_at ?? null) !== expected)
      throw new CloudConflictError()
    if (
      expected === undefined &&
      current &&
      !(await recognizes(current.updated_at))
    )
      throw new CloudConflictError()
    const versions: Record<string, unknown>[] = []
    if (current && current.snapshot && typeof current.snapshot === 'object') {
      const previous: Record<string, unknown> = { ...current.snapshot }
      delete previous.previousVersions
      for (const snapshot of [
        previous,
        ...versionsOf(current.snapshot).map((v) => v.snapshot),
      ]) {
        if (versions.length >= 3) break
        if (
          typeof snapshot.exportedAt !== 'string' ||
          !Number.isFinite(Date.parse(snapshot.exportedAt))
        )
          continue
        const candidate = {
          ...exportResult.backup,
          previousVersions: [...versions, snapshot],
        }
        if (
          new TextEncoder().encode(
            JSON.stringify({ ...row, snapshot: candidate }),
          ).byteLength > MAX_CLOUD_BACKUP_BYTES
        )
          break
        versions.push(snapshot)
        row.snapshot = candidate
      }
    }
    const table = getSupabaseClient().from('backups')
    const { data, error } = current
      ? await table
          .update(row)
          .eq('user_id', session.user.id)
          .eq('updated_at', current.updated_at)
          .select('updated_at')
          .maybeSingle()
      : await table.insert(row).select('updated_at').maybeSingle()
    if (error?.code === '23505') throw new CloudConflictError()
    if (error)
      throw new Error(error.message || 'Cloud backup could not be saved.')
    if (!data) throw new CloudConflictError()
    return {
      ...infoFromBackup(exportResult.restorableBackup, data.updated_at),
      ...versionInfo(row.snapshot),
    }
  },

  async restoreFromCloud(
    version?: string,
    expected?: string,
  ): Promise<CloudBackupInfo> {
    const session = await requireOnlineSession()
    const row = await fetchBackupRow(session.user.id)
    if (expected && row.updated_at !== expected) throw new CloudConflictError()
    const snapshot = version
      ? versionsOf(row.snapshot).find((v) => v.exportedAt === version)?.snapshot
      : row.snapshot
    if (!snapshot)
      throw new Error('This version is no longer available. Reload Settings.')
    const validation = validateCloudSnapshot(snapshot, 'cloud backup')
    if (!validation.ok) {
      throw new Error(
        'Cloud backup validation failed. Local data was unchanged.',
      )
    }

    await backupService.restoreReplace(validation.backup)
    return infoFromBackup(validation.backup, row.updated_at)
  },

  async getCloudBackupInfo(): Promise<CloudBackupInfo | null> {
    const session = await requireOnlineSession()
    const row = await fetchBackupRow(session.user.id, { allowMissing: true })
    if (!row) {
      return null
    }

    const validation = validateCloudSnapshot(row.snapshot, 'cloud backup')
    if (!validation.ok) {
      throw new Error('Cloud backup validation failed.')
    }

    return {
      ...infoFromBackup(validation.backup, row.updated_at),
      ...versionInfo(row.snapshot),
    }
  },

  async deleteCloudData(): Promise<void> {
    const session = await requireOnlineSession()
    const client = getSupabaseClient()

    for (const table of ['daily_nutrition', 'backups'] as const) {
      const { error } = await client
        .from(table)
        .delete()
        .eq('user_id', session.user.id)
      if (error) {
        throw new Error(error.message || 'Cloud data could not be deleted.')
      }
    }
    await appMetadataRepository.clearDailyNutritionSyncState()
  },

  async canSafelyBackUpAutomatically(): Promise<boolean> {
    const session = await requireOnlineSession()
    const cloudBackup = await fetchBackupMetadataRow(session.user.id)
    if (!cloudBackup) {
      return true
    }

    return recognizes(cloudBackup.updated_at)
  },
}

async function recognizes(timestamp: string) {
  const localBackupHistory = await db.backupMetadata.toArray()
  // Postgres can return +00:00 and omit zero fractional seconds, whereas
  // local exports use toISOString(). Compare instants, not serialized text.
  const cloudBackupAt = Date.parse(timestamp)
  return localBackupHistory.some(
    (entry) =>
      entry.exportedAt !== null &&
      Date.parse(entry.exportedAt) === cloudBackupAt,
  )
}

async function fetchBackupMetadataRow(userId: string) {
  const { data, error } = await getSupabaseClient()
    .from('backups')
    .select('updated_at')
    .eq('user_id', userId)
    .maybeSingle()

  if (error) {
    throw new Error(
      error.message || 'Cloud backup metadata could not be loaded.',
    )
  }
  return data ? (data as BackupMetadataRow) : null
}

async function requireOnlineSession() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Cloud backup requires an internet connection.')
  }

  const session = await authService.getSession()
  if (!session?.user) {
    throw new Error('Sign in before using cloud backup.')
  }

  return session
}

async function fetchBackupRow(
  userId: string,
  options: { allowMissing: true },
): Promise<BackupRow | null>
async function fetchBackupRow(
  userId: string,
  options?: { allowMissing?: false },
): Promise<BackupRow>
async function fetchBackupRow(
  userId: string,
  options: { allowMissing?: boolean } = {},
) {
  const { data, error } = await getSupabaseClient()
    .from('backups')
    .select('snapshot, schema_version, updated_at')
    .eq('user_id', userId)
    .maybeSingle()

  if (error) {
    throw new Error(error.message || 'Cloud backup could not be loaded.')
  }

  if (!data) {
    if (options.allowMissing) {
      return null
    }
    throw new Error('No cloud backup exists for this account.')
  }

  return data as BackupRow
}

function infoFromBackup(
  backup: JsonBackup,
  updatedAt: string,
): CloudBackupInfo {
  return {
    databaseSchemaVersion:
      backup.databaseSchemaVersion ?? DATABASE_SCHEMA_VERSION,
    exportedAt: backup.exportedAt,
    recordCount: Object.values(backup.data).reduce(
      (sum, records) => sum + records.length,
      0,
    ),
    updatedAt,
  }
}

function formatMegabytes(bytes: number) {
  return Number((bytes / (1024 * 1024)).toFixed(2))
}
