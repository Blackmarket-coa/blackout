/**
 * Is this Blackout account a joined member of this Matrix room?
 *
 * The API has no Matrix identity for a person, so it reads the room's current
 * state through the Synapse admin API (`matrixClient.getRoomStateAdmin`), as
 * the bot-posting gate does (`botPostingGate.ts`), and looks for the person's
 * `m.room.member` event with membership `join`.
 *
 * It fails closed. Something that is not a room id, and a room the homeserver
 * does not know (404, or 400 for an id it cannot parse), are `not_room_member`,
 * the same answer a room the person is not in gets, so the check does not say
 * which rooms exist. A homeserver that is not configured or cannot be read is
 * `matrix_not_configured` / `room_check_unavailable`: callers treat both as
 * "not a member" for reads and refuse writes.
 *
 * A definite answer is remembered for {@link MEMBERSHIP_CACHE_MS}, so a list
 * of items in the same room costs one read. Someone removed from a room keeps
 * their answer for at most that long.
 */
import { matrixClient } from '../integrations/matrix-client';
import { membershipOf } from './botPostingGate';
import { matrixUserIdFor } from './userIdentity';

export type RoomMembershipRefusal =
    | 'account_unknown'
    | 'matrix_not_configured'
    | 'room_check_unavailable'
    | 'not_room_member';

export type RoomMembershipVerdict = { ok: true } | { ok: false; reason: RoomMembershipRefusal };

export const MEMBERSHIP_CACHE_MS = 30_000;
const MAX_CACHE_ENTRIES = 5_000;

/** A Matrix room id: `!opaque:server`, or `!opaque` from room version 12 on. */
const ROOM_ID = /^![^\s]{1,254}$/;

const cache = new Map<string, { member: boolean; at: number }>();

/** Forget remembered answers (tests change memberships between requests). */
export const __resetRoomMembershipCacheForTests = (): void => cache.clear();

export async function checkRoomMember(
    userId: string,
    roomId: string,
    nowMs: number = Date.now()
): Promise<RoomMembershipVerdict> {
    const mxid = matrixUserIdFor(userId);
    if (!mxid) return { ok: false, reason: 'account_unknown' };
    if (!ROOM_ID.test(roomId)) return { ok: false, reason: 'not_room_member' };

    const key = `${mxid}\n${roomId}`;
    const remembered = cache.get(key);
    if (remembered && nowMs - remembered.at < MEMBERSHIP_CACHE_MS) {
        return remembered.member ? { ok: true } : { ok: false, reason: 'not_room_member' };
    }

    const room = await matrixClient.getRoomStateAdmin(roomId);
    let member: boolean;
    if (room.ok) {
        member = membershipOf(room.state, mxid) === 'join';
    } else if (room.reason === 'matrix_not_configured') {
        return { ok: false, reason: 'matrix_not_configured' };
    } else if ('status' in room && (room.status === 404 || room.status === 400)) {
        member = false;
    } else {
        return { ok: false, reason: 'room_check_unavailable' };
    }

    if (cache.size >= MAX_CACHE_ENTRIES) cache.clear();
    cache.set(key, { member, at: nowMs });
    return member ? { ok: true } : { ok: false, reason: 'not_room_member' };
}
