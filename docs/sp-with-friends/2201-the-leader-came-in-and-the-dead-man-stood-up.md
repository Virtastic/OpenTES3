# 2201: the leader came in and the one my friend had just killed stood up again

- **Where:** `refreshParty` in `server/src/server.ts`; new `server/src/phase/recentkills.ts`.
- **What the players notice.** The leader's computer is slow at a door. The friend is through first and kills somebody in there: a guard, a townsman, anybody who is fought in a private copy. Ten seconds later the leader comes out
  of the loading screen, and the dead man stands there again, whole, before the friend's eyes. If the friend was searching the body, the window answers nothing more: what was on it is out of reach until the leader goes.
- **Why.** A party that stands together sees its leader's world, and in the leader's world that man lives. When the friend dies first and the leader is there, both see the body (a death lent to whoever stands by, finding
  [1180](1180-friend-lost-the-giver-my-quest-killed.md)). Nobody lent it to a leader who came seconds later. [567](567-risen-before-the-killers-eyes.md) mended the same only for somebody a quest had moved.
- **Who:** every party whose leader is the slower one, also without any slow page when the leader just walks behind. **Severity:** medium to high: it looks broken, and the loot is lost for whoever does not know the way out.
- **Fix (OT3-3318, server):** for two minutes after a private kill, a leader who comes to the killer is lent that death before the killer's world becomes theirs: he lies there for both as long as the leader stays, the body
  is the killer's to search, and he lives for the leader again once they have left. It is no kill of the leader's and moves no quest of theirs. Same rule, same code as 1180.
- **Not lent** when the party was formed only after the kill or while the fight still ran (the leader's world is the leader's, as before; [1480](1480-the-fights-dead-took-the-leaders-living.md)), nor when a quest of the leader, or of a third friend, still asks for that death or for a talk with him (`stillToKill`, `stillToHear`): then he stands there for them, as before, and rises before the killer's eyes. Two minutes are the time a body waits elsewhere (1802).
- **For the maintainer:** whether a leader (or friend) who was at the door as he fell should have the kill itself, the question at the end of [693](693-away-member-loses-boss.md). The server now knows who was at the door
  ([2200](2200-the-word-was-said-while-they-loaded-the-room.md)), so it could be asked for exactly those. Not done here.
- **Not covered:** the copy of somebody whom a quest switched on or moved (567, "Left"), and enemies who die in the shared world anyway (nothing changes for them: they are dead for all).
- **Proof:** `server/test/latetothebody2201.test.ts` on a real server with model pages: the body open as the leader comes in, a leader whose quest wants the death, a stranger, a leader who comes minutes later. The first failed before.
  Not played in a browser. **Needs:** a server rebuild only.
