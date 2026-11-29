# Known Limitations — Beta

This document is for open-source beta testers. It lists features that are
intentionally incomplete or scope-deferred for the beta milestone, so you
can avoid filing duplicate reports and know which gaps are already on the
roadmap.

For the closed-state launch-gap register see
[`docs/audits/production_readiness_2026_05.md`](docs/audits/production_readiness_2026_05.md).
For forward sequencing see
[`docs/architecture/deferred-bodies-schedule-2026-05-01.md`](docs/architecture/deferred-bodies-schedule-2026-05-01.md).
For the source-of-truth triage with tier/owner detail see
[`docs/audits/unfinished_items_review_2026_05.md`](docs/audits/unfinished_items_review_2026_05.md).

---

## Feature gaps (in-product)

### Livestream den chat overlay

-   **Where:** `/live/:streamId` viewer
    (`apps/blackout-client/src/app/features/streams/LivestreamViewer.tsx`)
-   **State:** Viewer, Owncast embed, TipButton, an "Open full den" deep-link
    CTA, and the embedded den chat all ship. A stream→den association is part
    of `StreamRecord.denId` and round-trips through
    `PUT /v1/streaming/streams/:streamId/metadata`. The embedded chat (the
    associated Matrix den mounted in-page below the player) is lazy-loaded via
    `EmbeddedDenChat` whenever the stream has a `denId`; the deep link remains
    as the "open full den" path. The Workstream D media-player polish (playback
    speed + volume controls) shipped 2026-07-12; any further overlay work rides
    with the Phase 5 LiveKit runtime binding.

### Playbook Q1 icons

-   **Where:** Q1 ("How many of us are in this den?") in the playbook
    picker (`apps/blackout-client/src/app/features/playbook/picker/QuestionSize.tsx`)
-   **State:** Renders without bespoke iconography.
-   **Blocker:** Design delivery of solarpunk SVGs at
    `public/res/svg/playbook/q1-size-{trio|small|medium|constellation}.svg`.
    The component already accepts a `leadingIcon` prop, so this is a
    drop-in once assets land.

### Marketplace integrations

-   **Real integration:** Freeblackmarket (FBM).
    -   Production-ready when `FREEBLACKMARKET_API_KEY` and
        `FREEBLACKMARKET_WEBHOOK_SECRET` are set. Falls back to an in-memory
        stub when `FREEBLACKMARKET_STUB=1`.
    -   Endpoint paths are built as `FREEBLACKMARKET_API_PREFIX` + resource,
        defaulting to `/v1/integrations/blackout/commerce` — FBM's integration
        surface, the only mount that works against a real FBM. The var exists
        as an override if FBM ever moves the mount; a path inside
        `FREEBLACKMARKET_BASE_URL` is discarded by URL resolution.
    -   Set `FREEBLACKMARKET_ENABLED=false` to opt out entirely.
    -   **Webhook replay window (2026-10-25):** FBM signs its deliveries over
        the body alone, so a captured delivery verifies forever and only the
        event-id de-dupe (which now acknowledges a processed event before any
        handler runs, for every event family) stands between it and a replay.
        Blackout accepts a timestamped form (`x-fbm-timestamp`, signature over
        `<timestamp>.<body>`, 300-second window) and will refuse the body-only
        form once the operator sets `FREEBLACKMARKET_WEBHOOK_REQUIRE_TIMESTAMP=1`
        — which needs FBM to send the header first
        (`docs/contracts/freeblackmarket-integration-work-order.md` §1).
    -   Settings -> Subscriptions "Manage billing on Free Black Market"
        (2026-10-06) depends on FBM's manage-session endpoint, which FBM is
        building in parallel. Until it is live and `FBM_MANAGE_SESSION_ENABLED`
        is set, `POST /v1/subscriptions/manage-session` answers 503 and the
        section (client flag `accountSubscriptions`, default off) says billing
        management is not available yet. Changes made on the FBM page reach
        Blackout by webhook, so the Blackout screen can lag behind them.
        Comped and gifted access is local to Blackout and is not shown on FBM.
        The button is hidden on iOS outside the US. On the Tauri desktop shell
        (2026-10-06) external purchase and billing links go to the system
        browser through `tauri-plugin-opener`, scoped to `https://*` in
        `blackout-desktop/src-tauri/capabilities/default.json`; if the plugin
        refuses, the client falls back to `window.open` and the screen still
        shows the link. That shell is compile-checked (`cargo check --locked`)
        but has not been exercised in a running desktop build.
