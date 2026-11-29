// @vitest-environment jsdom
// The app's translation setup (src/app/i18n.ts), run for real: its HTTP
// backend fetching the locale files in public/locales, the language
// detector, and react-i18next re-rendering a component when the language
// changes.
//
// Written for the move from i18next 23 to 26 and react-i18next 15 to 17
// (2026-11-29, docs/security/dependency-advisories-2026-11-29.md). Nothing
// else in the suite loads a locale file, so a version that stopped reading
// this setup would have passed every other test.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import { act } from 'react-dom/test-utils';
import ReactDOM from 'react-dom/client';
import { useTranslation } from 'react-i18next';

const localesDir = join(__dirname, '../../../public/locales');
const requested: string[] = [];

// The backend calls fetch() for each locale file. Serve the real files, and
// a 404 for anything else, the way the static server would.
const fakeFetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString();
    requested.push(url);
    const match = /\/public\/locales\/([a-zA-Z-]+)\.json$/.exec(url);
    if (!match) return new Response('not found', { status: 404 });
    try {
        const body = readFileSync(join(localesDir, `${match[1]}.json`), 'utf8');
        return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
    } catch {
        return new Response('not found', { status: 404 });
    }
});

const realFetch = globalThis.fetch;
let i18n: typeof import('i18next').default;

beforeAll(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    globalThis.fetch = fakeFetch as unknown as typeof fetch;
    // A browser asking for Swiss German first; the setup loads languages only.
    Object.defineProperty(window.navigator, 'languages', {
        configurable: true,
        get: () => ['de-CH', 'en'],
    });
    window.localStorage.removeItem('i18nextLng');
    ({ default: i18n } = await import('../../../src/app/i18n'));
    if (!i18n.isInitialized) {
        await new Promise<void>((resolve) => i18n.on('initialized', () => resolve()));
    }
    await i18n.loadLanguages(['de', 'en']);
});

afterAll(() => {
    globalThis.fetch = realFetch;
});

describe('app translation setup', () => {
    it('detects the browser language, loads its language-only file and the fallback, and nothing else', () => {
        expect(i18n.language).toBe('de-CH');
        expect(i18n.resolvedLanguage).toBe('de');
        const files = requested.map((url) => url.replace(/^.*\/public\/locales\//, ''));
        expect([...new Set(files)].sort()).toEqual(['de.json', 'en.json']);
        expect(files).not.toContain('de-CH.json');
        for (const url of requested) expect(url).toMatch(/^\/public\/locales\/[a-z]+\.json$/);
    });

    it('translates with interpolation, unescaped as the setup asks, and falls back to English', () => {
        expect(i18n.t('Features.GifPicker.search_placeholder', { provider: 'Tenor' })).toBe(
            'GIFs auf Tenor suchen'
        );
        // escapeValue: false (React escapes), so the value is not HTML-escaped here.
        expect(i18n.t('Features.GifPicker.no_results', { query: 'a & b' })).toBe(
            'Keine GIFs für "a & b" gefunden.'
        );
        expect(i18n.getFixedT('en')('Features.GifPicker.recents')).toBe('Recents');
        // A language with no file of its own falls back to English.
        expect(i18n.getFixedT('fr')('Features.GifPicker.recents')).toBe('Recents');
        // A key no file has comes back as the key.
        expect(i18n.t('Features.GifPicker.not_a_key')).toBe('Features.GifPicker.not_a_key');
    });

    it('re-renders a component using useTranslation when the language changes', async () => {
        function Probe() {
            const { t } = useTranslation();
            return <span data-testid="probe">{t('Features.GifPicker.recents')}</span>;
        }
        const host = document.createElement('div');
        document.body.appendChild(host);
        const root = ReactDOM.createRoot(host);
        await act(async () => {
            root.render(<Probe />);
        });
        expect(host.textContent).toBe('Zuletzt verwendet');

        await act(async () => {
            await i18n.changeLanguage('en-GB');
        });
        expect(i18n.resolvedLanguage).toBe('en');
        expect(host.textContent).toBe('Recents');

        await act(async () => {
            await i18n.changeLanguage('de');
        });
        expect(host.textContent).toBe('Zuletzt verwendet');
        act(() => root.unmount());
        host.remove();
    });
});
