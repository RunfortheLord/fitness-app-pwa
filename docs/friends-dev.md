# Friends on developer-stable

Friends uses Supabase Auth and a separate dev database. The Training library and workout history remain on the device. Posting sends a snapshot of the preview to the selected friends. The activity feed loads up to 100 posts at a time. Older posts can also be opened or revoked using their direct links.

## Set up an isolated backend

1. Compare the Supabase project for developer-stable with the one for the regular production PWA before deploying. Confirm both dev Auth and dev server-side Supabase settings point to the isolated project.
2. Apply the existing Supabase schema if this is a fresh project, then run `db/supabase/migrations/20261201-friends.sql` on the isolated database. Configure dev authentication with the dev app origin.
3. Set the existing dev Supabase environment variables. Set `VITE_FRIENDS_BACKEND_URL` to the same verified URL as dev `VITE_SUPABASE_URL`. The Friends client stays disconnected when the URLs differ or this setting is absent.
4. Run the application checks and the rollback-only `db/supabase/tests/friends-access.sql` in a disposable database. Deploy with `npm run deploy:dev-stable` after the checks pass. The dev flag is set by that command.

## Sharing behavior

- A crossed request stays pending until the original recipient accepts.
- The audience is captured when the post is published. Removing a friend or blocking an account removes the grants associated with that friendship. Reconnecting does not restore them.
- Share all packages saved and current programs, workout templates, estimated 1RM records, and completed lifting history. Workout templates taken from a periodized program use its first-week prescriptions. Sharing an individual workout day uses the prescriptions displayed for that day.
- Copies use new Training IDs and preserve editable program prescriptions. A copied periodized program starts on the copy date. Workout notes and the sender’s schedule dates are omitted from the snapshot.
- The service uses the existing Supabase account deletion path. The Friends tables remove owned profiles and posts, plus associated relationships and grants, when the Auth account is deleted.
