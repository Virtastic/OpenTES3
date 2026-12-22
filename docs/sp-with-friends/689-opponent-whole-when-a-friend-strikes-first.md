# 689: a party came back to a broken-off fight and met the opponent whole

- **Where:** `server/src/phase/fork.ts` (`request`, `seeded`, `readHealth`), `server/src/server.ts` (the 2 s pass).
- **What:** when everybody has walked off or respawned elsewhere, a private fight is dropped, and the opponent keeps his
  wounds for five minutes (OT3-363). They were kept for each fighter, but only looked up for the one who struck the first
  blow after the return.
  - A friend who had not been in the fight came back with the others and struck first: he stood there whole, and all of
    them fought him from the start. The same when he was drawn into a fight with his neighbour.
  - The blows of the last two seconds before everybody had left were not counted: his health was read after the copy had
    been taken away. A fight broken off within two seconds kept no wounds at all.
- **Live:** not looked for.
- **Reproduce:** `server/test/groupreturn689.test.ts` (two and three friends).
- **Who:** parties. The last two seconds: everybody who retreats. **Severity:** medium.
- **Fix:** the wounds of everybody who goes into the new fight count, the worst of them. His health is read before the copies
  are swept. Somebody who fights him without any of the first fighters still meets him whole.
- **Checked, no defect** (read, and the tests of 682, 685 and 693): a member who fell and is waiting to
  respawn beside the fight keeps it running; one who respawned elsewhere keeps the opponent alive in their own world if the
  others win; one who comes back while the others still fight is in it again; one whose connection dropped is out of it
  and in it again when they return.
- **Proof:** four tests on the running server; three fail on the old code. Server rebuild only. Not played in a browser.
  OT3-2232.
