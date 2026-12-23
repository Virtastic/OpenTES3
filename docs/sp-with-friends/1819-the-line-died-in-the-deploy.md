# 1819: when the laptop's line died in the deploy, the script hung, or said the old version runs while the site was down

- **Where:** `deploy/deploy-compose.sh`, everything after step 3; the game is stopped from step 4 to step 6.
- **What:**
  - ssh waited for a dead line without end: no keep-alive, neither in the script nor on the laptop or the server (looked up on 12-23).
  - A stop that failed ended the script without a word, with the game stopped and nobody told.
  - A backup that failed because the line was gone ended with "nothing was deployed" and exit 1, which the runbook reads as "the old version runs".
  - A dead line in the last step made the gates fail. The script then "rolled back" a healthy new version, over the same dead line.
- **Who:** everybody, for as long as it takes to notice. **Severity:** high.
- **Fix (OT3-3113, script):** a dead line is noticed after 30 seconds and waited for, up to two minutes. Back in time, the old version is started
  and looked at before the script says that it runs. Not back: exit 3, "THE SITE IS DOWN", with the two commands that go on or go back. Gates that
  could not be asked: exit 4, the new version stays. A second run on the same laptop while one is under way is refused.
- **Not mended:** while the line is gone between step 4 and step 6 the game stays stopped. Nothing on the server starts it by itself.
- **Proof:** `server/test/deploylinedies1819.test.ts`: the line dies at five places, each before and after the command was carried out, for good
  and for a moment; from each place both commands end in one whole version with its pin. Not run on a server.
