import { Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'

import {
  BottomSheet,
  Card,
  FormField,
  IconButton,
  ModalConfirmationDialog,
  PageContainer,
  PrimaryButton,
  SecondaryButton,
  SectionHeader,
  StatusMessage,
  SwitchControl,
  ValidationMessage,
} from '@components/ui'
import { scrollAppTo } from '@components/appScroll'
import { useLanguage } from '@components/languageContextValue'
import { BACKUP_SCHEMA_VERSION, DATABASE_SCHEMA_VERSION } from '@db/database'
import { CHANGELOG, LATEST_CHANGELOG_ENTRY } from '@domain/changelog'
import {
  DEFAULT_TIMER_SOUND_ID,
  TIMER_SOUNDS,
  preloadTimerSound,
  previewTimerSoundOnce,
} from '@domain/timerSounds'
import { APP_LANGUAGE_OPTIONS } from '@domain/localization'
import { WEIGHT_UNIT_OPTIONS } from '@domain/weightUnits'
import type {
  AppLanguage,
  ProgressionExperienceLevel,
  WeightUnit,
  WorkoutAutofillMode,
} from '@shared-types/app'
import {
  ArrowLeft,
  FileArchive,
  FileJson,
  FileUp,
  CloudUpload,
  CloudDownload,
  LogOut,
  LogIn,
  Undo2,
  History,
  CloudOff,
  Trash2,
  UserMinus,
  Check,
} from 'lucide-react'
import './data.css'
import { useAuth } from '@hooks/useAuth'
import { useDashboardContext } from '@hooks/useDashboardContext'
import { useSubpageBackGesture } from '@hooks/useSubpageBackGesture'
import { getAppMetadata } from '@repositories/appMetadataRepository'
import { settingsRepository } from '@repositories/settingsRepository'
import { workoutRepository } from '@repositories/workoutRepository'
import type { StoragePersistenceStatus } from '@services/appInitializationService'
import {
  nativeRestTimerNotificationService,
  supportsNativeRestTimerNotifications,
} from '@services/nativeRestTimerNotificationService'
import {
  isInstalledWebApp,
  supportsWebPushRestTimerNotifications,
  webPushRestTimerNotificationService,
  type WebPushRestTimerNotificationStatus,
} from '@services/webPushRestTimerNotificationService'
import {
  APPLICATION_VERSION,
  BACKUP_FORMAT_VERSION,
  backupService,
  type BackupPreview,
  type JsonBackup,
} from '@services/backupService'
import {
  cloudSyncService,
  type CloudBackupInfo,
} from '@services/cloudSyncService'
import { automaticCloudBackupService } from '@services/automaticCloudBackupService'
import { FeedbackClientError, sendFeedback } from '@services/feedbackClient'
import { accountService } from '@services/accountService'
import { clearLegalAcceptance } from '@services/legalAcceptanceService'

type BuildInfo = {
  builtAt: string
  environment: string
  gitHash: string
}

type SettingsSection =
  | 'preferences'
  | 'notifications'
  | 'integrations'
  | 'data'
  | 'about'

const FEEDBACK_ENABLED =
  import.meta.env.VITE_FEEDBACK_ENABLED?.trim().toLowerCase() === 'true'

const EXPERIENCE_LEVEL_OPTIONS: Array<{
  value: ProgressionExperienceLevel
  label: string
  description: string
}> = [
  {
    value: 'novice',
    label: 'Novice',
    description:
      'New to lifting. Weight climbs quickly, often session to session.',
  },
  {
    value: 'intermediate',
    label: 'Intermediate',
    description:
      'Around a year of steady training. Balanced, gradual progression.',
  },
  {
    value: 'advanced',
    label: 'Advanced',
    description: 'Several years in. Progress is earned more slowly.',
  },
  {
    value: 'expert',
    label: 'Expert',
    description:
      'Highly experienced. The most patient, conservative progression.',
  },
]

export function SettingsPage() {
  const { language, setLanguage, t } = useLanguage()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const [isClearConfirmOpen, setIsClearConfirmOpen] = useState(false)
  const [clearConfirmation, setClearConfirmation] = useState('')
  const [isRestoreConfirmOpen, setIsRestoreConfirmOpen] = useState(false)
  const [restoreConfirmation, setRestoreConfirmation] = useState('')
  const [restorePreview, setRestorePreview] = useState<BackupPreview | null>(
    null,
  )
  const [version, setVersion] = useState('')
  const [deleted, setDeleted] = useState(false)
  const [deviceCopy, setDeviceCopy] = useState(false)
  const [automatic, setAutomatic] = useState('')
  const [revision, setRevision] = useState(0)
  const [pendingBackup, setPendingBackup] = useState<JsonBackup | null>(null)
  const [isCloudBackupConfirmOpen, setIsCloudBackupConfirmOpen] =
    useState(false)
  const [cloudBackupConfirmation, setCloudBackupConfirmation] = useState('')
  const [isCloudRestoreConfirmOpen, setIsCloudRestoreConfirmOpen] =
    useState(false)
  const [cloudRestoreConfirmation, setCloudRestoreConfirmation] = useState('')
  const [isCloudDeleteConfirmOpen, setIsCloudDeleteConfirmOpen] =
    useState(false)
  const [cloudDeleteConfirmation, setCloudDeleteConfirmation] = useState('')
  const [isAccountDeleteConfirmOpen, setIsAccountDeleteConfirmOpen] =
    useState(false)
  const [accountDeleteConfirmation, setAccountDeleteConfirmation] = useState('')
  const [cloudBackupInfo, setCloudBackupInfo] =
    useState<CloudBackupInfo | null>(null)
  const [cloudBusy, setCloudBusy] = useState(false)
  const [cloudMessage, setCloudMessage] = useState<string | null>(null)
  const [cloudError, setCloudError] = useState<string | null>(null)
  const [showAppleRevocationSteps, setShowAppleRevocationSteps] =
    useState(false)
  const [showGoogleRevocationSteps, setShowGoogleRevocationSteps] =
    useState(false)
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  )
  const [operationMessage, setOperationMessage] = useState<string | null>(null)
  const [operationError, setOperationError] = useState<string | null>(null)
  const [isFitnessDataExporting, setIsFitnessDataExporting] = useState(false)
  const [isDestructiveOperationRunning, setIsDestructiveOperationRunning] =
    useState(false)
  const [timerSoundEnabled, setTimerSoundEnabled] = useState(true)
  const [timerBannersEnabled, setTimerBannersEnabled] = useState(true)
  const [selectedTimerSoundId, setSelectedTimerSoundId] = useState(
    DEFAULT_TIMER_SOUND_ID,
  )
  const [timerSoundMessage, setTimerSoundMessage] = useState<string | null>(
    null,
  )
  const [nativeTimerAlertMessage, setNativeTimerAlertMessage] = useState<
    string | null
  >(null)
  const [weightUnit, setWeightUnit] = useState<WeightUnit>('lb')
  const [weightUnitMessage, setWeightUnitMessage] = useState<string | null>(
    null,
  )
  const [rirTrackingEnabled, setRirTrackingEnabled] = useState(false)
  const [rirTrackingMessage, setRirTrackingMessage] = useState<string | null>(
    null,
  )
  const [historyLimit, setHistoryLimit] = useState(5)
  const [limitError, setLimitError] = useState(false)
  const [savingLimit, setSavingLimit] = useState(false)
  const [workoutAutofillMode, setWorkoutAutofillMode] =
    useState<WorkoutAutofillMode>('history_copy')
  const [workoutAutofillMessage, setWorkoutAutofillMessage] = useState<
    string | null
  >(null)
  const [experiencePrompted, setExperiencePrompted] = useState(false)
  const [experienceLevel, setExperienceLevel] =
    useState<ProgressionExperienceLevel | null>(null)
  const [isExperienceSheetOpen, setIsExperienceSheetOpen] = useState(false)
  const [languageMessage, setLanguageMessage] = useState<string | null>(null)
  const [storagePersistenceStatus, setStoragePersistenceStatus] =
    useState<StoragePersistenceStatus | null>(null)
  const [buildInfo, setBuildInfo] = useState<BuildInfo | null>(null)
  const [feedbackText, setFeedbackText] = useState('')
  const [feedbackSending, setFeedbackSending] = useState(false)
  const [feedbackError, setFeedbackError] = useState<string | null>(null)
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null)
  const [whatsNewOpen, setWhatsNewOpen] = useState(
    () => searchParams.get('section') === 'whats-new',
  )
  const {
    user,
    status: authStatus,
    signIn,
    signInWithApple,
    signOut,
  } = useAuth()
  const { refreshDashboard } = useDashboardContext()
  const visibleCloudBackupInfo =
    authStatus === 'signedIn' && isOnline ? cloudBackupInfo : null
  const backupState = !isOnline
    ? 'Offline'
    : authStatus !== 'signedIn'
      ? 'Local only'
      : cloudBusy
        ? 'Pending'
        : cloudError
          ? 'Backup error'
          : automatic ||
            (visibleCloudBackupInfo ? 'Backed up' : 'No cloud backup loaded')
  const versions = visibleCloudBackupInfo
    ? [
        {
          at: visibleCloudBackupInfo.updatedAt,
          count: visibleCloudBackupInfo.recordCount,
          value: '',
        },
        ...(visibleCloudBackupInfo.versions ?? []).map((at) => ({
          at,
          value: at,
          count: visibleCloudBackupInfo.versionCounts?.[at],
        })),
      ]
    : []
  const preview = versions.find((row) => row.value === version)
  const usesNativeSystemSound = supportsNativeRestTimerNotifications()
  const usesWebPushSystemSound =
    !usesNativeSystemSound && supportsWebPushRestTimerNotifications()
  const usesSystemTimerAlertSound =
    usesNativeSystemSound || usesWebPushSystemSound

  const requestedSection = searchParams.get('section')
  const settingsSection = settingsSectionFromQuery(requestedSection)
  const isWhatsNewSubpageOpen = whatsNewOpen || requestedSection === 'whats-new'
  const closeWhatsNewSubpage = () => {
    setWhatsNewOpen(false)
    if (requestedSection === 'whats-new') {
      void navigate('/settings', { replace: true })
      return
    }
  }

  // The banner deep link already owns a router history entry. Adding the
  // state-driven subpage entry on top of it makes cleanup navigate back to the
  // same `section=whats-new` URL and immediately reopen the screen.
  useSubpageBackGesture(
    whatsNewOpen && requestedSection !== 'whats-new',
    closeWhatsNewSubpage,
  )

  useEffect(() => {
    if (settingsSection !== 'data') return
    let active = true
    void workoutRepository
      .hasDeletedWorkout()
      .then((value) => {
        if (active) setDeleted(value)
      })
      .catch(() => {
        if (active) setDeleted(false)
      })
    void backupService
      .previewRecoveryPoint()
      .then((value) => {
        if (active) setDeviceCopy(Boolean(value?.ok))
      })
      .catch(() => {
        if (active) setDeviceCopy(false)
      })
    return () => {
      active = false
    }
  }, [settingsSection])

  useEffect(
    () =>
      automaticCloudBackupService.subscribe((status) => {
        setAutomatic(status === 'Saved' ? '' : status)
        if (status === 'Saved') {
          setRevision((value) => value + 1)
          setIsCloudRestoreConfirmOpen(false)
          setIsCloudBackupConfirmOpen(false)
          setCloudRestoreConfirmation('')
          setCloudBackupConfirmation('')
          setVersion('')
        }
      }),
    [],
  )

  useEffect(() => {
    if (requestedSection === 'whats-new') {
      return
    }
    scrollAppTo(0)
  }, [requestedSection])

  useEffect(() => {
    let isCurrent = true

    void settingsRepository.ensureSettings().then((settings) => {
      if (!isCurrent) {
        return
      }

      setTimerSoundEnabled(settings.timerSoundEnabled ?? true)
      setTimerBannersEnabled(settings.timerBannersEnabled ?? true)
      setSelectedTimerSoundId(
        settings.selectedTimerSoundId ?? DEFAULT_TIMER_SOUND_ID,
      )
      setWeightUnit(settings.weightUnit ?? 'lb')
      setRirTrackingEnabled(settings.rirTrackingEnabled ?? false)
      setHistoryLimit(settings.exerciseHistoryLimit ?? 5)
      setWorkoutAutofillMode(settings.workoutAutofillMode ?? 'history_copy')
      setExperiencePrompted(
        settings.smartProgressionExperiencePrompted ?? false,
      )
      setExperienceLevel(settings.smartProgressionBaselineLevel ?? null)
    })

    return () => {
      isCurrent = false
    }
  }, [])

  useEffect(() => {
    let isCurrent = true

    void getAppMetadata().then((metadata) => {
      if (!isCurrent) {
        return
      }
      setStoragePersistenceStatus(metadata?.storagePersistenceStatus ?? null)
    })

    return () => {
      isCurrent = false
    }
  }, [])

  useEffect(() => {
    if (requestedSection !== 'ai-meal') {
      return
    }
    const timeoutId = window.setTimeout(() => {
      document.getElementById('ai-meal-settings')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      })
    }, 0)
    return () => window.clearTimeout(timeoutId)
  }, [requestedSection])

  useEffect(() => {
    function updateOnlineState() {
      setIsOnline(navigator.onLine)
    }

    window.addEventListener('online', updateOnlineState)
    window.addEventListener('offline', updateOnlineState)
    return () => {
      window.removeEventListener('online', updateOnlineState)
      window.removeEventListener('offline', updateOnlineState)
    }
  }, [])

  useEffect(() => {
    if (authStatus !== 'signedIn' || !isOnline) {
      return
    }

    let isCurrent = true
    void cloudSyncService
      .getCloudBackupInfo()
      .then((info) => {
        if (isCurrent) {
          setVersion('')
          setCloudBackupInfo(info)
          setCloudError(null)
        }
      })
      .catch((caught: unknown) => {
        if (isCurrent) {
          setCloudError(cloudErrorMessage(caught))
        }
      })

    return () => {
      isCurrent = false
    }
  }, [authStatus, isOnline, revision, user?.id])

  useEffect(() => {
    if (typeof fetch !== 'function') {
      return
    }

    let isCurrent = true
    void fetch(`/build-info.json?cacheBust=${Date.now()}`, {
      cache: 'no-store',
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((info: BuildInfo | null) => {
        if (isCurrent && info?.gitHash) {
          setBuildInfo(info)
        }
      })
      .catch(() => {
        if (isCurrent) {
          setBuildInfo(null)
        }
      })

    return () => {
      isCurrent = false
    }
  }, [])

  function saveTimerSettings(next: {
    timerSoundEnabled: boolean
    selectedTimerSoundId: string
    timerBannersEnabled: boolean
  }) {
    setTimerSoundEnabled(next.timerSoundEnabled)
    setSelectedTimerSoundId(next.selectedTimerSoundId)
    setTimerBannersEnabled(next.timerBannersEnabled)
    void settingsRepository
      .saveTimerSettings(next)
      .then(async () => {
        if (!next.timerBannersEnabled) {
          await Promise.all([
            nativeRestTimerNotificationService.cancel(),
            webPushRestTimerNotificationService.cancel(),
          ])
        }
      })
      .then(() => {
        setTimerSoundMessage('Timer settings saved.')
      })
  }

  function saveWeightUnit(unit: WeightUnit) {
    setWeightUnit(unit)
    void settingsRepository.saveWeightUnit(unit).then(() => {
      // The dashboard precomputes unit-formatted bodyweight text, so refresh it
      // alongside the live-query driven displays elsewhere in the app.
      refreshDashboard()
      setWeightUnitMessage(
        unit === 'kg'
          ? 'Weights now shown in kilograms. Existing history is converted automatically.'
          : 'Weights now shown in pounds. Existing history is converted automatically.',
      )
    })
  }

  function saveRirTracking(enabled: boolean) {
    setRirTrackingEnabled(enabled)
    void settingsRepository.saveRirTrackingEnabled(enabled).then(() => {
      setRirTrackingMessage(
        enabled
          ? 'RIR fields are shown during workouts and in prescriptions.'
          : 'RIR fields are hidden. Recorded RIR history is kept.',
      )
    })
  }

  function saveWorkoutAutofill(mode: WorkoutAutofillMode) {
    setWorkoutAutofillMode(mode)
    void settingsRepository.saveWorkoutAutofillMode(mode).then(() => {
      setWorkoutAutofillMessage(
        mode === 'smart_progression'
          ? 'Smart progression will estimate upcoming sets from completed history.'
          : 'New workouts will copy matching completed sets from recent history.',
      )
    })
    // The first time smart progression is enabled, ask for the training level
    // that seeds progression speed. Never nags on later toggles.
    if (mode === 'smart_progression' && !experiencePrompted) {
      setIsExperienceSheetOpen(true)
    }
  }

  function chooseExperienceLevel(level: ProgressionExperienceLevel) {
    setExperienceLevel(level)
    setExperiencePrompted(true)
    setIsExperienceSheetOpen(false)
    void settingsRepository
      .saveSmartProgressionExperienceLevel(level)
      .then(() => {
        setWorkoutAutofillMessage(
          'Smart progression will pace each exercise to your training level.',
        )
      })
  }

  async function saveAppLanguage(nextLanguage: AppLanguage) {
    await setLanguage(nextLanguage)
    setLanguageMessage(
      nextLanguage === 'es'
        ? 'Language changed to Spanish.'
        : 'Language changed to English.',
    )
  }

  function previewTimerSound(soundId = selectedTimerSoundId) {
    void previewTimerSoundOnce(soundId).catch(() => {
      setTimerSoundMessage(
        'Timer sound could not play. Raise media volume, check the selected audio output, and try again.',
      )
    })
  }

  async function previewSystemTimerAlert() {
    try {
      const status = usesNativeSystemSound
        ? await nativeRestTimerNotificationService.preview()
        : await webPushRestTimerNotificationService.preview()
      setTimerSoundMessage(t(systemTimerAlertPreviewMessage(status)))
    } catch {
      setTimerSoundMessage(
        t(
          'Timer alert could not be tested. Check notification settings and try again.',
        ),
      )
    }
  }

  async function enableNativeTimerAlerts() {
    try {
      const status =
        await nativeRestTimerNotificationService.requestPermission()
      setNativeTimerAlertMessage(
        status === 'granted'
          ? 'Outside-app rest-timer alerts are enabled.'
          : 'Notifications are disabled. Allow them for this app in iPhone Settings.',
      )
    } catch {
      setNativeTimerAlertMessage(
        'Notification permission could not be checked.',
      )
    }
  }

  async function enableWebPushTimerAlerts() {
    try {
      const status =
        await webPushRestTimerNotificationService.requestPermission()
      if (status === 'granted') {
        const workout = await workoutRepository.getActiveWorkout()
        if (timerBannersEnabled) {
          await webPushRestTimerNotificationService.sync(
            workout?.activeRestTimer ?? null,
          )
        }
      }
      setNativeTimerAlertMessage(webPushPermissionMessage(status))
    } catch {
      setNativeTimerAlertMessage(
        'Outside-app timer alerts could not be enabled. Check your internet connection and try again.',
      )
    }
  }

  function toggleOutsideAppTimerAlerts(enabled: boolean) {
    saveTimerSettings({
      timerSoundEnabled,
      selectedTimerSoundId,
      timerBannersEnabled: enabled,
    })
    if (!enabled) {
      setNativeTimerAlertMessage(null)
      return
    }
    if (supportsNativeRestTimerNotifications()) {
      void enableNativeTimerAlerts()
    } else {
      void enableWebPushTimerAlerts()
    }
  }

  useEffect(() => {
    preloadTimerSound(selectedTimerSoundId)
  }, [selectedTimerSoundId])

  async function exportJsonBackup() {
    setOperationError(null)
    try {
      const exportResult = await backupService.createJsonBackup()
      downloadBlob(
        new Blob([exportResult.json], { type: 'application/json' }),
        exportResult.filename,
      )
      setOperationMessage('JSON backup prepared for local download.')
    } catch {
      setOperationError('Backup could not be created.')
    }
  }

  async function exportCsvArchive() {
    if (isFitnessDataExporting) {
      return
    }
    setIsFitnessDataExporting(true)
    setOperationError(null)
    setOperationMessage(null)
    try {
      const exportResult = await backupService.createCsvArchive()
      downloadBlob(exportResult.blob, exportResult.filename)
      setOperationMessage(
        exportResult.validation.ok
          ? `Fitness data export prepared: ${formatFileSize(exportResult.byteSize)}, ${exportResult.totalRecordCount} records in ${exportResult.fileCount} files.`
          : `Fitness data export prepared with a warning report: ${formatFileSize(exportResult.byteSize)}, ${exportResult.totalRecordCount} records in ${exportResult.fileCount} files.`,
      )
    } catch (caught) {
      setOperationError(
        caught instanceof Error
          ? `Fitness data export failed: ${caught.message}`
          : 'Fitness data export could not be created.',
      )
    } finally {
      setIsFitnessDataExporting(false)
    }
  }

  async function startGoogleSignIn() {
    setCloudError(null)
    try {
      await signIn()
    } catch (caught) {
      setCloudError(cloudErrorMessage(caught))
    }
  }

  async function startAppleSignIn() {
    setCloudError(null)
    try {
      await signInWithApple()
    } catch (caught) {
      setCloudError(cloudErrorMessage(caught))
    }
  }

  async function signOutFromCloud() {
    setCloudError(null)
    try {
      await signOut()
      setCloudBackupInfo(null)
      setCloudMessage('Signed out of cloud backup.')
    } catch (caught) {
      setCloudError(cloudErrorMessage(caught))
    }
  }

  async function backupToCloud() {
    if (cloudBackupConfirmation !== 'OVERWRITE') {
      return
    }
    setCloudBusy(true)
    setCloudError(null)
    setCloudMessage(null)
    try {
      const info = await cloudSyncService.backupToCloud(
        visibleCloudBackupInfo?.updatedAt ?? null,
      )
      automaticCloudBackupService.markCurrentDeviceSafe()
      setVersion('')
      setCloudBackupInfo(info)
      setCloudMessage('Cloud backup saved.')
    } catch (caught) {
      setCloudError(cloudErrorMessage(caught))
    } finally {
      setCloudBusy(false)
      setIsCloudBackupConfirmOpen(false)
      setCloudBackupConfirmation('')
    }
  }

  async function restoreFromCloud() {
    if (cloudRestoreConfirmation !== 'RESTORE') {
      return
    }

    setCloudBusy(true)
    setCloudError(null)
    setCloudMessage(null)
    try {
      await cloudSyncService.restoreFromCloud(
        version || undefined,
        visibleCloudBackupInfo?.updatedAt,
      )
      automaticCloudBackupService.markCurrentDeviceSafe()
      setCloudMessage('Cloud backup restored. Reloading local data.')
      refreshDashboard()
      window.location.reload()
    } catch (caught) {
      setCloudError(cloudErrorMessage(caught))
    } finally {
      setCloudBusy(false)
      setIsCloudRestoreConfirmOpen(false)
      setCloudRestoreConfirmation('')
    }
  }

  async function deleteCloudData() {
    if (cloudDeleteConfirmation !== 'DELETE CLOUD') {
      return
    }

    setCloudBusy(true)
    setCloudError(null)
    setCloudMessage(null)
    try {
      await cloudSyncService.deleteCloudData()
      await signOut()
      setCloudBackupInfo(null)
      setCloudMessage(
        'Cloud backup data was deleted. Local data remains on this device.',
      )
    } catch (caught) {
      setCloudError(cloudErrorMessage(caught))
    } finally {
      setCloudBusy(false)
      setIsCloudDeleteConfirmOpen(false)
      setCloudDeleteConfirmation('')
    }
  }

  async function deleteAccount() {
    if (accountDeleteConfirmation !== 'DELETE ACCOUNT') {
      return
    }
    setCloudBusy(true)
    setCloudError(null)
    setCloudMessage(null)
    setShowAppleRevocationSteps(false)
    setShowGoogleRevocationSteps(false)
    try {
      const result = await accountService.deleteAccount()
      setCloudBackupInfo(null)
      const appleManual = result.providerCleanup.apple === 'manual_required'
      const googleManual = result.providerCleanup.google === 'manual_required'
      setShowAppleRevocationSteps(appleManual)
      setShowGoogleRevocationSteps(googleManual)
      setCloudMessage(
        appleManual || googleManual
          ? 'Account and cloud data deleted. Local data remains. Finish the provider authorization cleanup using the recovery link below.'
          : 'Account and cloud data deleted. Local data remains on this device.',
      )
    } catch (caught) {
      setCloudError(cloudErrorMessage(caught))
    } finally {
      setCloudBusy(false)
      setIsAccountDeleteConfirmOpen(false)
      setAccountDeleteConfirmation('')
    }
  }

  async function parseRestoreFile(file: File | undefined) {
    if (!file) {
      return
    }

    setOperationError(null)
    const result = await backupService.parseBackupFile(file)
    setRestorePreview(result.preview)
    if (result.ok) {
      setPendingBackup(result.backup)
      setIsRestoreConfirmOpen(true)
    } else {
      setPendingBackup(null)
      setOperationError('Backup validation failed. No data was changed.')
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  async function restoreReplace() {
    if (!pendingBackup || restoreConfirmation !== 'REPLACE') {
      return
    }

    setIsDestructiveOperationRunning(true)
    setOperationError(null)
    try {
      await backupService.restoreReplace(pendingBackup)
      setOperationMessage('Backup restored. Reloading local data.')
      refreshDashboard()
      window.location.reload()
    } catch {
      setOperationError('Restore failed. Current local data was preserved.')
    } finally {
      setIsDestructiveOperationRunning(false)
      setIsRestoreConfirmOpen(false)
      setRestoreConfirmation('')
    }
  }

  async function clearAllData() {
    if (clearConfirmation !== 'DELETE') {
      return
    }

    setIsDestructiveOperationRunning(true)
    setOperationError(null)
    try {
      await backupService.clearAllData()
      clearLegalAcceptance()
      setOperationMessage('All local data was cleared. Reloading empty state.')
      refreshDashboard()
      window.location.reload()
    } catch {
      setOperationError('Data could not be cleared. No partial clear was kept.')
    } finally {
      setIsDestructiveOperationRunning(false)
      setIsClearConfirmOpen(false)
      setClearConfirmation('')
    }
  }

  async function submitFeedback() {
    const text = feedbackText.trim()
    if (!text) {
      setFeedbackError('Enter some feedback first.')
      return
    }
    setFeedbackSending(true)
    setFeedbackError(null)
    setFeedbackMessage(null)
    // Context helps triage which build/device the feedback came from. The server
    // caps and stores none of it — it only relays it to the chat webhook.
    const context = [
      `v${APPLICATION_VERSION}`,
      buildInfo ? buildInfo.gitHash : 'dev',
      buildInfo?.environment ?? 'development',
      typeof navigator !== 'undefined' ? navigator.userAgent : '',
    ]
      .filter(Boolean)
      .join(' · ')
    try {
      await sendFeedback(text, context)
      setFeedbackText('')
      setFeedbackMessage('Thanks! Your feedback was sent.')
    } catch (caught) {
      setFeedbackError(
        caught instanceof FeedbackClientError
          ? caught.message
          : 'Feedback could not be sent. Please try again later.',
      )
    } finally {
      setFeedbackSending(false)
    }
  }

  if (isWhatsNewSubpageOpen) {
    return (
      <PageContainer>
        <SectionHeader
          title="What's new"
          action={
            <IconButton
              aria-label="Back to settings"
              type="button"
              onClick={closeWhatsNewSubpage}
            >
              <ArrowLeft aria-hidden="true" size={20} />
            </IconButton>
          }
        />
        <Card className="subpage-enter">
          <ChangelogList entries={CHANGELOG} />
        </Card>
      </PageContainer>
    )
  }

  return (
    <PageContainer>
      {operationMessage ? (
        <StatusMessage tone="success">{operationMessage}</StatusMessage>
      ) : null}
      {operationError ? (
        <StatusMessage tone="warning">{operationError}</StatusMessage>
      ) : null}

      <SettingsSearch
        active={settingsSection}
        onSelect={(section) => {
          void navigate('/settings?section=' + section, { replace: true })
        }}
      />
      <SettingsSectionNavigation
        activeSection={settingsSection}
        onChange={(section) => {
          void navigate(`/settings?section=${section}`, { replace: true })
        }}
      />

      {settingsSection === 'preferences' ? (
        <>
          <div tabIndex={-1} id="find-prefs" className="settings-anchor">
            <SectionHeader title="Preferences" />
          </div>
          <Card>
            <FormField
              id="app-language-select"
              label="App language"
              helpText="Changes the language used throughout the app."
            >
              <select
                id="app-language-select"
                onChange={(event) => {
                  void saveAppLanguage(event.currentTarget.value as AppLanguage)
                }}
                value={language}
              >
                {APP_LANGUAGE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {t(option.label)}
                  </option>
                ))}
              </select>
            </FormField>
            {languageMessage ? (
              <StatusMessage tone="success">{languageMessage}</StatusMessage>
            ) : null}
            <FormField
              id="weight-unit-select"
              label="Weight unit"
              helpText="Switches every weight in the app, including past history."
            >
              <select
                id="weight-unit-select"
                onChange={(event) =>
                  saveWeightUnit(event.currentTarget.value as WeightUnit)
                }
                value={weightUnit}
              >
                {WEIGHT_UNIT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {t(option.label)}
                  </option>
                ))}
              </select>
            </FormField>
            {weightUnitMessage ? (
              <StatusMessage tone="success">{weightUnitMessage}</StatusMessage>
            ) : null}
            <FormField
              id="exercise-history-limit"
              label="Exercise history"
              helpText="Past sessions to show during a workout"
            >
              <select
                id="exercise-history-limit"
                value={historyLimit}
                disabled={savingLimit}
                onChange={(event) => {
                  const next = Number(event.currentTarget.value)
                  setSavingLimit(true)
                  setLimitError(false)
                  void settingsRepository
                    .saveExerciseHistoryLimit(next)
                    .then(() => setHistoryLimit(next))
                    .catch(() => setLimitError(true))
                    .finally(() => setSavingLimit(false))
                }}
              >
                {Array.from({ length: 10 }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {i + 1}
                  </option>
                ))}
              </select>
            </FormField>
            {limitError ? (
              <p role="alert">{t('Could not save history limit.')}</p>
            ) : null}
            <FormField
              id="workout-autofill-mode"
              label="Workout set autofill"
              helpText="Choose how completed exercise history fills weight and reps in a new workout."
            >
              <select
                id="workout-autofill-mode"
                onChange={(event) =>
                  saveWorkoutAutofill(
                    event.currentTarget.value as WorkoutAutofillMode,
                  )
                }
                value={workoutAutofillMode}
              >
                <option value="history_copy">{t('Recorded history')}</option>
                <option value="smart_progression">
                  {t('Smart progression')}
                </option>
              </select>
            </FormField>
            <p className="muted">
              {workoutAutofillMode === 'smart_progression'
                ? t(
                    'Estimates weight and reps across sets using prior performance, fatigue, rep ranges, and RIR when RIR tracking is on.',
                  )
                : t(
                    'Copies weight and reps from matching completed sets in the most recent workout history.',
                  )}
            </p>
            {workoutAutofillMessage ? (
              <StatusMessage tone="success">
                {workoutAutofillMessage}
              </StatusMessage>
            ) : null}
            {workoutAutofillMode === 'smart_progression' &&
            experiencePrompted ? (
              <div className="experience-level-summary">
                <span className="muted">
                  {t('Training level')}:{' '}
                  {t(
                    EXPERIENCE_LEVEL_OPTIONS.find(
                      (option) => option.value === experienceLevel,
                    )?.label ?? 'Intermediate',
                  )}
                </span>
                <SecondaryButton
                  type="button"
                  onClick={() => setIsExperienceSheetOpen(true)}
                >
                  {t('Change')}
                </SecondaryButton>
              </div>
            ) : null}
            <BottomSheet
              isOpen={isExperienceSheetOpen}
              onClose={() => setIsExperienceSheetOpen(false)}
              title="Your training level"
              variant="page"
            >
              <p className="muted">
                {t(
                  'Smart progression adds weight and reps at a pace that fits your experience, and tailors to each exercise as you train. You can change this any time.',
                )}
              </p>
              <div className="experience-level-options">
                {EXPERIENCE_LEVEL_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={
                      experienceLevel === option.value
                        ? 'experience-level-option selected'
                        : 'experience-level-option'
                    }
                    aria-pressed={experienceLevel === option.value}
                    onClick={() => chooseExperienceLevel(option.value)}
                  >
                    <span className="experience-level-option-label">
                      {t(option.label)}
                    </span>
                    <span className="experience-level-option-description">
                      {t(option.description)}
                    </span>
                  </button>
                ))}
              </div>
            </BottomSheet>
            <label className="checkbox-row">
              <input
                checked={rirTrackingEnabled}
                onChange={(event) =>
                  saveRirTracking(event.currentTarget.checked)
                }
                type="checkbox"
              />
              {t('Track RIR (reps in reserve)')}
            </label>
            <p className="muted">
              {t(
                'When off, RIR inputs and targets are hidden during workouts and in prescriptions.',
              )}
            </p>
            {rirTrackingMessage ? (
              <StatusMessage tone="success">{rirTrackingMessage}</StatusMessage>
            ) : null}
          </Card>
        </>
      ) : null}

      {settingsSection === 'notifications' ? (
        <>
          <div tabIndex={-1} id="find-alerts" className="settings-anchor">
            <SectionHeader title="Notifications" />
          </div>
          <Card>
            {usesSystemTimerAlertSound ? (
              <>
                {timerSoundMessage ? (
                  <StatusMessage tone="success">
                    {timerSoundMessage}
                  </StatusMessage>
                ) : null}
                <p>
                  <strong>{t('Timer alert sound')}</strong>
                </p>
                <p className="muted">
                  {t(
                    'Default iPhone notification sound. Its volume and playback behavior are controlled by iPhone notification settings.',
                  )}
                </p>
                <label className="checkbox-row">
                  <input
                    checked={timerBannersEnabled}
                    onChange={(event) =>
                      saveTimerSettings({
                        timerSoundEnabled,
                        selectedTimerSoundId,
                        timerBannersEnabled: event.currentTarget.checked,
                      })
                    }
                    type="checkbox"
                  />
                  {t('Timer notification banners')}
                </label>
                <div className="button-row">
                  <SecondaryButton
                    disabled={!timerBannersEnabled}
                    type="button"
                    onClick={() => void previewSystemTimerAlert()}
                  >
                    {t('Test iPhone alert')}
                  </SecondaryButton>
                </div>
              </>
            ) : (
              <>
                {timerSoundMessage ? (
                  <StatusMessage tone="success">
                    {timerSoundMessage}
                  </StatusMessage>
                ) : null}
                <label className="checkbox-row">
                  <input
                    checked={timerSoundEnabled}
                    onChange={(event) =>
                      saveTimerSettings({
                        timerSoundEnabled: event.currentTarget.checked,
                        selectedTimerSoundId,
                        timerBannersEnabled,
                      })
                    }
                    type="checkbox"
                  />
                  {t('Timer completion sound')}
                </label>
                <FormField
                  id="timer-sound-select"
                  label="Sound selection"
                  helpText="In-app timer sounds briefly mix with other audio. Outside-app alerts use the iPhone notification sound."
                >
                  <select
                    id="timer-sound-select"
                    onChange={(event) =>
                      saveTimerSettings({
                        timerSoundEnabled,
                        selectedTimerSoundId: event.currentTarget.value,
                        timerBannersEnabled,
                      })
                    }
                    value={selectedTimerSoundId}
                  >
                    {TIMER_SOUNDS.map((sound) => (
                      <option key={sound.id} value={sound.id}>
                        {t(sound.name)}
                      </option>
                    ))}
                  </select>
                </FormField>
                <div className="button-row">
                  <SecondaryButton
                    type="button"
                    onClick={() => previewTimerSound(selectedTimerSoundId)}
                  >
                    Preview
                  </SecondaryButton>
                </div>
              </>
            )}
            {supportsNativeRestTimerNotifications() ? (
              <>
                <p className="muted">
                  {t(
                    'Native timer alerts are scheduled on this iPhone and work when the app is closed or in the background.',
                  )}
                </p>
                <SwitchControl
                  checked={timerBannersEnabled}
                  label="Enable outside-app timer alerts"
                  onChange={(event) =>
                    toggleOutsideAppTimerAlerts(event.currentTarget.checked)
                  }
                />
                {nativeTimerAlertMessage ? (
                  <StatusMessage tone="warning">
                    {t(nativeTimerAlertMessage)}
                  </StatusMessage>
                ) : null}
              </>
            ) : supportsWebPushRestTimerNotifications() ? (
              <>
                <p className="muted">
                  {t(
                    isInstalledWebApp()
                      ? 'Web notifications can alert you when the timer finishes while another app or the Home Screen is open. Internet access and iPhone notification sounds are required.'
                      : 'Install this app on the iPhone Home Screen before enabling outside-app timer alerts.',
                  )}
                </p>
                <SwitchControl
                  checked={timerBannersEnabled}
                  disabled={!isInstalledWebApp()}
                  label="Enable outside-app timer alerts"
                  onChange={(event) =>
                    toggleOutsideAppTimerAlerts(event.currentTarget.checked)
                  }
                />
                {nativeTimerAlertMessage ? (
                  <StatusMessage tone="warning">
                    {t(nativeTimerAlertMessage)}
                  </StatusMessage>
                ) : null}
              </>
            ) : null}
          </Card>
        </>
      ) : null}

      {settingsSection === 'integrations' ? (
        <section id="ai-meal-settings">
          <div tabIndex={-1} id="find-meal" className="settings-anchor">
            <SectionHeader title="AI meal analysis" />
          </div>
          <Card>
            <p>
              <strong>OpenAI meal analysis</strong>
            </p>
            <p className="muted">
              {t(
                'Meal photos are resized on this device and sent through Vigorune’s secure same-origin server route for analysis. The OpenAI API key stays on the server and is never stored in this app, its backups, or its exports.',
              )}
            </p>
            <p className="muted">
              {t(
                'Analysis runs only after you choose photos and press Analyze meal. Results remain editable estimates and are not logged until you explicitly confirm them.',
              )}
            </p>
          </Card>
        </section>
      ) : null}

      {settingsSection === 'data' ? (
        <>
          <div tabIndex={-1} id="find-local" className="settings-anchor">
            <SectionHeader title="Local data" />
          </div>
          <Card className="data-panel">
            <dl className="settings-list">
              <div>
                <dt>{t('Device storage')}</dt>
                <dd>{storagePersistenceLabel(storagePersistenceStatus)}</dd>
              </div>
            </dl>
            <div className="data-actions">
              <SecondaryButton
                disabled={isFitnessDataExporting}
                type="button"
                onClick={exportCsvArchive}
              >
                <FileArchive aria-hidden="true" size={18} />
                {isFitnessDataExporting
                  ? t('Exporting fitness data…')
                  : t('Export all fitness data')}
              </SecondaryButton>
              <SecondaryButton type="button" onClick={exportJsonBackup}>
                <FileJson aria-hidden="true" size={18} />
                {t('Export JSON backup')}
              </SecondaryButton>
              <SecondaryButton
                disabled={isDestructiveOperationRunning}
                type="button"
                onClick={() => fileInputRef.current?.click()}
              >
                <FileUp aria-hidden="true" size={18} />
                {t('Restore JSON backup')}
              </SecondaryButton>
            </div>
            <small>
              Local backup files and ZIP exports stay on this device.
            </small>
            <small>
              {t(
                'Export a ZIP for analysis. Only a JSON backup can restore the app from a file.',
              )}
            </small>
            <input
              ref={fileInputRef}
              aria-label="Restore JSON backup file"
              accept="application/json,.json"
              className="visually-hidden"
              type="file"
              onChange={(event) => {
                void parseRestoreFile(event.target.files?.[0])
              }}
            />
            {restorePreview ? <ImportPreview preview={restorePreview} /> : null}
          </Card>
          <div tabIndex={-1} id="find-cloud" className="settings-anchor">
            <SectionHeader title="Cloud backup" />
          </div>
          <Card className="data-panel">
            <dl className="settings-list">
              <div>
                <dt>{t('Account')}</dt>
                <dd>
                  {authStatus === 'loading'
                    ? t('Checking sign-in')
                    : user?.email
                      ? user.email
                      : t('Not signed in')}
                </dd>
              </div>
            </dl>
            <p role="status" className="backup-state" data-state={backupState}>
              {backupState}
            </p>
            {visibleCloudBackupInfo ? (
              <div
                role="group"
                aria-label="Available backup versions"
                className="backup-versions"
              >
                <strong>Available backup versions</strong>
                {versions.map(({ at, count, value }, index) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={version === value}
                    onClick={() => {
                      setVersion(value)
                      setCloudRestoreConfirmation('')
                    }}
                  >
                    <span>
                      {index ? 'Previous ' + index : 'Current'}
                      <small>
                        {formatCloudTimestamp(at)}
                        {count !== undefined ? ' · ' + count + ' records' : ''}
                      </small>
                    </span>
                    {version === value && (
                      <Check size={18} aria-hidden="true" />
                    )}
                  </button>
                ))}
                {versions.length === 1 && (
                  <small>
                    Earlier versions appear as you create more backups, space
                    permitting.
                  </small>
                )}
              </div>
            ) : null}
            {cloudMessage ? (
              <StatusMessage tone="success">{cloudMessage}</StatusMessage>
            ) : null}
            {showAppleRevocationSteps ? (
              <p>
                <a
                  href="https://support.apple.com/102571"
                  rel="noreferrer"
                  target="_blank"
                >
                  Open Apple's Sign in with Apple removal steps
                </a>
              </p>
            ) : null}
            {showGoogleRevocationSteps ? (
              <p>
                <a
                  href="https://myaccount.google.com/connections"
                  rel="noreferrer"
                  target="_blank"
                >
                  Open Google third-party connection removal steps
                </a>
              </p>
            ) : null}
            {cloudError ? (
              <StatusMessage tone="warning">{cloudError}</StatusMessage>
            ) : null}
            <div className="data-actions">
              {authStatus === 'signedIn' ? (
                <>
                  <SecondaryButton
                    disabled={cloudBusy || !isOnline}
                    type="button"
                    onClick={() => setIsCloudBackupConfirmOpen(true)}
                  >
                    <CloudUpload aria-hidden="true" size={18} />
                    {cloudBusy ? 'Working' : 'Back up now'}
                  </SecondaryButton>
                  <SecondaryButton
                    disabled={cloudBusy || !visibleCloudBackupInfo}
                    type="button"
                    onClick={() => {
                      setCloudRestoreConfirmation('')
                      setIsCloudRestoreConfirmOpen(true)
                    }}
                  >
                    <CloudDownload aria-hidden="true" size={18} />
                    Restore from cloud
                  </SecondaryButton>
                  <SecondaryButton
                    disabled={cloudBusy}
                    type="button"
                    onClick={() => void signOutFromCloud()}
                  >
                    <LogOut aria-hidden="true" size={18} />
                    Sign out
                  </SecondaryButton>
                </>
              ) : (
                <>
                  <SecondaryButton
                    disabled={authStatus === 'loading' || !isOnline}
                    type="button"
                    onClick={() => void startAppleSignIn()}
                  >
                    <LogIn aria-hidden="true" size={18} />
                    Sign in with Apple
                  </SecondaryButton>
                  <SecondaryButton
                    disabled={authStatus === 'loading' || !isOnline}
                    type="button"
                    onClick={() => void startGoogleSignIn()}
                  >
                    <LogIn aria-hidden="true" size={18} />
                    Sign in with Google
                  </SecondaryButton>
                </>
              )}
            </div>
            <small>
              When signed in, backups run on open and about 15 minutes after
              changes. Readable fitness data and daily calorie totals are stored
              in the cloud. Photos and API keys stay out of backups.
            </small>
          </Card>
          <div tabIndex={-1} id="find-recover" className="settings-anchor">
            <SectionHeader title="Recovery" />
          </div>
          <Card className="data-panel">
            <div className="data-actions">
              <SecondaryButton
                type="button"
                disabled={isDestructiveOperationRunning || !deleted}
                onClick={async () => {
                  setOperationError(null)
                  try {
                    await workoutRepository.recoverDeletedWorkout()
                    refreshDashboard()
                    window.location.reload()
                  } catch {
                    setOperationError(
                      'No workout could be recovered. Existing records were preserved.',
                    )
                  }
                }}
              >
                <Undo2 aria-hidden="true" size={18} />
                <span>
                  Recover last deleted workout
                  {!deleted && <small>No deleted workout on this device</small>}
                </span>
              </SecondaryButton>
              <SecondaryButton
                type="button"
                disabled={isDestructiveOperationRunning || !deviceCopy}
                onClick={async () => {
                  setOperationError(null)
                  try {
                    const result = await backupService.previewRecoveryPoint()
                    if (!result?.ok) {
                      setOperationError(
                        'No valid restore point is available on this device.',
                      )
                      return
                    }
                    setRestorePreview(result.preview)
                    setPendingBackup(result.backup)
                    setRestoreConfirmation('')
                    setIsRestoreConfirmOpen(true)
                  } catch {
                    setOperationError('Could not open the restore point.')
                  }
                }}
              >
                <History aria-hidden="true" size={18} />
                <span>
                  Restore previous device data
                  <small>
                    {deviceCopy
                      ? 'Preview data before last restore'
                      : 'No previous restore on this device'}
                  </small>
                </span>
              </SecondaryButton>
            </div>
          </Card>
          <div tabIndex={-1} id="find-danger" className="settings-anchor">
            <SectionHeader title="Danger zone" />
          </div>
          <Card className="data-panel data-danger">
            <div className="data-actions">
              <SecondaryButton
                className="button-danger"
                disabled={cloudBusy || !isOnline || authStatus !== 'signedIn'}
                type="button"
                onClick={() => setIsCloudDeleteConfirmOpen(true)}
              >
                <CloudOff aria-hidden="true" size={18} />
                Delete cloud data
              </SecondaryButton>
              <SecondaryButton
                className="button-danger"
                disabled={isDestructiveOperationRunning}
                type="button"
                onClick={() => setIsClearConfirmOpen(true)}
              >
                <Trash2 aria-hidden="true" size={18} />
                {t('Clear local data')}
              </SecondaryButton>
              <SecondaryButton
                className="button-danger"
                disabled={cloudBusy || !isOnline || authStatus !== 'signedIn'}
                type="button"
                onClick={() => setIsAccountDeleteConfirmOpen(true)}
              >
                <UserMinus aria-hidden="true" size={18} />
                Delete account
              </SecondaryButton>
            </div>
            <small>
              Clearing local data also removes both recovery points.
            </small>
          </Card>
        </>
      ) : null}

      {settingsSection === 'about' ? (
        <>
          {FEEDBACK_ENABLED ? (
            <>
              <SectionHeader title="Send feedback" />
              <Card>
                <p className="muted">
                  {t(
                    'Found a bug or have an idea? Send it straight to the developer. Your app version and device are included to help with debugging.',
                  )}
                </p>
                <FormField id="feedback-message" label="Your feedback">
                  <textarea
                    id="feedback-message"
                    className="feedback-textarea"
                    maxLength={1800}
                    onChange={(event) => setFeedbackText(event.target.value)}
                    placeholder={t(
                      "What's working, what's not, or what you'd like to see…",
                    )}
                    rows={4}
                    value={feedbackText}
                  />
                </FormField>
                {feedbackError ? (
                  <ValidationMessage message={feedbackError} />
                ) : null}
                {feedbackMessage ? (
                  <StatusMessage tone="success">
                    {feedbackMessage}
                  </StatusMessage>
                ) : null}
                <PrimaryButton
                  type="button"
                  disabled={feedbackSending || !feedbackText.trim()}
                  onClick={() => void submitFeedback()}
                >
                  {feedbackSending ? 'Sending…' : 'Send feedback'}
                </PrimaryButton>
              </Card>
            </>
          ) : null}

          <div id="settings-whats-new">
            <SectionHeader title="What's new" />
            <Card>
              {LATEST_CHANGELOG_ENTRY ? (
                <ChangelogList entries={[LATEST_CHANGELOG_ENTRY]} />
              ) : (
                <p className="muted">{t('No updates logged yet.')}</p>
              )}
              <div className="button-row">
                <SecondaryButton
                  type="button"
                  onClick={() => setWhatsNewOpen(true)}
                >
                  Show all
                </SecondaryButton>
              </div>
            </Card>
          </div>

          <div tabIndex={-1} id="find-about" className="settings-anchor">
            <SectionHeader title="Application" />
          </div>
          <Card>
            <nav
              className="settings-policy-links"
              aria-label="Policies and support"
            >
              <Link to="/terms">Terms of Use</Link>
              <Link to="/privacy">Privacy Policy</Link>
              <Link to="/consumer-health-data-privacy">
                Consumer Health Data Privacy Policy
              </Link>
              <Link to="/account-deletion">Account deletion</Link>
              <Link to="/support">Support</Link>
            </nav>
            <dl className="settings-list">
              <div>
                <dt>{t('Application version')}</dt>
                <dd>{APPLICATION_VERSION}</dd>
              </div>
              <div>
                <dt>{t('Build')}</dt>
                <dd>
                  {buildInfo
                    ? `${buildInfo.gitHash} · ${buildInfo.environment} · ${formatBuildTimestamp(buildInfo.builtAt)}`
                    : t('Development')}
                </dd>
              </div>
              <div>
                <dt>{t('Database schema version')}</dt>
                <dd>{DATABASE_SCHEMA_VERSION}</dd>
              </div>
              <div>
                <dt>{t('Backup format version')}</dt>
                <dd>{BACKUP_FORMAT_VERSION}</dd>
              </div>
              <div>
                <dt>{t('Metadata backup schema')}</dt>
                <dd>{BACKUP_SCHEMA_VERSION}</dd>
              </div>
            </dl>
          </Card>
        </>
      ) : null}

      <ModalConfirmationDialog
        confirmLabel="Replace data"
        isOpen={isRestoreConfirmOpen}
        onCancel={() => {
          setIsRestoreConfirmOpen(false)
          setRestoreConfirmation('')
        }}
        onConfirm={() => {
          void restoreReplace()
        }}
        title="Replace local data?"
      >
        <p>
          {t(
            'Replace restore is the only supported restore mode in this release. Merge restore is unavailable because conflict behavior is not yet safe enough to automate. Type REPLACE to delete current local data and import this validated backup.',
          )}
        </p>
        <FormField id="restore-confirmation" label="Confirmation">
          <input
            id="restore-confirmation"
            value={restoreConfirmation}
            onChange={(event) => setRestoreConfirmation(event.target.value)}
          />
        </FormField>
        {restoreConfirmation !== 'REPLACE' ? (
          <ValidationMessage message="Type REPLACE to continue." />
        ) : null}
      </ModalConfirmationDialog>

      <ModalConfirmationDialog
        confirmLabel="Overwrite cloud backup"
        isOpen={isCloudBackupConfirmOpen}
        onCancel={() => {
          setIsCloudBackupConfirmOpen(false)
          setCloudBackupConfirmation('')
        }}
        onConfirm={() => {
          void backupToCloud()
        }}
        title="Overwrite cloud backup?"
      >
        <p>
          {t(
            'This replaces the existing cloud backup for the signed-in account with the current data on this device. Older versions are kept only when space allows. Type OVERWRITE to continue.',
          )}
        </p>
        <FormField id="cloud-backup-confirmation" label="Confirmation">
          <input
            id="cloud-backup-confirmation"
            value={cloudBackupConfirmation}
            onChange={(event) => setCloudBackupConfirmation(event.target.value)}
          />
        </FormField>
        {cloudBackupConfirmation !== 'OVERWRITE' ? (
          <ValidationMessage message="Type OVERWRITE to continue." />
        ) : null}
      </ModalConfirmationDialog>

      <ModalConfirmationDialog
        confirmLabel="Restore from cloud"
        isOpen={isCloudRestoreConfirmOpen}
        onCancel={() => {
          setIsCloudRestoreConfirmOpen(false)
          setCloudRestoreConfirmation('')
        }}
        onConfirm={() => {
          void restoreFromCloud()
        }}
        title="Restore cloud backup?"
      >
        <p>
          {t(
            'This replaces all local app data on this device with the selected cloud backup for the signed-in account. Type RESTORE to continue.',
          )}
        </p>
        {visibleCloudBackupInfo?.versions?.length ? (
          <FormField id="cloud-version" label="Backup version">
            <select
              id="cloud-version"
              value={version}
              onChange={(e) => {
                setVersion(e.target.value)
                setCloudRestoreConfirmation('')
              }}
            >
              <option value="">
                Latest ·{' '}
                {formatCloudTimestamp(visibleCloudBackupInfo.updatedAt)}
              </option>
              {visibleCloudBackupInfo.versions.map((at) => (
                <option key={at} value={at}>
                  {formatCloudTimestamp(at)}
                </option>
              ))}
            </select>
          </FormField>
        ) : null}
        {preview && (
          <p>
            {version ? 'Previous' : 'Current'} ·{' '}
            {formatCloudTimestamp(preview.at)}
            {preview.count !== undefined
              ? ' · ' + preview.count + ' records'
              : ''}
          </p>
        )}
        <FormField id="cloud-restore-confirmation" label="Confirmation">
          <input
            id="cloud-restore-confirmation"
            value={cloudRestoreConfirmation}
            onChange={(event) =>
              setCloudRestoreConfirmation(event.target.value)
            }
          />
        </FormField>
        {cloudRestoreConfirmation !== 'RESTORE' ? (
          <ValidationMessage message="Type RESTORE to continue." />
        ) : null}
      </ModalConfirmationDialog>

      <ModalConfirmationDialog
        confirmLabel="Delete cloud data"
        isOpen={isCloudDeleteConfirmOpen}
        onCancel={() => {
          setIsCloudDeleteConfirmOpen(false)
          setCloudDeleteConfirmation('')
        }}
        onConfirm={() => {
          void deleteCloudData()
        }}
        title="Delete cloud data?"
      >
        <p>
          This permanently deletes the signed-in account's cloud backup and
          daily calorie rows, then signs out. Local data on this device is not
          changed. Type DELETE CLOUD to continue.
        </p>
        <FormField id="cloud-delete-confirmation" label="Confirmation">
          <input
            id="cloud-delete-confirmation"
            value={cloudDeleteConfirmation}
            onChange={(event) => setCloudDeleteConfirmation(event.target.value)}
          />
        </FormField>
        {cloudDeleteConfirmation !== 'DELETE CLOUD' ? (
          <ValidationMessage message="Type DELETE CLOUD to continue." />
        ) : null}
      </ModalConfirmationDialog>

      <ModalConfirmationDialog
        confirmLabel="Delete account"
        isOpen={isAccountDeleteConfirmOpen}
        onCancel={() => {
          setIsAccountDeleteConfirmOpen(false)
          setAccountDeleteConfirmation('')
        }}
        onConfirm={() => {
          void deleteAccount()
        }}
        title="Permanently delete account?"
      >
        <p>
          This permanently deletes the signed-in Vigorune account, cloud backup,
          and daily nutrition cloud rows, then signs out. Local fitness data on
          this device remains until you separately clear it. Vigorune first
          revokes a retained Apple or Google authorization. If an older account
          has no retained provider credential, Vigorune provides the provider's
          manual removal steps as a recovery path. Type DELETE ACCOUNT to
          continue.
        </p>
        <FormField id="account-delete-confirmation" label="Confirmation">
          <input
            id="account-delete-confirmation"
            value={accountDeleteConfirmation}
            onChange={(event) =>
              setAccountDeleteConfirmation(event.target.value)
            }
          />
        </FormField>
        {accountDeleteConfirmation !== 'DELETE ACCOUNT' ? (
          <ValidationMessage message="Type DELETE ACCOUNT to continue." />
        ) : null}
      </ModalConfirmationDialog>

      <ModalConfirmationDialog
        confirmLabel="Delete local data"
        isOpen={isClearConfirmOpen}
        onCancel={() => {
          setIsClearConfirmOpen(false)
          setClearConfirmation('')
        }}
        onConfirm={() => {
          void clearAllData()
        }}
        title="Clear all data?"
      >
        <p>
          {t(
            'This deletes local settings, nutrition data, bodyweight entries, exercises, programs, active workouts, and completed history. Export a JSON backup first if you want to restore this data later. Type DELETE to continue.',
          )}
        </p>
        <FormField id="clear-confirmation" label="Confirmation">
          <input
            id="clear-confirmation"
            value={clearConfirmation}
            onChange={(event) => setClearConfirmation(event.target.value)}
          />
        </FormField>
        {clearConfirmation !== 'DELETE' ? (
          <ValidationMessage message="Type DELETE to continue." />
        ) : null}
      </ModalConfirmationDialog>
    </PageContainer>
  )
}

