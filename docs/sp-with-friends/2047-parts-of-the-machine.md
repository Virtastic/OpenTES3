# 2047: panels before the world that named parts of the machine

- **Where:** `play/index.html`, the panels of a game that cannot start; `page.door.unsupported_memory64` on the sign-in page.
- **What:** "64-bit WebAssembly memory", "COOP: same-origin and COEP: require-corp", "WebGL 2", "the file streamer",
  "Could not load the game engine (/e/<12 letters>/openmw.js)". The last one is what a dropped line at the first file looks like.
- **Who:** players with an old browser, without graphics acceleration, or whose line drops as the game loads. **Severity:** low.
- **Fix (OT3-3093):** each says what is the matter and what to do, in the words of the browser's own settings. Which check refused
  still goes to the server's log, unchanged.
- **Left as they are:** the two panels only somebody who runs a server by hand from the copy in git can meet.
- **Proof:** `pagewords2047.test.ts` reads every such panel out of the page (at least 25) and looks for those words.
- **Ships with:** the page (engine image); the sign-in page's one sentence with the server. The live build 8093645c has the fault.
