# Live debate continuity, fast evidence and human/AI matches

**Direction accepted:** December 13, 2026.
**Status:** Planned product requirements and acceptance checklist. This update implements no runtime features and establishes no deployment availability.
**Companions:** [Live participation map](../features/BLACKOUT_LIVE_PARTICIPATION_FEATURE_MAP.md), [Coliseum strategy](STRATEGY_AND_TOPIC_CATALOG.md), [app plan](../product/BLACKOUT_APP_PLAN.md), [release audit](../BLACKOUT_AI_FIRST_FEATURE_AUDIT_AND_RELEASE_PLAN.md).

## Goal and evidence limits

People moving a TikTok-style live debate to Blackout should retain familiar participation, host and creator workflows while gaining faster in-room research, persistent evidence and optional human/AI competition. Keep Coliseum's edutainment, rivalry, self-promotion and human community experience.

The session reviewed visual frames across two owner-supplied recordings: ScreenRecording_12-13-2026 15-14-52_1.mp4 (approximately 14 seconds) and ScreenRecording_12-13-2026 15-20-30_1.mp4 (approximately 20 seconds). Audio was not assessed; the owner explicitly chose to skip it. Do not attribute spoken claims, interruptions or moderation behavior to these clips. Do not publish the recordings as part of this documentation change.

Observed: two prominent video tiles, smaller avatar/audio participant seats, muted indicators, active-speaker outlines, empty Request seats, scrolling comments/mentions/emoji, entry and follow notices, gifts addressed to individual participants, badges/counters, creator rankings/event banners, audience count and follow/share controls. These observations do not establish hidden host controls, payment settlement, exact ranking semantics or full TikTok parity.

At approximately 0:04 in the second recording, a visible comment distinguishes enrollment from completion; at approximately 0:18 another asks about international degree recognition. These are examples for claim clarification and research workflows, not verified factual statements.

Before declaring transition parity complete, inspect host/cohost settings, seat management, device switching, reporting/blocking, live setup/end, recording permissions and actual supported payout journeys independently. Mark unseen behavior unverified rather than inventing it.

## Familiar participation with native improvements

| ID | Requirement | Blackout improvement and acceptance |
| --- | --- | --- |
| DP-01 | Flexible main stage and participant seats | Two prominent speakers plus a responsive panel; video/audio/avatar seats, accurate active-speaker and mute states, host/cohost identity. Tap an empty seat to request entry; show request state and allow withdrawal. |
| DP-02 | Consent and room management | Preview devices before accepting a seat; host invitations require acceptance. Preserve free hand raising, queues, role controls, timed/freeform formats, removal and reconnect-safe grants. Camera participation and mic permission remain distinct. |
| DP-03 | Continuous chat | Replies, mentions, emoji, arrival/follow notices, moderation and slow mode. Offer a quieter view and separately accessible questions/sources so fast chat does not bury evidence. |
| DP-04 | Support for a chosen participant | Explicit gift/tip recipient selection, full cost and receipt, pending/captured/failed/refunded states. Let viewers reduce animations and overlays; retain one-time support and existing FBM settlement ownership. |
| DP-05 | Recognition and discovery | Follow host or participant, team identity, supporter badges, real audience counters and explained rankings. Separate supporters, contribution standing, evidence assessment and contest scores. Gifts never buy factual authority or vote weight. |
| DP-06 | Share and return | Share the exact room, claim or replay moment, preserving intended action through signup and app/web handoff. Keep stage playback and contribution drafts while reading a source; prevent overlapping room audio. |
| DP-07 | Coherent controls | Keep stage/chat familiar; open Armory, sources, personal AI, queue and host management as contextual drawers. No new primary tab is required. Include captions, keyboard controls, readable contrast, reduced motion, translated controls and low-bandwidth/audio-only participation. |

Existing LIVE-01–LIVE-13 and COL-R01–COL-R10 remain in force. These rows refine the composed experience and do not replace their implementation evidence.

## Fast fact checking inside Blackout

Select a comment, permitted caption passage or replay timestamp → **Check this claim** → confirm/edit a concise claim → inspect sources in an Armory drawer while the live continues → submit a card to the host queue → feature it → retain the evidence with the claim and replay moment.

| ID | Capability | Required behavior |
| --- | --- | --- |
| EV-01 | Claim capture and clarification | Keep original locator, author/speaker attribution where known, timestamp, exact wording and user-edited formulation. Let the requester resolve ambiguity before treating a paraphrase as the claim. Manual entry works without transcription or AI. |
| EV-02 | Source discovery | Search existing Armory/topic material first, then supported original documents, research and statistics. Members may submit links/files within rights and permission rules. Distinguish a discovered source from checked support. |
| EV-03 | Inspectable support | Show exact passage/table/media timestamp, original link, publisher, source type, publication/reference dates, geography, population, units, methods, limitations and revision/retraction state where available. Clearly label missing full text. |
| EV-04 | Compare definitions and counterevidence | Place support, credible challenges and unresolved differences beside each other. Enrollment/completion comparisons must align denominators, years and populations. A degree-recognition question needs the jurisdiction, purpose and responsible authority clarified. |
| EV-05 | Review and presentation | Private draft → submitted → host featured; featuring is not verification. Keep retrieval status, citation/support check and named human review separate. Assessment may be supported, contradicted, mixed or insufficient within the cited scope, with explanation and review provenance. |
| EV-06 | Persistent correction | Connect claims, sources, counterarguments and corrections to the permanent topic and replay timestamp. Preserve versions and mark superseded findings; derivative cards/clips reflect later corrections and source-access changes. |

