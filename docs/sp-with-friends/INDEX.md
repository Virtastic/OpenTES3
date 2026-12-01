# Single player with friends: defect index (OT3-1063)

The living log of every defect found by the OT3-1063 standing agents: problems that multiplayer
or the browser cause in a game that Morrowind made for one player on a desktop. Each finding has
its own file with the full detail: where, what, how to reproduce, who is affected, severity, root
cause, the fix or the proposed fix, and how it was or will be proven. A short summary of each is
in SESSION-LOG.md.

Two more files sit beside the findings:
- [STANDING-INSTRUCTIONS.md](STANDING-INSTRUCTIONS.md): the maintainer's and the coordinator's
  standing rules for this log, word for word and dated. Read it first.
- [SESSION-LOG.md](SESSION-LOG.md): the agents' running summaries, newest last.

Every file here is attached to OT3-1063 as one "📎 <filename>" comment with its full content
(the map is `.plane-comments.json`), and OT3-1063 carries no other kind of comment.

Status values:
- **fixed (unbaked)**: committed; needs the rebake named in the file and a run.
- **fixed (proven)**: a run showed the fix working.
- **open**: not fixed.
- **decision**: needs a product call.

| # | Finding | Category | Severity | Status | File |
|---|---|---|---|---|---|
| 001 | A werewolf who waits several hours dies from its hunger: each hourly drain read a stale bar (OT3-1031) | gameplay: lycanthropy, rest | high | fixed (unbaked, engine) | [001](001-werewolf-hunger-wait-kills.md) |
| 002 | "Come back tomorrow" (Bols Indalen, Brynjolfr, Kaye, Yagrum ...) ignores a character's rest: the day counters ran on the shared clock | quests, rest and time | high | fixed (unbaked, peer) | [002](002-come-back-tomorrow-ignores-rest.md) |
| 003 | Waiting or resting cannot bring the night: time-of-day quest steps (Fargoth's lookout, Taren Andoren, the Raven Rock conspirators, sleepers) need real-time waits under the shared sky | rest and time, quests | high | decision | [003](003-wait-cannot-bring-night.md) |
| 004 | A Recall ring or a scroll of Intervention that lands in the same cell is refused as a teleport and flagged (only spells left a cast trace) | anti-cheat on honest players, travel | medium | fixed (unbaked, engine) | [004](004-item-recall-refused-as-teleport.md) |
| 005 | Telekinesis on a dropped or spawned item (or Open cast at a moved chest) past 512 u is refused as unreachable and flagged | anti-cheat on honest players, magic | medium | fixed (unbaked, peer) | [005](005-telekinesis-loose-object-refused.md) |
| 006 | Traps do nothing: a sprung trap's spell was refused as an unknown source and never reached the avatar (and one unknown add dropped the whole diff, potions too) | gameplay (traps), anti-cheat | high | fixed (unbaked, peer) | [006](006-traps-do-nothing.md) |
| 007 | The last scroll's bolt does no damage: its hit is dropped as 'spell not known to the caster' once the used-up scroll is declared | gameplay (magic), anti-cheat | medium | fixed (unbaked, peer) | [007](007-last-scroll-hit-dropped.md) |
| 008 | The journal's Topics tab keeps only the newest 2,000 responses across a relog (bounded by the one-frame JournalSync) | persistence, UI | low | open | [008](008-topic-log-cap.md) |
| 009 | A new account cannot sell to merchants or drop anything for its first 24 h (probation treats a merchant's stock as a shared container) | anti-cheat on honest players, trade | high (open server) | decision | [009](009-probation-blocks-selling.md) |
| 010 | Named NPCs' corpses drop nothing (noDrop strip): Almalexia's Hopesfire, Vivec's Muatra are unobtainable even after a per-character story kill | gameplay (loot) | medium | decision | [010](010-unique-corpses-stripped.md) |

## Tickets filed by the coordinator from the live logs of 2026-12-01 (~/opentes3-work/logs/live-chargen-20261201/)

These are tracked on their own Plane tickets; the detail lives there.

| Ticket | Finding | Category | Priority | Status |
|---|---|---|---|---|
| OT3-1082 | Client creature drift, p90 95 u (s171 on a3dfd333) | combat, network | high | open |
| OT3-1083 | Swings meant for another target catch a guard and count as assault (check vanilla parity) | crime, combat | high | open |
| OT3-1084 | The respawn teleport is refused and retried on every death | death and respawn, anti-cheat | medium | open |
| OT3-1085 | The harness seams skill to 100, so a real character's hit chance is never tested | testing, combat | high | open |
| OT3-1086 | Combat outcomes are invisible in production logs: add counters | ops, combat | medium | open |
| OT3-1087 | Clients echo ObjectEnabled for peer spawns (object.not_owner noise) | world state | low | open |
| OT3-1088 | "Failed to replace escape character ... no implicit reference" x6 at login | dialogue, logs | low | open |
| OT3-1089 | Arrival stalls of 2-5 s in Seyda Neen | performance, chargen | high | open |
| OT3-1090 | chargen_over Speed false positive in anti-cheat: the ceiling left out the birthsign's abilities (The Steed +25 Speed; OpenMW makes abilities base) | anti-cheat on honest players | medium | fixed (unbaked, peer; the hp 35->40 base_step half is open) |
| OT3-1091 | fallingScript and lookoutScript parse warnings; a missing bone in first-person animation | scripts, animation | low | open |