function SettingsSectionNavigation({
  activeSection,
  onChange,
}: {
  activeSection: SettingsSection
  onChange: (section: SettingsSection) => void
}) {
  const { t } = useLanguage()
  const sections: Array<{ label: string; value: SettingsSection }> = [
    { label: 'Preferences', value: 'preferences' },
    { label: 'Notifications', value: 'notifications' },
    { label: 'Integrations', value: 'integrations' },
    { label: 'Data', value: 'data' },
    { label: 'About', value: 'about' },
  ]

  return (
    <nav className="settings-section-nav" aria-label={t('Settings sections')}>
      {sections.map((section) => (
        <button
          aria-current={
            activeSection === section.value ? ('page' as const) : undefined
          }
          key={section.value}
          onClick={() => onChange(section.value)}
          type="button"
        >
          {t(section.label)}
        </button>
      ))}
    </nav>
  )
}

function settingsSectionFromQuery(section: string | null): SettingsSection {
  switch (section) {
    case 'notifications':
      return 'notifications'
    case 'ai-meal':
    case 'integrations':
      return 'integrations'
    case 'data':
      return 'data'
    case 'about':
    case 'whats-new':
      return 'about'
    case 'preferences':
    default:
      return 'preferences'
  }
}

function webPushPermissionMessage(status: WebPushRestTimerNotificationStatus) {
  switch (status) {
    case 'granted':
    case 'scheduled':
      return 'Outside-app rest-timer alerts are enabled.'
    case 'install-required':
      return 'Install this app on the iPhone Home Screen, open the installed app, and try again.'
    case 'denied':
      return 'Notifications are disabled. Allow them for this app in iPhone Settings.'
    case 'not-configured':
      return 'Outside-app timer alerts are not configured on this deployment.'
    case 'unavailable':
      return 'This browser does not support outside-app timer alerts.'
    case 'permission-required':
      return 'Notification permission was not granted.'
    case 'failed':
      return 'Outside-app timer alerts could not be enabled. Check your internet connection and try again.'
    case 'canceled':
    case 'expired':
      return 'Outside-app rest-timer alerts are enabled.'
  }
}

