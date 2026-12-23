# 1837: "Back to sign-in" left the sign-in key valid at the server for a day

- **Where:** `play/launcher.html` (`forgetOnline`), `server/src/auth/identities.ts`, `server/src/gateway/frontdoor.ts`.
- **What:** since 1832 the key leaves the browser. At the server it went on opening the account for 24 hours: whoever had copied
  it (a shared computer, an extension) could list, delete and play the characters.
- **Who is affected:** players on a shared computer. **Severity:** medium.
- **Fix (OT3-3015):** the page tells the server (`POST /auth/signout`), which ends that one key, also across a restart. The page does
  not wait for the answer: without a connection the sign-out works as before and the key ends after its day. The same when
  somebody else signs in in that tab. Other devices and other tabs of the account stay signed in.
- **What the ended key may still do:** read the game's files until its time is over or the server restarts. All tabs of a browser share
  one cookie for them; without this a game running in another tab would lose its meshes and voices.
- **Proof:** `signout1837.test.ts`: the real front door, the store across a restart, the page's own function. Not run in a browser.
- **Needs:** server rebuild and the page (engine image). In either order: an old server answers the page's call with an error nobody
  waits for. The live build 8093645c has the fault.
