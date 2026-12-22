# 1262: a vampire clan's cattle ran away or fought back instead of holding still for the vampire who may feed

| | |
|---|---|
| Area | vampirism, clans, NPC behaviour |
| Severity | medium: the clan's reward does not work; nothing is lost |
| Who | a vampire whose clan has given the right to feed (Aundae `VA_VampHunter` 100, Berne `VA_VampCountess` 60, Quarra `VA_VampAmulet` 40) |
| Ticket | OT3-2409 |

**Where.** `cattleScript` on the clans' cattle; `actors.lua` (`reportFought`), `server/src/core/cattle.ts`, `worldstate.ts`
(`privateAiOrder`, `sendSubmission`).

**What.** Struck by that vampire, the cattle should stop at once and let itself be fed on (`SetFight 0`, `SetFlee 0`,
`StopCombat Player`). It ran, or fought back.

**How to reproduce.** Earn the right with one of the clans, then strike one of its cattle.

**Root cause.** Two, one for each setting of `[sharing] scriptClasses`:

- off: the script runs on the sim peer, whose own player is no vampire, so it returns before those lines. A page's local
  script orders nothing;
- on: the page's copy orders them. `SetFight 0` usually comes before the peer's word that a fight has begun, and a story
  script's calming of an actor in no fight is kept as that player's private view (finding 188). The peer got `SetFlee 0`
  and `StopCombat`, not `SetFight 0`, and the next blow started the fight again.

**Fix.** The peer names the struck actor's script when it reports the blow (`ActorFought`). If it is `cattleScript` and
the striker's record has the right, the server orders the three lines, with script classes on or off. The page's own
order is no longer kept private for this script.

**Left as it is.** The order comes one trip to the server after the first blow, so the cattle can take a step first.
With classes on, a page that sees the cattle for the first time also sends the script's opening lines (`SetFight 20`,
`SetFlee 100`); the feeder's page repeats its own order within ten seconds. Read, not tested.

**Proof.** `server/test/cattlefeeding1262.test.ts`, on a real server with a scripted peer connection, classes on and
off: each clan; not for a vampire who has not earned it, was cast out, is cured or belongs to another clan; not for
another script; a private copy; the page's early order. Lua runner, "finding 1262": the report names the script. Not
played, and no scenario covers it.

Needs a peer rebuild and a server rebuild.
