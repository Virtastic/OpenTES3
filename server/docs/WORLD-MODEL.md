<!-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3 -->
# The per-character world, as built

**Status, 2026-11-12.** At the time of writing, everything described here is unit-tested
(`cd server && npm test`) and the engine compiles. None of it has passed a harness sweep yet.
Read it as the design the code implements, not as verified play. The source comments are the
authority. Each section names its files, and their header comments go into more detail than
this page.

One public world runs (`vvardenfell`, `src/gateway/worlds.ts`). Every player is in it. What
differs between players is **what their character has done to it**.

## Facts (`src/phase/facts.ts`, `src/phase/capture.ts`)

A quest-caused change to a *phase-relevant* ref is stored on the character, not in the shared
cell document: `PlayerDoc.facts[cellKey][refKey] = Fact`. A ref is phase-relevant when the build
step's `phase-tables/phase-refs.json` lists it, meaning some quest can change it. Every other
ref keeps the old shared behaviour.

The fact kinds are:
- `dead`
- `disabled`
- `enabled`
- `moved{cell, pos, rot, id?}`
- `lock{level}` (0 = unlocked)
- `invDelta{items}`
- `forked{id}` (a private fight or escort; see Variants)

`capture.ts` maps each accepted object event or ScriptEffect to a fact for its **causer**:

| event | fact |
|---|---|
| disable / SetDelete | `disabled` |
| enable | `enabled` |
| kill | `dead` |
| move | `moved` |
| lock / unlock | `lock` |
| AddItem / RemoveItem | `invDelta` |
| ai / combat | no fact (these become orders; see Script routing) |

Two rules keep the fact list small:
- A visibility fact that flips back is cleared.
- A fact that equals the shared document's row is not written.

## Viewer key and peer key (`facts.ts`)

Each (character, cell) has two keys. Both are stable hashes of a canonical serialisation.

- **Viewer key**: built from every fact. It groups the per-viewer cell frames a browser gets,
  where a lock or a moved crate is a visible difference.
- **Peer key**: built only from what the sim peer can hold differently per phase. That is the
  overlay projection: dead/disabled become `disabled`, enabled stays `enabled`, a cross-cell
  `moved` becomes `disabled` at home and `arrived` at the destination, and `forked` is
  included. Characters whose peer-visible differences are equal share one peer phase. An empty
  projection is the base phase.

Keys are derived once and cached until that character's facts change. Nothing here runs per tick.

## How a browser's cell view is built (`facts.ts` applyViewerFacts, `relocate.ts`, `inventory.ts`)

A human's `WorldCellState` or `CellSnapshotReplace` is the shared base with the viewing
character's facts laid over it. The viewing character is resolved in this order: a stronghold
host when the player is a guest there, else the party anchor when the player follows one, else
the player's own character. The facts map onto the frame like this:

| fact | in the frame |
|---|---|
| `dead` / `disabled` | `disabled` (not `deaths`, so clearing the fact can bring the actor back) |
| `moved`, same cell | `moved[ref]` |
| `moved`, to another cell | hidden here; the destination frame lists it in `foreign`, and the client moves its own content object there, keeping its identity for dialogue and scripts |
| `lock` | `locks` |
| `invDelta` | added into container contents on the paths that reach one human: the cell state, the `ContainerState` sent on open, and the take arithmetic. A ref with no `containers` row (nobody opened that NPC or chest) gets the delta itself in `invDeltas`, which the client adds to its content-file copy once per session |

A fact that changes while the player can see the cell reaches only that player, as
`ObjectEnabled` / `ObjectMove` / `ObjectLock` / `ObjectRelocate`.

## How the peer simulates phases (`peertags.ts`, `budget.ts`, `stream.ts`)

The peer loads one copy of each cell: the base plus every **active** overlay at once. Each ref
that differs between phases is tagged with the peer keys it is present in. The engine masks
collision and AI by those tags (mwmp/phases.cpp). Actor batches are split by tag set. The server
assigns the tag-set ids (sent as `ActorPhaseSets`) and relays a batch only to the viewers whose
key is in that set.

**The 64-key limit and the budget.** The engine interns phase keys into a 64-bit mask per peer
process, which means per region. Past 64, two phases share a bit and collide, so the server
admits phases under caps:
- `[phases] maxActivePerRegion` (default 60, at most 64)
- `[phases] maxActivePerCell` (default 8)

