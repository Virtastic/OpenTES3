# 1022. Whose world a player sees was found out again for every receiver of every message

- **Where:** `server/src/core/worldstate.ts` (`viewerPhaseKey`), `server/src/server.ts` (`world.viewAs`),
  `server/src/core/movement.ts` (`parseExterior`), `server/src/world/interest.ts`, `server/src/metrics.ts`,
  `server/src/plugins/builtin/strongholds.ts`.
- **Who is affected:** everybody on a full server; no wrong behaviour, only server time.
- **Severity:** high for 100 players and more.
- **Ticket:** OT3-2267. Related: findings 351 and 1020.

## Cause

Before a player is sent an NPC frame, the server asks which quest phase of the cell they see. That goes through
the plugins (is it a stronghold?), the party (do they follow somebody?) and the facts of the character, for each
receiver, 20 times a second for each cell with NPCs. In a cell the peer holds in one phase only, the answer is the
same for everybody and known beforehand.

Around it small things were done again for each message: a cell name was taken apart by a regular expression, the
names of its eight neighbours were put together, a stronghold was looked for with three patterns, and a counter
with one label or none built and sorted three arrays.

## Fix

- A cell without phases: the answer is "the base" at once.
- A cell that is no stronghold: the plugins are not asked (the stronghold plugin is the only one that answers, and
  it says nothing there).
- A cell name is taken apart once and its neighbours are kept. What is remembered is emptied at 4096 names, because
  clients name cells too.
- A counter with one label or none finds its number directly.

## Proof

- `server/test/viewkeycost.test.ts`: no party and no facts are looked at for a cell without phases (the code before
  fails it). Four players make 400 random steps (facts set and cleared, moves, parties made and left, stronghold
  quests at different stages, a cell limited to two phases); after each step the answer for each of them in six
  cells is the one the long way gives. 440 of the compared answers are another player's world.
- The phase, party, movement and metrics tests pass.
- What it saves: `docs/CAPACITY-2026-11-16.md` section 9.

Server only: no rebake, the peer image carries it.
