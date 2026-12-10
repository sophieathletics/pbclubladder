# Local test suites

End-to-end checks against a local copy of the site (never the live one).

1. Local database `pbcl_local_test`, schema pushed from `lib/db` with drizzle-kit.
2. Start the API on port 4599 (`NODE_ENV=production` for the suites that read the email log:
   score, removed, wl, club; `development` for the others).
3. `LOCAL_TEST_PW=... LOG=<api log file> node scripts/local-tests/<suite>.mjs`

Suites: v2 (MLP sign-up, waiting list, paid, forfeits, withdrawal), fa (players looking for a team),
demo, preview (View as), demoseason, score, removed, wl (weekly ladder cap), club (address, logo,
schedule email), sec (privacy, captain rights, double submissions).
