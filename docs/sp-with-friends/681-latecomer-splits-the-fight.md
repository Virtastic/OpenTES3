# 681: a friend who came after the first blow split the fight, and could not loot the body

- **Where:** `server/src/phase/fork.ts` (`request`, `onDeath`, `corpseTakers`), `server/src/server.ts` (`forkCorpse`,
  `allFacts`).
- **What:** the members of a private fight are fixed at its first blow. A third friend who walks in, or joins the party,
  after that stands in the same phase and fights the same copy, but three things went wrong.
  - Their blow on a second NPC opened a second fight. That moved everybody's phase key, so the first copy was left in a
    phase nobody stood in: the first opponent went back to the world and the fight was dropped.
  - The dead opponent's body refused them (`absent_in_phase`): only the members were its takers.
  - A friend with no world fact anywhere yet (a new character) did not get the death at all: finding 196's fix took "no
    facts" for "not loaded". The NPC stood alive again for them later, with their kill count saying otherwise.
- **Live:** not seen; the live parties had two members.
- **Reproduce:** `server/test/groupfork680.test.ts`, the "finding 681" tests.
- **Who:** three or more friends, or two when one arrives late. **Severity:** high.
- **Fix:** a blow joins the fight already running in the world the attacker stands in. The body is asked for on behalf of
  the members and every friend who takes the death with them; one who killed that NPC before does not loot it twice. A
  loaded character without facts reads as `{}`.
- **Proof:** two tests, both fail on the old code. Same runs as 680. Server rebuild only. Not played in a browser.
  OT3-1924.