-   **Desktop shell build:** until 2026-10-06 `blackout-desktop` did not
    compile on `develop` (an autostart argument type and the global-shortcut
    plugin's changed `register` API), unnoticed because the desktop release
    workflow, `.github/workflows/blackout-desktop-tauri.yml`, built the app
    only on pushes to `main`, on tags and on dispatch (on pull requests, to
    `main` only, it ran just a notification harness). Both are fixed. Since
    2026-11-02 that workflow's release jobs run only on pushed tags, and
    since 2026-11-08 only on `release-*` tags (not `v*`: `release.yml`'s
    release holds hundreds of files, and
    `tauri-action` reads one page of a release's assets, so a draft shared
    with it could lose `latest.json`), upload into a draft release and leave
    publishing to a person (each build leg stops unless the release is still
    a draft just before it builds, but a draft published while a leg builds
    still gets that leg's files). That holds for a tag on a commit that has
    this version of the workflow: GitHub runs the file as it is at the tagged
    commit, so a tag on an older commit, or a dispatch of an older branch,
    runs a version set to publish a non-draft release on its own, which today
    stops only by accident: at the placeholder updater public key on every
    such commit, and earlier, at the invalid bundle category, on those that
    still have it
    (`docs/operations/wrapper-build-and-release.md`, step 2). Its
    notification harness still runs on pull requests to `main`, a branch that
    does not exist. It has never run, and
    it does not run on `develop` pull requests. Also since
    2026-11-02 a build-only check,
    `.github/workflows/blackout-desktop-build-check.yml`, builds unsigned
    bundles on Linux, macOS and Windows for `develop` pull requests that
    change the desktop app, the lockfile, the workspace manifests, the
    client's build configuration or its desktop bridge
    (`apps/blackout-client/src/platform`). Its first run, 41461043012,
    found that the client did not build on the macOS and Windows runners,
    because two files in one directory had names that, without the
    extension, differed only by case (`toolbag.ts` beside `ToolBag.tsx`;
    fixed in `9eab8c9`). So it would not have built on a developer machine
    with a case-insensitive filesystem either (Windows, and macOS by
    default), though none was tried. The next run, 41461856327, passed on
    all three. The bundles were built, not started, and the macOS leg
    builds aarch64 only, as does the release's (on 2026-11-02 the operator
    chose not to add an x86_64 leg yet). `ci.yml`'s deployment-readiness
    job now also fails on any pull request whose tree has two such names
    (`tools/ci/check-duplicate-paths.mjs` compares names without the last
    extension, ignoring case, a name against a sibling's name without its
    last extension, as `foo.css` beside `Foo.css.ts`, and two directories
    whose paths differ only by case, which such a filesystem merges). A
    pull request
    that changes the client
    anywhere else is still built only on Linux (by `ci.yml`), so any other
    break that shows only in the desktop shell or on a case-insensitive
    filesystem can still land unseen until a release.
-   **Placeholder integrations:** Blamazon, MayhemMarketplaze, AntinAmazon
    (`packages/api/src/integrations/marketplace/{blamazon,mayhemMarketplaze,antinAmazon}.ts`).
    -   These are wired as registered providers but return empty catalogs,
        throw on checkout, and reject webhook verification. They default to
        **disabled** via their `*_ENABLED` env vars; do not enable them in
        production until real adapters are implemented.

### Notification click-to-room routing

-   The notification subsystem ships across web/mobile/desktop. The in-app
    routing handler (notification tap / deep link → room) is implemented in
    `NativeBridgeListener` and unit-tested
    (`apps/blackout-client/tests/unit/platform/NativeBridgeListener.test.tsx`);
    full end-to-end coverage on real Capacitor/Tauri builds is still pending.
-   **Thread-level deep routing is now wired client-side.**
    `NotificationInteractedEvent` carries an optional `threadRootEventId`; the
    mobile push handler forwards `thread_root_event_id` when present;
    `NativeBridgeListener` routes to a `?thread=&event=` target; and
    `CommunitiesRoute` hydrates `activeThreadRootIdAtom` from `?thread=` so the
    thread panel opens on that root (mirrors the existing `?event=` jump). The
    remaining end-to-end gap is the **Sygnal push gateway emitting the thread id
    in the FCM/APNs payload** (homeserver-config); until then mobile taps still
    arrive with `room_id` only and fall back to room-level routing. Manual
    reports welcome.

### New canopy and den defaults (2026-10-18)

-   **Where:** the one table in
    `apps/blackout-client/src/app/components/create-room/newRoomDefaults.ts`,
    asked by the New canopy form, the New den form, the playbook reveal,
    `createDenInCanopy` (voice, forum, stage, announcement and
    category-menu dens), categories and Coliseum discussion dens. The Black
    Mask chat panel's New screens (2026-10-23) use the same two forms.
-   **State:** in the Blackout app a new canopy, a den with no canopy and a
    den inside a public canopy start **public and not end-to-end encrypted**;
    a den inside a canopy that is not public starts restricted to that canopy
    and encrypted; a public canopy is listed in the Blackout canopy directory
    and any other canopy only when "List in the Blackout directory" is turned
    on (off by default). The Black Mask chat panel starts a canopy private
    wherever it is made, inside another canopy too, and a den private or,
    inside a canopy, restricted to that canopy's members, and encrypted.
    `VITE_BLACKOUT_NEW_ROOM_DEFAULT=private` at build time makes the app
    start private too. The access chooser is at the top of both forms
    and says what each choice means; the playbook reveal, which has no
    chooser, says in one sentence what it is about to plant.
-   **Not enforced anywhere but the client.** The homeserver accepts whatever
    join rule a client sends, and `POST /v1/discovery/index/canopies` accepts
    a listing from any admin of the canopy (the power level needed to change
    its power levels, read from the homeserver) without checking the canopy's
    join rule; a modified client can list a private canopy its account
    administers, or make a public one. If the API cannot check the canopy on
    the homeserver, the listing is refused and the app says the canopy was
    created but not listed. A listing toggle for an existing canopy (space
    settings), and re-listing or un-listing when a canopy's join rule changes
    later, are not built: a canopy created private and later made public stays
    unlisted until one of its admins lists it, and one created public stays
    listed after being made private.
-   **The homeserver's encryption backstop keys on the preset, not on the
    join rule.** `encryption_enabled_by_default_for_room_type: invite` (both
    in-repo homeserver templates) makes Synapse add `m.room.encryption` to
    every room created with the `private_chat` preset, after whatever
    `initial_state` the client sent, and a request that names no preset is
    `private_chat`. So the client names `public_chat` for a Public canopy,
    den or category and `private_chat` for the rest
    (`createRoomPreset` in `components/create-room/utils.ts`); without that,
    a Public den would be encrypted on those homeservers while the chooser
    said it was not. `public_chat` also changes two things, both the standard
    shape of a Matrix room anyone can join: the room gets no
    `m.room.guest_access: can_join` event, and the power level needed to
    invite stays at the default 50 (`private_chat` sets it to 0), so an
    ordinary member of a Public canopy or den cannot send invites; the
    creator and moderators can. Rooms created before 2026-10-18 named no
    preset, so a Public den made then may carry a server-added encryption
    event; a canopy or category created `private_chat` gets one too (the
    client never asks for encryption on a space, but the backstop has no
    space exemption; harmless, nothing is ever sent in a space).
-   **An unlisted canopy loses canopy-scoped features.** The API gates voice
    rooms (`routes/voice.ts`) and app installs (`services/apps.ts`) on the
    directory entry (`hasCanopy`), so a private canopy created with the toggle
    off cannot have them until it is listed; the toggle says so.
-   **The panel makes rooms it cannot invite to.** The panel has New canopy
    and New den screens but no invite screen, so people join a private
    canopy or den made there by invitation, sent from Blackout; the screens
    say so. The panel offers a den or canopy inside a canopy only when the
    canopy's power levels let the signed-in user add rooms to it, the rule
    the homeserver enforces; that check is the client's reading of the
    room's state, and the homeserver's refusal remains the backstop.
-   **Dens made before 2026-10-18** by the voice/forum/stage/announcement
    controls, the category menu, the Discord import or the Coliseum were
    invite-only by homeserver preset, not restricted to their canopy as the
    invitations service's comments assumed; categories were invite-only too.
    They keep those rules, and those rules count for what is made inside
    them: a den made by those controls follows the most private space between
    it and the top of its canopy (`resolveCanopy` in
    `features/canopy/denKind.ts`), so a new den inside one of those older
    invite-only categories in a public canopy starts restricted to the
    category and the canopy, and encrypted, rather than public. Making the
    category public (its join rule) makes new dens in it public again. Invite
    redemption admits the redeemer to the den's immediate parent and then to
    the den, which works for restricted dens and is unchanged for invite-only
    ones.
-   **Playbook dens:** the "Hearth" playbook (no governance features) used to
    plant a private, plaintext den; it now follows the table like every other
    playbook (encrypted whenever the den is not public).

### Black Mask chat panel (`/embed`)

-   **Where:** `apps/blackout-client/src/app/features/black-mask-embed/`;
    spec and status in `docs/black-mask-chat-panel-and-account-link.md`.
-   **State:** built, not deployed. Shows canopies, text dens and DMs with
    unread indicators (on by default), and creates canopies and dens
    (`EmbedNew.tsx`, shipped 2026-10-24 in PR #965) with the defaults in "New
    canopy and den defaults" above. Framing is off unless the operator sets
    `BLACK_MASK_FRAME_ANCESTORS` on the web client container.
-   **Not there yet:**
    -   push notifications;
    -   account linking (B4/B5);
    -   any check of external links (B6): links open in a new tab unchecked;
    -   single sign-on inside the panel (it would redirect the frame);
    -   voice, stage and forum dens (they open in a normal Blackout tab).
-   **Session length (B3) is off by default, behind three switches.** In a
    web client built with `VITE_BLACKOUT_PANEL_SESSION_LENGTHS` on, signing in
    to the panel asks how long the session lasts (1 hour, 1 day, 7 days, 30
    days or until you sign out; nothing preselected), and the panel gets a
    Sign out button. No build in this repository sets it, so today the panel
    signs in as before, with no choice and no Sign out button. The timed
    lengths are offered only when, in addition, the homeserver runs the
    `blackout_runtime` module with `session_lengths_enabled: true` **and** the
    API has `BLACKOUT_SESSION_LENGTHS=1` with its migration 100; no in-repo
    deployment sets either. With all three on, the servers end the session at
    the chosen time even if the panel is closed. Not ended with it: a Matrix
    OpenID token minted before the end (it lasts up to an hour, and
    lk-jwt-service trades it for LiveKit tokens), API tokens that a modified
    client got by exchanging its Matrix token before the length was set
    (nothing ties them to the session's end), and what the session did while
    valid. The panel's Sign out does not end an API refresh token that a
    modified client kept from the exchange: it keeps working after Sign out,
    up to the session end, or, for "Until I sign out", for as long as it is
    refreshed at least once every 30 days. Until the sweep deletes the device
    (60 seconds by default), an ended token is still accepted by Synapse's
    `/logout` and `/logout/all`, which signs out every device of the account.
    Local stores are deleted when the panel next runs, not while the browser
    is closed. Never offered under MAS (MSC3861).
    Details: `docs/black-mask-chat-panel-and-account-link.md` section 3.
-   **With that client switch on, the panel has its own session.** It never
    reuses a Blackout tab's session, so someone signed in to Blackout signs in
    again in the panel, as a separate device; older encrypted messages are not
    readable there (BO-1). Signing out of Blackout in a tab does not sign
    the panel out; the panel's own Sign out button does. With the switch off
    (the default) the panel uses the full app's storage names, as before B3,
    so whether it shares a tab's session depends on the browser's storage
    partitioning for extension frames, which has not been checked.
-   **Only the `apps/blackout-client/Dockerfile` image implements the
    allow-list.** On that image nothing can be framed until
    `BLACK_MASK_FRAME_ANCESTORS` is set on its container (and the container
    recreated), with or without the front proxies. Since 2026-10-11 the
    `infra/nginx` and single-server-baseline proxies pass that image's panel
    policy through on `/embed` and keep blocking framing on every other HTTPS
    response from the web client's host; neither proxy change is deployed. Other images and
    hosts do not implement the allow-list, and some leave the panel open: the
    `blackout-web` image sends no framing header on `/embed` (nor on `/` and
    `/index.html`), so any site can frame those pages there, and Railway,
    Vercel and Netlify send no framing headers at all.
-   **Firefox:** extension origins are per-install, so a fixed allow-list
    cannot name the Firefox extension.
-   **Unverified:** the signed-in panel against a deployed homeserver, and the
    panel inside a real extension. Session lengths were run end to end only
    against a homeserver started locally from this repository, before the
    client switch existed. The homeserver's tests
    (`tests/blackout_runtime/test_session_length.py`) run only by hand: CI runs
    no `apps/blackout-server` tests, so a regression in
    `blackout_runtime/session_length.py` would merge green.
    Framing through the front proxies was checked with nginx (1.24.0 locally,
    1.27.5 and 1.22.1 in containers) and Chromium only, not on a deployed host
    or through Cloudflare.

### Panic wipe (2026-10-26)

-   **Where:** Settings → Help & advanced → Panic wipe
    (`apps/blackout-client/src/app/features/panic/`).
-   **It removes only some localStorage entries:** unsent drafts, the list of
    burner identities and the account to go back to from one, saved
    steganography passphrases and settings, the data-broker deletion details,
    ephemeral-drop view counts and reading positions. Until 2026-10-26 its
    screen said it cleared the "sensitive data this app stores on this
    device", which it never did; the screen now lists what it removes and
    what stays.
-   **What stays:** the Matrix client's IndexedDB stores, which hold this
    device's copy of your rooms and recent messages and the encryption keys
    that decrypt your messages (the app does not encrypt these stores:
    `initRustCrypto` is called without a storage key or password); the
    original videos in the device's video vault; the release-key store
    (private release keys and the list of people compared with, see Release
    keys below) unless its option is ticked; and everything else the app
    keeps in localStorage, such as settings, per-room notification choices,
    recent reactions and GIFs, saved homeservers and the Matrix client's own
    entries.
-   **"Also delete release keys from this device"** is off by default. Ticked,
    it deletes every account's release keys and comparisons on the device, and
    the screen says first that without a recovery file they are gone for good.
    If that deletion fails, the screen says so and does not reload.
-   **"Also forget this device's sign-ins"** (labelled "Also sign out" until
    2026-10-26) removes the stored session of every account on the device,
    burner identities included, and the Blackout API token, so the app opens
    on the sign-in screen. It sends nothing to the homeserver: those sessions
    are not ended there, and they stay on the account's list of sessions.
-   **Not a forensic wipe:** the browser deletes the entries, but their data
    may stay on the disk. Forensic imaging of a seized device (adversary A10)
    is out of scope in [`THREAT_MODEL.md`](THREAT_MODEL.md).

### Scheduled messages

-   **Where:** the composer's "Scheduled send preset"
    (`apps/blackout-client/src/app/features/room/MessageComposer.tsx`) and
    `POST /v1/scheduled-messages` (`packages/api/src/routes/scheduledMessages.ts`).
-   **State:** A scheduled message is sent later by the Blackout bot, which
    cannot encrypt. The API stores the text as plaintext until it is sent, then
    clears it. Scheduling is refused in encrypted rooms, in rooms you are not in
    or may not post in, and in rooms the bot is not in; the bot checks the same
    things again right before sending (`packages/api/src/services/botPostingGate.ts`).
    Most private dens are encrypted, and the bot joins canopies rather than
    dens, so scheduling is not available in most dens.
-   **Not there yet:** you cannot see or cancel a scheduled message in the app.
    A message that cannot be delivered is dropped after 5 attempts without
    notice, and one refused at send time (you left the room, or it became
    encrypted) is dropped without notice too. A message the server reaches
    more than 15 minutes (by default) after its time, after an outage for
    example, is not sent late: it ends as failed (`expired_overdue`) with its
    text cleared, also without notice, and only your data export shows it.
    Messages are sent by the one server process that runs the API's
    background loops (in `deploy/docker/production`, the `worker` service);
    while none runs, nothing is sent.

### Deleting your account

-   **Where:** Settings → Privacy & data → Delete your account
    (`apps/blackout-client/src/app/features/settings/DataRetentionSection.tsx`);
    `POST /v1/auth/account/delete/request` and `/confirm`.
-   **State:** Deleting your Blackout account removes the account, its sessions
    and linked services, and cancels and erases your unsent scheduled messages.
    It removes the release keys you published (their public halves); the
    private keys on your devices and in your recovery files stay until you
    remove them. It does not yet deactivate your Matrix account, and your
    messages stay in rooms. If an anonymous sign-up used an invitation, the
    record tying that invitation to your Matrix account is removed too. Where
    the inviter's list of who joined through their link includes you, that
    entry stays, showing an internal id where your name was.

### Dead-man's switch (experimental)

-   **Where:** the Deadman Switch panel at `/deadman`
    (`apps/blackout-client/src/app/features/deadman/`) and the API's
    `/v1/deadman` routes (`packages/api/src/modules/deadman.ts`). The panel
    is shown to every account by default (client flag `deadman`).
-   **State (2026-10-26):** you can check in and cancel the switches you
    have, from the app or the API. You cannot arm a new one: the API refuses
    every arm (409 `arming_unavailable`) until Blackout can release a message
    to the people you name, which
    [`docs/security/deadman-release-design-2026-10-24.md`](docs/security/deadman-release-design-2026-10-24.md)
    plans. When an existing switch fires, Blackout does not notify anyone or
    post anything: the switch only changes status to `triggered`. Do not rely
    on it for your safety.
-   The switches that exist were armed through the API before this. Their
    payload is whatever was sent: the server never decrypts it and cannot
    tell whether it is ciphertext. Recipients named by Blackout account id
    can read it through the API only after the switch fires; until then a
    recipient is answered exactly like anyone else and learns nothing about
    the switch. Giving recipients a key is up to you. A recipient named by
    Matrix id or room id never matches anyone.
-   Cancelling a switch removes its payload from Blackout's database; the
    switch stays in your list as cancelled. A switch cancelled before cancel
    began removing payloads still holds its payload until you cancel it again
    ("Remove message" in the panel). Deleting your account cancels your switches that
    have not fired and removes their payloads and labels; a switch that has
    already fired keeps its payload for the people it named, because a
    release is not taken back. Where the deployment keeps database backups,
    they hold a removed payload until they expire.
-   If the server reaches your switch more than 15 minutes (by default) after
    it was due, because its background loops were down, it does not fire the
    switch then: the switch goes to grace with at least 72 hours left from
    that moment, once per missed check-in, and a check-in ends that as usual.
    So an outage can delay a release by its own length plus up to 72 hours.
    The grace and triggered events the sweep records stay in the memory of
    the process that ran it, so where that is a separate worker
    (`deploy/docker/production`) the event feed does not list them; the
    switch's status and release time do show them.
-   What a switch will release, and to whom, was decided on 2026-10-24 (N2 in
    [`docs/security/deadman-and-feeds-triage-2026-10-12.md`](docs/security/deadman-and-feeds-triage-2026-10-12.md)):
    the design above. Until it ships, nothing is released and arming stays
    closed.

### Release keys (2026-10-26)

-   **Where:** Settings → Account & identity → Release keys
    (`apps/blackout-client/src/app/features/release-keys/`), and the API's
    `/v1/release-identities` routes (`packages/api/src/routes/releaseIdentities.ts`).
    Format and review:
    [`docs/security/release-identities-2026-10-26.md`](docs/security/release-identities-2026-10-26.md).
-   **What they are for:** the dead-man switch release
    ([`docs/security/deadman-release-design-2026-10-24.md`](docs/security/deadman-release-design-2026-10-24.md)),
    which is not built yet. You can create release keys, publish their public
    half, save a recovery file and compare a safety code with someone, but
    arming a switch stays closed, so nothing is encrypted for these keys yet.
-   **Lose the device, lose the keys.** The private keys live only on the
    devices that made them or loaded a recovery file, and in the recovery
    files you save. A device that is lost, reset, or whose browser deletes
    the site's data (clearing browsing data does; browsers may also evict a
    site's storage, Safari among them after a period without a visit) loses
    them, and Blackout cannot bring them back: it never had them. Creating
    new keys does not recover old ones, and everyone who compared a code
    with you has to compare again. Save a recovery file, and save a new one
    after each comparison: a file holds only the comparisons made before it
    was saved.
-   **Signing out leaves them, and so does the panic wipe unless told
    otherwise.** Signing out never removes release keys from the device, where
    any code running in the app's origin can read them; the panic wipe removes
    them only when its "Also delete release keys from this device" is ticked,
    and it is off by default. "Remove release keys from this device" removes
    them; on a device other people use, save a recovery file, then remove them
    before you sign out. Another open tab that showed them keeps them in
    memory until it is closed or reloaded (the panic wipe reloads only its
    own tab), though it can no longer save or publish them.
-   **Recovery file:** encrypted with your passphrase (at least 12
    characters; argon2id, then AES-256-GCM). Anyone with the file who guesses
    or learns the passphrase can use your release keys, and Blackout cannot
    reset a forgotten passphrase. The app asks the browser to download the
    file; whether that works in the desktop and mobile apps was not tested,
    so check that the file was saved. The passphrase fields ask the browser
    not to offer saving the passphrase (`autocomplete="off"`), but browsers
    may offer it anyway; don't let one save it, as the screen also says.
    Loading a file whose current key is older than this device's, was
    replaced, or is neither the server's current key nor one this device
    holds, asks before it changes which key this device uses.
-   **What the server sees:** the public half of your keys, and the keys you
    replaced, which any account signed in on this homeserver can read, and
    who looked up whom (the Matrix id you look up travels in the request
    body, not in the URL that proxies log). The server could hand out a key
    that isn't the person's. A safety-code comparison shows whether the key
    you were given is theirs, at the time you compare, and only if you read
    all twelve groups: checking a few is far weaker. Compare in person if you
    can; on a call, know that a voice can be imitated. A comparison says
    nothing about keys published later. In a web browser the server also
    supplies the app's code, which a comparison cannot check.
-   **Publishing:** creating keys publishes them, and the listing stays until
    your account is deleted; there is no way to unpublish. An account can
    publish at most 3 new release keys in any 24 hours, and 1000 in all, and
    anyone using your account shares that limit with you. The server refuses
    a key it has seen for your account before, so a published key you
    replaced can't be made current again. It can't refuse an older key it
    never saw: release keys carry no sequence number, so a key you replaced
    before it was ever published (after the daily limit, say) can still be
    published later, from another device of yours or by someone with access
    to your account who has it, and it then replaces your newer key for good.
    Publishing from this app always uses the keys this device stores at that
    moment, so a tab left open on older keys can't do it. If Blackout's
    server shows a key for you that you didn't make, someone with access to
    your account, or the server, published it; the screen says so.
-   **A lost device:** replacing your release keys doesn't sign it out. End
    its Matrix session from a Matrix client that lists your account's
    sessions, or by resetting your password with “Sign out of other
    devices”; then “Sign out every Blackout session”, on the Release keys
    screen, ends every Blackout session of your account, this device's
    included (it gets a new one from its Matrix session). Until both are
    done, whoever has the device can publish keys of their own in place of
    yours, which retires yours for good, and can use up the account's 3 a
    day. An account made with an email and password through Blackout's API
    keeps that password apart from Matrix: a Matrix reset doesn't change it,
    and this app has no screen to change it. An API token issued in the same
    second as the sign-out isn't refused; it expires within 24 hours.
-   **Only this homeserver:** a Matrix id on another server finds nobody.
-   **Devices:** a browser or webview needs WebCrypto Ed25519 and X25519 and
    IndexedDB; the screen says so when one is missing. Support was read from
    MDN's data, not tested on devices.

### Admin-only API writes (2026-10-23)

-   **Where:** the API's write routes under `/v1/governance`,
    `/v1/moderation` (including `/v1/moderation/mjolnir`), `/v1/forum`,
    `/v1/channels`, `/v1/growth` and `/v1/deaddrop`, the channel list, and the
    discovery index other than canopy listing.
-   **State:** only accounts on the operator's admin allowlist
    (`BLACKOUT_ADMIN_USERS`) can use them. Each scope behind them covers a
    route that changes shared state with no ownership or role check: the API
    has no community membership or role model yet, so it cannot tell a
    community's members or moderators from anyone else, and a dead drop can be
    addressed to any account. Every other account gets 403. Before 2026-10-23
    any signed-in account could use them by naming the scope in the
    `x-blackout-capabilities` request header; that header can now only narrow
    what the session token carries.
-   **In the apps:** the Expo governance tab
    (`packages/mobile/app/(tabs)/governance.tsx`) still lists proposals and
    shows their tallies, but creating a proposal and voting are refused for an
    account that is not on the allowlist. In the web app, scheduling or
    cancelling a governance meeting, publishing a treasury snapshot or setting
    a milestone, the Mjolnir ban-list and protection settings, and the growth
    actions (referrals, ambassador applications, quests, migration credits)
    were refused for every account before and still are for anyone not on the
    allowlist.
-   **Next:** a role model built from Matrix power levels
    ([`docs/security/capability-header-triage-2026-10-23.md`](docs/security/capability-header-triage-2026-10-23.md)).

### Voice rooms in the API (2026-10-26)

-   **Where:** the API's voice rooms under `/v1/voice`
    (`packages/api/src/routes/voice.ts`). Calls in the apps do not use them:
    they go through MatrixRTC and lk-jwt-service. The web app reads only the
    list of open rooms.
-   **Roles come from the homeserver.** A canopy's admins (who can change its
    power levels) and moderators (at its kick level, 50 unless its admins
    changed it) can create a voice room in a listed canopy (with the premium
    subscription), lock and unlock it, mute, unmute, remove and readmit people,
    and enter it while it is locked. Everyone else is a member. A role named in
    a request counts for nothing; before 2026-10-24 any signed-in account could
    claim to be an admin. Mute, remove and readmit also need the moderator's
    level above the target's, as a kick on the homeserver does: a moderator
    cannot act on anyone at or above their own level, such as the canopy's
    admin, a moderator at the same level, or themselves.
-   **The canopy decides who may enter.** An account the canopy banned is
    refused, whatever level it kept. Its members and the invited get in. Anyone
    else gets into an unlocked room only where the canopy is public; under any
    other join rule they are refused. Joining needs a room that exists; it no
    longer creates one. Getting a token alone (`/v1/voice/token`) does not
    check the premium subscription that joining does.
-   **Moderation acts in the call.** A mute mutes the person's published audio
    tracks in LiveKit and takes away their permission to publish; a removal
    disconnects them. Both are recorded first and outlive the connection: a
    removed account gets no new token for that room and cannot join it through
    the API until a moderator readmits it, and a muted account's new tokens
    cannot publish until it is unmuted. **A token already issued is not
    revoked.** One the API issued lives two minutes, and LiveKit's server gives
    a connected client tokens of its own, each valid for ten minutes and renewed
    every five. With one, a removed person's client can connect to the call
    again, and a muted person can reconnect with a token from before the mute
    and speak.
-   **Applied again on arrival, where LiveKit sends its webhooks to the API.**
    The LiveKit server can be configured to tell the API who joins and who
    publishes (`POST /v1/voice/livekit/webhook`; the single-server stack's
    LiveKit configuration does, and `packages/api/README.md` gives the snippet
    for others). Where it is, the API disconnects a removed person, or mutes a
    muted one and takes away their publishing, as soon as LiveKit reports them
    joining or publishing, whatever token they used; and a mute or removal
    LiveKit could not carry out when it was made is applied at the person's
    next reported join or publish. They are still in the call for the moment
    that takes. A report LiveKit drops or gives up on leaves them there until
    their next join or publish, so a removed person who reconnects and only
    listens can stay. Someone who never reconnects is left to the moderator's
    own action. **Without the webhook**, a connection made with an earlier
    token stays until a moderator acts again. A lock refuses new joins and
    tokens but does not end connections already made, and a token issued
    before the lock still connects, webhook or not. Without LiveKit
    configured, mute and remove do nothing and say so (503); when LiveKit
    fails, the record stands, the answer is 502, and it says the person may
    still be heard or connected until the moderator retries.
-   **What the webhook gives the API.** LiveKit sends the events of every room
    on that server, MatrixRTC calls included: for those, with the
    lk-jwt-service 0.2.3 the single-server stack runs, the Matrix room id and
    each participant's Matrix user id and device id. The API acts only on
    rooms it created, and keeps and logs nothing about the others.
-   **When the homeserver cannot be read** (no bot token, an error), nobody has
    an elevated role: creating and moderating are refused, a locked room is
    refused with the reason, and an unlocked room still admits the account as
    a member, so an ordinary join does not depend on the homeserver. While that
    holds the ban and membership checks cannot run either: during a homeserver
    outage a banned account can enter an unlocked room. The list of open rooms
    shows every unlocked room to every signed-in account, rooms of canopies the
    viewer cannot enter included.
-   **A room's event feed** (who is in it, its join, leave and moderation
    history, and the mutes and removals that stand) is for joined members of
    the canopy. A room that does not exist and one the caller may not read get
    the same answer.
-   **Next:** in
    [`docs/security/capability-header-triage-2026-10-23.md`](docs/security/capability-header-triage-2026-10-23.md),
    V5 (the operator's billing decision on the token route), V10 (a lock is
    not applied on arrival), and the operator's decisions on the webhook
    (2026-10-26 section).

---

### Key-transparency log (2026-10-25)

-   **Where:** `packages/api/src/routes/keyTransparency.ts`;
    [`docs/security/key-transparency.md`](docs/security/key-transparency.md).
-   **State:** the server side exists — an RFC 6962 log of cross-signing master
    keys with inclusion and consistency proofs — and since 2026-10-25 only a
    signed-in caller can append, and only for their own account (before that
    anyone could publish any key under any user id, into the log a client is
    meant to check its own key against). No shipped client publishes a key to it
    or checks a proof, so today it detects a key substitution only for an auditor
    who reads it. It is in memory unless `KT_LOG_FILE` is set and its tree heads
    are unsigned unless `KT_WITNESS_ED25519_SEED` is; no tracked deploy file sets
    either.
-   **Not there yet:** client publication and verification; a bound on how often
    an account may append; witness gossip across deployments.

### API write routes that took no session (2026-10-26)

-   **Where:** app installs (`/v1/apps`), federation links
    (`/v1/federation/links`), passkey registration (`/v1/auth/webauthn`), the
    Coliseum challenge "seen" ping, and the admin writes behind the admin API
    key; F5–F9 in
    [`docs/security/api-findings-triage-2026-10-25.md`](docs/security/api-findings-triage-2026-10-25.md),
    which lists every write route in the API and the check it makes.
-   **App installs:** installing an app in a canopy, revoking it, and recording
    an action it ran take being that canopy's admin on the homeserver (able to
    change its power levels); its moderators cannot. While the API cannot read
    the canopy from the homeserver, all three are refused. No app runs yet: an
    install records scopes that nothing acts on.
