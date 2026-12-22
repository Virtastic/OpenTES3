# 004: A Recall ring or a scroll of Intervention that lands in the same cell is refused as a cheat

| | |
|---|---|
| Category | anti-cheat side effects on honest players; travel (Mark/Recall, Intervention) |
| Severity | medium: the honest player is put back where they cast and recorded as a `cell_jump` anomaly (moderation) |
| Who | anyone, solo or with friends, who casts Recall, Divine or Almsivi Intervention from an enchanted item or a scroll and lands in the cell they cast from |
| Status | fixed (unbaked: client Lua, engine rebake) |
| Ticket | OT3-1063 |

## Where

- `server/src/net/connection.ts` (#361): a same-cell jump of more than 1024 u is refused unless it
  is explained by a trace from the last few seconds: a cast (`lastCastAt`), a door, a
  conversation, a respawn, or a script move.
- `openmw/files/data/scripts/mp/player.lua`: the client sends `mpCombatCast` on the use press in
  the spell stance, but only when `getSelectedSpell` returns a spell.

## What

In Morrowind, a scroll or an enchanted ring is cast with the same press in the spell stance, once
it is selected in the magic menu. Mark/Recall rings, custom-enchanted or bought, and Divine and
Almsivi Intervention scrolls are among the most used items in the game. With an item selected,
`getSelectedSpell` is nil, so the client never said the cast. `lastCastAt` stayed unset, and the
server refused the landing when it was in the same cell, more than 1024 u away:
- Mark at a dungeon's entrance, then Recall from deep in the same interior;
- Mark and Recall a few thousand units apart in one exterior cell.

The server put the player back on the avatar's spot, and `moderation.noteAnomaly(..., 'cell_jump')`
counted it against them. A Recall spell cast from the spellbook worked, so only the item path failed.

## How to reproduce

1. Make or buy a ring with Recall (or carry Mark and Recall scrolls).
2. In a large interior (a Daedric ruin, a tomb), Mark at the entrance and walk more than 1024 u in.
3. Select the ring or scroll in the magic menu and cast it.
4. Before the fix: `conn.cell_change_refused` (`same_cell_jump unexplained_teleport`) and a
   rubber-band to the avatar. After: the landing stands.

## Fix

- `shared.lua` `pressedCast`: the press casts the selected spell, or else the selected enchanted
  item (`getSelectedEnchantedItem`), named by its record id as its hits already are
  (`combat.ts knowsSource` 'item').
- `player.lua` sends it.
- `combat.lua onCast` passes `kind = 'enchant'`, a kind the server already accepts.

The server is unchanged. The cast sets `lastCastAt` whatever its kind. Friends now also see the
cast animation on the caster's puppet for an item cast (MP_CastFx is silent for an id with no
spell record).

## Proof

- Lua runner: `pressedCast` names a selected spell as a spell. With no spell, a selected scroll
  or item is named as enchant by its record id. Nothing selected, or a getter that throws, gives
  nothing. Wiring checks cover player.lua and combat.lua. The old player.lua fails the wiring check.
- `server/test/enchantcastjump.test.ts`: a `CombatCast` of kind `enchant` explains a 4000 u
  same-cell landing. The same landing with no cast is still refused.
- **To prove in a run:** a scenario that equips a Recall-enchanted ring, marks, walks 1500 u in
  the same interior and casts it. Expected: no `same_cell_jump` refusal, and the pose lands.

Needs an **engine rebake** (client Lua is baked into openmw.data).
