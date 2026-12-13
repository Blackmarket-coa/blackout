[![Chat (devs)](<https://img.shields.io/matrix/blackout-dev:theblackout.app?label=chat%20(devs)&logo=matrix>)](https://matrix.to/#/#blackout-dev:theblackout.app)
[![Chat (testers)](<https://img.shields.io/matrix/welcome:theblackout.app?label=chat%20(testers)&logo=matrix>)](https://matrix.to/#/#welcome:theblackout.app)

# Blackout

> **Implementation review (2026-11-12):** [Source/CI status and remaining gaps](docs/IMPLEMENTATION_STATUS_2026-11-12.md) separates code from operational availability. Platform enhancement features are **one-time purchases; no subscription**. Existing recurring platform-plan assumptions require migration through FBM. Recorded passing CI does not close documented operational defects or establish live availability.

Federated, end-to-end-encrypted communication platform built on the Matrix
protocol — with first-class governance, mutual aid, steganography, and
deaddrop encrypted messaging (Dead Drop envelopes use post-quantum hybrid
encryption, X25519 + ML-KEM-768; regular Matrix rooms use standard Matrix
E2EE). Voice and video are LiveKit-based and only work on deployments where
LiveKit is configured (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`
on the API server). It also ships OPSEC tooling (panic button, burner
identities, dead-man's switch (experimental; see
[`KNOWN_LIMITATIONS.md`](KNOWN_LIMITATIONS.md))), a creator economy (live streaming, tips,
subscriptions, marketplace), Twitch and YouTube account linking and chat
bridges (Kick account linking is not yet available), Discord bridging that
requires a separately deployed mautrix-discord bridge (not part of the
baseline stack), and a sandboxed plugin ecosystem — see the
[feature overview](docs/features/OVERVIEW.md) for the full map. This
repository is a pnpm/turborepo monorepo containing web, Tauri desktop,
Capacitor mobile, a Synapse-derived homeserver, and a Node/Hono API server.

## Product direction: meaningful participation

**Live debate direction (December 13, 2026):** [Familiar live participation, quick in-room evidence, member-connected AI and human/AI matches](docs/coliseum/LIVE_DEBATE_PARITY_EVIDENCE_AND_AI_MATCHES.md) records planned requirements and open acceptance checks. AI competitors are clearly labeled and host-enabled; encrypted/Blackmask content remains excluded from AI access. This is a documentation update, not a shipped-feature claim.

**App experience direction (2026-11-20):** [Blackout app plan](docs/product/BLACKOUT_APP_PLAN.md) defines Home, Coalition, Coliseum, and You; a complete nested-tab migration map; contribution-based standing and measured reach; crowd participation; creator workflows; and iOS/Android acceptance. It preserves the Circle/Reach contract and records planned work separately from existing code and verified availability.

**FBM integration direction (2026-11-12):** [Coalition integration contract](docs/coalitions/FBM_UNIFIED_PORTAL_INTEGRATION.md) records reuse of the existing Coalition map, needs/resources/projects/tasks, events and chat inside FBM's character-built unified member portal. FBM owns the market/equipment/checkout; Blackstar owns transport operations. This is an integration plan, not a claim the composed experience is deployed.

Blackout's longer-term product direction extends its secure communication and cooperative governance foundation into a daily-use social experience that helps people **discover, express, connect, compete, learn, organize, and earn**. Passive participants should gain meaningful personal or community value; active creators and organizers should have clearer paths to collaboration, distribution, and economic returns.

Planned experience areas include The Void (anonymous conversation starters with voluntary identity reveal), expanded Coliseum debates and faction play, creator workflows linked to FBM, cooperative games and missions, and opt-in real-world discovery. These are **strategic priorities, not a claim that every feature is shipped**. Community autonomy must coexist with privacy, moderation appeals, and safeguards against threats, doxxing, and targeted harassment.

See [Blackout Habit & Participation Strategy](docs/BLACKOUT_HABIT_AND_PARTICIPATION_STRATEGY.md) for the problem map, participation modes, sequencing, ecosystem responsibilities, and success measures.

## For testers (no setup required)

-   Hosted instance: **[`https://chat.theblackout.app`](https://chat.theblackout.app)**
    (web client; `matrix.theblackout.app` is the homeserver API, not the app).
-   **Join the beta — no CLI needed:** registration is invite-gated. A standing
    community invite link is not yet published here; request one via the
    [invite-request issue template](https://github.com/Blackmarket-coa/blackout/issues/new/choose)
    and you'll get a link that pre-fills the registration token so you never
    have to touch the CLI.

    > _Maintainers: once a multi-use community invitation is minted via the
    > invitations flow (`POST /v1/invitations`, or the in-app Invitations panel),
    > publish it here as `https://chat.theblackout.app/invite/<TOKEN>` and
    > remove this note._

-   Browse public rooms before signing up at
    [`https://chat.theblackout.app/explore`](https://chat.theblackout.app/explore).
-   See [`TESTERS.md`](TESTERS.md) for the 5-minute orientation and what to try first.
-   **Sell a digital product:** the black market is open to sellers — see
    [`docs/guides/selling-on-the-black-market.md`](docs/guides/selling-on-the-black-market.md)
    for the full path (blackout products and plain digital goods).
-   During the **96-hour V1 Test Flight**, open the Coliseum Coalition once
    you're signed in — eight challenges, each a real area we want stress-tested.
    Briefs: [`docs/coliseum/`](docs/coliseum/README.md).
-   Report what you find via [Issues](https://github.com/Blackmarket-coa/blackout/issues/new/choose) or [Discussions](https://github.com/Blackmarket-coa/blackout/discussions).
-   Pick a role (Scout / Operator / Builder / Signal / Federation Team) in [`CONTRIBUTOR_ROLES.md`](CONTRIBUTOR_ROLES.md).

## What this repo contains

For the full map of implemented features — core comms, safety/OPSEC tooling
(panic button, burner identities, dead-man's switch (experimental; see
[`KNOWN_LIMITATIONS.md`](KNOWN_LIMITATIONS.md)), canary tripwires),
governance and coalitions, the creator economy (streaming, tips,
subscriptions, marketplace), Twitch/YouTube bridges (Kick linking not yet
available; Discord bridging needs mautrix-discord deployed), and the
plugin ecosystem — see
[`docs/features/OVERVIEW.md`](docs/features/OVERVIEW.md).

-   Web client (`apps/blackout-client`) — Matrix-protocol web app with Blackout's feature plugins.
-   Desktop wrapper: `blackout-desktop` (Tauri)
-   Mobile wrapper: `blackout-mobile` (Capacitor)
-   Mobile native workspace: `mobile/` (shared auth/session, native bridge contracts, and core surface controllers)
-   API server (`packages/api`) — Hono-based runtime delegated to by `apps/blackout-server`.
-   Homeserver (`apps/blackout-server`) — Synapse-derived; see deployment assets under `deploy/` and `infra/`.
-   Coalition + governance primitives (`packages/core/src/coalition/`, `packages/core/src/governance/`).
-   Blackout governance-focused features and rollout documentation.
-   A steganography subsystem with test coverage and developer tooling.

Key areas:

-   Monorepo apps: `apps/*`
-   Shared packages: `packages/*`
-   App bootstrap/runtime: `src/vector/*`
-   Main client features and UI: `src/components/*`, `src/models/*`, `src/settings/*`
-   Steganography code: `src/steganography/*`
-   Feature and rollout documentation: `docs/*`

For beta testers:

-   [`KNOWN_LIMITATIONS.md`](KNOWN_LIMITATIONS.md) — features deferred for beta, deduped against testing reports

For security context, start with:

-   [`THREAT_MODEL.md`](THREAT_MODEL.md) — top-level adversary model, trust boundaries, accepted residual risks
-   [`SECURITY.md`](SECURITY.md) — vulnerability disclosure process

For deeper architecture context:

-   `docs/repository_functionality_analysis.md`
-   `docs/features/governance_features_analysis.md`
-   `docs/blackout-reuse-completion-tracker.md`
-   [`docs/matrix-upstreams.md`](docs/matrix-upstreams.md) (upstream Matrix dependency registry with adoption decisions)
-   `docs/distributed_self_healing_blueprint.md`
-   `docs/deploying-blackout-fedora-tauri.md`
-   `docs/blackout-monorepo-work-required.md` (active migration work plan)
-   `docs/blackout-monorepo-qa-writeup.md` (QA baseline + migration changelog)

---

## Self-healing federation architecture (Blackout roadmap)

This project now defines a target architecture for a decentralized, encrypted, self-healing federation model that can run on low-power nodes (including recycled Android phones).

Primary blueprint:

-   `docs/distributed_self_healing_blueprint.md`
-   `docs/deploying-blackout-fedora-tauri.md`

What the blueprint includes:

-   Event-sourced, append-only, hash-linked data model
-   CRDT-based deterministic state rebuild
-   Peer replication + gossip discovery + snapshot/replay recovery
-   End-to-end encryption model (X25519, AES-GCM, ratchet flows)
-   Governance features (voting, tasks, bounty ledger, streaming)
-   Migration strategy that preserves compatibility during rollout

Implementation status should be tracked in:

-   `docs/project_completion_tracker.md`

---

## Completed Blackout architecture (mental model)

```text
blackout/  (monorepo root)
│
├─ apps/
│  ├─ blackout-client        # main frontend (Cinny-based)
│  │   ├─ core shell
│  │   ├─ feature registry
│  │   ├─ routes/nav/settings
│  │   └─ feature plugins
│  │       ├─ chat
│  │       ├─ governance
│  │       ├─ forum
│  │       ├─ deaddrop
│  │       ├─ moderation
│  │       └─ steganography
│  │
│  ├─ blackout-server        # backend
│  │   ├─ auth
│  │   ├─ db
│  │   ├─ middleware
│  │   └─ feature modules
│  │       ├─ governance
│  │       ├─ forum
│  │       ├─ deaddrop
│  │       └─ moderation
│  │
│  └─ deaddrop-appservice    # Matrix appservice for deaddrop
│
├─ packages/
│  ├─ api                    # Blackout API runtime (Hono)
│  ├─ blackout-protocol      # shared event types + schemas
│  ├─ blackout-sdk           # shared API/network helpers
│  ├─ companion-blackout     # Bitfocus Companion module
│  ├─ config                 # config/env helpers
│  ├─ contracts              # API contracts
│  ├─ core                   # shared runtime logic
│  ├─ design                 # tokens/themes
│  ├─ mobile                 # shared native logic + release tooling
│  ├─ plugins-sdk            # plugin authoring SDK
│  └─ ui                     # shared UI
│
├─ blackout-desktop
├─ blackout-mobile           # Capacitor shell (current runnable mobile app)
├─ mobile/                   # newer shared-native workspace
│
├─ legacy/
│  └─ blackout-web           # preserved Element/Cinny-era code not in active path
│
├─ tools/
├─ test/
├─ pnpm-workspace.yaml
├─ turbo.json
└─ package.json
```

Runtime flow:

```text
User
  │
  ▼
blackout-client
  │
  ├─ loads feature plugins from registry
  │
  ├─ uses @blackout/sdk for actions
  │
  ▼
@blackout/sdk
  │
  ├─ uses shared types from @blackout/protocol
  │
  ▼
blackout-server
  │
  ├─ validates/contracts
  ├─ runs feature module logic
  ├─ stores data
  └─ emits/handles feature events
```

Feature-level flow:

```text
Feature Plugin in Client
   │
   ├─ UI components
   ├─ routes
   ├─ nav items
   ├─ settings entries
   └─ capability checks
        │
        ▼
   @blackout/sdk
        │
        ▼
   blackout-server module
        │
        ▼
   shared event/contracts in @blackout/protocol
```

System ownership rules:

-   `blackout-client` owns the user-facing experience.
-   `blackout-server` owns backend behavior.
-   `blackout-protocol` owns shared meaning.
-   `blackout-sdk` owns client/server wiring.

In shorthand: **Cinny UI shell + modular features + shared SDK + shared protocol + modular backend**.

---

## Minimum viable bridges

For a practical initial integration footprint, start with:

-   **Hookshot (webhooks):** good default for inbound webhooks, feed mirroring, and lightweight workflow automation.
-   **`matrix-appservice-bridge` family path:** add IRC/Discord/Slack bridges by deploying the relevant appservice bridge sidecar and registering each appservice in Synapse (`app_service_config_files`).
-   **When to prefer Mautrix bridges:** choose Mautrix when you need protocol-specific maturity (e.g., richer media/thread parity or stronger community-maintained bridge semantics) and can accept the extra operational surface.

Operational readiness checklist for bridge deployments:

-   Define ingress and Synapse-side rate limits before exposing webhook or federation-facing bridge endpoints.
-   Run bridge bots with least privilege (room-scoped moderator roles rather than server-wide admin whenever possible).
-   Store bridge tokens/registration secrets in a secret manager (not plaintext `.env` in production), and rotate regularly.

---

## Quick start

### Prerequisites

-   Node.js `>=22.11` (matches `engines.node`; `.node-version` and CI both pin major 22)
-   pnpm `9.15.4` (or compatible 9.x)

### Local setup

```bash
git clone https://github.com/Blackmarket-coa/blackout.git
cd blackout
pnpm install
cp config.sample.json config.json
cp apps/blackout-server/.env.example apps/blackout-server/.env
cp apps/blackout-client/.env.example apps/blackout-client/.env
```

-   `config.json` is the client's runtime Matrix/homeserver config (Element/Cinny-style). Edit as needed — see `docs/config.md`.
-   Each `.env` file holds workspace-local secrets and build settings for that app.

### Build

```bash
pnpm build
```

### Run app workspaces

```bash
pnpm web:dev
pnpm desktop:dev
pnpm mobile:dev
```

> `mobile:*` root scripts use the Capacitor shell in `blackout-mobile/` (the current runnable mobile app path).
> `mobile:workspace:*` scripts target the new `mobile/` workspace for shared native logic and release tooling.
> `pnpm mobile:dev` is a safe preflight + web-bundle build (no platform sync).

Build individual apps:

```bash
pnpm web:build
pnpm desktop:build
pnpm mobile:build
```

Open native projects:

```bash
pnpm mobile:open:ios
pnpm mobile:open:android
```

Platform-specific sync:

```bash
pnpm mobile:sync:android
pnpm mobile:sync:ios
```

On Windows, use the same command:

```bash
pnpm build
```

### Build and run the canonical frontend

```bash
pnpm --filter @blackout/client build
pnpm --filter @blackout/client dev
```

> Canonical frontend package: `@blackout/client` (`apps/blackout-client`).

Default local URL:

-   Frontend app: `http://localhost:5173/`

### Deploy to Railway

1. Create a new Railway project and connect this GitHub repo.
2. Use Node.js 22+ and pnpm 9.x.
3. Set commands:
    - Build: `pnpm install --frozen-lockfile && pnpm --filter @blackout/client build`
    - Start: `pnpm --filter @blackout/client dev -- --host 0.0.0.0 --port $PORT`
4. Expose `PORT` (Railway sets this automatically).
5. Verify:
    - `/` returns the frontend app.

### Legacy frontend quality checks (`legacy/blackout-web`)

```bash
pnpm --filter @blackout/blackout-web test:unit
pnpm --filter @blackout/blackout-web test:integration
pnpm --filter @blackout/blackout-web test:e2e
```

---

## Development workflow

Recommended baseline checks before opening a PR:

```bash
pnpm lint
pnpm test
pnpm --filter @blackout/client run typecheck
```

`pnpm test` runs `turbo run test` across every workspace, including the main
frontend. To iterate on just the client:

```bash
pnpm web:test                                  # client unit tests
pnpm --filter @blackout/client run test        # client unit + smoke
pnpm --filter @blackout/client run test:e2e    # Playwright (needs pnpm web:build first)
```

There is no root `typecheck` script — run it per workspace as above.

For steganography-specific changes in the legacy web surface, run targeted suites too:

```bash
pnpm --filter @blackout/blackout-web test
```

Helpful docs:

1. `developer_guide.md`
2. `code_style.md`
3. `CONTRIBUTING.md`
4. `docs/qa-triage-start.md`
5. `docs/repo-readiness-next-steps.md`
6. `mobile-application-build-guide.md`
7. `docs/operations/runbooks/mobile_release_hardening_checklist.md`

---

## Notes for AI-assisted editing

Use this section when working with coding agents or AI copilots.

### 1) Scope the change before editing

-   Ask the AI to name exact files it plans to modify.
-   Keep changes small and subsystem-focused.
-   Prefer incremental PRs over large mixed refactors.
-   Require an explicit pre-edit file plan (exact relative paths) and reject edits outside that list unless the AI updates the plan first.
-   Require justification whenever the AI proposes creating a new design token or UI component (why reuse was insufficient, where it will be consumed, and why it belongs at that layer).

### 2) Require explicit validation commands

Ask AI to run and report exact commands for the touched area, at minimum:

```bash
pnpm lint
pnpm test
pnpm --filter <package-name> test
```

If a command is skipped, require a reason (missing dependency, environment constraint, etc.).

### 3) Preserve behavior unless change request says otherwise

When prompting AI, state clearly:

-   “No behavioral changes unless explicitly requested.”
-   “Do not silently rename exported APIs.”
-   “Do not remove tests without replacement.”

### 4) Prefer targeted tests over blanket runs while iterating

During development, ask AI to run narrow tests first (closest unit/integration target), then broader validation before final commit.

### 5) Demand human-review-friendly outputs

Ask AI to include in each update:

-   What changed
-   Why it changed
-   Risk areas
-   Follow-up checks

This keeps reviews fast and avoids hidden side effects.

### 6) Use repo docs as source of truth

Direct AI to prefer repository docs over assumptions:

-   `docs/config.md`
-   `developer_guide.md`
-   `docs/playwright.md`
-   `docs/features/*`

### 7) Safety checklist for PR-ready AI changes

Before merge, confirm the AI has:

-   Kept secrets and credentials out of code/logs
-   Avoided broad formatting-only churn
-   Updated docs for behavior/config changes
-   Added or updated tests for new logic
-   Included rollback notes for risky changes

### 8) Reuse shared packages before app-local additions

Before accepting app-local styling or logic in `apps/*`, require AI to explicitly check and document whether reuse is possible from:

-   `packages/design` (tokens, themes, primitives)
-   `packages/ui` (shared UI building blocks)
-   `packages/core` (shared business/runtime logic)

Only allow new app-local implementations when those packages cannot satisfy requirements without causing coupling or regressions, and require that rationale in the PR summary.

---

## Security notes (hosting)

Do **not** host the Blackout web client on the same domain as your homeserver.

Recommended response headers:

-   `X-Frame-Options: SAMEORIGIN`
-   `Content-Security-Policy: frame-ancestors 'self'`
-   `X-Content-Type-Options: nosniff`
-   `X-XSS-Protection: 1; mode=block`

See [`SECURITY.md`](SECURITY.md) for the full disclosure process and
[`THREAT_MODEL.md`](THREAT_MODEL.md) for trust boundaries.

---

## Caching requirements

When self-hosting, ensure these are not cached:

-   `/config.*.json`
-   `/i18n`
-   `/home`
-   `/sites`
-   `/index.html`

Also set `Cache-Control: no-cache` for `/` so clients revalidate on reload after deployment.

---

## Running as desktop app

Blackout ships a Tauri desktop wrapper in `blackout-desktop/`.

-   Prebuilt releases: <https://github.com/Blackmarket-coa/blackout/releases>
-   Local dev: `pnpm desktop:dev`
-   Production build: `pnpm desktop:build`
-   Signing-chain verification (per-OS): see `blackout-desktop/docs/signing-verification.md` (under construction; tracked in launch-prep seeded issues)
-   Desktop config overrides: `docs/config.md#desktop-app-configuration`

---

## Translations

-   Translator guide: `docs/translating.md`
-   Developer localization guide: `docs/translating-dev.md`

---

## Module system

Blackout is extended at runtime via the feature-plugin registry. Each plugin
is a self-contained module loaded by the client runtime; the chat,
governance, forum, deaddrop, moderation, and steganography surfaces are
themselves plugins built on this registry.

-   Plugin authoring: see the in-tree plugins under `apps/blackout-client/src/app/features/` for working examples.
-   Configuration: `docs/config.md#modules`
-   Discussions for new plugin ideas live in the [Plugin Ideas Discussion category](https://github.com/Blackmarket-coa/blackout/discussions/new?category=plugin-ideas).

---

## Issue triage

Issues are triaged by maintainers and `role:operator` contributors during
the V1 Test Flight. The full label scheme lives in
[`.github/labels.yml`](.github/labels.yml). Key dimensions:

-   `T-*` — type of work (Defect, Enhancement, Task, etc.)
-   `severity:*` — defect severity (critical → papercut)
-   `surface:*` — web / desktop / mobile / server
-   `area:*` — subsystem (coalition, governance, mutual-aid, steganography, deaddrop, livekit, federation, voice-video, performance, onboarding, e2ee)
-   `challenge:*` — Coliseum challenge linkage (during the test flight)
-   `H{N}-{N}` — test-flight cohort timestamp

Contributor workflow expectations are in [`CONTRIBUTING.md`](CONTRIBUTING.md).

---

## Copyright & license

Copyright (c) 2014-2017 OpenMarket Ltd  
Copyright (c) 2017 Vector Creations Ltd  
Copyright (c) 2017-2025 New Vector Ltd  
Copyright (c) 2024-2026 Black Market Coalition

Licensed under one of:

1. GNU Affero General Public License v3 (or later) — see [`LICENSE-AGPL-3.0`](LICENSE-AGPL-3.0)
2. GNU General Public License v3 (or later) — see [`LICENSE-GPL-3.0`](LICENSE-GPL-3.0)
3. Blackout Commercial License (paid, by agreement) — see [`LICENSE-COMMERCIAL`](LICENSE-COMMERCIAL)

Upstream Element/Matrix copyrights are preserved per the project's AGPL/GPL
inheritance.

---

## Deployment-ready workflow (canonical)

Canonical deployable applications:

-   Frontend: `apps/blackout-client`
-   Backend: `apps/blackout-server` (runtime delegates to `@blackout/api`)

Canonical shared runtime packages:

-   `packages/blackout-protocol`
-   `packages/blackout-sdk`

For local bootstrap steps, see [Quick start](#quick-start) above.

### Deployment config locations

-   Infrastructure configs and docs: `infra/`
-   Existing production compose and container assets: `deploy/docker/`
-   Kubernetes manifests: `deploy/kubernetes/`

### Health checks in CI

`.github/workflows/ci.yml` runs per-workspace jobs rather than the root
aggregate scripts — chiefly `@blackout/client` and `@blackout/api` eslint,
`typecheck` for the client and API, `test:coverage` and `test:integration` for
the client, mobile preflight, per-project builds, plus the `qa:monorepo` and
`guard:*` gates.

Locally, the closest equivalent from the monorepo root is:

```bash
pnpm install
pnpm lint
pnpm build
pnpm test
```

Deployment readiness checklist and current status:

-   `docs/deployment/readiness-checklist.md`


## Shared privacy and security documentation

Blackout retains its social/community and Matrix service authority; these references connect its privacy surfaces to Blackmask protection workflows and relevant engineering research.

- [Blackmask individual and organization security plan](https://github.com/Blackmarket-coa/blackmask/blob/main/docs/black-mask/individual-and-organization-security-plan.md) — 36 proposed workflows, audiences, permissions, recovery and integration boundaries.
- [Shared privacy and security OSS catalogue](https://github.com/Blackmarket-coa/blackout/blob/develop/docs/product/BLACKOUT_PRIVACY_SECURITY_OSS_CATALOG.md) — evaluated app, companion, server and development-tool candidates, with primary sources, maintenance/license cautions and screening evidence.
- [Blackmask software map](https://github.com/Blackmarket-coa/blackmask/blob/main/docs/black-mask/software-map.md) — the six Privacy sections, workflow ownership and cross-app handoffs.

These are planning and evaluation references. Feature implementation, dependency adoption and production readiness require their own evidence.

## Problem registry, Coliseum research and creator participation — November 29, 2026

Coliseum is edutainment within Blackout: a vertical video experience connected to a durable, searchable learning record. These are target requirements, separate from verified release behavior.

- [Full Coliseum strategy and 192 debate topics](docs/coliseum/STRATEGY_AND_TOPIC_CATALOG.md): problem attribution, Armory evidence, official source intake, recent-topic search, private topic watching, contests, experiments and revisable conclusions.
- [Global livestream income and recorded-video opportunities](docs/research/LIVESTREAM_CREATOR_INCOME_AND_RECORDED_VIDEO.md): 20 research sources, participant/earning gaps, live-to-recorded participation, pilots and outcome measures.
- [FBM problem registry](https://github.com/Blackmarket-coa/free-black-market/blob/main/docs/FBM_PROBLEM_REGISTRY_AND_LONG_TERM_GOALS.md): 48 families with existing-work highlights and near, medium and long horizons.
- [Participation and research feature map](docs/features/BLACKOUT_LIVE_PARTICIPATION_FEATURE_MAP.md#problem-records-armory-and-recorded-participation--november-29-2026): delivery boundaries and acceptance.

Use explicit participation controls; feed navigation never silently votes or enables camera/microphone. Audience winners, evidence findings and community decisions remain separate.
