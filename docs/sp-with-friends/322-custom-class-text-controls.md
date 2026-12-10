# 322: a custom class's name and description reached other players with bidi and control characters

- **Where:** `server/src/core/playerstate.ts` classSpecOf, broadcast in PlayerAppearance and the inspect panel.
- **What:** the custom class name (64 characters) and description (1024) were stored as typed and shown to everyone who sees or inspects the avatar. Bidi overrides, zero-width and C1 controls, and line breaks in the name all got through. Custom spells and potions were already cleaned (OT3-719); the class was not.
- **Reproduce:** create a custom class named `Sea‮ Reaver\nAdmin`, then inspect that player from another account.
- **Who:** every player near the author. Severity: medium.
- **Fix:** the name goes through `sanitizeChatText` and is kept to one line. The description is cleaned line by line and keeps its line breaks, the same as a letter's body. It does not go through the word filter yet (possible follow-up).
- **Proof:** `server/test/classspecsanitize.test.ts` (fails before the fix). Server only (peer image rebuild). OT3-1757.
