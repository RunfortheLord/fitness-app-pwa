# Where to edit

- Follow routes in src/app and UI in src/pages, src/features and src/components.
- Keep calculations in src/domain. Start workout persistence at src/repositories/workoutRepository.ts and migrations at src/db.
- See src/services/backupService.ts for file compatibility and cloudSyncService.ts for snapshots. Read docs/CLOUD_SYNC.md for Supabase changes and docs/friends-dev.md only for dev social work.
- For PWA changes inspect vite.config.ts and the README update procedure. For release identity see scripts/write-build-info.mjs.
- Use adjacent Vitest tests and e2e/ Playwright specs. Search docs/DECISIONS.md by topic.
