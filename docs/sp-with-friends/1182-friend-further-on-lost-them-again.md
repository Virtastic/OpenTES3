# 1182: your quest sent somebody away from the world of a friend who had finished it

- **Where:** server `src/phase/effectcheck.ts` (`sharedEffect`, new; was the party half of `judgeEffect`), `src/phase/partyphase.ts` `sharers`.
- **What:** what a quest does to somebody (hide, show, place elsewhere, die by a script) is also written for the friends beside its
  player whose own quest has it. "Has it" was: at that stage or *any later one*. A friend who had passed the stage long ago
  took it a second time, over what had come later in their own story.
  - **TG_LootAldruhnMG 10** sends nine people out of the Ald'ruhn Mages Guild (Edwinna Elbert, Erranil the guild guide, Movis Darys,
    Anarenen and others). One line at 100 brings them back. A friend who had finished the job and only stood beside the thief taking it lost
    all nine. The line is said once, so they stay away unless the friend also stands there when the thief hands the job in.
  - **A2_4_MiloGone 1** puts Mehra Milo in the Ministry's cells. A friend at 20 had freed her; she was in the cells again.
  - Edd Theman (HT_EddieRing 50 and 70), the people of Thirsk, the smugglers' partners, Raven Rock's first settlers.
- **How to reproduce:** B has finished TG_LootAldruhnMG. A and B in a party with Aengoth; A takes the job. B's guild hall is empty.
- **Who:** a party in which one is further on in the same quest. 26 people who move a quest on by talking are sent away at one stage
  and changed again at a later one of the same quest. **Severity:** high: for the guild hall, Edwinna's whole quest line and a guild guide.
- **Fix (OT3-2446):** the effect belongs to the step its player is at. A friend who is further on in that quest keeps what they have.
  Who is level with the player, or about to take the step, shares it as before. The rules of party credit are not touched.
- **Proof:** `server/test/sides1182.test.ts` on the real server with four clients (failed before); `questaudit-sides.test.ts`, eight people of the
  retail files. Not seen on a real peer.
- **Left:** a friend who lost somebody this way before the fix keeps that; see [opposite-sides.md](../quest-audit/opposite-sides.md).
- **Ships with:** a peer image build (server only).
