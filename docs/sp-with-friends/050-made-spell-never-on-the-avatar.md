# 050: A spell made at a spellmaker never reached the peer's body of its maker; s1335's enchantment was refused for gold

| | |
|---|---|
| Category | sim peer, avatars, crafting (spellmaking, enchanting), harness |
| Severity | low: the made spell still works (a hit is resolved from the spell's record, not from the avatar's book), but the peer's body of the player never carried it, five adds were wasted and a line logged per made spell per body (every join of a spellmaker's customer); the s1335 refusal was the scenario's setup, not a player defect |
| Who | every player who bought a spell at a spellmaker (and anyone reading the peer log: "did not take" for every crafted spell) |
| Status | fixed, unbaked (b2340e435: engine (client Lua, the peer runs it) + peer). s1335's leg 7 rewritten (b07d7fae8, scenario only) |
| Ticket | OT3-1063 (pass 20, queue item 1: the release 6 proof run's s1335 FAIL) |

## What the proof run showed

Release 6's proof run (`~/opentes3-work/logs/proof-r6.out`, server log
`sweep-f202699a/wasm-build/harness-out/s1335-…-a1-server.log`) ran s1335 legs 1-6 to the end (both players at both NPCs
at once and in turn, both bought a spell at Estirdalin at the same moment, each paid its own price, the purses per
character). Leg 7 failed: `bot:enchant:expensive_ring_01:misc_soulgem_common:FireDamage:1:Ring of B failed: refused`.
Beside it in the server log:

- `avatar #3: spell mp_spell_1 did not take after 5 adds; left off this body` (and `#2 … mp_spell_2`), seconds after
  `records.created mp_spell_1/2`;
- `state.item_state_stale_unbelieved … claims:["soul:misc_soulgem_common:mudcrab->null"]` (observe), then the peer's
  avatar adds the gem (empty).

## Part 1: the enchantment refusal is the scenario's setup (no player defect)

`refused` from the bot means Galbedir's window stayed open after Buy, so one of the window's own checks
(`EnchantingDialog::onBuyButtonClicked`) said no. The item and the filled gem were found on B's engine (else `no-item` /
`no-soul`), the effect was listed, the name set, and 2 enchant points are far under the ring's 15 (`expensive_ring_01`
enchant 150 x `fEnchantmentMult` 0.1). The one check left is gold: the price is the last effect's cost
(((1+1) x 10 s + 1) x base cost 5 x `fEffectCostMult` 0.5 x 0.05 = 2.6) x `fEnchantmentValueMult` **1000**, through
Galbedir's barter offer: about 2,600 gold or more. The scenario gave B 500 (935 after the spell): `sNotifyMessage18`,
"You do not have enough gold". Vanilla prices; a real player pays them too.

The soul came from `givesoul:` (B's engine only). The server never believes a soul it did not see filled
(core/playerstate.ts: the peer fills gems; the client's soul claim is kept out, observe mode), so the record and the
peer's avatar held an empty gem while B's engine held a mudcrab. In honest play the soul comes from a creature that dies
under Soul Trap on the peer (the avatar's gem fills, the peer reports it, the server forwards the state to the owner:
avatars.lua item states, "the soul is the peer's outright"), or from a filled gem picked up (OT3-961, s1030). Not a
defect, but the scenario was not playing the honest path.

**Fix (b07d7fae8):** leg 7 logs B out, puts the ring, a common gem holding a mudcrab (`/restoreitem … soul=mudcrab`, the
disk path s1030 uses) and 5,000 gold on B's record, logs B in again, checks B's engine gem holds the soul, then buys.

## Part 2: made spells never reached the avatar (the defect)

### Where

- `openmw/files/data/scripts/mp/avatars.lua` `applyAvatarDoc` (spells: the first add, the shed's keep set) and
  `spellAddRetryTick` (OT3-300's retries).
- `world.lua` `applyRecord` / `worldmp.toLocal`: a server record (`mp_spell_N`) is built on each engine under the
  engine's own generated id; `toLocal` maps the wire id to it.
- `server/src/net/connection.ts` → `m7.deliverRecords`: the peer is sent the record before any event naming it, the
  AvatarState doc included.

### What

The AvatarState doc lists the player's spells by wire id. The add used that id as is: for a content spell it is the
record id, but for a made spell it names no record on the peer, so `spells:add('mp_spell_1')` did nothing. OT3-300's
retry added the same wire id four more times and gave up with the log line. The retry's own "is it there" check already
looked for `toLocal(sid)`, and so did the world-given report (`avatarEffectsTick`) and the cure path: only the add (and
the shed's keep set) missed it.

### How to reproduce

1. Buy any spell at a spellmaker (s1335 leg 6 does it for two players).
2. The peer log shows `avatar #N: spell mp_spell_K did not take after 5 adds` a few seconds later, and again on every
   join (a new body's first doc adds every spell).

### Who is affected, and how much

Every customer of a spellmaker. The peer's body of the player lacked the player's own made spells. What reads that book
on the peer: the world-given spell report (it mapped through `toLocal`, so it did not misreport) and anything the engine
does with the actor's known spells (none of the multiplayer paths cast from it: a player's cast reaches the peer as a
hit carrying the spell id, resolved from the record, combat.lua `sourceEffects(worldmp.toLocal(...))`). So the
gameplay cost was small; the line per spell per body and the wasted adds were the visible part. Fixed because a body
that does not match its player is the kind of drift the other avatar fixes (OT3-278, OT3-789) removed.

### Fix (b2340e435)

The first add and every retry add `worldmp.toLocal(sid)`. The shed's keep set holds both ids, so a later doc does not
take the made spell off as one no doc listed; a cure clears both from the granted set. The record arrives before the
doc (deliverRecords); if it ever lags, the retry now picks the engine id up once it lands.

### Proof

- Lua runner 4023 passed: a finding-050 block (the made spell lands once under the engine id, never by the wire id, no
  "did not take", kept by a later doc, shed by one that drops it). 4 of its checks fail on the old avatars.lua. The
  OT3-278 tick block's world stub gained `toLocal` (the module always has it).
- To confirm on a bake: s1335's server log must show no `did not take` for `mp_spell_*`.

## Open leads

- **Soul Trap end to end is unplayed**, and the capture was never announced: finding 051.
