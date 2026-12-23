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

