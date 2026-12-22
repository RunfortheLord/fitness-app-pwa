export class CloudConflictError extends Error {
  constructor() {
    super(
      'Another device changed the cloud backup. Reload Settings and review it before replacing it. Your local data is unchanged.',
    )
  }
}
