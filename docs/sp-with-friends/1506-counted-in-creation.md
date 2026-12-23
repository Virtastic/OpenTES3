# 1506: somebody still making their character was given the deaths of the shared world

- **Where:** `server/src/core/worldstate.ts` (the witnesses of a death; `keepKillersBody`, `wantersOf`). Findings 1586 and 1470 together.
- **What:** a character in creation runs the people of the first cells on their own page and is not told what happens to the
  shared ones. When a shared one died near them the server still took them for a witness:
  - A death nobody fought went into their kill count, and the dead one was dead for them for good.
  - When a stranger killed somebody whom others still needed (1470), that person rose again, but was noted as dead for the
    character in creation.
  So they came out of the census office to somebody missing whom they had just seen alive.
- **Reproduce:** `server/test/creationdeath1506.test.ts`.
- **Who:** new players while somebody or something kills in Seyda Neen. **Severity:** medium (rare, but it stays for good).
- **Fix (OT3-2866):** who is not sent the shared actors is no witness of their deaths, and nobody is kept or lent dead for them.
- **Proof:** both cases fail without the fix and pass with it, on the real server. Server only. No game has run.