-   **Federation links:** a link takes an admin of both canopies, so two
    communities with different admins cannot be linked; there is no way for one
    to propose and the other to accept.
-   **Passkeys:** still off unless `WEBAUTHN_ENABLED=1`, and no app offers them.
    Registering one needs the account signed in, and a passkey already
    registered cannot be registered again by anyone. Signing in with one checks
    the passkey and starts no session, and anyone can ask whether an account has
    passkeys.
-   **Admin API key:** ad-revenue periods and payouts, capturing and refunding
    tips, creator subscriptions and boost pledges, and comping or refunding a
    subscription answer 503 until the operator sets `BLACKOUT_ADMIN_API_KEY`.
    Before 2026-10-26 an unset key fell back to a value printed in the source.
-   **"Seen, No Response" in the Coliseum:** only the person challenged, signed
    in, can record that they opened a challenge; opening it signed out records
    nothing. No app sends the ping yet, so through the apps no challenge shows
    as seen.

### OIDC sign-in checks (2026-10-30)

-   **Where:** the homeserver's OIDC login (`oidc_providers`,
    `apps/blackout-server/synapse/handlers/oidc.py`);
    [`docs/security/dependency-advisories-server-desktop-2026-10-30.md`](docs/security/dependency-advisories-server-desktop-2026-10-30.md),
    sections "Claim checks the bump did not change" and "The claim-type
    checks". The first two gaps below are in upstream Synapse too, and
    neither changed with the authlib 1.9.1 bump. The third came with the
    bump, as it did upstream.
-   **Unsigned id_tokens:** the id_token's signature is checked against the
    algorithms the identity provider lists in
    `id_token_signing_alg_values_supported`. If that list has `none`, an
    unsigned id_token is accepted. What then stops a forged one is the TLS
    connection to the provider's token endpoint, the one place the id_token
    is taken from. Metadata validation requires that endpoint to be `https`,
    or `http` to a loopback address, unless the provider's
    `skip_verification` is set. OIDC allows this for the code flow. Keycloak and Authentik, the
    providers the shipped template names, do not list `none` for id_tokens
    (read from their source, not from running instances). Back-channel logout
    tokens refuse `none` whatever the provider lists.
