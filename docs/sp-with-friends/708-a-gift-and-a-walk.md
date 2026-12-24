# 708: what a quest gave an NPC and that NPC's walk with a player undid each other

- **Where:** `server/src/phase/escort.ts`, `server/src/phase/followerpack.ts` (finding [740](740-companion-pack-filed-per-cell.md)),
  against finding [760](760-second-quest-effect-undid-the-first.md).
- **What:** since 760 a gift lies under the fact that says where the NPC stands. The escort code still took the whole fact for the place,
  and the companion's pack did not know about the gift:
  - Given something during a walk, then the server restarts: the gift was all that stayed on record, the walk's wait took that for "the
    quest moved the NPC on" and was dropped. The NPC never followed again by itself. New with 686 and 760.
  - Two friends on one walk, one of whose quests gave the NPC something: the other one's order to follow was refused (not the same record).
    A friend who came back to the walk got a copy of the gift. New with 760.
  - At the next border the gift was gone. This was so before too (it was not recorded at all).
  - Calvus Horatius is paid 250 gold and told to follow by the same line, in that order. The gift stood in the way of the walk, so he was not
    the player's own copy: the one everybody meets left with the first who paid, and 740, 742 and 743 (his pack, his contract, his body)
    did not apply to him. The live build's `escort.ts` refuses in the same place (read, not run).
  - A gift made before the pack was first opened was in the pack and on the record: it could be taken out twice. One made later did
    not show in the pack at all.
- **Who:** whoever hires Calvus; friends who walk an NPC their quests give things to. **Severity:** high for Calvus, else medium.
- **Fix:** a walk changes only the place (`layers.ts` `walked`), for each walker on top of what their own quests left. Whether the NPC stands
  as the walk expects is asked without its gifts and its lock (`standing`). Once there is a pack, the owner's gifts are in it and
  no longer on the record beside it; a friend's stay with the friend.
- **Left:** if nobody ever opened the pack and the companion dies, a friend on the walk finds the owner's gift on their copy of the body too.
  An NPC the quest itself brought in (Falura Llervu) is still followed as the shared one, as before.
- **Proof:** `server/test/escortgift.test.ts`, five tests on a real server. Three failed on the merged head; the pack test failed with
  the pack's part of the fix taken out; the two strangers' test came with the fix. The restart test passes on the code before finding 686,
  so that one is new. The escort, companion and 760 tests pass. Needs a peer rebuild (server). Played: see below.
- **Ticket:** OT3-2255.
- **Played on 2026-12-24 (s2035 on 65b8c54f):** after the door and the login Falura has the shirt and walks with her player (the simulator, and
  `phase.escort_resumed`). s2035 still says FAIL: it asks the page's own copy, which wanders.
  - **What is left:** the server does not tell the page of a walk it takes up again. "Wait here" then changes nothing on the page, so nothing is
    reported, and she keeps following. Way round, read, not played: ask her to come along again, then to wait.
  - **No quest stops by it:** the scripts that ask `GetCurrentAiPackage` get the simulator's answer (OT3-356), and none asks for a companion who waits.
  - **For January:** one message to the walker's page when the walk is taken up. It must carry the copy's tag, or the page's answer counts as
    a forged claim.
