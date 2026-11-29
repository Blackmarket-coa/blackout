import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// The singleton `db` in store.ts is harmless in memory mode; this suite drives
// PostgresBackedDb instances directly against an in-process PGlite database.
process.env.BLACKOUT_DB_MODE = 'memory';

const { PostgresBackedDb } = await import('../src/db/store');
const { MIGRATIONS_DIR } = await import('../src/db/migrate');
const { TABLE_DESCRIPTORS, MUTATOR_SPECS } = await import('../src/db/pgDescriptors');
const { introspectColumns } = await import('../src/db/pgWriter');
const { PGlite } = await import('@electric-sql/pglite');

type AnyPg = {
    query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>;
    exec: (sql: string) => Promise<unknown>;
};

function makePool(pg: AnyPg) {
    const client = {
        query: (sql: string, params?: unknown[]) =>
            pg.query(sql, params) as Promise<{ rows: never[] }>,
        release: () => {},
    };
    return { connect: async () => client, end: async () => {} } as never;
}

async function freshDb() {
    const pg = new PGlite() as unknown as AnyPg;
    // Apply every forward migration in ordinal order (pre-007 are NNN_name.sql,
    // 007+ are NNN_name.up.sql). Mirrors tools/ci/verify-migrations-ephemeral.mjs.
    const files = readdirSync(MIGRATIONS_DIR)
        .filter((f) => f.endsWith('.sql') && !f.endsWith('.down.sql'))
        .sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10));
    for (const f of files) {
        await pg.exec(readFileSync(join(MIGRATIONS_DIR, f), 'utf8'));
    }
    return { pg, pool: makePool(pg) };
}

test('every descriptor maps to a real table with columns', async () => {
    const { pg, pool } = await freshDb();
    const client = await (pool as { connect: () => Promise<{ query: AnyPg['query'] }> }).connect();
    for (const d of TABLE_DESCRIPTORS) {
        const columns = await introspectColumns(client as never, d.tableName);
        assert.ok(columns.length > 0, `table ${d.tableName} (map ${d.mapName}) should exist`);
    }
    // Bumped by coalition_campaign_engagement (the counts half of two-way sync)
    // and coalition_campaign_attribution (what a share produced), then by
    // voice_room_sanctions (mutes and removals that outlive the connection),
    // then by invitation_admissions (the use an account-number sign-up spent)
    // and release_identities (the public keys people publish for releases),
    // then by coalition_caches (public geocaches, their finds, reports and
    // exclusion zones, and the consent records that gate them), then by
    // deleted_accounts (what lets the API refuse a deleted account's tokens).
    assert.equal(TABLE_DESCRIPTORS.length, 162);
    await pg.query('SELECT 1');
});

test('every mutator spec targets a real method and a real map', () => {
    const store = new PostgresBackedDb() as unknown as Record<string, unknown>;
    const mapNames = new Set(TABLE_DESCRIPTORS.map((d) => d.mapName));
    for (const [method, spec] of Object.entries(MUTATOR_SPECS)) {
        assert.equal(typeof store[method], 'function', `mutator ${method} must exist on the store`);
        if (spec.kind === 'upsert') {
            assert.ok(mapNames.has(spec.map), `spec ${method} → unknown map ${spec.map}`);
        } else if (spec.kind === 'targeted') {
            assert.ok(spec.steps.length > 0, `spec ${method} has no steps`);
            for (const step of spec.steps)
                assert.ok(mapNames.has(step.map), `spec ${method} → unknown map ${step.map}`);
        } else {
            for (const m of spec.maps)
                assert.ok(mapNames.has(m), `spec ${method} → unknown map ${m}`);
        }
    }
});

