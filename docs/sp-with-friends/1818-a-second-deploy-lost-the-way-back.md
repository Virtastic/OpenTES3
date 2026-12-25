# 1818: the deploy, run a second time, lost the way back

- **Where:** `deploy/deploy-compose.sh`, step 1.
- **What:** step 1 calls whatever runs now `:prev`, the version to go back to. Run once more after a finished deploy, or after one cut off late,
  that is the NEW version. The old images then had no name, and step 9 deletes such images. The next rollback "worked" and changed nothing.
  Cut off between stop and start, the containers were not seen at all: "first deploy, no rollback target", no copy of the databases, no way back.
- **Seen:** the real script against a stand-in server, three of the four tests failed before.
- **Who:** everybody, if release night needs a second try and then a rollback. **Severity:** high.
- **Fix (OT3-3112, script):** if the build being shipped has been started there already, `:prev` stays. Stopped containers count as what ran before.
  A release of only one half still takes the running pair as its way back.
- **Proof:** `server/test/deploysecondrun1818.test.ts`. Not run on a server.
