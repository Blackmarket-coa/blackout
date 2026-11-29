// Who may do what with a Shout (routes/coliseum.ts, services/coliseumShoutStore.ts).
//
// From the server acceptance run of 2026-11-26 (stage F6D) and a reading of
// the graduation route: until 2026-11-29 a response's author could vote for
// it (F6-022); a Shout could name any string as its Den, and people with no
// tie to that Den could answer it (F6-024); Den-associated Shouts and their
// responses were readable signed out (F6-025); votes did not move a Shout's
// heat until the next response (F6-023); and any signed-in person could open
// a live Match between two other people from their exchange, repeatedly.
// docs/security/shouts-authorization-2026-11-29.md
//
// The homeserver is a stub (`_fixtures/matrixStub.ts`) answering the Synapse
// admin room-state read the Den membership check makes.

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createMatrixStub, memberEvent } from './_fixtures/matrixStub';

process.env.NODE_ENV = process.env.NODE_ENV ?? 'test';
process.env.BLACKOUT_API_SKIP_LISTEN = process.env.BLACKOUT_API_SKIP_LISTEN ?? '1';
process.env.BLACKOUT_DB_MODE = process.env.BLACKOUT_DB_MODE ?? 'memory';
process.env.JWT_SECRET_PRIMARY =
    process.env.JWT_SECRET_PRIMARY ?? 'Str0ng!TestKey-For-Api-Integration-1234#ABCxyzZZ';
process.env.JWT_ISSUER = process.env.JWT_ISSUER ?? 'blackout-api-test';
process.env.JWT_AUDIENCE = process.env.JWT_AUDIENCE ?? 'blackout-client-test';
process.env.LIVEKIT_URL = process.env.LIVEKIT_URL ?? 'wss://livekit.local';
process.env.LIVEKIT_API_KEY = process.env.LIVEKIT_API_KEY ?? 'lk_test_key';
process.env.LIVEKIT_API_SECRET = process.env.LIVEKIT_API_SECRET ?? 'lk_test_secret';
process.env.MATRIX_HOMESERVER = 'https://matrix.test.local';
process.env.MATRIX_BOT_TOKEN = 'syt_test_admin_token';
process.env.MATRIX_HOMESERVER_DOMAIN = 'test.local';

const matrix = createMatrixStub({ domain: 'test.local' });
globalThis.fetch = matrix.fetch;

const { default: app } = await import('../src/index');
const { signJwt } = await import('../src/services/auth');
const { db } = await import('../src/db/store');
const { __resetRoomMembershipCacheForTests } = await import('../src/services/roomMembershipGate');

const VIDEO = { kind: 'video', mxc: 'mxc://server/abc123', durationMs: 120000 };

interface Person {
    id: string;
    username: string;
    mxid: string;
    address: string;
}
let people = 0;
/** An account, with its own address so the app-wide limit counts each person separately. */
const person = (prefix: string): Person => {
    const id = randomUUID();
    const username = `${prefix}-${id.slice(0, 8)}`;
    db.createUser({
        id,
        username,
        email: `${username}@example.com`,
        passwordHash: 'unused',
        reputationScore: 0,
        reputationTier: 'member',
        pubkeyEd25519: 'pk',
    });
    people += 1;
    return { id, username, mxid: matrix.mxid(username), address: `10.88.0.${people}` };
};