-   **Audience:** `aud` is not compared with this homeserver's client id when
    the token's `azp` names it. An id_token with `aud: "other"` and `azp` set
    to our client id is accepted, as is one listing extra audiences. OIDC Core
    3.1.3.7 says such a token must be rejected. The token must still be
    signed by the provider and come from its token endpoint.
-   **Claim types (since the authlib 1.9.1 bump):** an identity provider
    whose id_token carries a `sub` or `jti` that is not a string, or an
    `aud` list with a member that is not a string, can no longer sign in;
    the callback shows `invalid_token`. This holds with
    `user_profile_method: userinfo_endpoint` too, whenever the `openid`
    scope makes the provider send an id_token. An integer user id still
    works only from the userinfo endpoint of a provider that sends no
    id_token (GitHub-style OAuth2, or scopes without `openid`).
-   **Not there yet:** refusing `none` for id_tokens (it could break a
    compliant provider), and comparing `aud` with the client id.

### Tor transport and decoy traffic: not built (2026-11-16)

-   **Where:** the hardening capabilities assigned to the paid tiers
    (`packages/blackout-protocol/src/hardening/entitlements.ts`).
-   **State:** Not built. Paid tiers hold entitlement keys for anonymized (Tor)
    transport and for decoy traffic, and there is no Tor, SOCKS or
    onion-routing code and no cover-traffic generator anywhere in this
    repository. Blackout routes nothing through Tor and sends no decoy traffic,
    on any tier, so the server a person uses sees the IP address they connect
    from. Image perturbation, the third capability of that group, is built.
-   **What says so:** `HARDENING_CAPABILITY_IMPLEMENTED` in that file. The
    Privacy pulse widget has listed the two as "planned" since 2026-09-09.
    Since 2026-11-16 three more places read the same map: the widget gallery's
    description of that widget; a marketplace listing's "Unlocks" line, which
    says "planned, not built yet" beside either key; and the SDK's hardening
    gate, which refuses a request for either on every tier
    (`tor_not_implemented`, `decoy_not_implemented`) and suggests no tier to
    upgrade to. `TRUST.md` no longer lists them among the tiered features.
    Before that the trust page listed them, the gallery said "Live status of
    your anonymized transport", a listing carrying the key read "Unlocks: Tor
    Transport", and the gate answered `ok` to an entitled caller
    ([`docs/security/trust-claims-2026-11-16.md`](docs/security/trust-claims-2026-11-16.md)).
-   **Not in this repository:** what the Free Black Market's catalog says a
    tier includes. A listing there that names either capability is not
    corrected by any of this, except in how this app shows it.

### Warrant canary (2026-11-16)

-   **Where:** `GET /v1/transparency/canary`
    (`packages/api/src/services/warrantCanary.ts`).
-   **State:** The server reports the statement its operator issued, or says
    that none has been issued. The operator issues one by setting
    `BLACKOUT_CANARY_ISSUED_ON` to the day they make it. It stands for 35 days
    (`BLACKOUT_CANARY_VALID_DAYS`), and after that the answer is `lapsed`,
    with the dates it had. Until 2026-11-16 the server wrote the statement
    itself on every request and dated it to the current month: it could not
    lapse, and nobody had made it.
-   **Limits:**
    -   No deployment file in this repository sets an issue date, so a
        deployment made from them answers `not_issued` until its operator
        sets one.
    -   The statement's wording is fixed in the code and has not been reviewed
        by counsel (the Privacy Policy and Terms of Service are drafts too).
    -   The signature is made with a key the server holds, as it answers. It
        shows that the answer came from a holder of that key, not that a
        person signed anything, and whoever controls the server controls the
        key. No copy of the public key is published outside the answer, so
        there is nothing to check it against yet. No deployment file here
        sets the key; without it a production server sends the statement
        unsigned.
    -   Issuing is a setting, not a ceremony: whoever can change the server's
        environment can set the date.
    -   The app does not show the canary. Only the endpoint does.

### Tips: no payment is taken (2026-11-16)

-   **Where:** the tip button
    (`apps/blackout-client/src/app/features/monetization/components/TipButton.tsx`),
    shown in the livestream viewer (behind the `streamsViewer` flag, off by
    default).
