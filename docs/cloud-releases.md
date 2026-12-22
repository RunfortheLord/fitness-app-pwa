# Vigorune from a phone

Open Codex Cloud with RunfortheLord/fitness-app-pwa. Choose the dev branch for
feature work. From a fresh cloud checkout use Node 24 and run
`bash scripts/cloud-setup.sh`. Use the normal GitHub checks if the task does
not have browser binaries. Do not copy personal device files, live user data,
provider keys, or a local Vercel login into the repository.

## Which version to change

| Request                                  | Branch | Vercel project             | Installed origin                              |
| ---------------------------------------- | ------ | -------------------------- | --------------------------------------------- |
| Dev, testing, or a normal edit           | dev    | fitness-app-pwa-dev-stable | https://fitness-app-pwa-dev-stable.vercel.app |
| User, stable, or approved public release | main   | fitness-app-pwa            | https://fitness-app-pwa-eight.vercel.app      |

## Change dev

1. Fetch the latest refs. Base the task branch on origin/dev. Keep all existing
   dev work including Friends. If the cloud checkout opened on main, create
   the task branch from origin/dev before making changes.
2. Check the diff, run the checks in AGENTS.md, and open a pull request into
   dev. If the request includes deploying to dev, merge the reviewed change
   after checks pass. A pull request preview is temporary. Keep the installed
   origin stable.
3. Confirm Vercel branch tracking for the dev project, then check
   /build-info.json on the installed dev origin for the expected commit and
   Developer-Stable environment. Confirm the user build remains unchanged.
   If the branch is not connected or the build fails, report the blocker.
   Do not deploy using a personal computer or switch production projects.

## Release to users

1. Require a separate, explicit user release request. Compare the requested
   revision to main. Report the features and migrations that would ship.
   Never silently include unreleased dev features in a selective release.
2. Use a release pull request into main. Use the approved dev revision for a
   full release, or branch from main and apply only requested changes for a
   selective release. Preserve local-first storage and data compatibility.
   Test with isolated data. Run the full release gate from AGENTS.md before
   merging. Keep developer flags and development databases out of user builds.
3. Verify that the user project tracks main. Confirm the build hash and
   Production environment on the user origin after the approved merge.
   Do not move domains between projects or copy env values between them.
4. Report the commit, checks, links and any remaining device checks. For a
   rollback, identify the last known good deployment of the same project,
   obtain release approval and use Vercel rollback. Reconcile Git with an
   explicit revert after reviewing any data migrations. Never force-push.

## Selective release review

Start a release branch from the latest main and compare the approved dev pull
request with it. Apply only its reviewed changes. Use the GitHub Files changed
view to check for unrelated UI, migrations and environment flags. Record the
source revision, affected data, rollback revision and any omitted features in
the release pull request. The build checks main-bound pull requests for known
development-only Friends files and dev deployment settings. Keep that guard
in the release branch. Change the exclusions only with a reviewed feature
release. After a production-only fix, port that fix to dev separately.

## Fast start and merge safeguards

For a new task in a clean cloud workspace run `bash scripts/start-task.sh short-name` once. For an existing PR fetch its branch instead. In Codex select dev and Node 24. Use `bash scripts/cloud-setup.sh` for setup and after lockfile changes. Append `--unit-only` for browser-free edits outside CI. Cache npm downloads, never credentials or mutable test data.

Run `npm test -- src/domain` for domain edits or the affected suite. Open a PR to dev. Review changed files, migrations and flags. Require the latest Validate and both Vercel results and smoke-test the intended preview with fixtures. For high risk or production require the full gate before merge.

Enable native auto-merge per explicitly authorized dev PR only when enforced rules require current independent approval, up-to-date checks and preview success. Never bypass conflicts or failed, missing or stale checks. Otherwise merge only after manual review and verification. Record the result per [handoff](handoff.md).

Test updates on the same installed origin with disposable data. Start a workout, deploy, resume online, confirm no mid-session reload, finish and accept the update and verify progress, authentication and offline reopen. Never clear storage, uninstall or reverse migrations as a rollback.
