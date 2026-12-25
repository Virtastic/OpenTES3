# 2037: script classes, switched on by hand for the release, stayed on for the old version

- **Where:** docs/RELEASE-2026-12-25.md 5.4, step 1.
- **What:** the line was to be written into the live config before the deploy. From then on the old version would have started with it after any crash
  or stop, and after every rollback, because the kept copy had it too. The old version has faults with it on (188, 189).
- **Who:** people in quests, after a rollback. **Severity:** medium.
- **Fix (OT3-3116, script):** `--script-classes on`, beside `--set-pin`: both lines are written while the server is stopped, checked beforehand as they
  will be, and taken back together by a rollback.
- **Proof:** `server/test/deployclasses2037.test.ts`. Not run on a server.