An admitted key is never taken away from players who are near it. Free slots go to the most
players first, then to whoever has waited longest.

**What a capped player experiences.** The player's own screen is unchanged, because their viewer
key still builds their cell. On the peer, though, they are simulated in the base phase:
- An NPC that is dead for them is alive there. It is an invisible obstacle and can attack them.
- An NPC that only their facts enable is not on the peer at all, so it stands inert on their
  screen and requests on it are refused.

This lasts until a slot frees. The metrics are `omwmp_phase_capped_total` and
`omwmp_phase_capped_players`.

## Private copies of actors: variants (`variants.ts`, `fork.ts`, `escort.ts`, `relocate.ts`)

A **variant** is a runtime copy of a content actor on the peer, tagged only with phase K. The
original is tagged "every active phase but K".
- It is addressed everywhere as (original ref, K), never by a net id.
- Its poses go out under the original's ref in the K-tagged batch.
- Requests from K viewers are routed to it, with `vphase` added by the server.

Per `scripts/mp/variants.lua`, the copy gets the original's inventory, equipment, bars,
Fight/Flee/Alarm and disposition.

- **A fight forks** on the first blow from a player on a non-hostile unique actor (AI Fight < 80),
  or on a story actor the player is licensed for. The blow is withheld from the shared original.
  The attacker, plus eligible party members, gets a `forked{id}` fact and a variant seeded with
  the original's health minus that blow. Walking away drops the fork: the original never took a
  hit. With no budget slot, the fork is refused, the blow stays withheld, and the player is told
  "too many stories unfolding here".
- **An escort forks** when a client-class quest script orders a phase-relevant NPC to
  AiFollow/AiEscort the player. The copy follows them through doors (`VariantRehome` re-files it
  per cell). The escort ends in one of three ways: the quest positions the NPC, gives it a
  non-follow order, or the copy dies. Abandoned past the grace period, it ends as an at-rest
  `moved` fact at its last crossing point.
- **A relocated NPC** (a quest moved it to another cell) is hidden at home for that character.
  An at-rest variant stands at the destination for them.

## Deaths (`fork.ts`, `src/core/worldstate.ts` actorDeath)

- **Per character:** every death inside a fork (a non-hostile unique actor, or a licensed story
  fight). Each fork member gets `dead`, and the shared actor is untouched.
- **Shared, with respawn:** hostile-by-default unique actors (Fight >= 80) fight in the shared
  world. There are **two delays**, both in game hours:
  - **2 h** (`UNIQUE_RESET_HOURS`, about four real minutes at timescale 30) when the actor is
    phase-relevant or a story actor. Every credited witness also gets their own `dead` fact, so
    it stays dead for them.
  - **72 h** (`UNIQUE_OPEN_WORLD_HOURS` = the vanilla corpse delay) for an actor no quest needs.
    No fact is written for anyone, so this is an open-world mob with a shared lootable corpse,
    back for everyone afterwards. Kill tallies stay per character.
- Levelled spawns, Respawn-flagged actors and summons keep the old shared rules.
- With no phase tables loaded, every non-story unique actor takes the 72 h rule.

## Quest items and locks (`src/phase/inventory.ts`)

A quest's AddItem/RemoveItem on a ref becomes the causer's `invDelta`. The viewer sees
`max(0, base + delta)`. The owner's takes consume the delta first. Others in that world, such as
a party follower, can only take what the base holds. So a gift leaves the world exactly once. A
quest item's base copy never depletes (OT3-165), but the delta part is still consumed.

A gift on an NPC or chest that nobody has opened has no row to lay it over. Then the owner's
cell state carries the delta itself (`invDeltas`), and objects.lua `applyInvDeltas` adds it to
the engine's content-file copy once per session per object. A fresh engine after a relog starts
from the content files, so once per session is right. A repeated cell state does not add it
again, and an object the player's own engine already changed by script that session is skipped.
When a human first-opens such a ref, their declared contents include their delta, so the seed has
it taken back out and the row stays the base. The row then carries base + delta, and
`invDeltas` stops naming the ref, so the gift is never shown twice; `gifts` names which records of
the row were given, for the clothes an NPC wears (finding 2293). Taking the gift is the
"no row" path of the take arithmetic. If the peer seeds a row from its own run of the script
before the causer's attributed report arrives, the seed is corrected when the report arrives
(`InvEcho.lateSeed`, within the echo window, once).

