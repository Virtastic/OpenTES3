# 181: the Bamz-Amschend centurions never die when the player leaves (peer reads a client-class local)

| | |
|---|---|
| Ticket | OT3-1063 (logged on the standing ticket; no child ticket yet, fix not chosen) |
| Where | Tribunal `fab_cent_attack`, `fab_cent_fight_die` (world class, run on the sim peer) reading `"fab_cent_fight_watcher".fight_state`, a local of `fab_cent_fight_watch` (client class, finding 180) |
| Who | every player who starts the fabricant-vs-centurion fight in Hearthfire Hall (TR_Bamz 50), leaves, and comes back |
| Severity | low (the fight's leftovers stay alive and hostile beside finding 180's two new guardians; no journal or item effect) |
| Status | open, verdict only (no code) |

## What

Retail: once the watcher sets `fight_state` 1 (player within 200, TR_Bamz 50), the fight's centurions carry
`fab_cent_attack` / `fab_cent_fight_die`: on the next `cellChanged` (the player re-entering the cell) they
`SetHealth 0`, and the watcher (state 1 -> 2 -> 3) places two fresh `in_dwe_all_tribunal` guardians. The
player comes back to the aftermath: wrecks plus two guardians.

Here the watcher is client class (it reads the player), so `fight_state` lives on each character's client
and is filed per character. The centurion scripts read the player-free local of another ref and have no
player function, so they are world class and run on the sim peer, where the watcher's `fight_state` stays 0
and `cellChanged` is the peer's own (never the visiting character's). The kill-on-return never fires: the
surviving fight actors are still there and hostile on return, alongside the two guardians finding 180 now
spawns through the holder. A friend who never watched the fight is unaffected (the shared actors simply live,
as they would for them).

## Reproduce

Hearthfire Hall: approach the watcher (TR_Bamz 50), leave before the fight ends, come back. Retail: the
centurions are dead. Here: any centurion still standing is alive, plus two guardians.

## Root cause

A world-class (peer) script gated on a client-class script's local. The peer has no per-character copy of
that local and no per-character `cellChanged`.

## Fix options (not chosen)

1. Treat `fab_cent_attack` / `fab_cent_fight_die` as client class (script-class-overrides.json). Wrong for
   friends: one character's return would `SetHealth 0` shared actors mid-fight for everyone.
2. Leave as is (recommended): the shared world keeps its actors; the only difference from retail is a
   harder return fight for the character who left. Low severity.
3. General lead: audit every world-class script that reads `"<ref>".<local>` where `<ref>`'s script is
   client class; any whose effect is a quest fact (journal, item, disable) is a real defect. Not yet done.

## Looked at again, 24 December (OT3-3306): left as it is

There is a third way to option 1: when the watcher's number moves on at a character's return, write each of the fight's survivors down as dead for that character alone. It was weighed and not built:

- no journal stage, no item and no door waits for these dead: the quest goes on from `TR_Bamz` 50, which the character has;
- a death that is one character's own takes the body out of their world. In the original the wrecks lie there and can be emptied; the character would get neither the wreck nor the fight, and what they can now win by fighting would be gone;
- it would give the hall a world of its own for each visitor, for up to sixteen actors, who are everybody's today.

What remains is a harder way back than in the original, for whoever left in the middle of the fight.
