# 1020. Every NPC movement frame read the whole journal of every player who received it

- **Where:** `server/src/plugins/builtin/strongholds.ts` (`onRivalBusiness`).
- **Who is affected:** everybody, on a server with many players or with characters that have played for long.
  Not live: the check came with finding 624 on 2026-12-22 (b2d57e28c, b00448b5e).
- **Severity:** critical for the next release. The server falls behind at about 50 to 100 players.
- **Ticket:** OT3-2244.

## Cause

Whose world a player sees in a cell is asked for each receiver of each NPC movement frame: 20 frames a second for
every cell with NPCs, times everybody who sees that cell. The first part of the answer is the stronghold plugin's.
Finding 624 added a question to it, "is this visitor here to kill the rival lord?", which went through the
player's whole journal and looked only afterwards whether the cell is a stronghold at all.

The cost grows with the players in a town times the quests behind each of them, so new test characters hardly
showed it and grown ones made it the largest cost of the whole server.

## Fix

The cell first. Outside the three strongholds the journal is not touched.

## Proof

- `server/test/strongholds.test.ts`: no journal and no party is read for a cell that is no stronghold (the code
  before fails it), and 4000 random journals, parties and cells give the same answer as the code before.
- Profile of the real server process with 100 bots of 120 quests each in three towns and a stand-in peer
  (`server/bots/swarm.ts`): `onRivalBusiness` was 62 % of the main thread, and the thread was 99.6 % busy with the
  bench's clock slowed four times. The figures before and after are in `docs/CAPACITY-2026-11-16.md` section 9.

Server only: no rebake, the peer image carries it.