const call = (method: string, path: string, who: Person | null, body?: unknown) =>
    app.request(`/v1/coliseum${path}`, {
        method,
        headers: {
            'content-type': 'application/json',
            'x-forwarded-for': who?.address ?? '10.88.1.1',
            ...(who ? { authorization: `Bearer ${signJwt(who.id, who.username, 600)}` } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
const json = async <T>(response: Response): Promise<T> => (await response.json()) as T;
const codeOf = async (response: Response) => (await json<{ code: string }>(response)).code;

type Shout = { id: string; heat: number; denRoomId?: string };
type Drop = { id: string; authorId: string; voteScore: number };
type Detail = {
    shout: Shout;
    drops: Drop[];
    bilateral: unknown;
    graduation: { canPropose: boolean; opponentId?: string; matchId?: string };
};

const shoutAs = async (who: Person, extra: Record<string, unknown> = {}) => {
    const response = await call('POST', '/shouts', who, {
        body: 'Hot take',
        media: VIDEO,
        ...extra,
    });
    assert.equal(response.status, 201, await response.clone().text());
    return (await json<{ shout: Shout }>(response)).shout;
};
const dropAs = async (who: Person, shoutId: string) => {
    const response = await call('POST', `/shouts/${shoutId}/drops`, who, {
        body: `Reply from ${who.username}`,
        media: VIDEO,
    });
    assert.equal(response.status, 201, await response.clone().text());
    return (await json<{ drop: Drop }>(response)).drop;
};
const detailAs = async (who: Person | null, shoutId: string) =>
    json<Detail>(await call('GET', `/shouts/${shoutId}`, who));
const listedFor = async (who: Person | null) =>
    (await json<{ shouts: Shout[] }>(await call('GET', '/shouts', who))).shouts.map((s) => s.id);

/** A Den on the stub homeserver whose joined members are `members`. */
const den = (...members: Person[]) => {
    const roomId = `!den-${randomUUID().slice(0, 8)}:test.local`;
    matrix.rooms.set(
        roomId,
        members.map((m) => memberEvent(m.mxid))
    );
    __resetRoomMembershipCacheForTests();
    return roomId;
};

test("F6-022: a response's author cannot vote for it; others can, once each", async () => {
    const shouter = person('shouter');
    const responder = person('responder');
    const audience = person('audience');
    const shout = await shoutAs(shouter);
    const drop = await dropAs(responder, shout.id);

    const own = await call('POST', `/shouts/drops/${drop.id}/vote`, responder, { direction: 'up' });
    assert.equal(own.status, 403);
    assert.equal(await codeOf(own), 'own_drop');
    assert.equal(db.listColiseumResponseDropVotes().filter((v) => v.dropId === drop.id).length, 0);

    const up = await call('POST', `/shouts/drops/${drop.id}/vote`, audience, { direction: 'up' });
    assert.equal(up.status, 201);
    const scored = (await json<{ drop: Drop }>(up)).drop.voteScore;
    assert.ok(scored > 0);
    // The shouter is audience for someone else's response.
    assert.equal(
        (await call('POST', `/shouts/drops/${drop.id}/vote`, shouter, { direction: 'up' })).status,
        201
    );
    // A second vote from the same person replaces the first.
    await call('POST', `/shouts/drops/${drop.id}/vote`, audience, { direction: 'down' });
    assert.equal(db.listColiseumResponseDropVotes().filter((v) => v.dropId === drop.id).length, 2);
});

test('F6-023: a vote moves the heat at once, as it does for a topic', async () => {
    const shouter = person('heat-shouter');
    const responder = person('heat-responder');
    const shout = await shoutAs(shouter);
    const drop = await dropAs(responder, shout.id);
    const before = (await detailAs(null, shout.id)).shout.heat;
    for (let i = 0; i < 3; i += 1) {
        const voter = person('heat-voter');
        await call('POST', `/shouts/drops/${drop.id}/vote`, voter, { direction: 'up' });
    }
    const after = (await detailAs(null, shout.id)).shout.heat;
    assert.ok(after > before, `heat rose with three ballots (${before} -> ${after})`);
});

test('F6-024: a Shout can only name a Den its author belongs to', async () => {
    const author = person('den-author');
    const outsider = person('den-outsider');
    const roomId = den(author);

    for (const fictional of ['fictional-den', '!nowhere:test.local']) {
        const refused = await call('POST', '/shouts', author, {
            body: 'x',
            media: VIDEO,
            denRoomId: fictional,
        });
        assert.equal(refused.status, 403, fictional);
        assert.equal(await codeOf(refused), 'not_den_member');
    }
    // Something that is not a room id is refused without asking the homeserver.
    assert.ok(!matrix.stateReads.includes('fictional-den'));
    assert.ok(matrix.stateReads.includes('!nowhere:test.local'));
    // Someone else's Den.
    const foreign = await call('POST', '/shouts', outsider, {
        body: 'x',
        media: VIDEO,
        denRoomId: roomId,
    });
    assert.equal(foreign.status, 403);
    // A member who left is not a member.
    const left = person('den-left');
    matrix.rooms.set(roomId, [memberEvent(author.mxid), memberEvent(left.mxid, 'leave')]);
    __resetRoomMembershipCacheForTests();
    assert.equal(
        (await call('POST', '/shouts', left, { body: 'x', media: VIDEO, denRoomId: roomId }))
            .status,
        403
    );

    const shout = await shoutAs(author, { denRoomId: roomId });
    assert.equal(shout.denRoomId, roomId);
});

test('F6-024: the Den association is refused, not guessed, when the homeserver cannot be read', async () => {
    const author = person('down-author');
    const roomId = den(author);
    matrix.rooms.set(roomId, 500);
    __resetRoomMembershipCacheForTests();
    const refused = await call('POST', '/shouts', author, {
        body: 'x',
        media: VIDEO,
        denRoomId: roomId,
    });
    assert.equal(refused.status, 503);
    assert.equal(await codeOf(refused), 'den_check_unavailable');
});

test("F6-024, F6-025: a Den's Shout is for its members: nobody else can read, answer or vote", async () => {
    const author = person('scoped-author');
    const member = person('scoped-member');
    const outsider = person('scoped-outsider');
    const roomId = den(author, member);
    const shout = await shoutAs(author, { denRoomId: roomId });
    const publicShout = await shoutAs(author);
    const drop = await dropAs(member, shout.id);

    // Signed out, and signed in without being in the Den: it does not exist.
    for (const viewer of [null, outsider]) {
        const who = viewer ? 'an outsider' : 'signed out';
        assert.equal((await call('GET', `/shouts/${shout.id}`, viewer)).status, 404, who);
        const listed = await listedFor(viewer);
        assert.ok(!listed.includes(shout.id), `${who}: not listed`);
        assert.ok(listed.includes(publicShout.id), `${who}: public Shouts still are`);
    }
    const answer = await call('POST', `/shouts/${shout.id}/drops`, outsider, {
        body: 'Let me in',
        media: VIDEO,
    });
    assert.equal(answer.status, 404);
    assert.equal(
        (await call('POST', `/shouts/drops/${drop.id}/vote`, outsider, { direction: 'up' })).status,
        404
    );
    assert.equal((await call('POST', `/shouts/${shout.id}/graduate`, outsider)).status, 404);
    assert.equal(db.listColiseumResponseDrops().filter((d) => d.shoutId === shout.id).length, 1);

    // Members see it, with its responses, and can vote.
    for (const viewer of [author, member]) {
        const detail = await detailAs(viewer, shout.id);
        assert.equal(detail.shout.id, shout.id);
        assert.equal(detail.drops.length, 1);
        assert.ok((await listedFor(viewer)).includes(shout.id));
    }
    assert.equal(
        (await call('POST', `/shouts/drops/${drop.id}/vote`, author, { direction: 'up' })).status,
        201
    );

    // Someone removed from the Den stops seeing it.
    matrix.rooms.set(roomId, [memberEvent(author.mxid), memberEvent(member.mxid, 'leave')]);
    __resetRoomMembershipCacheForTests();
    assert.equal((await call('GET', `/shouts/${shout.id}`, member)).status, 404);

    // And if the homeserver cannot be read, nobody is shown it.
    matrix.rooms.set(roomId, 500);
    __resetRoomMembershipCacheForTests();
    assert.equal((await call('GET', `/shouts/${shout.id}`, author)).status, 404);
    assert.ok(!(await listedFor(author)).includes(shout.id));
});

test('a Den-associated exchange cannot become a public Match', async () => {
    const author = person('den-fight-a');
    const member = person('den-fight-b');
    const roomId = den(author, member);
    const shout = await shoutAs(author, { denRoomId: roomId });
    await dropAs(member, shout.id);
    await dropAs(author, shout.id);
    const before = db.listColiseumMatches().length;
    const refused = await call('POST', `/shouts/${shout.id}/graduate`, author);
    assert.equal(refused.status, 409);
    assert.equal(await codeOf(refused), 'den_associated');
    assert.equal(db.listColiseumMatches().length, before);
    assert.equal((await detailAs(author, shout.id)).graduation.canPropose, false);
});

test('formalizing takes both people: one asks, the other accepts, and bystanders cannot', async () => {
    const shouter = person('grad-shouter');
    const responder = person('grad-responder');
    const bystander = person('grad-bystander');
    const shout = await shoutAs(shouter);
    await dropAs(responder, shout.id);

    // Not bilateral yet: nobody can ask.
    assert.equal(
        await codeOf(await call('POST', `/shouts/${shout.id}/graduate`, shouter)),
        'not_bilateral'
    );
    await dropAs(shouter, shout.id);

    const matchesBefore = db.listColiseumMatches().length;
    const outsider = await call('POST', `/shouts/${shout.id}/graduate`, bystander);
    assert.equal(outsider.status, 403);
    assert.equal(await codeOf(outsider), 'not_a_party');
    assert.equal((await call('POST', `/shouts/${shout.id}/graduate`, null)).status, 401);
    assert.equal(db.listColiseumMatches().length, matchesBefore, 'no Match from a bystander');

    // What each viewer is offered.
    assert.deepEqual((await detailAs(shouter, shout.id)).graduation, {
        canPropose: true,
        opponentId: responder.id,
    });
    assert.deepEqual((await detailAs(responder, shout.id)).graduation, {
        canPropose: true,
        opponentId: shouter.id,
    });
    assert.deepEqual((await detailAs(bystander, shout.id)).graduation, { canPropose: false });
    assert.deepEqual((await detailAs(null, shout.id)).graduation, { canPropose: false });

    // The responder asks: a pending challenge to the shouter, not a live Match.
    const asked = await call('POST', `/shouts/${shout.id}/graduate`, responder);
    assert.equal(asked.status, 201);
    type Match = {
        id: string;
        status: string;
        challengerId: string;
        opponentId: string;
        shoutId: string;
    };
    const { match } = await json<{ match: Match }>(asked);
    assert.equal(match.status, 'pending');
    assert.equal(match.challengerId, responder.id);
    assert.equal(match.opponentId, shouter.id);
    assert.equal(match.shoutId, shout.id);

    // Asking again, by either fighter, returns the same Match and makes no other.
    for (const who of [responder, shouter]) {
        const again = await call('POST', `/shouts/${shout.id}/graduate`, who);
        assert.equal(again.status, 200);
        assert.equal((await json<{ match: Match }>(again)).match.id, match.id);
    }
    assert.equal(db.listColiseumMatches().filter((m) => m.shoutId === shout.id).length, 1);

    // Only the person challenged can accept it.
    for (const who of [responder, bystander]) {
        const response = await app.request(`/v1/coliseum/matches/${match.id}/accept`, {
            method: 'POST',
            headers: {
                authorization: `Bearer ${signJwt(who.id, who.username, 600)}`,
                'x-forwarded-for': who.address,
            },
        });
        assert.equal(response.status, 403, who.username);
    }
    const accepted = await app.request(`/v1/coliseum/matches/${match.id}/accept`, {
        method: 'POST',
        headers: {
            authorization: `Bearer ${signJwt(shouter.id, shouter.username, 600)}`,
            'x-forwarded-for': shouter.address,
        },
    });
    assert.equal(accepted.status, 200);
    assert.equal((await json<{ match: Match }>(accepted)).match.status, 'live');
    assert.deepEqual((await detailAs(bystander, shout.id)).graduation, {
        matchId: match.id,
        canPropose: false,
    });
});

test('a second responder cannot take over a Shout that already has a Match; the shouter picks who', async () => {
    const shouter = person('pick-shouter');
    const first = person('pick-first');
    const second = person('pick-second');
    const shout = await shoutAs(shouter);
    await dropAs(first, shout.id);
    await dropAs(shouter, shout.id);
    await dropAs(second, shout.id);

    // The shouter names someone who never answered: refused.
    const stranger = person('pick-stranger');
    const unknown = await call('POST', `/shouts/${shout.id}/graduate`, shouter, {
        responderId: stranger.id,
    });
    assert.equal(unknown.status, 400);
    assert.equal(await codeOf(unknown), 'unknown_responder');

    // The shouter names the first responder, though the second answered last.
    const asked = await call('POST', `/shouts/${shout.id}/graduate`, shouter, {
        responderId: first.id,
    });
    assert.equal(asked.status, 201);
    const { match } = await json<{ match: { id: string; opponentId: string } }>(asked);
    assert.equal(match.opponentId, first.id);

    const late = await call('POST', `/shouts/${shout.id}/graduate`, second);
    assert.equal(late.status, 409);
    assert.equal(await codeOf(late), 'already_graduated');
    assert.equal(db.listColiseumMatches().filter((m) => m.shoutId === shout.id).length, 1);
});

test('after a decline, the person turned down cannot ask again; the one who declined can', async () => {
    const shouter = person('decline-shouter');
    const responder = person('decline-responder');
    const shout = await shoutAs(shouter);
    await dropAs(responder, shout.id);
    await dropAs(shouter, shout.id);

    const asked = await call('POST', `/shouts/${shout.id}/graduate`, shouter);
    const { match } = await json<{ match: { id: string } }>(asked);
    const declined = await app.request(`/v1/coliseum/matches/${match.id}/decline`, {
        method: 'POST',
        headers: {
            authorization: `Bearer ${signJwt(responder.id, responder.username, 600)}`,
            'x-forwarded-for': responder.address,
        },
    });
    assert.equal(declined.status, 200);

    const again = await call('POST', `/shouts/${shout.id}/graduate`, shouter);
    assert.equal(again.status, 409);
    assert.equal(await codeOf(again), 'declined');
    assert.equal((await detailAs(shouter, shout.id)).graduation.canPropose, false);
    assert.equal(db.listColiseumMatches().filter((m) => m.shoutId === shout.id).length, 1);

    const changedMind = await call('POST', `/shouts/${shout.id}/graduate`, responder);
    assert.equal(changedMind.status, 201);
    assert.equal(db.listColiseumMatches().filter((m) => m.shoutId === shout.id).length, 2);
});
