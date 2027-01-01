import { useLiveQuery } from 'dexie-react-hooks'
import { settingsRepository } from '@repositories/settingsRepository'

export function useLiftGoal(id?: string) {
  return useLiveQuery(
    async () =>
      (await settingsRepository.getSettings())?.strengthGoals?.find(
        (g) => g.exerciseId === id,
      ),
    [id],
  )
}
