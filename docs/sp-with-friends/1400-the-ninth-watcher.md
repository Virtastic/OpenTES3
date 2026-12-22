# 1400: the ninth watcher, and everybody after, pulled the one shared Fargoth about again

| | |
|---|---|
| Area | quests, scripted scenes, strangers, crowds |
| Severity | high on a busy evening: from nine players on, the walk finding 1360 repaired is broken for the ninth and later ones, and for who talks to him |
| Who | everybody who sends an NPC walking inside one place (finding 1360) while eight others there do the same |
| Ticket | OT3-2597 |

**Where.** `server/src/phase/fork.ts`, `server/src/core/walkqueue.ts` (new), `server/src/core/scriptorders.ts`,
`server/src/core/worldstate.ts` (the travel claim), `server/src/core/aiwaits.ts`.

**What.** A cell keeps eight walking copies of quest NPCs; the rest of its sixteen is for fights. The ninth player's walk
moved the shared NPC. So players nine, ten, eleven and twelve on the lighthouse all steered one Fargoth: each new order
turned him round, each arrival was told to all of them, and whoever came with his ring saw him walk away. A copy whose walk was
over kept its place for ten minutes, so the ninth had no better luck after the first had finished.

**How to reproduce.** Nine or more players without a party take Hrisskar's errand and climb the lighthouse on one night.

**Root cause.** Finding 1360 left the full cell as it was before it: "then the shared one walks".

**Fix.** The shared NPC is not moved any more because a cell is full.

- The walk waits in a line, first come, first served, and begins when a copy is free. It is the player's, not the
  connection's: it survives a reload.
- A walk that is over gives its place up when somebody waits: 15 s after its NPC was sent home to wander about, or after a
  minute without an order (the scripts' own pauses are 3 to 30 s). While nobody waits, it stays for ten minutes as before.
- No script waits for good. After five minutes in line it is told that the NPC has arrived, and goes on; each later leg
  then waits ten seconds at most. Such a player does not see the walk, but the quest goes on: the money and the pick lie
  in the stump, and Hrisskar takes them.
- What the script or a last line says in between (stand still, go home) moves nobody; going home ends the wait.
- An order to follow, or to walk out of the cell, ends the wait too: these have their own rules.

**What a crowd sees.** Eight watch at once. Fargoth's round is about 8,800 units and 26 s of pauses, some two
minutes by reading, so watchers nine to sixteen wait about that long for him to leave his house, the next eight twice that,
and from about the twenty-fifth on the walk is skipped. Nobody is told why he is late: the HUD stays vanilla.

**Proof.** `server/test/walkqueue1400.test.ts`, on a real server with a scripted peer connection: twelve watchers at once, each with one
Fargoth all the way and not one order to the shared one; no place coming free, with a logout in line; the quest finished while the
walk still waits; a line of dialogue. All four fail without the fix. In `strangerwalk1360.test.ts` the full cell now
expects the ninth to wait. No engine was run: the times above are read from the script, not measured.

Needs a server rebuild.
