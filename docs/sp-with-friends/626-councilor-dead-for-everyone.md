# 626: one player's quest could leave Councilor Athyn Sarethi dead for everybody for 72 game hours

- **Where:** `server/src/server.ts` `storyRelevant` (which deaths of a one-of-a-kind NPC belong to a story).
- **What:** in HR_GuardSarethi a conversation sets two assassins on the player and on Athyn Sarethi himself. Since
  finding 055 that fight really happens. The assassins are shown per character, but Athyn is one NPC for the whole world.
  He is on none of the lists that make a death a story death (quests that change him, quests that need him dead), so his
  death was treated like a cave bandit's: gone for everybody until 72 game hours had passed.
- **Reproduce:** A, Redoran, talks to Athyn at HR_GuardSarethi 10 and lets the assassins win. B, on no quest, comes to
  Sarethi Manor: Athyn is dead.
- **Who:** every Redoran on Athyn's quests (HR_RescueSarethi, HR_ClearSarethi, HR_HonorChallenge and more) and everyone who
  needs his vote as Hortator, because of a stranger's quest.
- **Severity:** medium. It needs the assassins to win.
- **Fix:** an NPC whom a conversation can set on another NPC, or another NPC on, dies a story death. He stays dead for the
  character whose quest it was and their party (finding 054), as in the original game, and stands again for everyone else
  after 2 game hours. The other five such fights in the retail data were story deaths already.
- **Not covered:** the four Skaal guards that Bloodmoon's werewolf scripts attack have the same gap. They are set on by a
  script, not a conversation. Read only.
- **Proof:** `phasefork.test.ts` "finding 626" fails before, passes after. Whether the assassins really beat Athyn was not
  played. Needs a server rebuild.
- **Ticket:** OT3-2077.
