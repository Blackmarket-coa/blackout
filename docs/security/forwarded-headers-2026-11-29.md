# Whose address a request comes from: forwarded headers (2026-11-29)

From the production-readiness handoff of 2026-11-25 (section B: trusted
proxies, forwarded headers, client addresses, host-derived URLs), which
reported that on a sister project a client-supplied `X-Forwarded-For` survived
Cloudflare and that code reading its first entry was spoofable. What is
recorded as checked below was run in this repository, against scratch copies
of the nginx configuration; nothing here was observed on the live server.

## How the header works

`X-Forwarded-For` is a list that grows to the right: each proxy appends the
address it saw. Its left end is whatever the client sent. Cloudflare keeps a
client's own header and appends the real address after it, so "the first
entry" is the client's choice.

## Found

-   **Synapse was told the client's own header.** Both nginx trees
    (`infra/single-server-baseline/nginx`, `infra/nginx`) sent upstreams
    `X-Forwarded-For $proxy_add_x_forwarded_for`: what the client sent, with
    nginx's view appended. Synapse's listeners are `x_forwarded: true`, and
    Synapse reads the first entry of the first header
    (`apps/blackout-server/synapse/http/site.py`, `_process_forwarded_headers`).
    A client could choose the address Synapse rate-limits by (`rc_login`,
    `rc_registration`) and records for a device, which is what people see in
    their session list.
-   **Five places in the API read the first entry:** the address hashed with
    email-verification, password-reset and account-deletion tokens (four in
    `routes/auth.ts`) and the one logged with an issue report
    (`routes/diagnostics.ts`).
-   **The API's rate limiter counted hops instead of knowing its proxy.** It
    took the entry `TRUSTED_PROXY_HOPS` from the right (default 1; set
    nowhere in the repository). That is right only when every request passes
    the same number of proxies. Behind a Cloudflare tunnel the last entry is
    the tunnel connector, so every visitor shared one bucket (120 requests a
    minute for everyone, 10 a minute on the auth routes); and a service on a
    shared internal network, which can reach the API without passing the
    proxy, could send any header and pick its bucket.
-   **nginx's own limits had the same blind spot.** Its `limit_req` zones key
    on `$binary_remote_addr`, the tunnel connector for every request behind a
    tunnel, and nothing in the repository told nginx which peers to believe
    (`real_ip_header`, `set_real_ip_from`: absent).

Not found, and checked: no API code builds a URL from the request's `Host`,
`X-Forwarded-Host` or `X-Forwarded-Proto`; links and redirect targets come from
configuration (`PUBLIC_APP_URL`, `BLACKOUT_PUBLIC_BASE_URL`, the OAuth
`*_REDIRECT_URI` values, the OIDC redirect allowlist). CORS origins are an
exact-match allowlist that must be set in production
(`config/cors.ts`). The API sets no cookies: it authenticates by the
`Authorization` header (and, for the widget alert stream only, a `token`
query parameter), so there is no cookie session to forge across sites.

## Done

-   **nginx works out the client and sends upstreams one address.**
    `proxy_set_header X-Forwarded-For $remote_addr` everywhere (twelve lines
    across the two trees), with `real_ip_header X-Forwarded-For`,
    `real_ip_recursive on` and `include /etc/nginx/trusted-proxies.d/*.conf`
    in `nginx.conf`.
    -   With no front proxy named (what the repository ships), the client is
        whoever connected, and its own `X-Forwarded-For` is discarded.
    -   Behind a front proxy of our own, the operator names its address in a
        file of their own in `trusted-proxies.d/` (`set_real_ip_from`), and
        nginx reads the client from the right of the header that proxy sent,
        skipping the named addresses. nginx's limits, its access log, Synapse
        and the API then all see the client.
