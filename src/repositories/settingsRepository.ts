import { db, type TrainingLogDatabase } from '@db/database'
import { createId } from '@domain/ids'
import type {
  StrengthGoal,
  NutritionGoal,
  NutritionTarget,
  NutritionTargetValues,
  ApiKeyIntegrationSettings,
  AppLanguage,
  IntegrationConnectionStatus,
  HistorySortMode,
  ProgressionExperienceLevel,
  UserSettings,
  WeightUnit,
  WorkoutAutofillMode,
} from '@shared-types/app'

export type NutritionGoalInput = Omit<NutritionGoal, 'createdAt' | 'updatedAt'>

const defaultNutritionTargets: NutritionTargetValues = {
  calories: 0,
  proteinGrams: 0,
  carbohydrateGrams: 0,
  fatGrams: 0,
}

export type SettingsRepository = {
  ensureSettings(): Promise<UserSettings>
  getSettings(): Promise<UserSettings | undefined>
  saveNutritionTargets(targets: NutritionTargetValues): Promise<NutritionTarget>
  setStrengthGoal(
    exerciseId: string,
    goal: Omit<StrengthGoal, 'exerciseId'> | null,
  ): Promise<void>
  getNutritionGoal(): Promise<NutritionGoal | null>
  saveNutritionGoal(goal: NutritionGoalInput): Promise<NutritionGoal>
  getUsdaApiKeySettings(): Promise<ApiKeyIntegrationSettings | undefined>
  getGeminiApiKeySettings(): Promise<ApiKeyIntegrationSettings | undefined>
  saveUsdaApiKey(
    apiKey: string,
    status: IntegrationConnectionStatus,
  ): Promise<ApiKeyIntegrationSettings>
  saveGeminiApiKey(
    apiKey: string,
    status: IntegrationConnectionStatus,
  ): Promise<ApiKeyIntegrationSettings>
  updateUsdaApiKeyStatus(
    status: IntegrationConnectionStatus,
  ): Promise<ApiKeyIntegrationSettings | undefined>
  updateGeminiApiKeyStatus(
    status: IntegrationConnectionStatus,
  ): Promise<ApiKeyIntegrationSettings | undefined>
  removeUsdaApiKey(): Promise<void>
  removeGeminiApiKey(): Promise<void>
  saveTimerSettings(input: {
    timerSoundEnabled: boolean
    selectedTimerSoundId: string
    timerBannersEnabled: boolean
  }): Promise<UserSettings>
  saveDefaultRestSeconds(seconds: number | null): Promise<UserSettings>
  saveWeightUnit(unit: WeightUnit): Promise<UserSettings>
  saveRirTrackingEnabled(enabled: boolean): Promise<UserSettings>
  saveExerciseHistoryLimit(limit: number): Promise<void>
  saveWorkoutAutofillMode(mode: WorkoutAutofillMode): Promise<UserSettings>
  saveSmartProgressionExperienceLevel(
    level: ProgressionExperienceLevel,
  ): Promise<UserSettings>
  saveHistoryPreference(input: {
    sortMode: HistorySortMode
    programId: string | null
  }): Promise<UserSettings>
  saveLanguage(language: AppLanguage): Promise<UserSettings>
}

export type SettingsRepositoryTestHooks = {
  afterNutritionTargetAdded?: () => void | Promise<void>
}

