# 885: a friend lost the credit of Sotha Sil's body when the finder read its message box for more than 5 seconds (OT3-2322)

- **Where:** `server/src/core/quests.ts` (`creditLocals`, `noteOwnLocal`, `LOCAL_CREDIT_MS`).
- **What:** Sotha_SothaSil writes `Journal TR_SothaSil 50`, opens "You have found the body of Sotha Sil ..." with an Ok button,
  and sets its `state` to 1. A client files no script local while a message box waits for its answer (finding 172), so the
  journal line reaches the server at once and `state` only when the box is answered. The server handed a stage's local on to
  the credited friends only within 5 s of the line.
- **Who:** the friend beside whoever finds the body, when the finder takes longer than 5 s over about 25 words. They stand at
  50 with `state` 0, and their own Sotha_Alma keeps Almalexia hidden (as findings 394 and 1002).
- **Severity:** high (the last scene and boss of Tribunal). They could still get it by clicking the body themselves.
- **Reproduce:** two partied friends at TR_SothaSil 20 in the Dome of Sotha Sil; A clicks the body and answers the box after 8 s.
- **Fix:** a local the table names with its object (`state@c:14127:2`) is waited for up to 10 minutes, until 5 s after the
  writer's first write of it. A bare name (096: the speaker's) keeps its 5 s, since any object could have it.
- **Proof:** `questcredit.test.ts` (two tests; the first failed before). By reading and host test: no run has shown it. s1941 now
  answers the box after 8 s (not run in that form). Server rebuild; no engine rebake. Needs finding 1002's fix (389a81de6), without
  which no such name matches in a real world.
