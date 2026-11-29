# Dependency advisory triage — 2026-11-29

**State: explained, not resolved. The allowlist was not changed, and the two
audit jobs stay red until the operator chooses one of the two ways below.**

One new advisory turns CI's **Dependency audit (no un-triaged advisories, any
severity)** (`ci.yml`, osv-scanner v2.3.3 on `pnpm-lock.yaml`) red, and the
same scanner step in `security.yml`'s **Dependency vulnerability audit**. It
was seen on PR #1024's branch, which changes no dependency: against
`develop`'s base its only changes to a `package.json` are two script lines,
and `pnpm-lock.yaml` is untouched. `develop`'s lockfile is the same one, so
either job fails there the same way whenever it next runs.

Read from the log of job 141264564014 (push run 46236793663, 07:11Z):

| Advisory            | CVSS (v3.1) | Package | Version | Fixed  |
| ------------------- | ----------- | ------- | ------- | ------ |
| GHSA-6jcc-5g8w-32mx | 5.9         | i18next | 23.12.2 | 26.3.4 |

"Total 1 package affected by 1 known vulnerability (0 Critical, 0 High, 1
Medium, 0 Low, 0 Unknown)", and one warning: "`osv-scanner.toml` has unused
ignores: GHSA-gcqx-w48m-w2h4".

`pnpm audit --prod --audit-level moderate` (the local `guard:audit-clean`)
reports the same one, as Moderate, on two paths: the client's own `i18next`
and `react-i18next` 15.0.0's. `pnpm audit --prod --audit-level high`, the
step CI runs, passes.

## The advisory

GHSA-6jcc-5g8w-32mx (CVE-2026-63402), published 2026-11-23 20:53Z. CVSS 3.1
`AV:N/AC:H/PR:L/UI:N/S:U/C:N/I:L/A:H`, CWE-1321 and CWE-471. As OSV's record
has it:

-   `deepExtend` (i18next `src/utils.js`) tests whether a key exists with the
    `in` operator, which also finds inherited properties. Given a source key
    that names a built-in every object inherits (`hasOwnProperty`,
    `toString`, `valueOf`), it recurses into the shared object, and with
    `overwrite` set it can replace a property of it: a denial of service for
    the whole page or process.
-   It is reached through `addResourceBundle(lng, ns, data, deep, overwrite)`,
    and only with **both** `deep` and `overwrite` true, on data an attacker
    controls. The advisory says no standard i18next backend or integration
    calls it that way.
-   Affected: every version below 26.3.4. Fixed: 26.3.4 only. Nothing is
    listed for the 23.x, 24.x or 25.x lines.

## Does it apply here

Checked in this repository on 2026-11-29; it does not, as the code stands:

-   In the installed i18next 23.12.2, `deepExtend` has one caller:
    `ResourceStore.addResourceBundle`, when its `deep` argument is truthy.
-   `addResourceBundle` has one caller inside i18next, the backend
    connector's `loaded`, which passes `deep` as `undefined`.
-   None of the other installed i18next packages (`react-i18next` 15.0.0,
    `i18next-http-backend` 4.0.4, `i18next-browser-languagedetector` 8.0.0)
    contains a call to either.
-   No tracked source file calls `addResourceBundle`, `addResources` or
    `addResource`.
-   i18next is a dependency of `apps/blackout-client` only. Its setup
    (`src/app/i18n.ts`) loads `/public/locales/{{lng}}.json` from the app's
    own origin; two locale files exist, 17 lines each.

A plugin or injected script running in the page could make the call, and
could as easily change the built-ins directly; the advisory gives it nothing
it does not already have.

## The deepmerge entry is dead

GHSA-gcqx-w48m-w2h4 (deepmerge, accepted on 2026-10-30) was **withdrawn** on
2026-11-16 18:55Z: "it does not describe a security vulnerability". OSV no
longer matches deepmerge 4.3.1, which is still in the lockfile, so the
scanner reports the entry as an unused ignore on every run. This
repository's practice has been to remove such an entry rather than leave it:
if the advisory is ever reinstated the scan should fail, not stay silenced.

## The decision, not taken here

Changing what a security gate accepts is the operator's call, so nothing in
`osv-scanner.toml` or `pnpm.auditConfig` was edited.

**A. Accept it for a fixed time, with the reason above.** The allowlist's own
rule allows that when an advisory does not apply and there is a plan to
upgrade. It would be one `[[IgnoredVulns]]` entry for GHSA-6jcc-5g8w-32mx
with an `ignoreUntil` date, the same id in `pnpm.auditConfig.ignoreGhsas`
(or `guard:audit-clean` fails locally), and the removal of the deepmerge
entry. It should come with a guard that fails if any tracked source starts
calling `addResourceBundle`, since the acceptance rests on nobody doing so.

**B. Upgrade i18next to 26.3.4 or later.** That is three major versions.
Not looked at here: what versions 24, 25 and 26 changed, and whether
`react-i18next` 15.0.0 works with 26. The client's use is small (the setup
file and two components), which is in its favour. It is a change of its own,
with the client's tests and a look at both languages in a running build.

Either way the deepmerge entry should go.

## Not checked

-   The scanner was not re-run here; the rows above are from the CI log.
-   Whether a run on `develop` itself has failed yet.
-   i18next's own changelog for versions 24 to 26.
