# 092: A spell bought at a spellmaker was lost by a reload inside about 2 s, while its fee was kept

| | |
|---|---|
| Category | services (spellmaking), persistence, browser (reload / tab close) |
| Severity | low: a reload or a closed tab within about 1 to 2.5 s of the purchase |
| Who | anyone who makes a spell at a spellmaker (Estirdalin, the Mages Guild spellmakers, Tel Branora...) |
| Status | fixed, unbaked (engine: client Lua) |
| Ticket | OT3-1063 (pass 20, lead (a)); fix ticket in INDEX |

## Where

- `identity.lua`: the fee (gold_001 falling) is declared from the next acquisition pass (finding 040, 0.25 s).
  The spellbook diff ran only on the 1 s progression cadence.
- `global.lua` `mpSpellbookOut`: a just-made spell (`Generated:0x..`) has no net id yet; the add went out under the
  local id (the server ignores it), `MP_ForgetSpells` dropped it from the diff cache, and only the next 1 s diff after
  the record's ack (`MP_RecordCreateAck`) sent it under `mp_spell_N`.

## What

Pay 120 gold for "My fire" and close the tab a second later: the server stored the purse without the 120 gold and a
spellbook without the spell. In single player the purchase and the spell are one save.

## How to reproduce

Buy a spell at a spellmaker, reload within a second (or on a high-RTT link, within two). Next login: gold gone, no
spell. Lua runner: the finding 092 checks fail on the old code.

## Fix

- The spellbook diff is `identity.spellbookTick()`; the acquisition pass that declares a fee (usedNow) runs it too,
  so the made spell leaves with its fee and its RecordCreate goes out in the same frame.
- `world.lua` `spellOnRegister`: a spell added while its record is in flight is added (`PlayerSpellbook`) in the ack
  handler itself, like `creditOnRegister` does for a made item. A refused record drops it. The later diff re-add is a
  server no-op (handleSpellbook takes held ids as nothing new).
- What is left: one round trip between the fee and the ack, the same as a made item (enchanting) already has.

## Read in the same pass, no defect

- Enchanting at an enchanter: the fee's early declaration carries the whole pack (gem and base item gone); the new
  item's gain is credited at its record's ack (creditOnRegister) and the server folds an unanswered credit into the
  record at logout, so a reload after the ack keeps the item. Self-enchanting costs no gold: a reload inside the beat
  loses the enchantment and keeps the gem and the item, as an unsaved single-player game does.
- The made spell and the enchantment are records broadcast to every client (RecordsSync), but they enter only the
  maker's spellbook and pack: per character. Capacity check: finding 057.

## Proof

Lua runner 4195/0: identity (the made spell goes out in the pass that declares the fee, once) and world.lua (the ack
adds the spell under its net id, once; nothing before the ack; an id not in flight is not held). The finding 092 checks
fail on the old code. Needs an engine rebake (client Lua).