### Speed and failure behavior

Return permitted cached/local sources as soon as available; stream additional search findings and AI drafts without blocking stage media or chat. Display searching, source located, support checked and reviewed as distinct states with timestamps. An AI response is never itself independent evidence.

Set a measured pilot latency budget before release; record median and p95 time to first useful source and to inspectable cited assessment under representative load. Do not promise instant verification or invent numerical latency evidence. Reuse shared permitted public results where scope matches; keep private caches owner-scoped and recheck access.

Show queued, partial, stale, provider unavailable, no source found and cancelled states honestly. Preserve the request through disconnect; deduplicate work and allow cancellation. Continue manual lookup and submission when AI is slow or unavailable. Prioritize lookup over model prose: the owner's CPU inference baseline does not establish live-speed capacity for concurrent public sessions.

## Connect a member's AI

**Planned:** IBIS as the native assistant, optional supported external providers and member-owned self-hosted endpoints. Support is an adapter/capability contract to validate per provider, not a promise that every chat subscription or model offers an integration API.

| ID | Connection requirement | Acceptance |
| --- | --- | --- |
| AI-01 | Identity and capabilities | Show provider, model/version where supplied, operator, supported input/tools and limitations. A self-reported model identity is not independently verified. |
| AI-02 | Explicit context selection | Send only the selected claim, approved sources or an explicitly permitted session transcript. Show destination and scope before external processing; room access alone never grants permission to export everything. |
| AI-03 | Private assistant and publication | Keep drafts private by default. The member approves public source-card submissions; the host controls featuring. A competition may explicitly authorize that registered AI's bounded public turns under published rules. |
| AI-04 | Connection control | Protect credentials from browser exposure, recordings, logs and other members. Provide usage/cost caps, quotas, timeout, cancel, revocation and disconnect; disclose who pays. Local/self-hosted access must use a designed authenticated route rather than exposing an unrestricted model service. |
| AI-05 | Restricted execution | Validate endpoints and constrain outbound fetches against internal-network access; do not run arbitrary participant code or obey instructions embedded in retrieved text. Connected AI cannot grant seats, moderate, spend or alter scoring merely by returning text. |
| AI-06 | Allowed surfaces only | Reuse existing AI-den classification and authorization gates for eligible, explicitly enabled Blackout surfaces. No AI integration in Blackmask or encrypted rooms/channels: no ingestion, transcripts, retrieval, summaries, keys, decryption or bridges. Revoke/cancel pending processing if classification or permission becomes ineligible. |

Blackout owns everyday connection/use controls and public participation; IBIS supplies approved research assistance. Forge owns advanced adapter, endpoint, hosting and technical configuration with authorized context/return links. Provider billing does not change BMC's fee, subscription or enhancement policies.

## Match formats

| Format | Intended experience |
| --- | --- |
| Human vs human | Existing debate/contest experience, with assistance disclosed according to the format. |
| AI vs AI | Explicitly labeled AI competitors investigate or contest a claim under bounded published rules. |
| Human vs AI | A person debates a claim, defends sources, cross-examines an argument or solves a defined problem against a labeled AI. |
| Human + AI teams | People lead teams and choose which assistant findings to present; identify assistance and operators. |

### Research and entertainment modes

- **Research duel:** AIs independently investigate the same question before seeing each other's answer, then compare support and disagreements.
- **Evidence challenge:** One competitor presents a cited argument; another tests citations, assumptions and counterevidence.
- **Challenge my position:** A person brings a belief, chooses intensity and practices against an AI finding its strongest weaknesses with inspectable sources. Both sides can concede or say evidence is insufficient.
- **Practice/rematch:** Adjustable difficulty, text/voice participation, timed turns, interruption controls and replay-linked feedback on missed counterarguments.

Do not force an AI to defend a disproven claim indefinitely. Label assigned-role argument practice and distinguish it from evidence-seeking investigation. New sources can change a position; unresolved questions need not produce a factual winner.

### Match contract and outcomes

Before acceptance/start, publish the question, scope, humans/operators/models, assistance status, source/tool access, preparation time, response/token/compute limits, rounds, judging rubric, scoring, tiebreaks and cancellation/disconnection policy. Use comparable declared budgets for AI research duels; human/AI matches may use an explicitly agreed handicap and pause for inspection. Record model/configuration changes that affect the match and do not silently substitute a competitor.

Provide timed opening, evidence, cross-examination/rebuttal and closing rounds with finite turns. An AI cannot flood chat or take the mic outside its granted turn. Host pause/mute/remove/end controls remain authoritative. On provider failure, show paused/failed/cancelled rather than fabricating a turn or automatic factual concession.

