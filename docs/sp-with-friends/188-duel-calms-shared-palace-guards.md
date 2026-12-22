# 188: one character's Karrod duel calms the shared King's guards (Alarm 0, Fight 0) for everyone in the throne room

- **Where:** Tribunal.esm local scripts `karrodfightstopScript` (on the five royal guards: Tienius Delitian, Ivulen
  Irano, Diradeni Farano, Evo Othreloth, Drusus Gratus) and `helsethScript` (King Hlaalu Helseth), both client class
  (`reads-player`, story globals `karrodFightStart`, `KarrodBeaten`, `kingHit`). Server: `core/scriptorders.ts`
  (`aisetting` orders, `set` kind). Cell: Mournhold, Royal Palace: Throne Room.
- **What:** at TR_Champion 70 with `karrodFightStart == 3` (the duel is on), the guards' script runs `SetAlarm 0`,
  `SetFight 0` once (`doOnce 1`), and Helseth's runs `SetAlarm 0`, `SetFight 0` once (`doOnce -1`). After the duel
  (`KarrodBeaten > 0`) only the guards are put back (`SetFight 40`, `SetAlarm 100`, `AiWander`); Helseth never is
  (vanilla too). With `[sharing] scriptClasses` on, a client-class script's `Set<AISetting>` on a peer actor is an
  order to the SHARED actor (OT3-291): the guards and the king are one set of actors for every character, while
  `karrodFightStart`/`KarrodBeaten` are per character. So:
  1. During A's duel, B (any stage, or none) stands in a throne room whose guards report no crime: B can steal or
     assault there unreported. Vanilla has only the duellist in the room.
  2. Helseth keeps Alarm 0 / Fight 0 for every character from A's first duel on (in vanilla only the duellist's own
     world loses it, after their own duel).
  3. If A's duel never reaches `KarrodBeaten` (A logs out or the session ends mid-duel), nothing on any client sends
     the restore: the guards stay at Alarm 0 for the world until the peer's holder session restarts (orders are not
     persisted). Unverified on a run.
- **Live today:** `scriptClasses` is off (finding 184), so these orders are dropped and the guards are never calmed
  (the duel works because the guards' own script also clears its OnPCHitMe hits; s714). The defect appears when
  scriptClasses goes on (scriptclasses-live.md).
- **Reproduce (after scriptClasses on):** A at TR_Champion 70, start the duel (karrodFightStart 3); B, at TR_Champion
  < 70, steals from the throne room in a guard's sight: no bounty. After A beats Karrod, Helseth still reads Alarm 0.
- **Who:** friends in the Royal Palace during another character's duel. No quest breaks; it is a crime-reporting gap
  and a permanent change of the king's AI settings for the shared world.
- **Severity:** low (an exploit window, no player harm or data loss).
- **Root cause:** an absolute AI-setting order meant as the duellist's "pacify my audience" is applied to the shared
  actor. The OT3-902 "story mismatch" rule covers only actors humans are fighting; OT3-291's dedupe only drops repeats.
- **Fix direction (not done, needs a decision):** either (a) treat a client-class `SetAlarm`/`SetFight` order whose
  script gates it on a per-character story global (scriptStoryGlobals) as per character: keep the reporter's value
  in a per-viewer overlay instead of on the shared actor (the guards ignore only that character's hits), or (b) a
  restore lease: a calming order from a session that ends without the script's own restore is undone by the server
  (the guards' record values). (b) closes item 3 cheaply; (a) is the real fix for 1 and 2.
- **Decision:** the coordinator chose (a): the calming stays per player.
- **Fix (OT3-1673):** `core/scriptorders.ts` hands an absolute `SetAlarm`/`SetFight` order (not a dialogue line, not
  a fork copy) to `worldstate.ts privateAiOrder` first. When the script reads a story global (scriptStoryGlobals),
  the value is BELOW the shared actor's (the holder's last ActorDisposition `ai`) and the actor fights nobody, it is
  kept as the reporter's view (result `private`, never forwarded): the reporter gets `ActorDisposition {ai}` for
  their copy, and every holder beat for that actor is rewritten with it for that player only (relayActor). Their
  next order at the shared value (the script's restore after KarrodBeaten) ends it; the view also ends with their
  session (authorityReleaseEverything) and the actor's death. Raises and in-combat calming stay shared. Covers 1-3:
  friends see the shared guards (reported), Helseth's Alarm never changes for others, an abandoned duel leaves
  nothing behind. Server only (no rebake).
- **Proof:** `server/test/scriptorders.test.ts` "finding 188" (wired + unit) fail before, pass after. Scenario
  s1596-karrod-duel-calms-only-the-duellist (unrun; tier2 rebuild).
- **Status:** fixed, Awaiting Bake/Sweep.
