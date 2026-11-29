# A deleted account's tokens kept working (2026-11-29)

Found on 2026-11-22 while building the geocaches API
(`docs/security/coalition-caches-2026-11-22.md`, "Found on the way") and
recorded then in `KNOWN_LIMITATIONS.md`; fixed here.

## Found

-   **An access token outlives its account.** It is a signed JWT, valid for
    up to 24 hours whatever happens to the account. Confirming an account
    deletion revoked only the token that made the request
    (`routes/auth.ts`, reason `account_deleted`). A token held by another
    device kept working: checked on 2026-11-22, it still created a
    mutual-aid post after the deletion. Data written that way belongs to no
    account, so no later deletion erases it.
-   **Even that one revocation did not last.** `revoked_sessions.user_id`
    references the account with `ON DELETE CASCADE` (migration 007), so in
    Postgres the account's revocation rows, the per-token ones and the
    "log out everywhere" cutoff, are deleted with it. Running processes kept
    refusing from memory; after a restart nothing did. In Postgres mode the
    revocation the confirm route writes comes after the account is gone, so
    it could not be stored at all.

## Done

-   **The deletion itself is remembered** in a new table, `deleted_accounts`
    (migration 107): the account's id, when it was deleted, and when the
    record expires, 25 hours later, the longest an access token can live
    (`USER_TOKEN_CUTOFF_TTL_MS`). No foreign key, so it survives the account.
    `confirmAccountDeletion` writes it just before deleting the account.
-   **Every request checks it.** `authMiddleware` refuses any token whose
    account is in that table (401), before anything else looks at the token.
    That covers every route, every device and every API process (the write
    reaches the other processes like any other), and it survives a restart.
-   **It is pruned** with the other expired auth rows, hourly
    (`runAuthRowsPrune`).
-   The cache and consent routes keep their own stricter check that the
    account exists.

## Decided here

-   **Why not refuse every token whose account does not exist?** That is
    the simpler rule, and it would also cover an account removed directly in
    the database. It was tried: 283 of the API's 2,332 tests, in 52 files,
    sign tokens for accounts they never create. Changing them is its own
    piece of work; the table closes the hole without it.
-   **What is kept about a deleted account:** its id, for 25 hours. Nothing
    else, and nothing that says who it was.

## Still true

-   **An account row deleted by hand in the database** leaves its tokens
    valid until they expire: nothing writes the record. Delete accounts
    through the API.
-   **Registration roll-backs** (an account removed because sign-up failed
    half-way) write no record; no token was issued for them.
-   The Matrix account and its access tokens are the homeserver's and are
    not touched by this.

## Checked

-   `test/deleted-account-tokens.integration.test.ts` (3):
    -   over HTTP, two devices on one account: after one confirms the
        deletion, both tokens get 401 on a write and a read, nothing is
        written, and another account is unaffected. Against the previous
        code the second device's write returns 201.
    -   the record refuses nobody once expired, and is pruned then, not
        before.
    -   against an in-process Postgres (PGlite, all migrations applied): after
        the deletion `revoked_sessions` holds no row for the account and
        `deleted_accounts` holds one; a new store hydrating from the same
        database no longer knows the revoked token or the cutoff, and still
        refuses the account; the prune deletes the row from the database
        only once it has expired.
-   `test/deleted-account-tokens-file.integration.test.ts` (1): the same
    across a restart of the file store, the default mode.
-   Store wiring: `postgres-store` (162 tables), `store-spec-coverage`,
    `pg-writer-targeted`, `auth-rows-prune`.
-   A mutation pass of 16 mutants (the middleware check, the call in the
    deletion, the expiry, the prune and its schedule, the Postgres and file
    writes, hydration, a cascading foreign key on the new table): each fails
    a test. The first run of it left one alive, the condition of the Postgres
    prune, which no test had looked at; the restart test now does.
