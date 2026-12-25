# 1397: the live log could not say how many players are on WebGL2 and why

- **Where:** `play/index.html` (`tellStep`), `server/src/net/http.ts` (`observeClientRenderer`), `deploy/mp-health.py`.
- **What:** each fault wrote a line in its own words. A page that did not ask for WebGPU (the player's own choice, a browser the
  server does not offer it to) wrote nothing. `mp-health.py` counted every fault as "reloaded onto WebGL2", also those that
  start WebGPU anew since finding 1311.
- **Who:** nobody in the game; the operator. **Severity:** low, wanted for the release night.
- **Fix (OT3-2559, page and server):** one line for every page start and one for every step down:
  - `[renderer] boot to=webgl2 why=no-adapter fam=firefox`
  - `[renderer] step to=webgpu why=gpu-stuck fam=chrome-desktop`
  - `to`: `webgpu` (started anew), `webgl2`, `lighter` (in place), `panel` (waits for the player). `why`: the reasons of the
    table in [1311](1311-one-refused-pipeline-was-webgl2.md); at a start also `failed-this-tab:<fault>` and `failed-this-browser:<fault>`
    (the 14 days), `setting` (the player's own choice), `default` (not offered to this browser).
  - No name, account or address: the browser's family only.
- **Where to look:** metric `opentes3_client_renderer_total{what,to,why}`; `deploy/mp-health.py` prints the table, with the browser
  family. Described in `docs/PLAYTEST-OPS.md`.
- **Proof:** `gpuladder.test.ts` "1397" and `mphealth.test.ts` (failed first). The first also checks that every reason the page can
  give is one the server knows.
- **Left:** a page counts at every start, so a player who reloads five times counts five times. `?clientlog=0` sends nothing.