Lock state reaches the server only as `ObjectLock`, which a client sends for a change it saw (a
pick, key or Open spell, or its 1 s script-lock poll; a ref's first sighting is a silent
baseline). So the server learns a content lock from the build-time table `phase-locks.json`
(scan-quests.mjs: the FLTV/KNAM/TNAM of every phase-relevant ref that is locked in the content
files; 7 refs on retail, out of 1733 locked refs in all; content-table.ts `phaseLock`). The lock a
viewer's requests are judged by is their world's lock fact, else the shared doc's row, else that
content default (`inventory.ts` `effectiveLock` / `lockRefused`). It is enforced on
`ContainerOpen` (no state), `ContainerOpRequest` (`locked`) and open `DoorState` swings (dropped)
when a fact of theirs locks the ref, or, on a ref in the table, when no fact of theirs unlocks it.
So a chest or door that is locked in the content files and unlocked only by A's quest is
refused to B and allowed to A. Honest clients were already correct: A's quest unlock is A's fact,
never stored in the shared doc or relayed, so B's engine keeps the content lock. The table closes
the gap for a modified client. A ref outside the table keeps the old rule (a shared or content lock
is the engine's), and with no table nothing changes. A hand unlock (lockpick, key, Open spell)
stays shared and opens the ref for everyone. A door swing by someone whose world has a lock fact
on that door is private. Still not enforceable without engine work: walking through a teleport
door (the server never sees it), pickpocketing, and a key holder's first swing of a tabled door
(the swing is sent before the unlock it caused, so it is dropped).

## Parties (`src/phase/partyphase.ts`, `src/core/social.ts`)

A party together shares one world: the **anchor's**. The anchor is the member the leader synced
to with `PartySync`, else the leader. A member **follows** the anchor while both are co-present
(same cell or adjacent exteriors, with a grace period before following ends) and the anchor is
online. While following, the member's view, peer tag, stream groups and variant routing all read
the anchor's facts. The member's own facts are never touched. A change of world sends
`PhaseShift` and the minimal deltas.

**What is written to whom:** an effect a member causes is written to the causer. It is also
written to every other co-present, online, active member whose own journal is at a stage the
effect applies to (`effectcheck` judgeEffect). In the inventory rules, a follower cannot take an
item that exists only through the anchor's quest.

## Ghosts (`src/phase/ghosts.ts`)

Players always see each other. While player A is engaged with a ref that is not in viewer V's
phase (fighting a variant, talking, escorting, looting, activating), V sees:
- A as a translucent ghost player (`PlayerGhost`);
- for an actor, an inert translucent ghost copy (`GhostActor`), driven by a copy of the variant's
  pose batch.

The cap is `[phases] maxGhostTargetsPerViewer` (default 6), nearest first. Engagements linger
1.5 s after they end. Nobody is ever hidden.

## Script routing (`src/core/content-table.ts`, `src/core/quests.ts`, `src/core/scriptorders.ts`)

The build step classifies every MWScript as **world** (runs on the sim peer), **client** (runs on
the owning player's client: it reads the player, the journal or a story global) or both
(`phase-tables/script-classes.json`). Three mechanisms make client-run scripts work against
peer-owned actors:

1. **Activation round trip (OT3-95/290).** A client activating an object with a world-class
   script sends `ScriptActivate`. The server forwards it to the peer holding the cell, stamped
   with the activating player. If the script asks for the default action, the peer answers with
   `ScriptDefaultActivate`, and that player's client performs it (a conversation, loot, a book, a
   door).
2. **Orders (OT3-291).** An AI, combat or health effect that a client-class script issues on a
   puppet is withheld locally and reported. If admitted (reach, rate, the actor is in the
   player's phase, follow-claim arbitration), it goes to the holder as `ScriptOrder`, with
   "player" = the reporter. A follow/escort of a phase-relevant NPC forks it instead.
3. **OnDeath grants (OT3-292).** An NPC dies on the peer. Only the credited characters' clients
   get `ActorOnDeath`, so a client-class script there reads OnDeath for them only.

**The peer holds no character quest state (OT3-284).** With script classes in force (`[sharing]
scriptClasses` on and the table loaded), a *story global* is any non-world GLOB a client-class
script reads or writes (script-classes.json `analysis.globalsRead/globalsWritten` of `run: client`
rows, `ContentTable.storyGlobals`). Then:

- the peer's `GlobalVarSync` carries world globals and globals no quest script touches, never a
  story global (filtered out of the shared `campaignGlobals` seed too);
- a human's story-global write lands on that character's doc only: not relayed to any peer, not
  written to `campaignGlobals`;
- a peer story-global write or `JournalEntry` without a causer (`charId`, from `by`) is counted in
  `omwmp_peer_story_dropped_total{kind=global|journal}` and dropped: no fallback credit. With a
  causer it reaches that character alone;
- a global that only world-class scripts use is the running memory of a script on the peer
  (`ContentTable.worldRunGlobals`, finding 2626): never saved, never sent on, never taken from a page.

With script classes off (or no table) the peer still runs quest scripts, so all of the above is
as before: one shared campaign seed, last writer wins, and the journal fallback credit.

**`[sharing] scriptClasses` is OFF by default in the code.** Turning it on moves about 886 scripts
off the peer and about 199 off the clients. Production turns it on (DECISIONS-V2 2026-12-01,
delegated, finding 061) once a proof run with it on passes on the images being shipped (the run
and its scenario list: docs/sp-with-friends/061); the config check WARNs while it is off.
With it off, or with no table in the image, every engine runs every script as before. The three
mechanisms above are built either way. OnDeath grants are sent only when it is on.

## Attribution and effect checking (`src/core/causer.ts`, `src/phase/effectcheck.ts`)

Every quest or object event has a `causerCharId`:
- A human sender is always its own causer. A `by` it sends is ignored.
- The peer stamps `by` from its script-run scope (the forwarded activation or avatar that
  started the script).
- A peer event with no `by` is accepted but counted as unattributed.

A human's effect on a phase-relevant ref is checked against `phase-ref-effects.json`. It is
accepted when the character's journal has reached that stage, or is one step before it, or when
the effect is gated by globals the scan cannot pin. `[sharing] questEffectCheck` defaults to
**observe**: the check counts (`omwmp_quest_effect_checks_total`), logs one line, and applies the
effect anyway. The reason is that the scan has known false positives (non-journal gates,
StartScript inner gates, about 193 unresolved targets). `questEffectAllow` lists record ids that
are always accepted.

With `[sharing] scriptClasses` off, every client runs a dead NPC's local script, so a bystander's
engine reads `OnDeath` too and reports the stage or global the death reaches (OT3-292). A human's
journal stage that `story-kills.json` links to an actor, or a global that an OnDeath script
attached to it writes, reported within 15 s of that actor's death in a cell the reporter sees,
belongs to the killer, or to a party member that party credit would credit, or to every witness
when the death names no killer. Anyone else is a bystander. `[sharing] killEffectCheck` defaults
to **observe** (`omwmp_kill_effect_bystander_total`). `enforce` drops the report.

Who killed it (OT3-319): `ActorDeath.killerPlayerId` is the holder that reported the death, so a
peer-held NPC's death names the sim peer, and the server never sees a melee blow (the peer's
avatar swings). The killer is therefore everyone who fought it: the actor's combat target when it
died, and every human it targeted (`ActorAI combat`) or whose relayed hit landed on it (spells,
test hooks) within `[sharing] killAssistSeconds` (30) before it died. If no human fought it, every
witness gets the effect. A melee co-fighter the NPC never targeted is still a bystander.
A sim-peer journal entry with no causer at such a stage credits the killer only.
The same rule covers what else a dead NPC's OnDeath script does to the player (OT3-319): a faction
change (PCRaiseRank, PCExpell, ModPCFacRep: Trebonius, Varus Vantinius), a topic (AddTopic, from a
table whose analysis records `addsTopic`) and an item grant (an `ItemGain` with `why="script"`,
from an OnDeath AddItem on the player). It applies only when the dead actor's script has that kind
of effect, and never to a player who is talking or has just stopped (a dialogue result is theirs).
Under enforce a faction change or topic is not stored; an item is counted and logged in every mode,
because nothing server-side can take it out of the pack. Disposition is not covered: a client
reports it only when its own conversation ends, so an OnDeath ModDisposition never reaches the
server as anyone's.

The kill tally follows the same rule (OT3-319). Vanilla gates "kill X" quests on `GetDeadCount`
(107 retail scripts) and on `Dead` dialogue filters (about 1800 retail INFOs), and in single
player that count is the one player's. A death with no human killer named (a guard, a fall, an
NPC held by the peer) still counts for every human who saw it. A death a human is named for
counts for the killer and a party member who shares it; any other witness is a bystander, counted
under observe (`kind="tally"`) and not credited under enforce.
A sim-peer journal entry with no causer at a stage no recent death reaches is dropped and counted
(OT3-319, `[sharing] peerJournalFallback = "drop"`, the default). With script classes off every
client runs the same local scripts in its active cells (the peer runs only those within some
player's range) and its own character's globals, so the character a stage belongs to writes it
from its own engine; the old fallback credited every online holder of the quest, map-wide
(`"holders"` restores it).

NPC local variables are quest state too (a "talked to" or "doOnce" flag). A client's own write is
its character's (OT3-113). With `[sharing] memberVarIsolation` (default on, OT3-319), the peer's
write to an NPC's locals within 3 s of exactly one character touching that NPC (their own write,
which the peer is told, or an activation) is the peer's copy reacting to that character. It is
filed on that character and sent to them alone. A peer write with no such causer is shared as
before, but it is not pushed into the engine of a character who keeps a different value of its
own, and a character's own var is never refused because the peer drove it.

