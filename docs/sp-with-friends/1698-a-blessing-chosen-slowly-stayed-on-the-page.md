# 1698: a blessing chosen after more than two minutes stayed on the page

- **Where:** `server/src/core/blessings.ts` `BLESSING_MS`.
- **What:** a shrine asks for the donation and then for the blessing. The world goes on while the boxes are open, and the server
  took the blessing only within two minutes of the click on the shrine.
- **Result:** the gold was paid and the page showed the blessing, but the body that fights did not have it.
- **How to reproduce:** click a Tribunal shrine, talk to a friend for three minutes, then choose.
- **Who:** anybody who leaves the box open. **Severity:** low. Live build: has it.
- **Fix (OT3-2847):** half an hour. Each click still lets each blessing in once.
- **Proof:** `blessings.test.ts`, fails before. Server only.