export function createSettingsRepository(
  database: TrainingLogDatabase = db,
  testHooks: SettingsRepositoryTestHooks = {},
): SettingsRepository {
  async function saveApiKey(
    id: ApiKeyIntegrationSettings['id'],
    label: string,
    apiKey: string,
    status: IntegrationConnectionStatus,
  ) {
    const trimmed = apiKey.trim()
    if (!trimmed) {
      throw new Error(`${label} API key is required.`)
    }
    const now = new Date().toISOString()
    const existing = await database.apiKeyIntegrationSettings.get(id)
    const settings: ApiKeyIntegrationSettings = {
      id,
      apiKey: trimmed,
      status,
      lastTestedAt: status === 'testing' ? null : now,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }
    await database.apiKeyIntegrationSettings.put(settings)
    return settings
  }

  async function updateApiKeyStatus(
    id: ApiKeyIntegrationSettings['id'],
    status: IntegrationConnectionStatus,
  ) {
    const existing = await database.apiKeyIntegrationSettings.get(id)
    if (!existing) {
      return undefined
    }
    const now = new Date().toISOString()
    const updated: ApiKeyIntegrationSettings = {
      ...existing,
      status,
      lastTestedAt: status === 'testing' ? existing.lastTestedAt : now,
      updatedAt: now,
    }
    await database.apiKeyIntegrationSettings.put(updated)
    return updated
  }

  async function ensureSettings() {
    const existing = await database.userSettings.get('settings')
    if (existing) {
      if (
        existing.timerSoundEnabled !== undefined &&
        existing.selectedTimerSoundId &&
        existing.language &&
        existing.timerBannersEnabled !== undefined &&
        existing.rirTrackingEnabled !== undefined &&
        existing.workoutAutofillMode !== undefined &&
        existing.historySortMode !== undefined
      ) {
        return existing
      }
      const now = new Date().toISOString()
      const upgraded: UserSettings = {
        ...existing,
        language: existing.language ?? 'en',
        timerSoundEnabled: existing.timerSoundEnabled ?? true,
        selectedTimerSoundId:
          existing.selectedTimerSoundId ?? 'rest-complete-chime',
        timerBannersEnabled: existing.timerBannersEnabled ?? true,
        rirTrackingEnabled: existing.rirTrackingEnabled ?? false,
        workoutAutofillMode: existing.workoutAutofillMode ?? 'history_copy',
        historySortMode: existing.historySortMode ?? 'recent',
        historyProgramId: existing.historyProgramId ?? null,
        updatedAt: now,
      }
      await database.userSettings.put(upgraded)
      return upgraded
    }

    const now = new Date().toISOString()
    const settings: UserSettings = {
      id: 'settings',
      language: 'en',
      weightUnit: 'lb',
      energyUnit: 'kcal',
      nutritionTargets: defaultNutritionTargets,
      timerSoundEnabled: true,
      selectedTimerSoundId: 'rest-complete-chime',
      timerBannersEnabled: true,
      rirTrackingEnabled: false,
      workoutAutofillMode: 'history_copy',
      historySortMode: 'recent',
      historyProgramId: null,
      createdAt: now,
      updatedAt: now,
    }

    await database.userSettings.put(settings)
    return settings
  }

  return {
    ensureSettings,

    getSettings() {
      return database.userSettings.get('settings')
    },

    async saveNutritionTargets(targets) {
      const now = new Date().toISOString()
      const target: NutritionTarget = {
        id: createId(),
        ...targets,
        createdAt: now,
        updatedAt: now,
      }

      await database.transaction(
        'rw',
        database.userSettings,
        database.nutritionTargets,
        async () => {
          const settings = await ensureSettings()
          await database.nutritionTargets.add(target)
          await testHooks.afterNutritionTargetAdded?.()
          await database.userSettings.put({
            ...settings,
            nutritionTargets: targets,
            updatedAt: now,
          })
        },
      )

      return target
    },

    async setStrengthGoal(exerciseId, goal) {
      if (
        !exerciseId ||
        (goal && (!Number.isFinite(goal.targetLb) || goal.targetLb <= 0))
      )
        throw new Error('Invalid strength goal')
      await database.transaction('rw', database.userSettings, async () => {
        const settings = await ensureSettings()
        const strengthGoals = (settings.strengthGoals ?? []).filter(
          (g) => g.exerciseId !== exerciseId,
        )
        if (goal) strengthGoals.push({ ...goal, exerciseId })
        await database.userSettings.put({
          ...settings,
          strengthGoals,
          updatedAt: new Date().toISOString(),
        })
      })
    },
    async getNutritionGoal() {
      const settings = await database.userSettings.get('settings')
      return settings?.nutritionGoal ?? null
    },

    async saveNutritionGoal(goal) {
      const now = new Date().toISOString()
      return database.transaction('rw', database.userSettings, async () => {
        const settings = await ensureSettings()
        const stored: NutritionGoal = {
          ...goal,
          createdAt: settings.nutritionGoal?.createdAt ?? now,
          updatedAt: now,
        }
        await database.userSettings.put({
          ...settings,
          nutritionGoal: stored,
          updatedAt: now,
        })
        return stored
      })
    },

    getUsdaApiKeySettings() {
      return database.apiKeyIntegrationSettings.get('usda_fooddata_central')
    },

    getGeminiApiKeySettings() {
      return database.apiKeyIntegrationSettings.get('google_gemini')
    },

    saveUsdaApiKey(apiKey, status) {
      return saveApiKey('usda_fooddata_central', 'USDA', apiKey, status)
    },

    saveGeminiApiKey(apiKey, status) {
      return saveApiKey('google_gemini', 'Gemini', apiKey, status)
    },

    updateUsdaApiKeyStatus(status) {
      return updateApiKeyStatus('usda_fooddata_central', status)
    },

    updateGeminiApiKeyStatus(status) {
      return updateApiKeyStatus('google_gemini', status)
    },

    removeUsdaApiKey() {
      return database.apiKeyIntegrationSettings.delete('usda_fooddata_central')
    },

    removeGeminiApiKey() {
      return database.apiKeyIntegrationSettings.delete('google_gemini')
    },

    async saveTimerSettings(input) {
      const settings = await ensureSettings()
      const now = new Date().toISOString()
      const updated: UserSettings = {
        ...settings,
        timerSoundEnabled: input.timerSoundEnabled,
        selectedTimerSoundId: input.selectedTimerSoundId,
        timerBannersEnabled: input.timerBannersEnabled,
        updatedAt: now,
      }
      await database.userSettings.put(updated)
      return updated
    },

    async saveDefaultRestSeconds(seconds) {
      const settings = await ensureSettings()
      const now = new Date().toISOString()
      const normalized =
        seconds === null || !Number.isFinite(seconds) || seconds <= 0
          ? undefined
          : Math.round(seconds)
      const updated: UserSettings = {
        ...settings,
        defaultRestSeconds: normalized,
        updatedAt: now,
      }
      await database.userSettings.put(updated)
      return updated
    },

    async saveWeightUnit(unit) {
      const settings = await ensureSettings()
      const now = new Date().toISOString()
      const updated: UserSettings = {
        ...settings,
        weightUnit: unit,
        updatedAt: now,
      }
      await database.userSettings.put(updated)
      return updated
    },

    async saveRirTrackingEnabled(enabled) {
      const settings = await ensureSettings()
      const now = new Date().toISOString()
      const updated: UserSettings = {
        ...settings,
        rirTrackingEnabled: enabled,
        updatedAt: now,
      }
      await database.userSettings.put(updated)
      return updated
    },

    async saveExerciseHistoryLimit(limit) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 10)
        throw new Error('Choose 1 to 10 sessions.')
      const settings = await ensureSettings()
      await database.userSettings.update(settings.id, {
        exerciseHistoryLimit: limit,
        updatedAt: new Date().toISOString(),
      })
    },

    async saveWorkoutAutofillMode(mode) {
      const settings = await ensureSettings()
      const now = new Date().toISOString()
      const updated: UserSettings = {
        ...settings,
        workoutAutofillMode: mode,
        updatedAt: now,
      }
      await database.userSettings.put(updated)
      return updated
    },

    async saveSmartProgressionExperienceLevel(level) {
      const settings = await ensureSettings()
      const now = new Date().toISOString()
      const updated: UserSettings = {
        ...settings,
        smartProgressionBaselineLevel: level,
        smartProgressionExperiencePrompted: true,
        updatedAt: now,
      }
      await database.userSettings.put(updated)
      return updated
    },

    async saveHistoryPreference(input) {
      const settings = await ensureSettings()
      const now = new Date().toISOString()
      const updated: UserSettings = {
        ...settings,
        historySortMode: input.sortMode,
        historyProgramId: input.programId,
        updatedAt: now,
      }
      await database.userSettings.put(updated)
      return updated
    },

    async saveLanguage(language) {
      const settings = await ensureSettings()
      const now = new Date().toISOString()
      const updated: UserSettings = {
        ...settings,
        language,
        updatedAt: now,
      }
      await database.userSettings.put(updated)
      return updated
    },
  }
}

export const settingsRepository = createSettingsRepository()