Checked with script classes off and left as they are (OT3-319). A dialogue result runs only in the
talker's engine. A global script it starts (`StartScript`) runs only there too: the client
forwards `ScriptStart` to the peer only for a world-class script, and with the table off there is
none. It is stored in the talker's own `scripts` and restarted only for them. What it does to NPCs
and refs (moves, AI packages, enable/disable) reaches the shared world as that client's script
effects, or the talker's facts on a phase-relevant ref. A topic it adds is stored per character and
never relayed. Rent and other story globals are per character, as is Mark. `JournalEntry.actorRefId`
is only shape-checked and credits nobody. No retail OnDeath script changes crime level or calls
PCExpell, and the engine's own murder bounty and expulsion go only to the local player who did it,
so a bystander gets neither.

With script classes off the peer still runs every quest script, and its seed is still the union of
every character's story globals. `[sharing] peerStoryIsolation` (default on) keeps that from
reaching a character (OT3-284). A peer write to a story global no longer takes ownership of the
name for `INPUT_DRIVING_MS`, so a client's own write stands. It is credited only to the causer
the peer names. If it names nobody, it is dropped and counted. `peerWorldSeedOnly` also applies
the full split (world-only seed, no story relay to the peer). It is off by default because the
peer would then run quest scripts against a fresh game's values.
OT3-278 narrows what the peer keeps. It still hears a character's story write live, because its
NPCs and its copy of the scripts act for whoever plays now (the Dagoth Ur fight reads
HeartDestroyed on the peer). But that write is never filed into its campaign seed, and a seed
written before the fix is scrubbed of story values when it is sent. When that character leaves
the world, every story value the peer holds for them goes back to 0, a fresh game's value
(`omwmp_peer_story_dropped_total{kind="reset"}`). One player's ending therefore no longer
becomes the peer's truth for later players, in the session or after a restart.
OT3-670 closes the same leak while that character is still online. With script classes off the
peer's copy of an actor's script is the only one that sees a blow (HitOnMe, OnPCHitMe), and
LorkhanHeart returns at once when HeartDestroyed is 1: after the first player destroyed the
Heart, every later player's Sunder and Keening were ignored until the first logged out. Now the
peer's copy of the story globals an actor's script reads is the fighter's. When a fork of such
an actor starts and the peer holds another character's value, it is given the attacker's own
first (`fork.ts` `beforeFight`, `quests.ts` `peerStoryForFight`). When a value is written while
another character fights such an actor in their own fork, the peer goes back to that fighter's
value (`omwmp_peer_story_dropped_total{kind="handed"}`, log `quest.peer_story_handed`). The
write itself is still credited to its causer alone. Two limits
remain. A causer-less peer write of a story global still stays in the peer's own engine until a
restart, because resetting it would fight per-frame scripts. And a story global whose ESM
default is not 0 resets to 0.
A causer-less peer Enable/Disable/Lock on a quest-relevant ref is dropped
(`[sharing] peerUnattributedPhase`).

