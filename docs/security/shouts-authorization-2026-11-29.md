# Shouts: who may read, answer, vote and formalize (2026-11-29)

From the server acceptance run of 2026-11-26 (stage F6D, on an isolated
recovery copy), whose report listed four findings, and from a reading of the
graduation route before that run's next stage (F6E). The report's observations
were made by the operator on the server; what is recorded as checked below was
run in this repository.

Code: `packages/api/src/routes/coliseum.ts` (the Shouts block),
`services/coliseumShoutStore.ts`, `services/roomMembershipGate.ts` (new),
client `features/coliseum/tabs/ShoutsTab.tsx`.

## Found

| Id           | Rated  | What                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------ | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F6-022       | Medium | A response's author could vote for it, and the vote counted in its Wilson score like anyone's.                                                                                                                                                                                                                                                                                                                                   |
| F6-023       | Review | Votes did not move a Shout's heat. The heat formula already counts votes (`computeTopicHeat`: arguments plus votes per hour), but Shouts recomputed it only when a response arrived; topics recompute on every vote.                                                                                                                                                                                                             |
| F6-024       | High   | `POST /shouts` took any string as `denRoomId` and stored it unchecked, so a Shout could name a Den that does not exist or one its author is not in; anyone signed in could then answer it.                                                                                                                                                                                                                                       |
| F6-025       | High   | `GET /shouts` and `GET /shouts/:id` need no sign-in and returned every Shout and response, Den-associated ones included.                                                                                                                                                                                                                                                                                                         |
| (by reading) | —      | `POST /shouts/:id/graduate` let **any** signed-in person turn any bilateral exchange into a **live** Match between the two people in it. Neither was asked; each call made another Match; the client showed the button to every viewer. A Match's rounds and verdict feed its fighters' reputation, and they cannot issue a Callout for 48 hours after it ends, so a bystander could force both on two other people, repeatedly. |

## Done

-   **F6-022.** `voteResponseDrop` refuses the drop's own author (403
    `own_drop`). The shouter may still vote on other people's responses.
-   **F6-023.** A vote recomputes the Shout's heat, as a topic's does. Heat
    stays a measure of activity: it counts ballots, whichever way they point,
    one per person per response. Approval stays in the response's Wilson
    score; neither feeds reputation.
-   **F6-024, F6-025: a Den-associated Shout is for that Den's members.**
    -   `denRoomId` is accepted only when the author is a joined member of
        that room, read from the homeserver through the Synapse admin API
        (`checkRoomMember`, the read the bot-posting gate makes). Something
        that is not a room id is refused without asking; an unknown room, a
        room the author is not in and a room they left all get 403
        `not_den_member`; a homeserver that cannot be read gets 503
        `den_check_unavailable`, never a guess.
    -   Reading the Shout and its responses, listing it, answering it, voting
        under it and formalizing it all need the same membership. To everyone
        else, signed in or not, it is 404, the answer a Shout that does not
        exist gets. If the homeserver cannot be read, nobody is shown it.
    -   A Shout with no Den is public, as before: anyone may read it, anyone
        signed in may answer.
-   **Graduation needs both people.** `POST /shouts/:id/graduate` now issues
    a Callout from the caller to the other party, `pending` until that person
    accepts it through `POST /matches/:id/accept`, which only they can call
    (or declines it). Only a party may ask: the shouter, or someone who
    answered a Shout the shouter also answered under. The shouter names which
    responder (`responderId`) or gets the most recent; a responder challenges
    the shouter. A Shout has one standing Match: asking again returns it to
    its two fighters and refuses anyone else (409 `already_graduated`). After
    a decline the person turned down cannot ask again through that Shout; the
    one who declined can. The 48-hour cool-down applies to asking, as it does
    to `POST /matches`. A Den-associated exchange cannot graduate, because
    Matches are public (409 `den_associated`).
-   **Client.** The thread shows "Challenge them to a Match" only when the
    server says the viewer may ask (`graduation.canPropose`), with the tooltip
    "Sends them a challenge. The Match starts only if they accept.", and
    "View the Match" once there is one.

## Decided here, for the operator to confirm

-   **"Den-associated" means "for that Den's members".** The field's comment
    ("the Matrix room backing this shout's Den") can also be read as a public
    Shout with a linked discussion room, as topics have. The stricter reading
    was taken because the acceptance report rated both findings High and
    because it can be loosened later without anything having been exposed.
    No shipped client flow sets `denRoomId` on a Shout.
-   **F6-023:** heat counts votes as activity (the code already meant it to).
    If heat should ignore votes entirely, remove `voteCount` from
    `recomputeShoutHeat`; the report's recommendation to keep heat, approval
    and reputation apart holds either way.

## Still true

-   **Access-checked, not encrypted.** A Den-associated Shout's text and
    video address are stored by the API in the clear, like any Shout's, and
    its video is whatever `mxc` address the author gave. That is weaker than
    the Den's own messages, which the server cannot read. Any client surface
    that shows "posted in a Den" must not suggest otherwise.
-   **Membership is remembered for 30 seconds** per person and room
    (`MEMBERSHIP_CACHE_MS`), so someone removed from a Den may see its Shouts
    for up to that long.
-   **Other Den links are still unchecked.** The discussion-Den links on
    topics (`POST /topics/:id/den`), challenge entries, Matches
    (`denRoomId` on `POST /matches`) and coalition feed items take any room id
    from any signed-in person, and the topic and entry links are
    first-writer-wins, so one request with a made-up id leaves a topic without
    a working discussion for good. The same membership check would close it;
    not done here.
-   **Self-votes on topic arguments** still count in an argument's score
    (`castVote`); they earn no reputation (`awardEndorsement` skips them).
-   **Existing rows.** Shouts stored with an unverifiable `denRoomId` are now
    shown to nobody but that room's members, which for a made-up id is nobody.

## Checked

-   `test/coliseum-shouts-authorization.integration.test.ts` (9), against a
    stub homeserver, as the author, another Den member, an outsider and
    signed out: each finding above, the unavailable-homeserver cases, a
    member who left, the second-ask, second-responder and decline rules. All 9
    fail against the previous code.
-   A mutation pass of 21 mutants over the service, the routes and the
    membership check: each fails a test.
-   Client `ShoutsTab.test.tsx` (4): no offer to a bystander or from an older
    server, the challenge and its wording for a party, the link once a Match
    exists. All 4 fail against the previous component.
-   The other fourteen Coliseum test files pass; the pipeline test in
    `coliseum-matches.integration.test.ts` now expects `pending`, then `live`
    after the other person accepts.

## Not checked

-   A real homeserver (the membership read is stubbed), concurrent
    graduation requests from both parties, and restart durability.
-   The deployed revision: until a build with this change is deployed, the
    server behaves as the "Found" table says, including graduation.