-   **State:** Sending a tip records it on the API as `pending`. The app
    opens no checkout for it, so nothing is charged and the recipient is paid
    nothing; a tip is captured only when the Free Black Market reports a paid
    order for it, or an operator captures it with the admin key, and nothing
    in the app starts that order (`docs/coalitions/TASK0_AUDIT.md`: "the
    money leg is missing today").
    Since 2026-11-16 the popover says so. Until then it read "Sent $5.00 —
    they'll receive $4.85".
-   **Also:** the room header's tip button (`RoomTipButton.tsx`) posts a
    `co.bmc.tip` message into the room when a tip is recorded, which would
    announce to the room a tip nobody has paid. It cannot be reached today:
    the room view it sits in is not mounted anywhere in the app. It has to be
    put right before that view is mounted or tips are charged.

### Files in encrypted rooms (2026-11-16)

-   **Where:** the composer and the timeline
    (`apps/blackout-client/src/app/features/media/utils/roomAttachment.ts`,
    `encryptedMedia.ts`, `apps/blackout-client/src/app/components/messages/`).
    Record: `docs/security/attachment-encryption-2026-11-16.md`.
-   **What was wrong:** until 2026-11-16 every attachment, voice note and
    hidden-message image was uploaded as it was, in encrypted rooms too. The
    message was encrypted; the file, its name and its type were not. The
    timeline also could not open an encrypted file sent by another Matrix app.
-   **State:** a file sent in an encrypted room is now encrypted in the app
    before it is uploaded, and an encrypted file opens after its fingerprint is
    checked. What remains:
    -   **Files already sent are still on the homeserver, unencrypted.** The
        app cannot delete them, and deleting the message does not remove the
        file. Each one is marked in the conversation ("Not end-to-end
        encrypted"). Whether to notify people or delete the files is an
        operator decision listed in the record.
    -   **An app built before the fix keeps uploading unencrypted** until it is
        updated, and cannot open the encrypted files an updated app sends. The
        desktop and mobile shells bundle the client and need new builds.
    -   **The server still sees** an encrypted file's size to the byte, who
        uploaded it and when, and the network addresses it is downloaded from.
        Media is served to anyone who has a file's address; this Synapse
        version has no authenticated media.
    -   **On a homeserver that requires a login for media, the timeline shows
        no media at all**, encrypted or not: it fetches from the
        unauthenticated address. This homeserver serves that address;
        matrix.org, for one, does not.
    -   **No thumbnails for encrypted images**: the full image is fetched when
        it comes on screen, up to 20 MiB; larger ones, and any that state no
        size, wait for a click. Encrypted video is downloaded whole before it
        plays, and only on a click. No inline preview for an encrypted PDF.
    -   **A decrypted copy lasts as long as its row is on screen or near it.**
        A row the timeline unmounts fetches and decrypts again when it comes
        back.
    -   **Whole file in memory** to encrypt and to decrypt.
    -   **Not run** against a real homeserver, in the desktop or mobile shell,
        under a content security policy, or against another Matrix app; see the
        record's "Not verified".
-   **Also fixed there:** the Matrix SDK sends a message to a room the app has
    not finished loading without encrypting it. The app's client now refuses
    such a send, from every screen, and a failed send says so under the
    composer and in the forum. A file attached in one room no longer stays
    attached when the person moves to another. The older message components,
    still used by message search, made blobs in the app's origin typed however
    the sender declared, HTML and SVG included; they now use the same narrow
    list of types as the timeline. The dead-drop composer wraps the same
    composer and takes the same path.

### What an encrypted room does not encrypt: documents, proposals, objectives, playbooks (2026-11-16)

-   **Where:** `packages/blackout-sdk/src/documents/matrixActions.ts`, and the
    `governance`, `objectives`, `playbook`, `compost` and `roles` actions
    beside it. Record: `docs/security/trust-claims-2026-11-16.md`, T9.
-   **State:** these features store what a person writes as Matrix room state.
    Matrix does not encrypt room state in any room, so in an end-to-end
    encrypted den the homeserver can still read the title and text of a den
    document, a proposal, an objective and a playbook, and who holds which
    role. Messages and files in the same room are encrypted. `TRUST.md` and the
    lock beside the message box say so since 2026-11-16; nothing about how they
    are stored has changed.
-   **To change it** these would have to be sent as encrypted room events
    rather than state, which changes how they are found and versioned.

### Images at addresses chosen by other people (2026-11-16)

-   **Where:** the room timeline, the member panels, and the profile card,
    window, page and editor. Record:
    `docs/security/trust-claims-2026-11-16.md`, T10.
-   **State:** fixed on 2026-11-16. An image address that someone else chose,
    handed to the browser as it is, makes the reader's device fetch it, and so
    tells a server of that person's choosing the reader's network address and
    the time. The room timeline did this with every member's avatar and with
    video thumbnails, the member panels did it when a profile was opened, and
    the profile views did it with the avatar and banner a profile's owner
    stored (the profile API accepts any URL). All of them now load an image
    only when its address is media this homeserver serves
    (`avatarThumbnailUrl` and `mxcToUrl` in `utils/media.ts`, `profileImageSrc`
    in `features/profile/profileImage.ts`). Profiles and rooms opened before
    the fix fetched whatever address was there; that cannot be undone.
-   **What remains:** a file on another Matrix server loads through this
    homeserver, so that server sees the homeserver, not the reader, but it can
    tell that someone here asked for the file, and when, the first time anyone
    here does. The marketplace producer profile loads an avatar address typed
    by hand, and shows it only to the producer who typed it.

### Calls: none start through the app, so none are end-to-end encrypted (2026-11-16)

-   **Where:** `apps/blackout-client/src/app/features/call/`. Record:
    `docs/security/trust-claims-2026-11-16.md`, T17.
-   **State:** the call provider asks the Matrix SDK for
    `matrixRTC.startRoomSession`. matrix-js-sdk 40.2.0, the version the app
    ships with, has no such method (its session manager offers
    `getRoomSession`), so no call starts through the app's own path and no
    media key is negotiated; the in-call indicator says "No media E2EE". The
    tests that covered calls gave the provider a fake client that had the
    method. Until 2026-11-16 joining a voice channel then showed "Connected"
    and "LIVE", the banner said "Retry shortly", Element Call loaded from
    call.element.io at once with the room's ID, and the threat model and the
    trust page said media encryption was negotiated by default. Now the voice
    channel says "Not connected", the banner says a retry will not help, and
    Element Call loads only when asked, after saying it is Element's service
    and what loading it sends.
-   **To close it:** build the call session on the SDK's current interface
    (`getRoomSession(room)`, `joinRTCSession`) with media keys, and test it
    against the real SDK; or host Element Call on the operator's own domain.

### Dead drops: not reachable from the app (2026-11-16)

-   **Where:** `apps/blackout-client/src/app/features/deaddrop/`,
    `apps/deaddrop-appservice/`, `packages/blackout-sdk/src/deaddrop/`.
    Record: `docs/security/trust-claims-2026-11-16.md`, T8.
-   **State:** Nobody can send or open a dead drop from the app. The
    sealed-envelope format, the appservice that would hold envelopes and the
    SDK calls for them are in the repository and tested, but no screen calls
    them, and no deployment, compose or proxy file runs or routes the
    appservice.
-   **The room "Dead Drop" mode queues nothing.** A room's `co.bmc.deaddrop`
    state is read only by the app's own UI. Until 2026-11-16 that UI said
    "Dead Drop: message will be queued", counted down to a "next delivery",
    and offered "Anonymize delivery via bot account" behind a prompt to
    upgrade to Pro. A message typed there was sent to the room at once, under
    the sender's own name. Since 2026-11-16 the banner, the indicator and the
    panel say that, the controls that did nothing are gone, and the panel's one
    action is to switch the mode off.
-   **Left as it is:** the dead-drop entitlement keys in the tier tables, the
    SDK gate, the appservice's queue (its flush logs a line and delivers
    nothing), and the API's `POST /v1/deaddrop`, which stores the payload
    string it is given as it is.
-   **A purchased digital file is not a dead drop.** The buyer downloads it
    from Library in the black market, from the marketplace API. With the
    marketplace's Matrix bridge on (`FBM_MATRIX_BRIDGE_ENABLED`), a notice in
    a temporary encrypted room also points there. Until 2026-11-16 the
    glossary, the seller's form and that notice called it an encrypted
    dead-drop delivery (trust-claims T15).

### The vault: not reachable from the app (2026-11-16)

-   **Where:** `apps/blackout-client/src/app/features/vault/`. Record:
    `docs/security/trust-claims-2026-11-16.md`, T14.
-   **State:** no screen mounts the vault panel, though `vault_item`
    purchases add slots and templates to it. Each secret in it is encrypted
    in the browser (AES-GCM, key from PBKDF2), but the label of each secret is
    sent to the API as typed and stored so, and the key also depends on a
    salt kept in that browser's storage: another browser, or the same one
    after its site data is cleared, cannot open the vault even with the
    passphrase. Since 2026-11-16 the panel says so (it said "Your passphrase
    encrypts everything"); its behaviour is unchanged.
-   **To close it:** encrypt labels (a change to what the vault API stores),
    and either mount the panel or stop selling slots for it.

### Photo metadata and link tracking: where they are removed (2026-11-16)

-   **Where:** `apps/blackout-client/src/app/utils/stripImageMetadata.ts`,
    `utils/sanitizeUrl.ts`, and the privacy tools panel
    (`features/privacy-tools/PrivacyToolsSettings.tsx`). Record:
    `docs/security/trust-claims-2026-11-16.md`, T12.
-   **State:** until 2026-11-16 the panel said metadata stripping and link
    cleaning were "always on". Metadata was removed only from JPEG, PNG and
    WebP pictures attached in the message box and from avatars; a profile
    banner, a listing photo, a role icon and a welcome image were uploaded as
    picked, and with the avatar pattern on, the avatar was sent to the API with
    its metadata before anything stripped it. Links were cleaned in the
    message box only. All of those paths now strip or clean, and the panel
    says where.
-   **What remains:** metadata is removed from JPEG, PNG and WebP only. A
    picture in another format (HEIC, which is what an iPhone takes, AVIF,
    TIFF) and every video is sent with whatever it records, which for a phone
    can be where and when it was taken; the message box names such
    attachments before they are sent, and the other upload paths do not.
    Emoji and stickers are uploaded as they are, because re-encoding would
    flatten an animated one. The homeserver keeps every original as it was
    uploaded. Files uploaded before the fix keep their metadata: replacing a
    banner or a listing photo uploads a clean copy, and the old one stays on
    the server until the operator removes it.

### Signed messages, an encryption preset and expiring files: withdrawn (2026-11-16)

-   **Where:** the composer's feature menu
    (`apps/blackout-client/src/app/features/room/MessageComposer.tsx`) and the
    timeline (`RoomTimeline.tsx`, `EphemeralGate`). Record:
    `docs/security/trust-claims-2026-11-16.md`, T11.
-   **State:** until 2026-11-16 the composer offered "Signed message preset"
    ("Signature: enabled"), "Encryption preset" ("Encryption: preset") and
    "Ephemeral drop: view-once, 24h". The first appended the words "— signed
    via Blackout" and signed nothing; the second put a marker in the message
    that nothing reads, and encrypted nothing that the room did not; the third
    asked this app to hide the attached files after one viewing or a day,
    which only this app did, on each device, while the files stayed on the
    server and other apps showed them for good. All three are gone.
-   **What remains:** messages sent with them keep the words, the markers and
    the policy. The words prove nothing about who wrote a message, in a
    message sent then or in anyone's message now. A file sent as an
    ephemeral drop was not deleted: it is on the server until the operator
    removes it, and anyone in the room using another app could see it and
    keep it. This app still hides such files as their senders asked, with a
    notice that hiding is all it does; a file limited to one view was hidden
    here before anyone saw it, and still is. Deleting the message (redacting
    it) makes Matrix apps stop showing it; a copy someone already kept is
    beyond reach.
-   **Not built:** a signature someone could check, and an expiring file that
    the sender's app takes down when it expires. The "Ephemeral Pro"
    entitlement unlocks nothing; what it is sold as is the operator's
    decision (T11).

### The coalition map's background: from this server, once downloaded (2026-11-17)

-   **Where:** `apps/blackout-client/src/app/features/coalition/tabs/basemapStyle.ts`,
    `infra/single-server-baseline/martin/` and the nginx `/tiles/` route on
    the chat origin. Record: `docs/security/map-tiles-and-plugin-key-2026-11-17.md`.
-   **State:** the map asks the deployment's own tile server (Martin, at
    `/tiles/`) for its background and asks no one else: a Protomaps extract
    the operator downloads once (`martin/fetch-basemap.sh`) and the label
    fonts checked in beside `martin.yaml`. Until 2026-11-17 it loaded
    OpenStreetMap's public tiles whenever no style was configured, which no
    deployment file did.
-   **Until the operator acts:** with no `basemap.pmtiles`, or no `/tiles/`
    route on the origin the client is served from, the map draws its pins on
    a plain background and says the background did not load. Only
    `infra/single-server-baseline` has a tile server and that route; the
    other two nginx configurations here (`infra/nginx/`,
    `deploy/docker/blackout-backend/`) have neither.
-   **What it leaves out:** labels are drawn in Noto Sans (Latin, Greek,
    Cyrillic) and Noto Sans Devanagari; a name in another script (Chinese,
    Arabic, ...) is drawn without those characters. Points of interest and
    every icon (one-way arrows, the shapes behind road numbers, town dots)
    are left out, because Protomaps' icons come from its own site.
-   **What it is:** a copy of OpenStreetMap as of the build the operator
    downloaded; it does not update itself. Running the script again replaces
    it. The tile server sees which areas each person looks at, as it sees the
    rest of their traffic, and so does a proxy in front of it that ends TLS
    (the live host is served through Cloudflare).

### Marketplace items: no publishing key is pinned yet, so a production build installs none (2026-11-17)

-   **Where:** `apps/blackout-client/src/app/features/monetization/install/`
    (`pluginSignature.ts`, `publishingKeys.ts`) and
    `tools/plugins/publishing-key.mjs`. Record:
    `docs/security/map-tiles-and-plugin-key-2026-11-17.md`, P.
-   **State:** a production build installs a marketplace bundle only if it is
    signed by an Ed25519 key pinned when the build was made, and refuses
    every HMAC key. The list in `publishingKeys.ts` is empty, and no
    deployment file here sets `VITE_PLUGIN_PUBLISHING_KEYS`, so today a
    production build installs nothing bought from the marketplace (themes,
    cosmetics, sound packs, templates and every other kind pass the same
    check as plugins), and the install dialog says so.
    Until 2026-11-17 every build trusted a development key written in the
    client's source, which anyone could sign with.
-   **Operator action:** pin Free Black Market's public key. On the server
    that holds the private key, `tools/plugins/publishing-key.mjs` prints the
    line for `publishingKeys.ts`: `public --key <key.pem> --key-id <id>` for
    the key FBM signs with, or `generate` for a new pair. Free Black Market
    must sign with that key under that key id. A development build (the Vite dev server) still
    trusts the stub marketplace's development key. A demo that runs the stub
    behind a production build gives the stub an Ed25519 key
    (`FREEBLACKMARKET_STUB_SIGNING_KEY_FILE`, `..._KEY_ID`) and pins it in
    that build.
-   **Plugins installed before:** the app checks every installed bundle again
    when it starts. One that fails (in a production build, every bundle signed
    with the development key) is kept, marked as an error, and unlocks
    nothing until it is installed again; until 2026-11-17 the goods it
    unlocked stayed unlocked, because the parts of the app that read them did
    not look at that mark.
-   **What the key does not do:** it says who published a bundle, not what
    the code does; the sandbox and the capabilities the person grants are
    what limit it (`THREAT_MODEL.md` §6a). Whoever holds the private key, or
    takes the server it is on, can sign bundles that builds pinning it will
    install.

### Coalition data: who sees what (2026-11-17)

-   **Where:** `packages/api/src/routes/coalition.ts`, rules in
    `packages/api/src/services/coalitionVisibility.ts`. Record:
    `docs/security/coalition-read-privacy-2026-11-17.md`.
-   **Fixed 2026-11-17:** until then anyone, signed in or not, could read a
    mutual-aid post's exact spot and address with its poster's id, every
    private event, RSVP lists, ride offers naming the driver, and the people
    behind every need, project, resource and contribution; and the location
    consent text said the server kept no coarse position while access logs
    recorded it. Now someone else's mutual-aid post is shown and searched only
    as an area at least 500 m across, without poster or address; a non-public
    event, its RSVPs and its rides are shown only to its organizer and people
    who RSVP'd; nobody signed out is sent a person's id; positions and address
    searches travel in request bodies. People who agreed to the old consent
    text are asked again.
-   **Still open:** nothing checks canopy membership, so any signed-in account
    reads every canopy's needs, projects and resources with their authors and
    pinned places, and ride drivers. The audiences in the field-operations plan
    (public, coalition, ops, stewards) are not built. An event does not record
    which community a `community` event is for, so such events are
    organizer-only. Older clients send positions in the query string until
    reloaded.

### Public geocaches: server side only, and off (2026-11-22)

-   **Where:** `packages/api/src/services/coalitionCaches.ts`,
    `routes/coalitionCaches.ts` (`/v1/coalition/caches`),
    `routes/consents.ts` (`/v1/consents`). Record:
    `docs/security/coalition-caches-2026-11-22.md`.
-   **State:** the API for public caches and consent records exists, behind
    `BLACKOUT_COALITION_CACHES` (unset: every cache route answers 404). The
    client does not use it yet: there is no disclosure screen, composer or map
    layer, so turning it on gives people nothing to use.
-   **Before turning it on:** the client half (geocaching phase 1, pull
    request B) with the 18+ disclosure, the photo composer that refuses
    formats it cannot strip, and the placement guidance; an exclusion list for
    the deployment's area, kept by administrators.
-   **Known residuals, by design:** a cache at a bad spot outside every
    exclusion zone is visible from the end of its delay until the first
    report; someone polling the list can tell when a cache appeared, which
    puts the visit in an hour-long window 2 to 3 hours earlier; someone with
    two accounts can test whether a place is excluded, one placement and 2 to
    3 hours per test; when an administrator adds a zone, the caches already
    in it vanish together (add zones before people start placing); several
    accounts can keep a cache hidden with reports until an administrator
    looks; age is the person's own statement; GPS check-ins can be spoofed; a
    cache's photo stays in the homeserver's media store after the cache or
    the account is gone. Moderators are the administrators in
    `BLACKOUT_ADMIN_USERS`.

### Shouts in a Den: access-checked, not encrypted; other Den links unchecked (2026-11-29)

-   **Where:** `packages/api/src/routes/coliseum.ts` (Shouts),
    `services/roomMembershipGate.ts`. Record:
    `docs/security/shouts-authorization-2026-11-29.md`.
-   **Fixed 2026-11-29:** a Shout could name any string as its Den and was
    readable signed out with its responses; a response's author could vote
    for it; any signed-in person could open a live Match between two other
    people from their exchange. Now a Den-associated Shout takes membership
    of that room to attach, read, answer or vote under; authors cannot vote
    for their own responses; formalizing is a challenge the other person must
    accept, one per Shout.
-   **Still true:** the API checks membership but stores a Den-associated
    Shout's text and video address in the clear, unlike the Den's own
    messages. A membership answer is remembered for 30 seconds. The
    discussion-Den links on topics, challenge entries, Matches and coalition
    feed items still take any room id from any signed-in person, and the
    topic and entry links are first-writer-wins, so one request with a
    made-up id leaves a topic without a working discussion.

### Account deletion and access tokens (found 2026-11-22, fixed 2026-11-29)

-   **Where:** `packages/api/src/middleware/auth.ts`,
    `services/accountLifecycle.ts` (`confirmAccountDeletion`), migration
    `107_deleted_accounts`. Record:
    `docs/security/deleted-account-tokens-2026-11-29.md`.
-   **Fixed 2026-11-29:** deleting an account revoked only the token that
    confirmed it, and in Postgres even that revocation was deleted with the
    account, so a token on another device worked for up to a day and could
    write data nothing would erase. The deletion is now recorded for 25
    hours (the account's id and two times) and every request refuses a token
    of a recorded account, on every route and after a restart.
-   **Still open:** an account row deleted by hand in the database leaves its
    tokens valid until they expire. The simpler rule, refusing any token
    whose account does not exist, is not in force: 283 of the API's tests
    sign tokens for accounts they never create.

## Deferred multi-week workstreams

These are tracked in
[`docs/architecture/deferred-bodies-schedule-2026-05-01.md`](docs/architecture/deferred-bodies-schedule-2026-05-01.md).
Workstreams A (Ports 1–5), C, D, and F are closed (stage channels and the
LiveKit runtime binding form Phase 5, whose deployment manifests now ship
in-repo); E is closed client-side with the Draupnir sidecar manifests also
in-repo (deployment is the remaining operator step); B's primitive set has
shipped (only incremental adoption remains).

| Workstream | Scope                                                                                                                                     | Status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **B**      | `@blackout/ui` v1 primitives (Button/Input/Select/etc.) using `vanilla-extract`.                                                          | Primitive set shipped (B1 + B1.1). Incremental production adoption ongoing — 15 files consume the now-real `@blackout/ui/primitives` specifier (MessageComposer, MutualAidPage, coliseum tabs, ProposalCreator, RoleEditor).                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **C**      | Reactions / threading hardening: `ThreadPanel` slot mount in `panelSlots.tsx`, sidebar `ThreadUnreadBadge` mount, integration coverage.   | **Closed (2026-06-13).** `ThreadPanel` wired into the `panelSlots.tsx` `threads` slot, `ThreadUnreadBadgeMount` in `CanopySidebar.tsx`, and the round-trip test landed (`apps/blackout-client/tests/unit/features/threading-parity/workstreamC.roundtrip.test.tsx`).                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **D**      | Discord parity P2: GIF picker (Giphy), voice/video polish, screen-sharing polish, media player controls.                                  | **Closed (2026-07-12)** except the LiveKit runtime binding, carved to Phase 5 with stage channels. GIF picker shipped in full (Giphy provider + Tenor fallback + per-device recents). Voice messages round-trip: the composer sends `m.audio` + MSC3245 with real waveform/duration metadata (previously fell through as `m.file`), and the timeline player renders transmitted peaks. Pasted/dropped attachments now send with mimetype-inferred msgtypes (inline images/video/audio instead of generic files). Media players gained playback-speed (audio+video) and audio volume controls; screen sharing gained a local preview tile.                                                     |
| **E**      | Discord parity P3: custom emoji packs, welcome flow, AutoMod, raid protection, verification gates, slowmode, audit log.                   | **Closed client-side (2026-07-11).** MSC2545 packs (incl. reactions-picker unification), welcome/onboarding, slowmode, verification/join gates (`co.bmc.verification_gate`: membership-period rule enforced in the composer, account-age rule carried for the server-side enforcer), AutoMod config editor, Draupnir console, mod-action audit log, and the Mjolnir REST backend all ship. Remaining: deploying the external Draupnir sidecar that enforces `co.bmc.automod` / raid lockdown / account-age server-side — its manifests now ship in `infra/single-server-baseline/` (Draupnir 3.1.0 service + config template + RUNBOOK §11.1 bootstrap), so what's left is the operator step. |
| **F**      | Discord parity P4: theme engine (light/AMOLED), quick switcher, accessibility audit, profile-card polish, advanced notification controls. | **Closed (2026-07-11)** except stage channels, which are carved out to a Phase 5 alongside Workstream D's RTC baseline (see the schedule doc's F status update).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

---

## Operational

### Several API processes on one database (2026-10-31)

-   **Where:** the API in Postgres mode (`BLACKOUT_DB_MODE=postgres`) whenever
    more than one process shares a database: the production Docker `app` and
    `worker`, and the Kubernetes deployment's three replicas. Each process
    serves reads from its own in-memory copy and tells the others, through
    Postgres notifications, which rows it changed.
-   **State:** no write rewrites a whole table. Deletes, revocations,
    consumes, sweeps and a few others touch only the rows their call changed.
    Every other write saves the one row the call returned, whole, even when
    the call changed nothing in it: marking an already-verified address
    verified rewrites the account row from that process's copy. Before this
    release some writes (deleting an account, signing out, the hourly
    revocation prune, a vault-item or webhook delete) rewrote a whole table
    from one process's copy and could delete or revert rows another process
    had just written: a sign-out, another person's account. What was fixed
    and how, and what is below, is in
    [`docs/security/store-cross-process-writes-2026-10-31.md`](docs/security/store-cross-process-writes-2026-10-31.md).
-   A process can still act on a copy that has not yet heard of a change from
    another process. In that window a password-reset, verification, deletion,
    account-link or sign-in link, a refresh-token rotation, an invitation
    admission or a bounty accept can be accepted once on each process. For a
    link or a bounty accept the database keeps the first, and the other
    process corrects its copy. For a rotation or an admission the last write
    wins: two processes rotating the same refresh token this way can leave
    both new refresh tokens live. Either way the second request has already
    succeeded.
-   That window ends only when the process hears of the change, and some
    processes never do. A process that starts while others are writing loads
    its copy before it starts listening, and nothing re-reads what changed in
    between. Most writes, a sign-out among them, send their notification after
    the write, and a failed send is only logged. A listening connection that
    dies without an error is not noticed. Since 2026-11-16 the pool's TCP
    keepalive turns one whose server's host has gone silent into an error: in
    a run here it failed about 20.4 s after its last traffic
    (`pg_notify_listen_error`, `read ETIMEDOUT`) and was replaced 2 s after
    the network came back, re-reading every table as any reconnect does
    ("Dropped Postgres connections"). One to a server process that stops
    answering on a host that stays up is still not noticed. Such a process
    keeps its old copy of
    the row until it restarts, or until something makes it re-read the row (a
    later change to the same row, or its listening connection failing and
    being replaced). For example, after you sign out, such a process can keep
    accepting the access token you signed out until it expires (up to 24
    hours). On PostgreSQL 16, a process started while another recorded 425
    sign-outs missed 229 of them. A change a process makes before it has
    finished starting is not written to the database at all.
-   Revoking a refresh-token family while another process is rotating a token
    of that family can leave the new token live.
-   Other writes, including some on these same tables (a password change,
    marking an email address verified, a refresh-token rotation), replace the
    whole row, and the last one wins. A stale copy can still undo a change
    made elsewhere while it is stale, for example a password change, a
    moderation decision, or a vault item's contents.
-   After you delete your account, an access token you already hold keeps
    working on the other processes until it expires (up to 24 hours), and
    deleting an account that has messages, votes or tips fails in the
    database while the process you used no longer shows it; it comes back
    after a restart. Both were so before this release. A refresh token or vault
    item another process creates for the account while the deletion is
    running is removed from the database, but can stay in that process's copy
    (and the deleting one's) until it restarts; such a refresh token is
    refused, since its account is gone.
-   Until every process runs this release, the ones that do not still write
    whole tables.
-   Four writes never reach the database in this mode, so each is lost on
    restart and no other process sees it: closing a governance vote, an aid
    post mirrored from FreeBlackMarket, and a campaign's attribution and
    engagement counts. Found while fixing the above; not fixed yet.

### Invite-only registration during the Test Flight

Signup at `matrix.theblackout.app` is gated by one-time tokens issued
by a maintainer (`m.login.registration_token`). Testers request a token
by opening an [Invite request issue](https://github.com/Blackmarket-coa/blackout/issues/new?template=invite-request.yml);
the homeserver-side mechanics are documented in
[`infra/single-server-baseline/synapse/ENABLE_REGISTRATION.md`](infra/single-server-baseline/synapse/ENABLE_REGISTRATION.md),
with `mint-invite-token.sh` next to it as the issuing helper.

The API's own sign-up routes honour the same gate: with `REQUIRE_INVITE_TOKEN=1`,
`POST /v1/auth/register` and, since 2026-10-25, the no-PII
`POST /v1/auth/account-number` refuse without an invitation token. A presented
token is checked before any account is created, so an unusable one creates
nothing, and account creation refuses a username the homeserver already holds
rather than writing to the existing account of that name. Each check leaves one
narrow race window it cannot fully close: an invitation that stops being usable
between the check and its redemption (its last use goes elsewhere, it is
revoked, or it expires) leaves the new homeserver account in place, and an
account of the same name created between the lookup and the create is written
to before the request is refused. Both are described in
[`docs/security/register-account-collision-2026-10-26.md`](docs/security/register-account-collision-2026-10-26.md).
Before 2026-10-25 the account-number route minted a Matrix account with no invite check
(D3 in [`docs/black-mask-account-link-design.md`](docs/black-mask-account-link-design.md) §7;
fixed in [`docs/security/api-findings-triage-2026-10-25.md`](docs/security/api-findings-triage-2026-10-25.md)).
Since 2026-10-26 the web client's anonymous sign-up sends the invitation token
the invite link left in the tab, and the redeem it makes after sign-in claims
the use that sign-up spent instead of spending a second one, so the setting can
be turned on without breaking that sign-up; no tracked deploy file turns it on.
With it on, an anonymous account can be created only in a tab that opened an
invitation link: anywhere else, the Black Mask chat panel included, the sign-up
is refused and says an invitation is needed. A new account whose first sign-in
happens in another tab leaves its invitation's use spent with no redemption
recorded, so the inviter sees the use but gets no follower. With the setting on
or off, an invitation the server no longer accepts (not recognized, used up,
expired or revoked) stops the anonymous sign-up in the tab that holds it, and
the form says why.

### Stopping the API (2026-11-16)

-   **Where:** `packages/api/src/httpShutdown.ts` and the shutdown in
    `packages/api/src/index.ts`.
-   **State:** on SIGTERM or SIGINT the API answers every request that
    arrives 503 with `Connection: close` and `Retry-After: 1`, lets the
    requests already in flight finish (their answers say `Connection: close`),
    stops listening, closes idle connections as they become idle, and, once
    no request is in flight or after half of `SHUTDOWN_TIMEOUT_MS` (5 s by
    default), closes every connection, WebSockets included. Only then does it
    drain the write-behind queue, and it exits when that is done; the other
    half of the timeout is the drain's.
-   **Until 2026-11-16** the drain waited for the server to close, which an
    open connection held off: a keep-alive client that kept sending requests
    (they were answered after the signal), a connection that had sent nothing,
    an event stream or a WebSocket. The hard timeout then ended the process
    with the queue undrained. Measured with real PostgreSQL and four
    keep-alive clients signing up: 76 to 129 sign-ups per stop answered 201
    with rows missing; now none, and the process exits within about 300 ms.
-   **What remains:** an open event stream counts as a request in flight, so
    it holds the stop for the grace (5 s by default) and is then cut. A
    request still running at the end of the grace loses its connection and is
    never answered; if its handler goes on and queues a write after the drain,
    that write is lost, though nobody was told it succeeded. SIGKILL, or the
    hard timeout, still loses whatever the queue holds. The worker
    (`src/backgroundWorker.ts`) serves no requests and keeps its own shutdown.

### Dropped Postgres connections (2026-11-08)

In postgres mode each API and worker process uses one shared connection pool
(`packages/api/src/config/postgres.ts`). Before 2026-11-08 a pooled connection
that the server dropped (a Postgres restart, a failover, an idle-session
timeout, a network reset) ended the process with nothing drained. Since then
the process stays up, and the dead connection is not handed out again: the
pool discards an idle one, and the store gives a connection whose query failed
back with that error, so the pool closes it and the next checkout gets another
connection (a new one only when none is idle).

Since 2026-11-16 the pool also turns TCP keepalive on for its connections and
bounds the wait for one, 10 s each by default (`BLACKOUT_PG_KEEPALIVE_DELAY_MS`,
`BLACKOUT_PG_CONNECT_TIMEOUT_MS`):

-   Keepalive probes a connection once it has carried nothing for 10 s, idle in
    the pool or waiting for the answer to a statement the server has
    acknowledged. Where the server's host has gone silent (fenced, powered off,
    or a network fault that drops everything), the connection then fails with
    `ETIMEDOUT`: about 20.4 s after a statement's last traffic with the default
    in the runs here, and 12.3 s with a 2 s delay (Linux, Node 22 with libuv
    1.51.0, which sends the probes 1 s apart and gives up after 10; the
    server's port dropped both ways with iptables, the statement waiting on a
    lock). The drop is logged and counted like any other (`held` here), and a
    write-behind write on such a connection is tried again as one whose
    connection had ended: in the run here it landed on its retry once the
    network was back. Before, such a connection waited until the process
    restarted.
-   Keepalive does not end a connection to a server process that stops
    answering on a host that stays up (that host's kernel answers the probes),
    nor one carrying a statement whose bytes the server's host had not yet
    acknowledged when it went silent: TCP's retransmission governs that one,
    about 15 minutes at Linux's `tcp_retries2` default.
-   The connection timeout bounds `pool.connect()`: a new connection not made
    within 10 s (the TCP connection and the start-up exchange; before, a host
    that answers nothing held it for the kernel's SYN retries, about 2 minutes),
    and, because pg-pool (3.13.0) applies the same setting to it, a caller
    waiting for a free connection while all ten are out. Either way
    `pool.connect()` rejects. The write-behind queue counts that as a failure
    that gets one retry, so a write that cannot get a connection within 10 s
    twice is given up, logged and counted; a change notification that cannot
    is logged as `pg_notify_publish_failed`, and a process that does not
    hear of that change keeps its old copy as "Several API processes on one
    database" says. The pool holds the LISTEN and
    leader-lock connections, one write at a time and a short-lived connection
    for each change notification, so all ten are out only when the server has
    slowed far enough for notifications to pile up.

A drop is logged (`pg_pool_client_error`) and counted
(`db_pool_client_errors_total`) when the connection itself reports it: sitting
in the pool (`state` `idle`), or checked out (`held`). A drop that lands on a
statement in flight goes to that statement first, as the server's error, and
the connection reports it only when its socket closes, a moment later. Code
that gives the connection back with that error at once has the pool close it
before then, and such a drop is that statement's error and nothing more: no
`pg_pool_client_error` line and no count. A lock check on the
background-leader lock's connection goes that way (the loss is logged as
`background_leader_lost`, `lock_check_failed`), and so does the LISTEN
connection's LISTEN. Where the connection is still checked out when its
socket closes, the drop is also logged and counted, as `held`:

-   where the code sends another statement on the connection before giving it
    back, since that statement waits until the socket closes. The
    write-behind queue does so after a failed attempt at a write: since
    2026-11-15 it sends the connection one more statement (the write-behind
    item under "What remains"), and waits up to 5 s for what comes of it.
    Before then a write that was a single statement gave its connection
    back at once, and a drop under it was that statement's error and
    nothing more. A connection whose socket has still not closed after
    those 5 s goes back without having reported a drop: its line is
    `pg_connection_unanswered`, nothing is added to
    `db_pool_client_errors_total`, and the queue then destroys its socket,
    which is not counted either. The store does so with the ROLLBACK
    after a statement inside a targeted write's transaction (or inside the
    boot check of its statements) fails, and a migration with its ROLLBACK
    and the unlock of the migration lock;
-   where the code passes the failure over and keeps the connection, as the
    leader lock's holder does with the statement it sends about the
    idle-session timeout (below), and the LISTEN connection with its
    `SET idle_session_timeout = 0`.

Two connections stay checked out for as long as the process uses them: the
LISTEN connection and the leader lock's. A restart, a failover or a reset
finds the first between statements always, once it listens, and the second
nearly always (it sends a lock check every 10 s). Such a drop is logged and
counted once, as `held`, with the server's code (`57P01`) where the server
said why, beside the line of the connection's own: `pg_notify_listen_error`
and a reconnect 2 s later for the LISTEN connection, `background_leader_lost`
(`connection_error`) for the lock's.

What remains:

-   A connection the server drops while an API or a worker is still starting
    (during the migrations, the checksum audit, the load of the tables and
    the check of the store's statements, or LISTEN) fails that statement and
    with it the start, and the process exits 1, as it did before 2026-11-08.
    Nothing has been queued by then, so no write is lost, and the restart
    policy brings the process back. The API ends on node's own report of the
    error; the worker logs `blackout_worker_boot_failed` first.

-   An API that runs the background loops itself holds the background-leader
    lock on a pooled connection, and every Postgres restart drops it. That API
    stops its loops, stays up and serving, and tries for the lock again every
    15 s (not while a tick it started before the loss is still running, nor
    while its previous try is still under way); it runs the loops again once
    it has the lock. So the loops (scheduled messages, the dead-man sweep, the
    sweepers) pause after every Postgres restart, until up to 15 s after
    Postgres takes connections again and any tick it started before the loss
    has finished. The wait for such a tick has no bound of its own: it lasts
    as long as the tick does. The deployments with no separate worker run the
    API that way (started without `BLACKOUT_BACKGROUND_WORKERS_DISABLED=1`):
    `infra/single-server-baseline/docker-compose.yml`,
    `deploy/kubernetes/phase4/blackout-api.yaml` and the Helm chart
    (`deploy/helm/blackout`). The production compose files set that variable
    on the app replicas and leave the loops to the worker, which exits 1 on the
    loss and comes back through its restart policy. An API that does not get
    the lock when it starts stands by the same way, so when the process
    holding it is gone, one of the replicas left takes it within 15 s (measured
    with real PostgreSQL: 14.3 s after the leader was killed). Until
    2026-11-16 such an API never tried again, and the loops then ran nowhere
    until a process was started or a worker stood by.
-   A role's or database's `idle_session_timeout` (PostgreSQL 14 and later)
    still ends the pool's ordinary connections where it is 10 s or shorter.
    The pool closes its own idle connections after 10 s (pg-pool's default
    `idleTimeoutMillis`, which `config/postgres.ts` leaves in place), so a
    server timeout longer than that finds none left to end, and none of what
    follows appears. At exactly 10 s the two come due together; in each of
    three runs here the server's came first. Under a timeout of 10 s or less
    the server ends a connection that sits idle that long; the pool drops it,
    the drop is logged and counted as above (`state` `idle`, code `57P05`),
    and the pool opens another when it next needs one. Those lines and counts
    keep coming while nothing is wrong.
-   The LISTEN connection sends nothing after LISTEN. Since 2026-11-15 it
    turns the server's `idle_session_timeout` off for its own session
    (`SET idle_session_timeout = 0`, before it listens) and puts it back
    before it returns to the pool. Before that the server ended it once every
    timeout period, each time costing a reconnect, a re-hydrate of every
    table and about 2 s without change notifications. Two things went with
    those drops. Each re-read every table from Postgres, so where such a
    timeout was set, a replica that had missed another's change was put right
    within one timeout period. That no longer happens: with the timeout or
    without it, such a replica keeps its old copy for as long as "Several API
    processes on one database" says (a sign-out it missed stays accepted
    there until the access token expires, up to 24 hours). And the timeout
    ended a LISTEN session whose process was gone without the server seeing
    it go (a network reset that never reached the server, a lost host). Such
    a session now holds one of the server's connections until the server
    finds the connection dead or restarts, or someone ends the session
    (`pg_terminate_backend`), as it always did where no timeout was set. How
    long the server takes to find it was not measured, and the server finds
    it only where nothing between the API and the server still answers for
    the connection. There, by the defaults of the PostgreSQL 16 on Linux run
    here, the server's TCP keepalive gives up on a connection that carries
    nothing after about 2 h 11 min (`tcp_keepalives_idle` 7200 s, then 9
    probes 75 s apart); the server's `tcp_keepalives_*` settings shorten
    that, and a change notification the server sends down a dead connection
    can show it dead sooner. Behind a proxy or a pooler that keeps the
    server's side of the connection open, the probes are answered and what
    the server sends is taken: the server does not find the connection dead,
    and the session stays until the server restarts or someone ends it. A
    server older than 14 has no such timeout. It refuses the statement, and the
    connection is used as it is. On a newer server, a connection on which
    the statement fails and which is still up stays under the timeout.
    Whatever the cause, only the first failure of the statement in a process
    is logged (`pg_idle_session_timeout_not_exempted`), a connection the
    server ended under the statement included.
-   The background-leader lock's connection sends a lock check every 10 s.
    An `idle_session_timeout` shorter than that ends the session of a live
    leader between two checks, and one not much longer does when a check
    comes late. The same timeout is also what ends a lock session whose
    process is gone without the server seeing it go. While the server keeps
    such a session, the session keeps the lock, and no process runs the
    loops (scheduled messages, the dead-man sweep, the sweepers): the API
    and the worker take the same lock. So this session is not exempted from
    the timeout as the LISTEN connection is. Since 2026-11-15 the lock's
    holder sends one statement once it watches the lock, and the server
    acts on the session's timeout:

    -   None set: nothing is changed. The server never ends the session for
        sitting idle, and nothing in the API bounds how long an orphaned one
        keeps the lock, before 2026-11-15 or since: it stays until the
        server finds the connection dead or restarts, or someone ends the
        session. The server finds it dead only by the same TCP keepalive
        (about 2 h 11 min by those defaults; the server sends nothing of its
        own down this connection), and only where nothing between the API
        and the server still answers for the connection. Behind a proxy or a
        pooler that keeps the server's side open there is no bound at all.
        Setting an `idle_session_timeout` for the API's role or database is
        what bounds it.
    -   Shorter than 30 s (three lock checks): it is raised to 30 s for that
        session (`pg_idle_session_timeout_raised`), and put back before the
        connection returns to the pool. The server ends an orphaned session
        30 s after its last lock check. Before, a timeout shorter than the
        10 s between lock checks ended the lock's connection soon after
        every acquisition, so an API that runs the loops itself ran them for
        a few seconds in every 15 or more, and the worker exited 1 a few
        seconds after every start. A longer one, up to 30 s, was left as it
        was, kept from running out by the lock checks with less than two
        checks to spare, and it ended an orphaned session after its own
        length: such a session now keeps the lock up to 20 s longer than it
        did.
    -   30 s or longer: nothing is changed. The server ends an orphaned
        session that long after its last lock check, as before.
    -   A server older than 14, which has no such setting: nothing is set,
        and an orphaned session keeps the lock as where none is set.

    The statement is sent as soon as the lock is taken and watched, and the
    server reads and raises in that one step. Until the server has it, the
    session is under the server's own timeout like any other: if more than
    that timeout passes between the server's answer to the lock statement
    and this statement reaching it (the process or the network stalled for
    that long), the server ends the session, and the holder loses the lock
    as it did before 2026-11-15. The shorter the timeout, the shorter the
    stall that does it.

    The last lock check came up to 10 s before the process went. Once the
    server has ended the session, a process that is trying for the lock
    takes it at its next try: a worker on standby, or the API that held the
    lock, if it is still running. Each tries every 15 s, but not while its
    previous try is still under way, and the API not while a tick it started
    before the loss is still running (second item), so the next try can come
    later than 15 s. An API that did not get the lock when it started does
    not try again, before 2026-11-15 or since, so where no such process is
    left the loops stay stopped until an API or a worker next starts. A
    statement the server refuses leaves the session as it was; the first
    refusal in a process, the missing setting included, is logged
    (`pg_idle_session_timeout_not_raised`). A statement that fails because
    the server ended the session under it is not a refusal, and is not
    logged as one: the process asks the connection for one more answer
    before it logs, and a session the server has ended gives none. That
    drop is logged as any drop of this connection is (above). The answer of
    a server older than 14 is not taken from such a server; the only server
    run here was PostgreSQL 16. For this connection it is tested on PGlite
    (PostgreSQL 17.5 inside the test process) behind a view that hides the
    setting, and against a stand-in; for the LISTEN connection, against a
    stand-in.

-   A write-behind write that fails is tried again at once, on another
    connection than the one it failed on (a new one only when none is idle).
    How often depends on what failed. Since 2026-11-15 the queue sends the
    connection of a failed attempt one more statement (`SELECT 1`) before it
    gives the connection back, and a connection on which that statement
    fails had ended: the server ended the session, or the connection was
    reset.

    -   An attempt whose connection had ended is made again on another
        connection: once for every other connection the pool held when the
        first one was found ended, and once more. Any of those may have
        ended with the first, where the server ends several of the process's
        sessions together and goes on taking connections (a failover, every
        session of the role terminated). The pool hands an idle connection
        out without knowing that, until the process has read what the server
        sent on it. Each failed attempt has its connection destroyed, so the
        write runs out of connections that were there at the first failure
        before it runs out of attempts: it lands earlier, or one attempt is
        on a connection opened after that failure.
    -   Any other failure gets one retry, as every failure did before: no
        connection to be had, a statement that failed on a connection that
        still answers, and a connection that gave no answer (the two kinds
        below), which is not known to have ended.

    That is twelve attempts at most with the pool's default of ten
    connections: the first, one for each of the nine others, one more, and
    the one retry.

    Two kinds of connection give no answer:

    -   One that neither answers that statement nor closes within 5 s: the
        server's FATAL arrived and the close after it did not, or something
        between the API and the server keeps the connection open and passes
        nothing on. The queue stops waiting, logs
        `pg_connection_unanswered`, gives the connection back to be
        destroyed, and destroys its socket. Giving it back alone is not
        enough: node-postgres's end() closes only the API's side of a
        connection whose last statement waits behind a FATAL, and where the
        other side never closes, that socket, its client and the waiting
        statement would stay for as long as the connection is held open. A
        targeted write whose transaction is open waits those 5 s once, at
        its ROLLBACK, and is not sent `SELECT 1` after it. A connection that
        would have closed later is counted with the failures that get one
        retry, as every failure was before 2026-11-15.

        The wait costs time, and not only the write's: the queue runs its
        writes one after another, so every write behind it waits too, and a
        write whose two attempts both meet such a connection waits 10 s.
        That reaches the default `SHUTDOWN_TIMEOUT_MS` (10 s, after which
        the process exits with `shutdown_forced_after_timeout`), so a drain
        at SIGTERM that meets two such connections can be cut off with the
        writes behind them unwritten, where develop's code tried a
        single-statement write again at once.

    -   One on which node-postgres failed the write's statement itself, and
        still holds it: a value it cannot turn into a parameter (an object
        that holds a BigInt or a cycle, or whose `toJSON` or `toPostgres`
        throws). node-postgres sends nothing more on such a connection, so
        the queue sends it nothing either: no `SELECT 1`, and for a
        targeted write no ROLLBACK (the server ends the open transaction
        when the connection is destroyed). From 2026-11-08, when targeted
        writes came in, until 2026-11-15, a targeted write with such a
        statement held the queue for good, with nothing logged: its
        ROLLBACK waited behind the statement node-postgres held, and every
        later write stayed in memory.

    The queue's own 5 s cover only the statement it sends after a failure.
    The write's own statements have no timeout of their own: since
    2026-11-16 the pool's TCP keepalive ends one whose server's host has
    gone silent (about 20 s, above), and its connection timeout bounds the
    wait for a connection (10 s), but a server process that stops answering
    on a host that stays up still holds the queue while the write is in
    flight, as it did before.

    Where `DATABASE_URL` carries `query_timeout` (node-postgres's read
    timeout; no file in this repository sets it, checked 2026-11-15), that
    timer fails a statement in the client while the server is still at it,
    on a connection that is up. node-postgres still holds the statement, so
    the queue sends that connection nothing, and the failure gets the one
    retry: a write whose statement is that slow on both attempts is logged
    as given up, though the server may still finish what it was sent. In a
    run here with a 300 ms timeout and a table lock held for 1.2 s, the
    write was logged as given up after 0.6 s and its row was in Postgres
    once the lock was released. The `SELECT 1` after a failure is under
    that timer too: where it runs out before the queue's 5 s, a connection
    that gave neither an answer nor a close is counted as ended, not as one
    that gave no answer (in a run here with a 2 s timeout, behind a proxy
    that kept the server's close from the API, after 2 s; the write then
    landed on another connection).

    Before 2026-11-15 the one retry could be handed an idle connection that
    the server had ended in the same instant as the write's own, and the
    write was dropped with Postgres up. In the runs here (one write in
    flight; one idle pooled connection, or two in a few of the tries; every
    session of the API ended by one statement) that lost 32 of 160 writes
    before the change and none of 280 on its first version, 16 of which
    were handed a second ended connection before they landed. Run again end
    to end through the API on the code as it is now (one API on its own
    database, 40 writes a run, every request answered 201), it lost none
    of 80, where develop's code lost 8 of 40 in the same session: 8 of the
    31 tries that had an idle pooled connection when the sessions were
    ended, none of the 9 that had none. None of the 80 was handed a second
    ended connection; that case is reached in the real-PostgreSQL tests
    through a proxy that keeps the server's FATAL from idle connections
    until they are used.

    What still loses a write. It is given up at its second failure of the
    kind that gets one retry, whichever two those are, or when its attempts
    for ended connections are used up:

    -   Postgres cannot be reached or is restarting. The attempts follow one
        another with no wait between them, so a write attempted while
        Postgres refuses connections has been refused twice within
        milliseconds, whatever ended connections it met first. A restart of
        the server under four writers here left 31 of 520 requests that
        were answered 201 without a row, as it did before the change (32 of
        437). Those runs were on the first version of the 2026-11-15
        change, which waited for an answer with no bound; the bound added
        since does not change what a refused connection meets.
    -   Every one of the attempts above finds its connection ended, the one
        on a connection opened after the first failure included: the server
        is ending the sessions it has just taken.
    -   Postgres refuses the statement on connections that answer.
    -   Its connections give no answer, 5 s each time.
    -   node-postgres cannot send the write (a value it cannot turn into a
        parameter): it fails so on every attempt. The review of 2026-11-15
        found no request that puts such a value in a write. Until
        2026-11-16 what node-postgres had built of the failed statement
        also went out with the next messages the process sent, on any
        connection (pg-protocol 1.13.0 built the messages of every
        connection in the same two buffers, and a statement that failed
        half-built stayed in them): the write's own retry could not connect
        ("Connection terminated unexpectedly"), and the next write's first
        attempt was refused (`08P01`, invalid message format). The lockfile
        now resolves pg-protocol 1.16.1, which empties that buffer when a
        value fails (node-postgres 8.20.0 accepts it, `^1.13.0`). Measured
        on PostgreSQL 16.15 with node-postgres 8.20.0: after such a failure
        a new connection connects and answers with 1.16.1, and could not
        connect with 1.13.0. The connection the failed statement was on
        still answers nothing more under either (node-postgres sent part of
        the statement and never finishes it); the queue does not reuse it.

    Such a write is logged and counted (`db_write_behind_failed`,
    `db_write_behind_failures_total`), though the request that made it was
    answered 2xx, and the queue does not try it again. The change is then
    only in that process's memory, and it is lost unless the same process
    writes that row again first, which only a later write that saves the
    whole row does (most writes save the one row their call returned,
    whole: see "Several API processes on one database"). A delete,
    revocation, consume or sweep writes only what its own call changed, so it
    never writes the lost change. The change leaves memory unwritten when the
    process restarts, when a re-hydrate (or a table reload asked for by a
    process still on the previous release) reloads that table from Postgres, or
    when that row is read back from Postgres: after another process's change to
    it, or after a later delete, revocation, consume or sweep of it from this
    process that Postgres could not apply as the copy did (consuming a reset
    token Postgres never received removes the token from the copy). A Postgres
    restart always drops the LISTEN connection, and the re-hydrate after the
    reconnect reloads every table, so after a restart the change is gone once
    that re-hydrate has reloaded its table (the reconnect is tried again 2 s
    after each failure, and the reload takes as long as the tables do to
    read): an account created during the outage can no longer sign in, even
    on the replica that created it.

-   A peer replica's change that this replica cannot read back at that moment
    (no connection to be had) is logged (`pg_store_peer_refresh_failed`) and
    leaves that row stale in this replica's mirror until it changes again or
    the mirror is re-hydrated. A re-hydrate after a dropped LISTEN connection
    that fails (`pg_store_rehydrate_failed`) is retried 5 s later, one retry
    pending at a time, until one succeeds or the process shuts down.
-   The one-shot command-line tools (`migrate`, `db:import-json`,
    `db:verify-import`, `db:clean-demo-seed`) make their own pools without
    these listeners, so a dropped connection still ends them. They hold no
    write-behind queue.

### The apex domain answers with a placeholder (2026-11-16)

Observed from outside on 2026-11-16, once, from one network.
`https://theblackout.app/` answers every path tried with a "Coming Soon" page
(`200`, `text/html`), and `/.well-known/matrix/server`,
`/.well-known/matrix/client` and `/trust` are among them. The homeserver's name
is `theblackout.app` (`server_name`, which cannot change after launch), so
those two documents are looked up there and nowhere else. What follows:

-   **Federation.** Another homeserver that looks up `theblackout.app` gets
    HTML where it expects the delegation document, so it cannot learn that the
    homeserver is at `matrix.theblackout.app:443`, unless a DNS SRV record or
    port 8448 on the apex says so (neither was checked). The homeserver itself
    answers federation requests at `matrix.theblackout.app`.
-   **Client discovery.** A Matrix client given `theblackout.app` as its server
    cannot discover the homeserver from it. Whether the Blackout app's own
    sign-in depends on that lookup was not checked.
-   **The trust page** is served at `https://chat.theblackout.app/trust`. Its
    generator names `https://theblackout.app/trust` as its address
    (`tools/ci/build-trust-page.mjs`), and that address shows the placeholder.

The configuration in this repository serves both documents from the apex
(`infra/single-server-baseline/nginx/sites-available/theblackout.app.conf`),
and the launch checklist checks them
(`infra/single-server-baseline/synapse/PRODUCTION_LAUNCH.md`), so the apex does
not point at that proxy. Pointing it there, or deciding that this deployment
does not federate, is the operator's
([`ADJACENT_PROTOCOLS_NOSTR_RETICULUM.md`](docs/architecture/ADJACENT_PROTOCOLS_NOSTR_RETICULUM.md),
sections 5 and 7).

### The deployed client serves no script-restricting content security policy (2026-11-16)

-   **Where:** the response headers of the web client. Observed on 2026-11-16:
    `content-security-policy: frame-ancestors 'none'` and nothing more.
-   **State:** nothing in the browser limits what script may run in the page
    or where it may connect. The app's own rules are then the only defence
    against injected content, and one of them was missing until 2026-11-16
    (message search made HTML- and SVG-typed blobs in the app's origin;
    `docs/security/attachment-encryption-2026-11-16.md`, R1).
    `infra/nginx/snippets/security-headers.conf` holds a stricter policy that
    is not what is served, and as written it would block the homeserver's
    images and decrypted audio and video.
-   **Operator decision:** adopt a policy for the client. It needs at least
    the homeserver in `img-src` and `media-src`, `blob:` in `img-src`,
    `media-src` and `connect-src`, and whatever the WebAssembly crypto needs.
    Per `CLAUDE.md`, any change to those files is checked with `nginx -t` and a
    header check per location on a running instance.

### Deploy workflows that have never run (2026-11-16)

`deploy-web.yml` and `deploy-compose-prod.yml` started on a push to `main`
until 2026-11-29; both are now started by hand only, and `release.yml` asks
the production webhook to deploy at tag time only when the repository
variable `RELEASE_TAG_DEPLOYS_PRODUCTION` is `true`
(`docs/security/release-controls-2026-11-29.md`). This repository's default
branch is `develop` and there is no `main`, so neither had ever run: the
Actions history showed no run of either on 2026-11-16. `docker.yml` builds
images on a push to `main` or a `v*` tag, and `release.yml` on a `v*` tag; no
tag exists. So
merging to `develop` deploys nothing and publishes no image. Production is
updated by running `deploy.sh` on the host
(`infra/single-server-baseline/RUNBOOK.md`). Until 2026-11-29 that script
reset the checkout to `origin/develop` and built whatever was there, and
nothing recorded which commit was live. It now builds from the commit id it
is given, labels each image with it, and writes each switch to
`deploy-history.log` in the stack's directory; an image built before that
carries no record of its commit.

### Release signoff

No workflow runs the release gate: it is a script run by hand
(`pnpm guard:blackout-client-release-gate`), and the report it reads is
listed in `.gitignore`, so it cannot be committed for CI to check. Until
2026-11-16 this entry called it "the CI release gate"
(`docs/security/trust-claims-2026-11-16.md`, T26). The release gate
(`tools/ci/check-blackout-client-release-gate.mjs`) requires a populated
`apps/blackout-client/docs/release/staging-signoff.report.json`. The
generator at `tools/ci/generate-staging-signoff.mjs`
(`pnpm release:generate-signoff`) emits the canonical shape from current
HEAD; the three `manualVerification.*` flags require human attestation
on real Tauri/Capacitor builds and are left `false` by default. Full
workflow in
[`docs/operations/runbooks/staging-signoff.md`](docs/operations/runbooks/staging-signoff.md).

### Phase 0 archive push

The historical Element-fork archive branch (`archive/element-web-fork`)
and tag (`v0-element-fork`) exist locally but have not been pushed to
`origin`. This is preservation-only and doesn't block any forward work
(see [`docs/archive/PHASE0_STATUS.md`](docs/archive/PHASE0_STATUS.md) note
for the supersession rationale). Pushing
requires a clone with write access — it can't be done from the CI
sandbox.

### CI build wrapper

`apps/blackout-server/.ci/scripts/auditwheel_wrapper.py:53` contains a
`HACK` comment about an older-pip wheel-tag workaround inherited from
upstream Synapse tooling. CI-only, not user-facing.

---

## Filing a report

If you hit something not in this list, please file an issue with:

-   Platform (web / desktop / mobile + OS version)
-   Den / room context (public or your own test den)
-   Steps to reproduce
-   Whether feature flags or env vars deviate from defaults

Reports about anything in this document are still welcome if you have
new repro detail — just reference the section so we can avoid dupes.