test('write-through persists across a simulated restart', async () => {
    const { pool } = await freshDb();

    const store1 = new PostgresBackedDb();
    await store1.init(pool);

    const userId = randomUUID();
    store1.createUser({
        id: userId,
        username: `u_${userId.slice(0, 8)}`,
        email: `${userId.slice(0, 8)}@example.test`,
        passwordHash: 'hash',
        reputationScore: 10,
        reputationTier: 'member',
        pubkeyEd25519: 'pubkey-abc',
    });

    // TEXT-keyed new table with array columns.
    store1.upsertStream({
        id: 'stream-1',
        creatorId: 'creator-1',
        state: 'live',
        title: 'Garden build stream',
        tags: ['garden', 'build'],
        visibility: 'public',
        allowedSubscriberIds: ['sub-a', 'sub-b'],
        latencyProfile: 'low',
        denId: '!den:server',
    });

    // Non-id primary key (stream_id) + array columns.
    store1.upsertStreamModeration({
        streamId: 'stream-1',
        slowModeSeconds: 5,
        bannedUserIds: ['troll-1'],
        keywordFilters: ['spam', 'scam'],
    });

    // JSONB metadata.
    const event = store1.logVoiceRoomEvent({
        roomId: 'room-1',
        canopyId: 'canopy-1',
        channelId: 'chan-1',
        userId: 'user-x',
        eventType: 'join',
        metadata: { client: 'web', region: 'us-east' },
    });

    // Composite ON CONFLICT target (provider_id, event_id) + JSONB payload.
    store1.recordMarketplaceWebhook({
        id: randomUUID(),
        providerId: 'freeblackmarket',
        eventId: 'evt-123',
        receivedAt: new Date().toISOString(),
        processedAt: null,
        signatureOk: true,
        payload: { kind: 'purchase.succeeded', amount: 500 },
    });

    // Coalition aid post: nested location flattened to lat/lng/address columns.
    store1.createCoalitionAidPost({
        id: 'aidp-test-1',
        customerId: '@tester:server',
        type: 'need',
        category: 'food',
        title: 'Need produce boxes',
        description: 'Ten boxes for the weekend share.',
        location: { latitude: 40.7128, longitude: -74.006, address: '12 Sunrise Way' },
        displayRadiusMeters: 800,
        urgency: 'high',
        status: 'open',
        denId: '!aid:server',
    });

    // Composite-key table + a keyed delete (ordering: upsert then delete).
    store1.upsertLinkedAccount({
        id: randomUUID(),
        blackoutUserId: userId,
        provider: 'twitch',
        providerUserId: 'tw-1',
        accessTokenCiphertext: 'cipher',
        scopes: ['chat:read', 'chat:edit'],
        encryptionKeyId: 'key-1',
    });
    store1.upsertLinkedAccount({
        id: randomUUID(),
        blackoutUserId: userId,
        provider: 'youtube',
        providerUserId: 'yt-1',
        accessTokenCiphertext: 'cipher2',
        scopes: ['scope'],
        encryptionKeyId: 'key-1',
    });
    // Remove the youtube link — the delete must remove exactly that row.
    store1.deleteLinkedAccount(userId, 'youtube');

    // Growth ledger — TEXT (prefixed, non-UUID) ids; nullable cents; jsonb criteria.
    store1.insertReferral({
        id: 'ref-test-1',
        referrerUserId: userId,
        refereeUserId: 'referee-1',
        sourceKind: 'creator_invite',
        sourceRef: 'campaign-x',
        status: 'pending',
        rewardTipId: null,
        rewardCents: null,
        attributedAt: new Date().toISOString(),
        settledAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    });
    store1.insertQuest({
        id: 'qst-test-1',
        sourceKind: 'creator',
        sourceRef: null,
        title: 'Post a build clip',
        description: 'Share a 30s build clip.',
        rewardKind: 'tip',
        rewardCents: 500,
        startsAt: null,
        endsAt: null,
        criteria: { minDurationSeconds: 30, tag: 'build' },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    });
    store1.insertBountyReward({
        id: 'brw-test-1',
        bountyId: 'bounty-1',
        beneficiaryId: 'creator-9',
        posterId: userId,
        rewardType: 'store_credit',
        rewardSummary: '$5 FBM credit',
        rewardCents: 500,
        status: 'earned',
        earnedAt: new Date().toISOString(),
        settledAt: null,
        settledRef: null,
    });

    // Ecosystem bounty + applications — JSONB string-array columns, and the
    // acceptBountyApplication's targeted op (claims the bounty, declines siblings).
    store1.createBounty({
        id: 'bounty-eco-1',
        category: 'creator',
        title: 'Film a compost explainer',
        description: 'Short vertical explainer for the Coliseum reel.',
        creatorId: userId,
        rewardType: 'store_credit',
        rewardSummary: '$25 FBM credit',
        rewardAmountCents: 2500,
        requirements: ['vertical 9:16', 'under 60s'],
        deliverables: ['mp4', 'thumbnail'],
    });
    store1.createBountyApplication({
        id: 'bapp-eco-1',
        bountyId: 'bounty-eco-1',
        applicantId: 'creator-a',
        message: 'I run a compost channel.',
    });
    store1.createBountyApplication({
        id: 'bapp-eco-2',
        bountyId: 'bounty-eco-1',
        applicantId: 'creator-b',
    });
    // Accept creator-a: bounty → claimed, creator-a accepted, creator-b declined.
    store1.acceptBountyApplication('bounty-eco-1', 'creator-a');

    // A profile someone arranged by hand, plus a wall post. Migration 087: a
    // dropped Circle-map opt-in would silently re-hide or re-expose a
    // relationship the owner made a deliberate decision about.
    store1.upsertMemberProfile({
        userId: 'profile-owner',
        displayName: 'Profile Owner',
        roleBadges: ['organizer'],
        mutualSpaces: ['!space:server'],
        profile: {
            bio: 'Runs the Saturday share.',
            paletteId: 'clay_and_brass',
            circleMapVisible: ['friend-1'],
            pinnedRelayIds: ['relay-pinned-1'],
            layout: {
                blocks: [
                    { kind: 'mutual_aid_ledger', visible: true },
                    { kind: 'bio', visible: false },
                ],
            },
        },
        memberSince: '2026-01-01T00:00:00.000Z',
    });
    store1.createProfileWallPost({
        id: 'wall-post-1',
        profileUserId: 'profile-owner',
        authorId: 'friend-1',
        body: 'See you Saturday.',
        createdAt: new Date().toISOString(),
    });

    // Circle graph + relay chain. This is the regression that motivated
    // migration 085: both lived in module-level Maps and vanished on restart,
    // taking every Circle/Reach feed with them.
    store1.addCircleEdge({ id: randomUUID(), followerId: userId, followeeId: 'friend-1' });
    store1.addCircleEdge({ id: randomUUID(), followerId: 'friend-1', followeeId: userId });
    store1.addCircleEdge({ id: randomUUID(), followerId: userId, followeeId: 'friend-2' });
    // Withdrawn follow — the keyed delete must remove exactly this row.
    store1.addCircleEdge({ id: randomUUID(), followerId: userId, followeeId: 'friend-3' });
    store1.removeCircleEdge(userId, 'friend-3');

    // A two-hop chain: friend-1 relayed from the origin, userId relayed via them.
    const originRelayId = randomUUID();
    store1.upsertRelayEdge({
        id: originRelayId,
        relayerUserId: 'friend-1',
        subjectSource: 'coalition_feed',
        subjectId: 'feed-item-1',
        parentRelayId: null,
        rootRelayId: originRelayId,
        chainDepth: 0,
        originAuthorId: 'author-1',
        note: 'relaying because the share is this weekend',
        active: true,
    });
    store1.upsertRelayEdge({
        id: randomUUID(),
        relayerUserId: userId,
        subjectSource: 'coalition_feed',
        subjectId: 'feed-item-1',
        parentRelayId: originRelayId,
        rootRelayId: originRelayId,
        chainDepth: 1,
        originAuthorId: 'author-1',
        note: null,
        active: true,
    });

    await store1.drain();

    // Simulate a restart: a brand-new store hydrating from the same database.
    const store2 = new PostgresBackedDb();
    await store2.init(pool);

    const hydratedUser = store2.getUserById(userId);
    assert.ok(hydratedUser, 'user should hydrate');
    assert.equal(hydratedUser?.username, `u_${userId.slice(0, 8)}`);

    const stream = store2.getStream('stream-1');
    assert.ok(stream, 'stream should hydrate');
    assert.deepEqual(stream?.tags, ['garden', 'build']);
    assert.deepEqual(stream?.allowedSubscriberIds, ['sub-a', 'sub-b']);
    assert.equal(stream?.denId, '!den:server');

    const mod = store2.getStreamModeration('stream-1');
    assert.equal(mod?.slowModeSeconds, 5);
    assert.deepEqual(mod?.bannedUserIds, ['troll-1']);
    assert.deepEqual(mod?.keywordFilters, ['spam', 'scam']);

    const events = store2.listVoiceRoomEvents('room-1');
    assert.equal(events.length, 1);
    assert.equal(events[0]?.id, event.id);
    assert.deepEqual(events[0]?.metadata, { client: 'web', region: 'us-east' });

    const webhook = store2.getMarketplaceWebhook('freeblackmarket', 'evt-123');
    assert.ok(webhook, 'webhook should hydrate by composite key');
    assert.equal(webhook?.signatureOk, true);
    assert.deepEqual(webhook?.payload, { kind: 'purchase.succeeded', amount: 500 });

    const aid = store2.listCoalitionAidPosts().find((p) => p.id === 'aidp-test-1');
    assert.ok(aid, 'aid post should hydrate');
    assert.equal(aid?.location.latitude, 40.7128);
    assert.equal(aid?.location.longitude, -74.006);
    assert.equal(aid?.location.address, '12 Sunrise Way');
    assert.equal(aid?.urgency, 'high');

    assert.ok(store2.getLinkedAccount(userId, 'twitch'), 'twitch link should survive');
    assert.equal(
        store2.getLinkedAccount(userId, 'youtube'),
        undefined,
        'deleted youtube link should not hydrate'
    );

    // Growth ledger survives restart — this is the creator-driven-sales backbone.
    const referral = store2.getReferral('ref-test-1');
    assert.ok(referral, 'referral should hydrate');
    assert.equal(referral?.referrerUserId, userId);
    assert.equal(referral?.sourceKind, 'creator_invite');
    // The pg writer omits NULL columns on hydration (null → undefined), matching
    // every other nullable column in the store; assert nullish rather than strict null.
    assert.ok(referral?.rewardCents == null, 'unset rewardCents hydrates nullish');

    const quest = store2.getQuest('qst-test-1');
    assert.ok(quest, 'quest should hydrate');
    assert.deepEqual(quest?.criteria, { minDurationSeconds: 30, tag: 'build' });

    const reward = store2.getBountyRewardByBounty('bounty-1');
    assert.ok(reward, 'bounty reward should hydrate by bounty id');
    assert.equal(reward?.beneficiaryId, 'creator-9');
    assert.equal(reward?.rewardCents, 500);
    assert.equal(reward?.status, 'earned');

    // The hand-arranged profile survives, JSONB blob and all.
    const profile = store2.getMemberProfile('profile-owner');
    assert.ok(profile, 'profile should hydrate');
    assert.equal(profile?.displayName, 'Profile Owner');
    assert.deepEqual(profile?.roleBadges, ['organizer']);
    assert.equal(profile?.profile.paletteId, 'clay_and_brass');
    // The consent decision is the one that must not be lost.
    assert.deepEqual(profile?.profile.circleMapVisible, ['friend-1']);
    assert.deepEqual(profile?.profile.pinnedRelayIds, ['relay-pinned-1']);
    assert.equal(profile?.profile.layout?.blocks[0]?.kind, 'mutual_aid_ledger');
    assert.equal(profile?.profile.layout?.blocks[1]?.visible, false);
    assert.equal(profile?.memberSince, '2026-01-01T00:00:00.000Z');

    const wall = store2.listProfileWallPosts('profile-owner');
    assert.equal(wall.length, 1);
    assert.equal(wall[0]?.body, 'See you Saturday.');
    assert.equal(store2.listProfileWallPostsByAuthor('friend-1').length, 1);

    // The Circle survives the restart, including the asymmetry: friend-2 is in
    // the user's Circle without holding them in theirs.
    const following = store2
        .listCircleFollowing(userId)
        .map((e) => e.followeeId)
        .sort();
    assert.deepEqual(following, ['friend-1', 'friend-2'], 'circle should hydrate');
    assert.deepEqual(
        store2.listCircleFollowers(userId).map((e) => e.followerId),
        ['friend-1'],
        'only friend-1 holds the user in their Circle'
    );
    assert.equal(
        store2.getCircleEdge(userId, 'friend-3'),
        undefined,
        'withdrawn follow should not hydrate'
    );

    // The relay chain hydrates with its parent pointers intact — without these
    // the feed cannot render [You] -> [X] -> [Y] after a deploy.
    const hydratedRelay = store2.findRelayEdge(userId, 'coalition_feed', 'feed-item-1');
    assert.ok(hydratedRelay, 'relay edge should hydrate');
    assert.equal(hydratedRelay?.parentRelayId, originRelayId, 'parent pointer survives');
    assert.equal(hydratedRelay?.rootRelayId, originRelayId);
    assert.equal(hydratedRelay?.chainDepth, 1);
    assert.equal(hydratedRelay?.active, true);
    const originRelay = store2.getRelayEdge(originRelayId);
    assert.equal(originRelay?.note, 'relaying because the share is this weekend');
    assert.equal(
        store2.listRelayEdgesForSubject('coalition_feed', 'feed-item-1').length,
        2,
        'both hops survive as separate edges'
    );

    // Ecosystem bounty survives restart with its JSONB array columns intact, and
    // the accept (claim + decline siblings) is durable.
    const bounty = store2.listBounties().find((b) => b.id === 'bounty-eco-1');
    assert.ok(bounty, 'ecosystem bounty should hydrate');
    assert.equal(bounty?.status, 'claimed');
    assert.equal(bounty?.claimedBy, 'creator-a');
    assert.deepEqual(bounty?.requirements, ['vertical 9:16', 'under 60s']);
    assert.deepEqual(bounty?.deliverables, ['mp4', 'thumbnail']);
    assert.equal(bounty?.rewardAmountCents, 2500);

    const apps = store2
        .listBountyApplications({ bountyId: 'bounty-eco-1' })
        .sort((a, b) => a.id.localeCompare(b.id));
    assert.equal(apps.length, 2, 'both applications should hydrate');
    assert.equal(apps.find((a) => a.id === 'bapp-eco-1')?.status, 'accepted');
    assert.equal(apps.find((a) => a.id === 'bapp-eco-2')?.status, 'declined');
});