**Stage enables are written by the server** (`phase/stageenable.ts`, `[sharing] stageEnables`,
OT3-676). When a human's journal write of a stage is accepted and the tables list an enable in
the same result script as that `Journal` call (Caius's "Orders" and Dagoth Gares; 55 in the
retail data), the server runs that enable through the capture as the character's own. The
client's report is not relied on: an engine records an Enable only when the ref was disabled
there, and only the session that plays chargen runs Startup, so a returning character's engine
holds a Startup-disabled ref enabled and sends nothing. The same runs at join for stages the
journal log already holds, unless the character has any fact on the ref or the tables list a
disable, delete or kill of it they may have reached since. Enables under a journal gate or
inside a started script are not derived (when they run is the script's business).

## The migration tool (`server/tools/migrate-quest-facts.ts`)

This tool is for worlds that ran before facts existed. It is offline only. It moves quest-caused
changes out of the shared cell documents and onto the characters whose journals say they did
them, then restores the base ref. Its default is a dry run that writes a report. The runbook is
in server/README.md ("Runbook: migrating old quest effects into characters' facts").

## Staff tools (`src/phase/factadmin.ts`, `src/core/admin.ts`)

- `/facts` on the dashboard console and the World facts panel on the Players page list and clear
  a character's facts, by ref or by quest.
- `/quest set|clear` also clears that quest's facts. Facts that another reached quest would have
  produced anyway are kept.
- Writes go through the same path as play, so an online character's screen and the peer update
  at once. An offline character's document is edited on disk.
- Staff always address the character's own facts, even when that character is following a party
  anchor.

## Not built, or known-limited

These come from code comments unless marked "unverified". "Unverified" means the item was
reported, but no code comment states it.

- A variant copies inventory, equipment, bars, Fight/Flee/Alarm and disposition
  (variants.lua). AI packages and script locals are not in that list, so a copy does not carry
  them.
- A dead variant's corpse cannot be looted: container requests on the original stay
  phase-checked (variants.ts, P10 note). OT3-278: what a quest needs from it is not lost. A
  quest item it carries (content-table `questCarriers`) is given to each fork member when the
  copy dies, once per character (`[sharing] questCorpseLoot`). The rest of its loot is still
  out of reach. A character credited with a SHARED death of a quest actor loots their own copy
  of the body while it lies there. If they have not taken the quest item after
  `questCorpseLootSeconds`, it is given to them then.
- OT3-278: `questItems` (never deplete, so each character has a copy) is derived from the data
  by `tools/gen-content-table.mjs` (`quest-items.mjs`). It covers every item an Item dialogue
  filter or a journal-writing script's GetItemCount / RemoveItem checks, when at most 3 copies
  are placed in the world. The vanilla defaults are added. `questContainers` lists the
  containers holding one.
- An abandoned escort ends at its last cell crossing, the only pose the server holds, and after a
  restart a live escort also stays at its last crossing point for that character (escort.ts).
- An escort that never left its home cell is simply dropped on abandonment, because the peer
  cannot hold a same-cell `moved` (escort.ts).
- There is no "AiEscort completed" signal. Only the quest script's next position or order ends an
  escort (escort.ts).
- A per-viewer `moved` to another cell is expressed as hidden at home plus `foreign` at the
  destination. A same-cell `moved` projects to nothing on the peer (facts.ts).
- Pickpocketing a live NPC shows the viewer's local copy (inventory.ts); each take is a
  ContainerOpRequest marked `pick`, rolled by the cell's holder (OT3-386, core/pickpocket.ts:
  observe by default), and a quest item is lifted once per character (the questLoot ledger).
- Variants are runtime state: a server restart loses every fork and escort, and the fact sweep
  resets them as above.
- A relocated NPC's return home needing a relog: **unverified**.
- `invDelta` on an unseeded live NPC after a relog: shown through `invDeltas` (server and Lua
  unit tests); **unverified** in a browser. An object whose cell state arrives before its cell
  is loaded is not resolvable then, and gets the delta only from a later cell state.
- The stale-cache window between a phase's admission and its cell state reaching the peer's lane
  (budget.ts, the OT3-267 note).
- Movement is client-authoritative (`[limits] clientAuthority`). Phases do not change that.
