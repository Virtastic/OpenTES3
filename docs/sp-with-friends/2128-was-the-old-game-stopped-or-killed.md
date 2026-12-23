# 2128: nobody was told whether the old game server had stopped cleanly or was killed

- **Where:** `deploy/deploy-compose.sh`, step 4/8.
- **What:** the script stops the game's container and did not look how it ended. A moment later the container is replaced, and nobody can find out any more. After a clean stop everything is saved.
  After a kill the last seconds may be missing, and a hunter that was placed or killed just then does not fit the count of a werewolf's hunt ([2125](2125-hunters-that-were-taken-away-are-waited-for.md)).
- **The exit code alone does not tell:** the gateway kills a world that takes over 20 s to stop, and ends with 0 itself. Its log then has `world.sigkill_escalated` (the live build 8093645c too).
- **Who:** whoever runs the deploy. **Severity:** low; no player notices the missing line itself.
- **Fix (OT3-3297):** after the stop, while the container is still there, the script reads `State.ExitCode`, `State.OOMKilled` and that line of the log, and prints `the game stopped cleanly`, or a WARN
  that it was killed, with the staff command. It never ends or turns back the deploy, also when docker does not answer.
- **Proof:** `server/test/deploylinedies1819.test.ts` "2128": the real script against a made-up host: clean, killed, out of memory, the world killed behind an exit 0, no answer. Not run on the server.
- **Needs:** nothing to build; the script runs from the checkout.
