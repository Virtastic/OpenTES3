# 006: Traps do nothing: a sprung trap's spell never reaches the body that fights

| | |
|---|---|
| Category | gameplay and mechanics (traps, security); anti-cheat side effect |
| Severity | high for the single-player bar. All 468 trapped doors and chests in the three masters are harmless (86 trap spells: fire, frost, shock, poison, paralysis, silence, "five fingers of pain"...). Picking a lock, Probes and Security lose their point |
| Who | everyone, solo or with friends, in any cell the sim peer holds (the peer rules the body) |
| Status | fixed (unbaked, peer) |
| Ticket | OT3-1063 |

## Where

- `server/src/core/playerstate.ts` `handleActiveSpells` (#359): every active-spell add the client
  declares (`PlayerActiveSpells`) needs a source the player holds: a spell in the book, an item in
  the pack, a recent use, a credit, a restored active, or (OT3-945) a shrine just activated.
- `openmw/files/data/scripts/mp/identity.lua` `snapActive`: the client declares every temporary
  active spell on its body that the peer did not put there.

## What

Opening a trapped door or chest (or sprung by a failed pick) makes the engine cast the trap
spell at the player. On the client it becomes a temporary active spell and is declared to the
server. A trap spell (`trap_fire00` ...) is in no book or pack, so the add was refused as
`active_spell_unknown`, and the client was told "Refused". The avatar, which is the body that
fights and whose health the peer reports back, never took it. The client's own local damage was
overwritten by the peer's next report, a quarter of a second later. Paralysis and silence still
ran on the client's own body, but no damage, poison or drain stuck.

A second fault in the same place: **one unknown add consumed the whole diff.** A potion drunk in
the same half second as a refused add never reached the avatar either.

## How to reproduce

1. Find a trapped chest, for example in any Daedric ruin or ancestral tomb ("Trap" in the
   tooltip with Security high enough, or a probe's message).
2. Open it without disarming it.
3. Before the fix: the fire or frost flashes, the health bar dips for a moment and comes back.
   The server logs `state.active_spell_unknown` for `trap_*`.

## Root cause

The #359 source rule had no case for an effect the world casts at the player. OT3-945 added one
for shrines, from a table of what each shrine casts. Traps have no such table: only phase-relevant
locked refs carry their trap in `phase-locks.json`.

## Fix

- An add whose named effects are **all** ones that can only hurt the body they land on is
  accepted with no source. The set is `SELF_HARM_EFFECTS`: the engine's hardcoded Harmful flag
  (`components/esm3/loadmgef.cpp`) without Absorb (a transfer), Soultrap and Turn Undead. It covers
  Burden; Fire, Shock and Frost; Drain; Damage; Poison; Weakness; Disintegrate; Paralyze, Silence,
  Blind and Sound. The effects come from the content tables at the op's indexes; an unknown record
  or index is still refused. A modified client gains nothing by it, because it can only hurt
  itself. This is the same principle as `hp.script` (OT3-622).
- Only the unknown adds are dropped. The rest of the diff is forwarded, and each refused one is
  still counted and told.
- `blessings.test.ts`'s "wrong spell" canary now uses a helpful spell (Feather): fireball on
  oneself is self-harm.

This also covers any other harmful spell the world casts at the player with no source they hold:
a scripted curse (`Cast "..." Player`), and a harmful shrine "curse" outcome.

## Proof

- `server/test/trapselfharm.test.ts`:
  - `selfHarmOnly` answers per effect index (the harmful four of "five fingers of pain" yes;
    with its Demoralize no; Fortify no; Absorb no; unknown record or index no);
  - over the wire, a diff of trap + potion + an unsourced Fortify forwards the trap and the potion
    to the peer and refuses the Fortify, with the client told. This fails on the old code (the
    whole diff was consumed).
- `blessings`, `avatarstats`, `curecauses`, `redteam-client`, `trust-audit` and `usedupcredit`
  tests pass. `tsc --noEmit` is clean.
- **To prove in a run:** open a trapped chest (for example `trap_fire00`) in a held cell. The
  peer's report must show the loss (health down 2-20 per second for 3 s), and the server must log
  no `active_spell_unknown` for it.

Needs a **peer (tier2) rebuild** (server TS). No engine change.
