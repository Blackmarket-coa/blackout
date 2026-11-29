# Dependency advisory triage — 2026-11-29

**State: resolved on 2026-11-29 by upgrading** (way B below), at the
operator's request ("Fix prs with failing checks"). The client now uses
i18next 26.7.2 and react-i18next 17.1.13. Nothing was added to the allowlist;
the withdrawn deepmerge entry was removed from it, so it accepts nothing.

One new advisory turns CI's **Dependency audit (no un-triaged advisories, any
severity)** (`ci.yml`, osv-scanner v2.3.3 on `pnpm-lock.yaml`) red, and the
same scanner step in `security.yml`'s **Dependency vulnerability audit**. It
was seen on PR #1024's branch, which until this fix changed no dependency:
against `develop`'s base its only changes to a `package.json` were two script
lines, and `pnpm-lock.yaml` was untouched. `develop` was red the same way: in
its run 46208523795 on `0b6e40281a` (00:53Z on 2026-11-29) the Dependency
audit job was the only failure.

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

## The two ways, as first written

The record first stopped here, leaving the choice to the operator, because
accepting an advisory changes what a security gate lets through.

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

## Done: B

-   **Versions.** `apps/blackout-client`: `i18next` 23.12.2 to **26.7.2**, the
    last 26.x (2026-11-05; 27.x changes more defaults, among them
    `fallbackLng`); `react-i18next` 15.0.0 to **17.1.13**, whose peer range
    (`i18next >= 26.2.0`) is the 26 line's. 26.3.4 is the first fixed version.
    The two plugins stay: `i18next-http-backend` 4.0.4 and
    `i18next-browser-languagedetector` 8.0.0 declare no peer range on i18next.
-   **The lockfile** changes only those two and what react-i18next 17 brings:
    `html-parse-stringify` 3.0.1 to 4.0.1 (which drops `void-elements`),
    `use-sync-external-store` 1.7.0, and `@babel/runtime` 7.29.16 beside the
    7.29.2 others use.
-   **The allowlist.** The deepmerge entry is removed (withdrawn advisory),
    and its note in `.trivyignore` says so. `osv-scanner.toml` now accepts
    nothing.
-   **What changed upstream, read before the change** (i18next's changelog,
    24.0.0 to 26.7.2; react-i18next's, 15 to 17). None of it touches this
    setup:
    -   24.0.0 removed the pre-v4 JSON formats and made `Intl` mandatory. The
        two locale files have no plurals; every supported browser has `Intl`.
    -   25.0.0 routes detected languages through the best-match lookup.
        `load: 'languageOnly'` still reduces `de-CH` to `de` (tested below).
    -   26.0.0 removed `initImmediate`, the legacy `interpolation.format`,
        `simplifyPluralSuffix` and the support notice. None is set here.
    -   26.7.0 deprecates guessing a backend's calling convention from its
        arity, with a warning in debug mode only (`debug: false` here).
    -   react-i18next 16 and 17 change `Trans` key generation and drop
        TypeScript support for React below 18. The client uses neither
        `Trans` nor React below 18.

## Checked

-   **OSV, asked directly** (`api.osv.dev` query, 2026-11-29): no known
    advisory for i18next 26.7.2, react-i18next 17.1.13, html-parse-stringify
    4.0.1, use-sync-external-store 1.7.0 or @babel/runtime 7.29.16. The same
    query for i18next 23.12.2 returns GHSA-6jcc-5g8w-32mx, so it matches.
-   `pnpm audit --prod --audit-level moderate` (`guard:audit-clean`): "No
    known vulnerabilities found".
-   **A test of the setup itself**, `tests/unit/app/i18n.test.tsx` (3). Until
    now no test loaded a locale file. It imports the real `src/app/i18n.ts`,
    serves `public/locales` to its HTTP backend, and checks: a `de-CH`
    browser gets `de.json` and the `en.json` fallback and nothing else;
    interpolation, unescaped as configured; the English fallback for a
    language with no file; and a component using `useTranslation` that
    re-renders when the language changes. Each of five breakages of the setup
    (language-only loading, escaping, the React binding, the locale path, the
    fallback language) fails it.
-   Client: the unit suite, `tsc --noEmit`, eslint on the three files that
    use i18next, and `vite build`.
-   **The built bundle in a browser**: `dist/` served locally and opened in
    chromium with a German locale. It requested `/public/locales/de.json` and
    `/public/locales/en.json` (both 200), stored the detected `de-DE`, and
    logged no error.

## Not checked

-   The osv-scanner binary was not run here; CI runs it on the push.
-   Every screen that shows translated text. Two components use it (the GIF
    picker and the room composer); the browser check above loads the app,
    not those screens.
