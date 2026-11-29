// @vitest-environment jsdom
// Who is offered what on a Shout's thread (ShoutsTab.tsx).
//
// Until 2026-11-29 anyone looking at a bilateral exchange was shown
// "Formalize into a Match", and pressing it opened a live Match between the
// two people in it. The server now says who may ask (`graduation.canPropose`),
// asking sends a challenge the other person must accept, and a Shout has at
// most one standing Match (docs/security/shouts-authorization-2026-11-29.md).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { act } from 'react-dom/test-utils';
import ReactDOM from 'react-dom/client';
import type { ColiseumShout } from '@blackout/core';
import { ShoutsTab } from '../../../../src/app/features/coliseum/tabs/ShoutsTab';
import type { ShoutDetailResponse } from '../../../../src/app/features/coliseum/coliseumMatchClient';

const fetchColiseumShouts = vi.fn();
const fetchColiseumShout = vi.fn();
const graduateColiseumShout = vi.fn();

vi.mock('../../../../src/app/features/coliseum/coliseumMatchClient', () => ({
    fetchColiseumShouts: (...args: unknown[]) => fetchColiseumShouts(...(args as [])),
    fetchColiseumShout: (...args: unknown[]) => fetchColiseumShout(...(args as [])),
    graduateColiseumShout: (...args: unknown[]) => graduateColiseumShout(...(args as [])),
    createColiseumShout: vi.fn(),
    postColiseumResponseDrop: vi.fn(),
}));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const SHOUT: ColiseumShout = {
    id: 'shout-1',
    authorId: '@ari:server',
    body: 'The market is overheated',
    media: { kind: 'video', mxc: 'mxc://server/abc' },
    createdAt: '2026-11-29T10:00:00Z',
    heat: 0.4,
};

const detail = (graduation?: ShoutDetailResponse['graduation']): ShoutDetailResponse => ({
    shout: SHOUT,
    drops: [],
    // An exchange is under way in every case: what differs is who is looking.
    bilateral: {
        shoutId: 'shout-1',
        dropId: 'drop-1',
        shouterId: '@ari:server',
        responderId: '@bo:server',
    },
    ...(graduation ? { graduation } : {}),
});

const mountedRoots: ReactDOM.Root[] = [];
const flush = async () => {
    await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
    });
};

/** Render the tab and open the one Shout's thread. */
const openThread = async (response: ShoutDetailResponse) => {
    fetchColiseumShouts.mockResolvedValue({ shouts: [SHOUT] });
    fetchColiseumShout.mockResolvedValue(response);
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = ReactDOM.createRoot(container);
    act(() => {
        root.render(<ShoutsTab />);
    });
    mountedRoots.push(root);
    await flush();
    const open = [...container.querySelectorAll('button')].find((b) =>
        b.textContent?.includes('Open thread')
    );
    expect(open).toBeTruthy();
    await act(async () => {
        open!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await flush();
    return container;
};

const challengeButton = (c: HTMLElement) =>
    c.querySelector('[data-testid="coliseum-shout-challenge"]');
const matchButton = (c: HTMLElement) => c.querySelector('[data-testid="coliseum-shout-match"]');

beforeEach(() => {
    fetchColiseumShouts.mockReset();
    fetchColiseumShout.mockReset();
    graduateColiseumShout.mockReset();
});

afterEach(() => {
    for (const root of mountedRoots.splice(0)) act(() => root.unmount());
    document.body.innerHTML = '';
});

describe('formalizing a Shout exchange', () => {
    it('offers nothing to someone who is not in the exchange, though it is bilateral', async () => {
        const container = await openThread(detail({ canPropose: false }));
        expect(challengeButton(container)).toBeNull();
        expect(matchButton(container)).toBeNull();
        expect(container.textContent).not.toContain('Formalize');
    });

    it('offers nothing when the server does not say who may ask (an older server)', async () => {
        const container = await openThread(detail());
        expect(challengeButton(container)).toBeNull();
        const actions = [...container.querySelectorAll('button')].map((b) => b.textContent ?? '');
        expect(actions.filter((label) => label.includes('Match'))).toEqual([]);
    });

    it('offers a challenge, worded as one, to someone in the exchange', async () => {
        const container = await openThread(detail({ canPropose: true, opponentId: '@bo:server' }));
        const button = challengeButton(container);
        expect(button?.textContent).toContain('Challenge them to a Match');
        expect(button?.getAttribute('title')).toBe(
            'Sends them a challenge. The Match starts only if they accept.'
        );

        graduateColiseumShout.mockResolvedValue({ match: { id: 'match-9', status: 'pending' } });
        await act(async () => {
            button!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        });
        await flush();
        expect(graduateColiseumShout).toHaveBeenCalledWith('shout-1');
    });

    it('links to the Match once the Shout has one, and offers no second challenge', async () => {
        const container = await openThread(detail({ canPropose: false, matchId: 'match-9' }));
        expect(challengeButton(container)).toBeNull();
        expect(matchButton(container)?.textContent).toContain('View the Match');
    });
});
