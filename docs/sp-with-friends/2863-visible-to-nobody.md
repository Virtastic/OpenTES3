# 2863: "Visible to: Nobody" and strangers

- **Where:** the Privacy settings; `server/src/server.ts` (`shutTo`), `chat.ts`, `trade.ts`, `pvp-consent.ts`.
- **What:** invitations and friend requests were kept away from whoever chose "Nobody"; other ways to ask were not (waits for the mend). The note
  under the setting said nothing about it.
- **Severity:** medium.
- **Fix (OT3-3809):** whoever chose "Nobody" is not reached by a stranger's whisper, trade question or challenge either; the stranger reads the same
  as for somebody who is not online. Friends, the own party and fellowship and the staff still reach them, and so does anybody they whispered to
  in the last ten minutes. Their own questions can be answered. The note under the setting says all this. The setting everybody starts with
  ("Friends") is as before.
- **Proof:** `amongpeople.test.ts`: written, not run. Not played.
- **Open:** whispers carried over from another part of the world (layers, off) do not ask this setting.
- **Ships with:** the server image; the words with the engine image.