function systemTimerAlertPreviewMessage(
  status: WebPushRestTimerNotificationStatus,
) {
  switch (status) {
    case 'scheduled':
    case 'granted':
      return 'Timer alert test sent. If you did not hear it, check iPhone notification sound settings for this app.'
    case 'install-required':
      return 'Install this app on the iPhone Home Screen, open the installed app, and try again.'
    case 'denied':
      return 'Notifications are disabled. Allow them for this app in iPhone Settings.'
    case 'permission-required':
      return 'Notification permission was not granted.'
    case 'not-configured':
      return 'Outside-app timer alerts are not configured on this deployment.'
    case 'unavailable':
      return 'This browser does not support iPhone timer alert tests.'
    case 'failed':
      return 'Timer alert could not be tested. Check notification settings and try again.'
    case 'canceled':
    case 'expired':
      return 'Timer alert test sent. If you did not hear it, check iPhone notification sound settings for this app.'
  }
}

function formatBuildTimestamp(timestamp: string) {
  const parsed = new Date(timestamp)
  return Number.isNaN(parsed.getTime()) ? timestamp : parsed.toISOString()
}

function storagePersistenceLabel(status: StoragePersistenceStatus | null) {
  switch (status) {
    case 'granted':
      return 'Protected by browser storage'
    case 'denied':
      return 'Browser may reclaim storage'
    case 'unsupported':
      return 'Persistent storage not supported'
    case 'error':
      return 'Persistent storage check failed'
    default:
      return 'Checking storage'
  }
}

