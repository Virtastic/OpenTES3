# 049: A friend who was elsewhere when a companion walked home kept its copy indoors: missing on the street, frozen in the house

| | |
|---|---|
| Category | followers, actor authority, multiplayer visuals |
| Severity | low-medium: a friend's companion (or any NPC that walked out of its cell and back) is invisible to you where it really stands and frozen where it is not, until you relog |
| Who | anyone who saw a content actor leave its home cell (or was told so by finding 048's rows) and was not near either cell when it came back |
| Status | fixed, unbaked (97457de56). Engine (client Lua) + peer (server TS) |
| Ticket | OT3-1063 (pass 19, queue item 2: the "state filed by cell" class, places a client never hears about) |

## Where

- `openmw/files/data/scripts/mp/actors.lua` `MP_ActorCellChange`: a relayed crossing moves this engine's copy and marks it
  as moved (`leftHome`).
- `objects.lua` `applyAway` / `applyVisitor` (finding 048): a cell state's `away` / `visitors` row carries a copy still at
  home to where the world filed it.
- `server/src/core/worldstate.ts` `ActorCellChange`: relayed only to the hearers of the two cells it touches; the rows are
  cleared when the actor walks back home (`noteActorAway`).
- `puppet.lua` OT3-840: poses for a copy that stands in an inactive cell are dropped.

## How to reproduce (read from the code)

1. A recruits a Seyda Neen townsperson and takes it into Arrille's. B is on the street (B's engine moves its copy in on the
   relay), or B arrives later (finding 048's `away` row carries B's copy in).
2. B takes the silt strider to Balmora (or anywhere far from Seyda Neen).
3. A walks back out with the companion. The server clears both rows; the relay reaches only the hearers of the house and the
   street: not B.
4. B comes back to Seyda Neen. The street's state names no row for the companion; B's engine still has its copy in the house.
   The holder streams the companion on the street, but B's copy is in an inactive cell, so every pose is dropped: B sees
   nobody beside A. In the house, B sees the companion frozen where it stood when it left.
5. Nothing corrects it until B's engine restarts (a relog).

Finding 048 widened this: before it, only a client that heard the crossing moved its copy; now every client that loads the
home cell while the actor is away does.

## Root cause

The rows say where a shared actor is away; their absence said nothing, and the only "it came back" signal was the live
crossing relay, which reaches the two cells' hearers only. A copy this engine moved stayed moved for the engine's life.

## Fix (97457de56)

- **Every client.** `objects.lua homeUnlessFiled`, run for each `WorldCellState`: the state of a cell names every shared
  actor away from home that touches it (`away` in its home's, `visitors` in the one it stands in). A copy this engine moved
  away (`leftHome`, now holding the object) whose home cell or current cell is this one, and that the state does not name,
  is sent home: its starting cell, spot and facing (`actors.sendHome`, a line `is not away from its home any more: sent home
  to ...`). The holder's poses take it from there.
- **Not sent home:** a copy this character's quest relocated (OT3-271 `relocated`, passed in as filed); this player's own
  follower (its engine walks it through doors itself, ahead of the holder's report, so the state can come before the row);
  a phase's own move: the server's relay of a variant's `ActorCellChange` (an escort's walk, filed as that phase's fact,
  never as a shared row) now says `phased: true`, and the client remembers it (`actors.phaseMoved`); any engine that holds a
  cell (the peer saw every crossing of its cells, and its own reports race the rows).

## Not changed

- A row the server could not file (the per-cell map cap, `cellMapFull`, logged) or a crossing from before finding 048 not yet
  filed at a grant: a client may send such a copy home until the next crossing or grant files it. Both are rare and logged.
- s1338 plays this leg since pass 20 (e392f0525): B goes to Balmora's Guild of Mages while A walks the companion out, then
  comes back into the house (its copy must be sent home) and out onto the street (beside A, where A sees it).

## Proof

- Lua runner, block "OT3-1063 finding 049" (4010 passed): the street's state still naming the copy away leaves it; a third
  cell's state leaves it; the street's state with no row sends it home (exterior, spot, facing; the line), after which it is
  at home again and moved no more; the house side (a `visitors` row then none); a relayed shared crossing is sent home, a
  `phased` one never; a quest relocation is left; this player's own follower is left, a friend's follower is sent home; an
  engine holding a cell sends nothing. 8 of these fail on the old code (no move).
- `server/test/phasedcrossing.test.ts`: a variant's crossing reaches its viewer with `phased: true` and without `vphase`; a
  shared crossing's relay has no `phased`. The first fails on the old code.
- awayhome, followerreach, snapshotleft, relocate and the escort/variant tests (319) pass; tsc clean.

## Pass 20: the two leads, read from the code

- **Rows dropped at the per-cell map cap.** `cellMapFull` (persist/cellstore.ts) refuses a NEW key only when the map
  already holds `MAX_KEYS_PER_CELL` = 2,000; an existing key always updates. `awayActors` holds at most the home cell's
  own content actors that are away at once, and `visitors` the actors standing in a cell away from their homes at once
  (a visitor row is deleted when the actor leaves that cell, both rows when it gets home: `noteActorAway`). An honest
  cell holds tens, never 2,000; the cap is a bound against a forged stream, and its drop is logged
  (`world.cell_map_full`). No defect.
- **Exterior neighbour cells.** An exterior entry is sent the state of all nine cells around it, each its own
  `WorldCellState` (worldstate.ts: the nine-cell loop beside `sendCellState`), and `homeUnlessFiled` runs on each, so a
  neighbour cell's rows count. The one exterior race (a state sent between a border crossing's relay and the server
  filing its rows, which are written after an awaited cell load) can send a copy home one frame early; outdoors its home
  cell is active, so the holder's next pose moves it back across the border at once (OT3-840 drops poses only for a copy
  in an inactive cell). Self-healing, no defect.

