# 2036: two halves of two versions could go live as a pair

- **Where:** `deploy/deploy-compose.sh`, `deploy/build-prod.sh`.
- **What:** page, simulator and server are one release. The engine pin only says which page the server lets in. An engine of one commit
  and a server of another went out without a word (a build that failed half way leaves exactly that on the laptop: one new image, one
  old). And after the start only "healthy" was asked, not which image runs: with one start failed, a new game container beside the old
  front page, or the reverse after a rollback, was called healthy while the pin refused everybody.
- **Who:** everybody. **Severity:** high.
- **Fix (OT3-3115, script and build):** both images carry their commit; a pair that differs is refused, in the dry run too. `--mixed-commits` is for
  a repair of one half on purpose. Images without a commit get a warning. After every start both containers must run the image just named.
- **A page still open:** the old page after the release is told to reload (finding 1497). A page of the new version after a rollback is refused by the
  old server (`BAD_ENGINE`, read in 8093645c), and reloads itself once (`failurescreen.test.ts`); it then has the old page. Not played in a browser.
- **Proof:** `server/test/deploymix2036.test.ts`.
