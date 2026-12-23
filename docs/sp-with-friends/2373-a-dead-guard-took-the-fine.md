# 2373: the guard was killed while he was arresting you, and his window went on asking for the fine

- **Where:** `scripts/mp/quests.lua` `onActorDeath`, `scripts/mp/player.lua` `MP_CloseDialogue`.
- **What the player sees:** a guard has stopped you and waits for an answer. A friend (or any stranger) kills him behind the window. He lies on the ground and the window stays:
  pay, go to jail, or resist. Pay, and a dead man has your gold; choose jail, and he takes you there with your stolen goods. As long as it is open no other guard can stop you
  either (finding [1305](1305-two-guards-one-window.md)).
- **How to reproduce:** steal in front of a guard, let him reach you, and have a friend kill him before you answer.
- **Who:** a wanted player with somebody fighting beside them. **Severity:** low. Rare, nothing is lost for good, but it is plainly wrong.
- **Root cause:** the original stops the world in a window. Here it goes on, and the page closes a conversation when the person in it dies (backlog 228), known by the lock the
  server gave for it. An arrest takes no lock (backlog 343), so a guard's death closed nothing.
- **Fix (OT3-3371):** a death on the page closes the window that is on that very person, lock or not. The bounty stays, as it was before he came, and the next guard can stop you.
- **Left alone on purpose:** the server goes on taking a fine for up to two minutes after the arrest, also from somebody whose guard has died. The payment and the death can cross on
  the line, and the gold would be gone with the crime still there.
- **Proof:** Lua runner, "finding 2373": the real handlers (failed before). Not played in a browser. **Needs:** an engine rebake. **Live:** 8093645c has it, by its source.

## What else was played: an arrest in the middle of something

`server/test/arrestmiddle2373.test.ts`, the real server with three to four model pages, a stranger always beside them. None of it had a fault:

| In the middle of | Fine | Jail |
|---|---|---|
| leading somebody (leader or friend arrested) | they go on walking with you | they wait where you were taken from, and walk with you again when you are back |
| a private fight | goes on | the friend who stays has it to finish. Alone it ends as when you walk away (by reading) |
| a talk | the guard ends it; the other person is free for the others at once. A question left open is asked again (finding [436](436-unanswered-choice-menu-lost.md)) | the same |
| a duel | goes on: the opponent may strike you while the window is open, as in every window | stays open until its ten minutes are over |
| a trade with a friend | waits on the table | ends |

- A friend with nothing on them is not stopped, and nothing changes in their record. A friend who is wanted too is stopped for their own bounty; the fine of one pays nothing for the other.
- Guard killed by a friend or a stranger: the murder is the killer's alone, you stay wanted for what you did, the next guard's arrest reaches you and can be paid.
- A known werewolf or a vampire in the party, leading or not: their bounty, the guard and what they are stay theirs. Hand-ins count for everybody on the errand, in both directions,
  also for one who stands before a guard at that moment.
- **By reading only:** a second guard who reaches you within eight seconds of the first is not sent on (`arrestprompt.hpp`). For a bounty below 1000 he does not come a second time, so
  whoever is freed by a friend's sword in those seconds walks away from both. It costs nobody anything.
