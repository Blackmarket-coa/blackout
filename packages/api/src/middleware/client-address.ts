/**
 * The address of whoever sent a request, for rate limits and audit hashes.
 *
 * `X-Forwarded-For` is a list each proxy appends to, and its left end is
 * whatever the client typed: a client behind Cloudflare can send its own
 * header and Cloudflare appends the real address after it. So the first entry
 * is never used here. Until 2026-11-29 four auth routes and the issue-report
 * route took exactly that entry (docs/security/forwarded-headers-2026-11-29.md).
 *
 * Two modes:
 *
 * 1. **`TRUSTED_PROXY_CIDRS` set** (recommended): a comma-separated list of the
 *    addresses or CIDR ranges our own proxies connect from (the reverse proxy's
 *    Docker network, and the tunnel connector if the reverse proxy passes its
 *    chain on).
 *    - A request whose TCP peer is not in the list did not come through our
 *      proxy: its peer address is the client, and its headers are ignored. That
 *      covers callers on a shared internal network, which can reach the API
 *      without passing the proxy and can send any header they like.
 *    - Otherwise the list is read from the right, skipping trusted addresses;
 *      the first one that is not ours is the client.
 *
 * 2. **Not set** (the behaviour before): the Nth entry from the right, where N
 *    is `TRUSTED_PROXY_HOPS` (default 1), i.e. the address the nearest proxy
 *    appended. Correct only when every request passes exactly N proxies.
 *    Without the header, the TCP peer.
 *
 * In-process requests (`app.request` in tests) have no TCP peer; they are
 * treated as coming through the proxy, and fall back to `X-Real-IP` and then
 * `'local'` as before.
 */
import { BlockList, isIP } from 'node:net';
import type { Context } from 'hono';
import { getConnInfo } from '@hono/node-server/conninfo';

/** `::ffff:10.0.0.1` (how Node reports an IPv4 peer on a dual-stack socket) → `10.0.0.1`. */
export const normalizeAddress = (raw: string): string => {
    const trimmed = raw.trim();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(trimmed);
    return mapped ? mapped[1]! : trimmed;
};

export interface TrustedProxies {
    list: BlockList;
    /** How many entries were accepted; 0 means "not configured". */
    size: number;
    /** Entries that could not be read, for the boot warning. */
    rejected: string[];
}

/** Parse `TRUSTED_PROXY_CIDRS`: addresses or CIDR ranges, IPv4 or IPv6, comma or space separated. */
export const parseTrustedProxies = (value: string | undefined): TrustedProxies => {
    const list = new BlockList();
    const rejected: string[] = [];
    let size = 0;
    for (const entry of (value ?? '').split(/[\s,]+/).filter(Boolean)) {
        const [address, prefix, extra] = entry.split('/');
        const family = isIP(address ?? '');
        if (!address || family === 0 || extra !== undefined) {
            rejected.push(entry);
            continue;
        }
        const type = family === 4 ? 'ipv4' : 'ipv6';
        if (prefix === undefined) {
            list.addAddress(address, type);
            size += 1;
            continue;
        }
        const bits = Number(prefix);
        const max = family === 4 ? 32 : 128;
        if (!/^\d{1,3}$/.test(prefix) || bits > max) {
            rejected.push(entry);
            continue;
        }
        list.addSubnet(address, bits, type);
        size += 1;
    }
    return { list, size, rejected };
};

const isTrusted = (trusted: TrustedProxies, address: string): boolean => {
    const family = isIP(address);
    if (family === 0) return false;
    return trusted.list.check(address, family === 4 ? 'ipv4' : 'ipv6');
};

export interface AddressInputs {
    /** The TCP peer, when there is a socket. */
    peer?: string;
    /** The raw `X-Forwarded-For` value. */
    forwardedFor?: string;
    /** The raw `X-Real-IP` value. */
    realIp?: string;
}

export interface AddressConfig {
    trusted: TrustedProxies;
    hops: number;
}

/** The client address for these inputs under this configuration. Pure, for tests. */
export const resolveClientAddress = (inputs: AddressInputs, config: AddressConfig): string => {
    const peer = inputs.peer ? normalizeAddress(inputs.peer) : undefined;
    const chain = (inputs.forwardedFor ?? '').split(',').map(normalizeAddress).filter(Boolean);

    if (config.trusted.size > 0) {
        // Not through our proxy: the peer is the client, whatever it sent.
        if (peer && !isTrusted(config.trusted, peer)) return peer;
        for (let i = chain.length - 1; i >= 0; i -= 1) {
            const entry = chain[i]!;
            if (isTrusted(config.trusted, entry)) continue;
            // The first entry that is not ours was appended by a proxy that
            // is, so it is an address; anything else is not worth keying on.
            return isIP(entry) !== 0 ? entry : peer ?? 'unknown';
        }
        return peer ?? 'local';
    }

    if (chain.length > 0) {
        const index = Math.max(0, chain.length - config.hops);
        return chain[index] ?? chain[0]!;
    }
    if (peer) return peer;
    return (inputs.realIp ?? 'local').trim() || 'local';
};

const parsedHops = Number.parseInt(process.env.TRUSTED_PROXY_HOPS ?? '', 10);
const envConfig: AddressConfig = {
    trusted: parseTrustedProxies(process.env.TRUSTED_PROXY_CIDRS),
    hops: Number.isFinite(parsedHops) && parsedHops > 0 ? parsedHops : 1,
};

/** What `TRUSTED_PROXY_CIDRS` was read as, for the boot log. */
export const trustedProxySummary = (): {
    configured: number;
    rejected: string[];
    hops: number;
} => ({
    configured: envConfig.trusted.size,
    rejected: envConfig.trusted.rejected,
    hops: envConfig.hops,
});

const peerOf = (c: Context): string | undefined => {
    try {
        return getConnInfo(c).remote.address ?? undefined;
    } catch {
        // No socket: an in-process request.
        return undefined;
    }
};

/** The address of whoever sent this request. Never the client-supplied end of `X-Forwarded-For`. */
export const clientAddress = (c: Context): string =>
    resolveClientAddress(
        {
            peer: peerOf(c),
            forwardedFor: c.req.header('x-forwarded-for'),
            realIp: c.req.header('x-real-ip'),
        },
        envConfig
    );