function formatCloudTimestamp(timestamp: string) {
  const parsed = new Date(timestamp)
  if (Number.isNaN(parsed.getTime())) {
    return timestamp
  }
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'medium',
  }).format(parsed)
}

function cloudErrorMessage(caught: unknown) {
  return caught instanceof Error ? caught.message : 'Cloud backup failed.'
}

function ImportPreview({ preview }: { preview: BackupPreview }) {
  const { t } = useLanguage()
  return (
    <section className="import-preview" aria-label={t('Import preview')}>
      <h3>{t('Import preview')}</h3>
      <dl className="settings-list">
        <div>
          <dt>{t('Filename')}</dt>
          <dd>{preview.filename}</dd>
        </div>
        <div>
          <dt>{t('Exported')}</dt>
          <dd>{preview.exportedAt}</dd>
        </div>
        <div>
          <dt>{t('Backup format')}</dt>
          <dd>{preview.backupFormatVersion}</dd>
        </div>
        <div>
          <dt>{t('Database schema')}</dt>
          <dd>{preview.databaseSchemaVersion}</dd>
        </div>
        <div>
          <dt>{t('Application')}</dt>
          <dd>{preview.applicationVersion}</dd>
        </div>
        <div>
          <dt>{t('Restore mode')}</dt>
          <dd>{t('Replace current data')}</dd>
        </div>
        <div>
          <dt>{t('Total records')}</dt>
          <dd>{preview.totalRecordCount}</dd>
        </div>
      </dl>
      <details>
        <summary>{t('Record counts')}</summary>
        <ul className="compact-list">
          {Object.entries(preview.counts).map(([name, count]) => (
            <li key={name}>
              <span>{name}</span>
              <strong>{count}</strong>
            </li>
          ))}
        </ul>
      </details>
      {preview.warnings.length > 0 ? (
        <StatusMessage tone="warning">
          {preview.warnings.join(' ')}
        </StatusMessage>
      ) : null}
      {preview.errors.length > 0 ? (
        <ul className="validation-list" aria-label={t('Validation errors')}>
          {preview.errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
}

function formatFileSize(byteSize: number) {
  if (byteSize < 1024) {
    return `${byteSize} B`
  }
  if (byteSize < 1024 * 1024) {
    return `${(byteSize / 1024).toFixed(1)} KB`
  }
  return `${(byteSize / (1024 * 1024)).toFixed(1)} MB`
}

function ChangelogList({ entries }: { entries: typeof CHANGELOG }) {
  return (
    <div className="changelog">
      {entries.map((entry) => (
        <section className="changelog-entry" key={entry.id}>
          <header className="changelog-entry-header">
            <h3>{entry.title}</h3>
            <span className="muted">{entry.date}</span>
          </header>
          <ul className="changelog-items">
            {entry.items.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

const searchTopics: [SettingsSection, string, string, string][] = [
  [
    'preferences',
    'App language',
    'app-language-select',
    'english spanish idioma español',
  ],
  [
    'preferences',
    'Weight unit',
    'weight-unit-select',
    'pounds kg lbs kilograms peso',
  ],
  [
    'preferences',
    'Exercise history',
    'exercise-history-limit',
    'past sets historial',
  ],
  [
    'preferences',
    'Workout set autofill',
    'workout-autofill-mode',
    'automatic previous values series',
  ],
  [
    'preferences',
    'Your training level',
    'find-prefs',
    'beginner advanced expert nivel',
  ],
  [
    'notifications',
    'Notifications',
    'find-alerts',
    'rest timer sounds alerts reminder descanso sonido',
  ],
  [
    'integrations',
    'AI meal analysis',
    'find-meal',
    'food photo camera calories comida foto',
  ],
  [
    'data',
    'Local data',
    'find-local',
    'export restore import file backup json zip csv copia archivo',
  ],
  [
    'data',
    'Cloud backup',
    'find-cloud',
    'backup restore account google apple sign in login cloud sync cuenta nube',
  ],
  [
    'data',
    'Recovery',
    'find-recover',
    'undo recover deleted workout restore device recuperar',
  ],
  ['data', 'Danger zone', 'find-danger', 'delete account clear reset eliminar'],
  [
    'about',
    'Application',
    'find-about',
    'version support privacy terms policies help ayuda versión',
  ],
]
function SettingsSearch({
  active,
  onSelect,
}: {
  active: SettingsSection
  onSelect: (section: SettingsSection) => void
}) {
  const { t } = useLanguage()
  const [query, setQuery] = useState('')
  const [target, setTarget] = useState<{
    section: SettingsSection
    id: string
  } | null>(null)
  useEffect(() => {
    if (!target || active !== target.section) return
    const frame = requestAnimationFrame(() => {
      const node = document.getElementById(target.id)
      node?.focus({ preventScroll: true })
      node?.scrollIntoView?.({ block: 'center' })
      setTarget(null)
    })
    return () => cancelAnimationFrame(frame)
  }, [active, target])
  const words = query.trim().toLowerCase().split(/\s+/)
  const results = searchTopics.filter(([section, label, , keywords]) =>
    words.every((w) =>
      (section + ' ' + label + ' ' + t(label) + ' ' + keywords)
        .toLowerCase()
        .includes(w),
    ),
  )
  return (
    <div className="settings-find">
      <label className="settings-search-field">
        <Search size={20} aria-hidden="true" />
        <input
          type="search"
          aria-label={t('Search settings')}
          placeholder={t('Search settings')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {query.trim() ? (
        <div className="card">
          {results.length ? (
            results.map(([section, label, id]) => (
              <button
                type="button"
                key={id}
                onClick={() => {
                  setQuery('')
                  setTarget({ section, id })
                  onSelect(section)
                }}
              >
                {t(label)} <span aria-hidden="true">→</span>
              </button>
            ))
          ) : (
            <p role="status">{t('No matches. Try backup, weight or timer.')}</p>
          )}
        </div>
      ) : null}
    </div>
  )
}