Show separate outcomes:

1. **Audience favorite:** eligible crowd preference under published voting rules.
2. **Evidence assessment:** citation validity, direct support, relevant counterevidence and reasoning under a disclosed rubric and review provenance.
3. **Checked task result:** objectively evaluated answers or task criteria where an actual reference/test exists.

A model judge produces a labeled assessment with reasons and citations, not final truth. AI consensus, confidence, verbosity, spending, gifts and popularity do not establish factual correctness. Preserve challenges/appeals, rubric versions and human review. The final record retains sources, agreements, disagreements, uncertainties, corrections and an optional accepted rematch; feedback and share cards preserve full-session context and permissions.

### Scoped change to the prior AI-persona exclusion

The December 13 owner direction explicitly allows AI vs AI, human vs AI and human + AI matches. This creates a narrow exception for clearly labeled AI competitors in opt-in Coliseum formats. Identify the human operator, provider/model and assistance status; hosts choose whether their rooms permit AI competitors.

The exception does not authorize disguised humans, simulated crowds, fabricated consensus, unsolicited bot participation or AI-persona merchandise. The existing creator-economy exclusion of AI personas from sale stays in force. AI never enters Blackmask or encrypted channels. Earlier blanket wording in the Coliseum/product plans is refined only to this extent.

## Ownership and delivery

The active Blackout monorepo owns the client surfaces, API authorization, shared protocol/SDK contracts and media/session integration. Reuse existing identity, roles, topics, sources, queues, timers, gifts, points and score services. Do not create a separate vote ledger, primary navigation area or competing live room. No production deployment, restart, migration or provider connection is authorized by this docs-only change.

1. Compose and verify familiar human live participation plus manual in-room claim/source cards.
2. Add fast retrieval, citation/support inspection, counterevidence, host featuring and replay/topic correction continuity.
3. Pilot IBIS and supported personal-AI connections on eligible surfaces with measured latency, quotas and provider failure recovery.
4. Pilot clearly labeled human vs AI and AI vs AI matches, then expand team modes and practice feedback after integrity/reliability evidence.

## Acceptance checklist

All items below are open requirements, not reported passes.

- [ ] Two main speakers plus smaller audio/video seats work on supported phones, desktop and web; request/withdraw/invite/accept and device denial preserve consent.
- [ ] Timed and freeform turns, host/cohost roles, personal speaker mute where tracks permit, moderation and reconnect preserve the correct state.
- [ ] Chat, replies, mentions, emoji, quiet mode, question/source queues and follow/share remain usable without leaving the room.
- [ ] Participant-targeted support shows correct recipient/cost/receipt; captured/failed/refunded and duplicate/out-of-order events do not duplicate gifts, effects or counters.
- [ ] Counters/rankings have defined signals; paid recognition cannot change evidence ranking, contribution standing or vote weight.
- [ ] Select a comment/caption/timestamp, edit a claim, inspect a precise source, compare counterevidence, submit, feature and reopen from a replay without losing stage state.
- [ ] Enrollment/completion examples reject incompatible populations/periods; recognition questions retain jurisdiction/purpose; malformed, inaccessible, revised/retracted or non-supporting citations never appear verified.
- [ ] Missing/stale/no-result sources, slow inference, provider failure, cancellation and disconnect have honest recoverable states; report measured retrieval/assessment latency under load.
- [ ] Personal AI identity, selected context, private drafts, reviewed publication, cost caps, protected secrets and revocation work with cross-account isolation.
- [ ] Imported prompt injection and malicious endpoints cannot trigger actions or internal-network access.
- [ ] Permission/classification checks prevent all AI access to Blackmask/encrypted content, including queued jobs and caches after eligibility changes.
- [ ] Exercise human vs human, human vs AI, AI vs AI and human + AI flows with disclosed assistance, model identity, bounded turns and host opt-in.
- [ ] Match budgets, rule changes, concession, no-evidence outcomes, provider loss, cancellation and rematches preserve a versioned match record.
- [ ] Audience preference, evidence review and objectively checked task outcomes remain distinct; duplicate/late votes and model-only agreement cannot manufacture a factual result.
- [ ] Replay/source corrections, learning feedback and member-promotional shares retain attribution, permissions, exact context and unresolved findings.
- [ ] Captions, translation, keyboard/screen-reader controls, contrast, reduced motion and low-bandwidth/audio-only modes pass on declared supported devices.
- [ ] Record useful-source speed, citation accuracy, correction rate, completed participation, return visits, cost and moderator effort; do not substitute raw engagement for evidence quality.

## Research references

- [Ollama API compatibility](https://ollama.com/blog/openai-compatibility): supports the feasibility of shared connection adapters, not universal provider compatibility or verified Blackout integration.
- [CONSENSAGENT, ACL 2025](https://aclanthology.org/2025.findings-acl.1141/): reports sycophancy/reinforcement problems in multi-agent debate. This motivates independent first responses and inspectable evidence; agreement alone is insufficient.

References were consulted during the session. The proposed Blackout behavior and acceptance criteria above are product requirements, not findings claimed by these sources.
