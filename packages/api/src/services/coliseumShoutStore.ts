import {
    computeTopicHeat,
    detectBilateralExchange,
    rankResponseDrops,
    responseDropVoteScore,
    type BilateralExchange,
    type ColiseumResponseDrop,
    type ColiseumShout,
    type ColiseumTopicCategoryKey,
    type RankedResponseDrop,
} from '@blackout/core';
import type { ColiseumArgumentMedia } from '@blackout/core';
import { db } from '../db/store';
import { createMatch } from './coliseumMatchStore';
import type { ColiseumMatch } from '@blackout/core';

function rand(prefix: string): string {
    return `${prefix}_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
}

export function newShoutId(): string {
    return rand('shout');
}
export function newDropId(): string {
    return rand('drop');
}

function dropsForShout(shoutId: string): ColiseumResponseDrop[] {
    return db.listColiseumResponseDrops().filter((d) => d.shoutId === shoutId);
}

function recomputeShoutHeat(shout: ColiseumShout, nowMs: number): ColiseumShout {
    const drops = dropsForShout(shout.id);
    const voteCount = db
        .listColiseumResponseDropVotes()
        .filter((v) => drops.some((d) => d.id === v.dropId)).length;
    const { debateHeat } = computeTopicHeat({
        publishedAt: shout.createdAt,
        createdAt: shout.createdAt,
        argumentCount: drops.length,
        voteCount,
        nowMs,
    });
    const next = { ...shout, heat: debateHeat };
    db.upsertColiseumShout(next);
    return next;
}

export interface CreateShoutInput {
    authorId: string;
    domain?: ColiseumTopicCategoryKey;
    body?: string;
    media: ColiseumArgumentMedia;
    denRoomId?: string;
}

export function createShout(input: CreateShoutInput, nowMs: number = Date.now()): ColiseumShout {
    const shout: ColiseumShout = {
        id: newShoutId(),
        authorId: input.authorId,
        domain: input.domain,
        body: input.body,
        media: input.media,
        denRoomId: input.denRoomId,
        createdAt: new Date(nowMs).toISOString(),
        heat: 0,
    };
    db.upsertColiseumShout(shout);
    return recomputeShoutHeat(shout, nowMs);
}

export function getShout(id: string): ColiseumShout | null {
    return db.getColiseumShout(id) ?? null;
}

export function listShouts(filter: { domain?: ColiseumTopicCategoryKey } = {}): ColiseumShout[] {
    return db
        .listColiseumShouts()
        .filter((s) => (filter.domain ? s.domain === filter.domain : true))
        .sort((a, b) => b.heat - a.heat || b.createdAt.localeCompare(a.createdAt));
}

export interface PostResponseDropInput {
    shoutId: string;
    authorId: string;
    body?: string;
    media: ColiseumArgumentMedia;
}

export function postResponseDrop(
    input: PostResponseDropInput,
    nowMs: number = Date.now()
): ColiseumResponseDrop | null {
    const shout = db.getColiseumShout(input.shoutId);
    if (!shout) return null;
    const drop: ColiseumResponseDrop = {
        id: newDropId(),
        shoutId: input.shoutId,
        authorId: input.authorId,
        body: input.body,
        media: input.media,
        createdAt: new Date(nowMs).toISOString(),
        voteScore: 0,
    };
    db.upsertColiseumResponseDrop(drop);
    recomputeShoutHeat(shout, nowMs);
    return drop;
}

/**
 * Cast or replace a vote on a Response Drop. A drop's author cannot vote on
 * it: the Wilson score ranks drops by what the audience thinks of them, and
 * until 2026-11-29 an author's own upvote counted like anyone's (F6-022).
 * The Shout's heat is recomputed, as a topic's is on a vote (`castVote` in
 * coliseumStore.ts): heat counts ballots as activity, whichever way they
 * point, and before this it only caught up when the next drop arrived
 * (F6-023).
 */
export function voteResponseDrop(
    dropId: string,
    voterId: string,
    direction: 'up' | 'down',
    nowMs: number = Date.now()
): ColiseumResponseDrop | 'own_drop' | null {
    const drop = db.getColiseumResponseDrop(dropId);
    if (!drop) return null;
    if (drop.authorId === voterId) return 'own_drop';
    db.upsertColiseumResponseDropVote({
        dropId,
        voterId,
        direction,
        createdAt: new Date(nowMs).toISOString(),
    });
    const votes = db.listColiseumResponseDropVotes().filter((v) => v.dropId === dropId);
    let up = 0;
    let down = 0;
    for (const v of votes) {
        if (v.direction === 'up') up += 1;
        else down += 1;
    }
    const next = { ...drop, voteScore: responseDropVoteScore(up, down) };
    db.upsertColiseumResponseDrop(next);
    const shout = db.getColiseumShout(drop.shoutId);
    if (shout) recomputeShoutHeat(shout, nowMs);
    return next;
}

export function getResponseDrop(id: string): ColiseumResponseDrop | null {
    return db.getColiseumResponseDrop(id) ?? null;
}

export function listRankedResponseDrops(shoutId: string): RankedResponseDrop[] {
    return rankResponseDrops(dropsForShout(shoutId));
}

/** Detect whether this shout thread has become a bilateral fight. */
export function detectShoutBilateral(shoutId: string): BilateralExchange | null {
    const shout = db.getColiseumShout(shoutId);
    if (!shout) return null;
    return detectBilateralExchange(shout, dropsForShout(shoutId));
}

/** The people who answered a Shout: every drop author but the shouter. */
function respondersOf(
    shout: ColiseumShout,
    drops: ReadonlyArray<ColiseumResponseDrop>
): Set<string> {
    return new Set(drops.filter((d) => d.authorId !== shout.authorId).map((d) => d.authorId));
}

/** The matches a Shout has produced, newest first. */
function matchesForShout(shoutId: string): ColiseumMatch[] {
    return db
        .listColiseumMatches()
        .filter((m) => m.shoutId === shoutId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** The Shout's match that is still standing (pending or under way), if any. */
function standingMatch(shoutId: string): ColiseumMatch | undefined {
    return matchesForShout(shoutId).find((m) => !m.declinedAt);
}

export type GraduationRefusal =
    | 'not_found'
    | 'den_associated'
    | 'not_bilateral'
    | 'not_a_party'
    | 'unknown_responder'
    | 'already_graduated'
    | 'declined';

export type GraduationResult =
    | { ok: true; match: ColiseumMatch; created: boolean }
    | { ok: false; reason: GraduationRefusal; matchId?: string };

/**
 * Offer to formalize a bilateral Shout exchange into a Match.
 *
 * Until 2026-11-29 any signed-in person could call this for any bilateral
 * Shout, and it opened a live Match between two other people at once, as
 * often as it was called: nobody was asked, and each call made another Match.
 *
 * Now it issues a Callout, the same thing `POST /matches` makes, from the
 * caller to the other party, tied to the Shout. The Match is `pending` until
 * the person challenged accepts it through the ordinary accept route, which
 * only they can call; they can decline it the same way. So a Match that comes
 * from a Shout has both people's agreement.
 *
 * - Only a party may offer: the shouter, or someone who dropped a response
 *   under a Shout the shouter also dropped under. The shouter challenges the
 *   responder they name (`responderId`), or the most recent one; a responder
 *   challenges the shouter.
 * - One standing Match per Shout. Asking again returns it to its two
 *   fighters (`created: false`) and refuses anyone else.
 * - After a decline, the person who was turned down cannot ask again through
 *   this Shout; the person who declined can.
 * - A Shout associated with a Den cannot graduate: Matches are public, and a
 *   Den-associated exchange is shown to that Den's members only.
 */
export function proposeGraduation(
    shoutId: string,
    callerId: string,
    options: { responderId?: string } = {},
    nowMs: number = Date.now()
): GraduationResult {
    const shout = db.getColiseumShout(shoutId);
    if (!shout) return { ok: false, reason: 'not_found' };
    if (shout.denRoomId) return { ok: false, reason: 'den_associated' };
    const drops = dropsForShout(shoutId);
    const exchange = detectBilateralExchange(shout, drops);
    if (!exchange) return { ok: false, reason: 'not_bilateral' };

    const responders = respondersOf(shout, drops);
    let opponentId: string;
    if (callerId === shout.authorId) {
        opponentId = options.responderId ?? exchange.responderId;
        if (!responders.has(opponentId)) return { ok: false, reason: 'unknown_responder' };
    } else if (responders.has(callerId)) {
        opponentId = shout.authorId;
    } else {
        return { ok: false, reason: 'not_a_party' };
    }

    const standing = standingMatch(shoutId);
    if (standing) {
        const fighter = standing.challengerId === callerId || standing.opponentId === callerId;
        return fighter
            ? { ok: true, match: standing, created: false }
            : { ok: false, reason: 'already_graduated', matchId: standing.id };
    }
    const lastDeclined = matchesForShout(shoutId)[0];
    if (lastDeclined && lastDeclined.challengerId === callerId) {
        return { ok: false, reason: 'declined', matchId: lastDeclined.id };
    }

    const match = createMatch(
        {
            type: 'callout',
            proposition: shout.body ?? 'Shout graduated to match',
            domain: shout.domain,
            challengerId: callerId,
            opponentId,
            shoutId: shout.id,
        },
        nowMs
    );
    return { ok: true, match, created: true };
}

export interface ShoutGraduationView {
    /** The Shout's standing Match, if it has one. */
    matchId?: string;
    /** True when this viewer may offer to formalize the exchange now. */
    canPropose: boolean;
    /** Who the viewer would be challenging. */
    opponentId?: string;
}

/** What a viewer can do about formalizing a Shout: shown with its detail. */
export function graduationViewFor(shoutId: string, viewerId: string | null): ShoutGraduationView {
    const shout = db.getColiseumShout(shoutId);
    if (!shout || shout.denRoomId) return { canPropose: false };
    const standing = standingMatch(shoutId);
    if (standing) return { matchId: standing.id, canPropose: false };
    if (!viewerId) return { canPropose: false };
    const drops = dropsForShout(shoutId);
    const exchange = detectBilateralExchange(shout, drops);
    if (!exchange) return { canPropose: false };
    const lastDeclined = matchesForShout(shoutId)[0];
    if (lastDeclined && lastDeclined.challengerId === viewerId) return { canPropose: false };
    if (viewerId === shout.authorId) return { canPropose: true, opponentId: exchange.responderId };
    if (respondersOf(shout, drops).has(viewerId)) {
        return { canPropose: true, opponentId: shout.authorId };
    }
    return { canPropose: false };
}
