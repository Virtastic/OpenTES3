# 1563: after a restart of the server the lead of the party went to whoever had loaded first, for good

- **Where:** `server/src/core/social.ts` (`sweepAwayLeads`).
- **What the players notice.** The server restarts for a release and every page loads a new engine. One friend is back after a minute, the leader needs four. "… has been away for a while", says the chat, and the friend leads.
  The party now shares the friend's world: whoever the leader's quest had brought or sent away stands otherwise for everybody. When the leader is back, the lead stays where it is until somebody hands it over.
- **Why.** A leader may be away for two minutes (`[limits] partyLeadGraceSec` 120), counted from the moment the first member is back. That is right for a lost line and too short for a page that has to load some tens of megabytes
  while everybody else does the same.
- **Who:** every party whose leader has the slower line, on the evening of a release. **Severity:** low to medium: no progress is lost, and the lead can be handed back.
- **Fix (OT3-3138, server):** whoever was playing as the server stopped (the file of [1562](1562-the-first-one-back-went-on-alone.md)) has ten minutes from the start to load their page; the two minutes begin after them. The same for a member the
  party had synced to. Once they have been back they are away like anybody. A leader who had left before the stop hands over after two minutes as before. So does a leader whose line had been gone for more than two minutes when the server stopped (since 1564). After a crash: [1564](1564-after-a-crash-nobody-was-waited-for.md).
- **What it costs:** if such a leader does not come back at all, nobody can invite, remove or Sync Up for up to twelve minutes instead of two, and the others are each in their own world meanwhile.
- **Proof:** `server/test/leadback1563.test.ts` (a real server stopped and started; two tests, the first red before the fix). Not played.
- **Needs:** server rebuild only. It is of use from the opening itself.

## The first five minutes after the restart, on paper (three friends, read in the code)

| Who | What happens | What the others see |
|---|---|---|
| The page is new and loaded | logs in to the place in the record; bars, quests, escorts and the fight as saved | their body and name as soon as they have said their cell |
| The old page is still open | it dials, is refused (an engine that is not the pinned one) and loads itself again, once ([1497](1497-the-open-tab-of-the-old-version-stood-in-a-box.md)); it is never in the new world with the old engine | offline in the party list until the new page is in |
| Comes back after an hour | stands where they stood; if they led, the lead has passed on; what was kept for them is dropped after 30 minutes, so they take the missing steps alone, away from the leader, where they are in their own world | away in the party list; at the next shared step the friend is told they are behind in that quest |