-   **The API reads the address in one place** (`middleware/client-address.ts`),
    never the first entry.
    -   With `TRUSTED_PROXY_CIDRS` set (the reverse proxy's network): a
        request from any other peer is counted against that peer and its
        headers are ignored; otherwise the header is read from the right,
        skipping trusted addresses.
    -   Without it: the entry `TRUSTED_PROXY_HOPS` from the right, as before,
        and with no header the TCP peer rather than `X-Real-IP`.
    -   An entry of the list that is not an address or a range stops a
        production boot (`config/env.ts`); as first written it was dropped
        without a word, and with none left the API counted hops again.
        Production without the list logs a warning naming the hop it uses.
-   **The guard pins it.** `tools/ci/check-embed-proxy-framing.mjs` now fails
    if any upstream is sent anything but `$remote_addr`, if the repository
    names a trusted proxy, if `real_ip_recursive` is off, or if a file shipped
    in `trusted-proxies.d/` holds anything but `set_real_ip_from` lines.

## Operator action

1.  **Behind a Cloudflare tunnel, name the connector.** Until
    `trusted-proxies.d/` in the live directory holds a file naming the address
    nginx sees the connector connect from, every visitor is that one address:
    nginx's limits, Synapse's and the API's are shared by everyone, and with
    the new configuration Synapse no longer sees the real address at all.
    **Do this in the same change that deploys the new nginx files.** Read the
    address from the running system (the first field of nginx's access log).
2.  Copy `nginx.conf`, `snippets/proxy-common.conf`, the site file and
    `trusted-proxies.d/` into the live directory, and add the
    `./nginx/trusted-proxies.d:/etc/nginx/trusted-proxies.d:ro` volume to the
    proxy in the live `docker-compose.yml`; then `nginx -t` and reload.
3.  Set `TRUSTED_PROXY_CIDRS` for the API to the subnet of the network the
    proxy reaches it on (`docker network inspect blackout-app`).
4.  Check from outside, with a harmless header: a request carrying
    `X-Forwarded-For: 203.0.113.99` must not make that address appear in the
    proxy's access log or in a Synapse session's address.

## Checked

-   `nginx -t` passes for both trees, before and after, and with a trusted
    proxy named (scratch copies: hostnames on 127.0.0.1, a self-signed
    certificate, IPv6 listens removed, upstreams replaced by stand-ins that
    answer with the address headers they received).
-   Per location, on a running nginx, for the 21 proxied locations of the
    baseline and the 19 of `infra/nginx`:
    -   a client sending `X-Forwarded-For: 203.0.113.99`: before, every
        upstream received `203.0.113.99, 127.0.0.1`; after, `127.0.0.1` (the
        peer) alone;
    -   the same client through a named front proxy that sent
        `203.0.113.99, 198.51.100.7`: every upstream received `198.51.100.7`,
        in `X-Forwarded-For` and `X-Real-IP`;
    -   a named front proxy sending no header: the peer.
-   `test/client-address.test.ts` (8): the tunnel chain, forged left ends,
    a caller that did not come through the proxy, chains of only our own
    addresses, IPv4-mapped peers, the hop-count mode, and the fallbacks.
    `test/rate-limit.integration.test.ts` (5) passes unchanged.
-   The guard's own tests (62, six of them new) fail it on each of the forms
    above.

## Not checked

-   Cloudflare itself: that its edge appends the connecting address to the
    header is its documented behaviour and what the handoff observed; it was
    not exercised here.
-   The live proxy. The handoff could not say whether production runs this
    nginx configuration or another proxy; the settings above apply only to
    deployments that use these files.
-   `deploy/docker/blackout-backend/nginx/nginx.conf`, a third configuration,
    still appends to the client's header at every location.

## Still open, from the same survey

-   **TURN relay peers.** `coturn/turnserver.conf.template` denies the
    private ranges and loopback but not `0.0.0.0/8`, `100.64.0.0/10`
    (carrier NAT) or `169.254.0.0/16` (link-local, where cloud metadata
    lives), nor IPv4-mapped IPv6.
-   **No check for secrets in the browser bundle.** Nothing scans the built
    JavaScript or the `VITE_*` variables.