test('updateClip write-through persists the patch (PATCH /clips/:id path)', async () => {
    const { pool } = await freshDb();

    const store1 = new PostgresBackedDb();
    await store1.init(pool);

    const clipId = randomUUID();
    store1.upsertClip({
        id: clipId,
        creatorId: 'creator-1',
        sourceStreamId: 'stream-1',
        title: 'Original title',
        mediaPointer: 'mxc://server/original',
        durationSeconds: 30,
        visibility: 'public',
        tags: ['raw'],
    });

    // The clip PATCH endpoint applies a partial update via updateClip. In
    // Postgres mode this must reach the database, not just the in-memory mirror
    // — otherwise the edit is silently lost on restart / across replicas.
    const updated = store1.updateClip(clipId, {
        title: 'Edited title',
        visibility: 'member_only',
        tags: ['edited', 'highlight'],
    });
    assert.ok(updated, 'updateClip should return the patched record');
    assert.equal(updated?.title, 'Edited title');

    await store1.drain();

    // Simulate a restart: a fresh store hydrating from the same database must
    // observe the patch (it would not if updateClip skipped write-through).
    const store2 = new PostgresBackedDb();
    await store2.init(pool);

    const hydrated = store2.getClip(clipId);
    assert.ok(hydrated, 'clip should hydrate after restart');
    assert.equal(hydrated?.title, 'Edited title');
    assert.equal(hydrated?.visibility, 'member_only');
    assert.deepEqual(hydrated?.tags, ['edited', 'highlight']);
});
