// Whose address a request is counted against (middleware/client-address.ts).
//
// `X-Forwarded-For` grows to the right: each proxy appends the address it saw.
// Its left end is whatever the client sent, and Cloudflare keeps that and
// appends the real address after it. Until 2026-11-29 four auth routes and the
// issue-report route read the first entry.
// docs/security/forwarded-headers-2026-11-29.md

import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = process.env.NODE_ENV ?? 'test';

const { normalizeAddress, parseTrustedProxies, resolveClientAddress } = await import(
    '../src/middleware/client-address'
);

const SPOOFED = '203.0.113.99';
const CLIENT = '198.51.100.7';
const TUNNEL = '172.30.0.1'; // the tunnel connector, as the reverse proxy sees it
const PROXY = '172.18.0.5'; // the reverse proxy, as the API sees it
const BRIDGE_PEER = '172.22.0.2'; // another project's service on a shared network

const allowlist = (value: string, hops = 1) => ({ trusted: parseTrustedProxies(value), hops });
const none = (hops = 1) => allowlist('', hops);

test('parseTrustedProxies: addresses and CIDR ranges, IPv4 and IPv6; the rest is rejected, not guessed', () => {
    const parsed = parseTrustedProxies(' 172.18.0.0/16, 10.0.0.9  fd00::/8,::1 ');
    assert.equal(parsed.size, 4);
    assert.deepEqual(parsed.rejected, []);
    assert.equal(parsed.list.check('172.18.44.3', 'ipv4'), true);
    assert.equal(parsed.list.check('172.19.0.1', 'ipv4'), false);
    assert.equal(parsed.list.check('10.0.0.9', 'ipv4'), true);
    assert.equal(parsed.list.check('fd12::1', 'ipv6'), true);

    const bad = parseTrustedProxies('reverse-proxy, 172.18.0.0/33, 10.0.0.0/8/8, *, 300.1.1.1');
    assert.equal(bad.size, 0);
    assert.deepEqual(bad.rejected, [
        'reverse-proxy',
        '172.18.0.0/33',
        '10.0.0.0/8/8',
        '*',
        '300.1.1.1',
    ]);
    assert.equal(parseTrustedProxies(undefined).size, 0);
});

test('an IPv4 peer reported as IPv4-mapped IPv6 is read as IPv4', () => {
    assert.equal(normalizeAddress(' ::ffff:172.18.0.5 '), '172.18.0.5');
    assert.equal(normalizeAddress('2001:db8::1'), '2001:db8::1');
    const config = allowlist('172.18.0.0/16');
    assert.equal(
        resolveClientAddress({ peer: '::ffff:172.18.0.5', forwardedFor: CLIENT }, config),
        CLIENT
    );
});

test('with an allowlist: through the tunnel and the proxy, the client is the first address that is not ours', () => {
    const config = allowlist(`172.18.0.0/16, ${TUNNEL}`);
    // What the API sees when the reverse proxy passes the chain on: the client's
    // own header, then the address Cloudflare appended, then the connector.
    const forwardedFor = `${SPOOFED}, ${CLIENT}, ${TUNNEL}`;
    assert.equal(resolveClientAddress({ peer: PROXY, forwardedFor }, config), CLIENT);
    // And when the reverse proxy sends one address it worked out itself.
    assert.equal(resolveClientAddress({ peer: PROXY, forwardedFor: CLIENT }, config), CLIENT);
});

test('with an allowlist: the client-supplied end of the header is never the answer', () => {
    const config = allowlist('172.18.0.0/16');
    for (const forged of [
        SPOOFED,
        `${SPOOFED}, 10.0.0.1`,
        '127.0.0.1',
        PROXY,
        'unknown, ' + SPOOFED,
    ]) {
        const got = resolveClientAddress(
            { peer: PROXY, forwardedFor: `${forged}, ${CLIENT}` },
            config
        );
        assert.equal(got, CLIENT, forged);
    }
});

test('with an allowlist: a caller that did not come through our proxy is its own address, whatever it sends', () => {
    const config = allowlist('172.18.0.0/16');
    for (const headers of [
        {},
        { forwardedFor: SPOOFED },
        { forwardedFor: `${SPOOFED}, ${PROXY}` },
        { realIp: SPOOFED },
    ]) {
        assert.equal(resolveClientAddress({ peer: BRIDGE_PEER, ...headers }, config), BRIDGE_PEER);
    }
});

test('with an allowlist: a chain of only our own addresses, an empty one, or rubbish falls back to the peer', () => {
    const config = allowlist('172.18.0.0/16');
    assert.equal(resolveClientAddress({ peer: PROXY, forwardedFor: '172.18.0.9' }, config), PROXY);
    assert.equal(resolveClientAddress({ peer: PROXY }, config), PROXY);
    assert.equal(
        resolveClientAddress({ peer: PROXY, forwardedFor: 'not-an-address' }, config),
        PROXY
    );
    // No socket (an in-process request): treated as through the proxy.
    assert.equal(resolveClientAddress({ forwardedFor: `${SPOOFED}, ${CLIENT}` }, config), CLIENT);
    assert.equal(resolveClientAddress({}, config), 'local');
});

test('without an allowlist: the Nth entry from the right, as before, and never the first of a longer chain', () => {
    const forwardedFor = `${SPOOFED}, ${CLIENT}, ${TUNNEL}`;
    assert.equal(resolveClientAddress({ peer: PROXY, forwardedFor }, none(1)), TUNNEL);
    assert.equal(resolveClientAddress({ peer: PROXY, forwardedFor }, none(2)), CLIENT);
    assert.equal(resolveClientAddress({ forwardedFor: `${SPOOFED}, ${CLIENT}` }, none(1)), CLIENT);
    // Fewer entries than hops: the left-most is all there is.
    assert.equal(resolveClientAddress({ forwardedFor: CLIENT }, none(2)), CLIENT);
});

test('without an allowlist and without the header: the TCP peer, not a header the caller chose', () => {
    assert.equal(resolveClientAddress({ peer: BRIDGE_PEER, realIp: SPOOFED }, none()), BRIDGE_PEER);
    // In-process requests have no peer and keep the old fallbacks.
    assert.equal(resolveClientAddress({ realIp: ' 10.9.9.9 ' }, none()), '10.9.9.9');
    assert.equal(resolveClientAddress({}, none()), 'local');
});
