# Measurements: one command each

Every measurement ticket has one command, one machine-readable result file and a pass/fail
threshold. Run them on an idle box, after the bake (`morrowind:test`, `openmw-mp:tier2`), one at a
time: they share `/tmp/omw-build.lock` with builds and sweeps. `MWDATA_DIR` is your retail
`Data Files` (mounted read-only, never copied). All soak commands run from the repo root; `S=server/bots`.
Missing data is a FAIL, never a pass. Thresholds can be overridden per run (the flag is in the last column);
the file or the `THRESHOLDS` line records what was used.

| ticket | command | result file | threshold (PASS when) |
| --- | --- | --- | --- |
| OT3-440 census of causer-less effects | any soak below (the census runs at the end: `<out>/census.json`, `census.txt`). On the playtest server: `curl -H "Authorization: Bearer $TOKEN" https://<host>/metrics > m.txt; (cd server && npx tsx bots/measure.ts census m.txt --json census.json)` (or pass the server log) | `census.json` | counters present; `effect_unexpected` <= 0, capped players <= 0 (`--max-effect-unexpected`, `--max-capped-players`). The ranked lists (by script, cell, record, reason) are the output for the overrides table |
| OT3-441 Raven Rock, 10+ colony stages | `MWDATA_DIR=... $S/run-playtest-soak.sh --image openmw-mp:tier2 --profile ravenrock --out <dir>` | `<dir>/verdict.json`, `census.json` | all soak gates plus 0 players capped to the base phase (`omwmp_phase_capped_players_total`); keys admitted vs demanded per cell are in the step's `phase budget (info)` line |
| OT3-442 low-end laptop frame rate | `MEASURE_ON=1 MEASURE_THROTTLE=4 SCENARIOS="s470" SRC=$PWD HOST_SRC=$PWD bash ci/jenkins/run-harness.sh` (on a real laptop: `MEASURE_THROTTLE=1`; the GPU is on by default, `HARNESS_GPU=0` for SwiftShader) | `wasm-build/harness-out/measure-lowend.json` | `recommended` (the largest visible-avatar count whose p5 frame rate is >= 30 fps, rounded down to 5) >= 40; `recommended` is the `maxVisiblePlayers` for the config profile (`MEASURE_MIN_FPS`, `MEASURE_WANT_VISIBLE`, `MEASURE_STEPS`) |
| OT3-443 hub load, 50 in Balmora | `MWDATA_DIR=... $S/run-playtest-soak.sh --image openmw-mp:tier2 --profile hub --out <dir>` (hub25 and hub50, 10 min each) | `<dir>/verdict.json` (`steps[].cost`) | sim/real >= 0.95, peer frame p99 < 100 ms, loop p99 < 50 ms, move drops < 2 %. `cost` gives the peer's MB and CPU % per held cell and per actor for cutting regions. For the Node ceiling: `--profile full --capacity` |
| OT3-444 growth per character per month | `MWDATA_DIR=... $S/run-playtest-soak.sh --image openmw-mp:tier2 --profile growth --out <dir>` (60 min; `--minutes N`) | `<dir>/growth.json` | <= 50 MB per character per month at 600 active min/month, largest cell doc <= 512 KB, persistence flush p99 <= 250 ms (`bots/measure.ts growth <dir> --max-mb-per-char-month ...`). Bots act more than people: an upper bound |
| OT3-444 packet loss, go/no-go for TCP | `MWDATA_DIR=... $S/measure-loss.sh --image openmw-mp:tier2 --out <dir>` (`LINK=netem` for tc netem) | `<dir>/loss.json` | baseline, 1 % and 2 % loss (all at 150 ms RTT) runs PASS the soak gates: `goTcpForBeta: true`. 5 % is reported only |
| OT3-44 hosted /mwdata bandwidth | `node server/tools/mwdata-bench.mjs --base https://<host> --cookie '<verified session cookie>' --clients 20 --json <file>` | the `--json` file | no failed or short chunk, slowest client >= 2 MB/s, chunk p99 <= 5000 ms (`--min-client-mbps`, `--max-p99-ms`). Also prints the egress of 10 000 players at `--player-gb` (0.6) |
| OT3-209 100 players, 20 phased cells | `MWDATA_DIR=... $S/run-playtest-soak.sh --image openmw-mp:tier2 --stage1 --out <dir>` (or `--minutes 10`; the last step is `s1_phased100`) | `<dir>/verdict.json` | step `s1_phased100`: peer RSS per region peer <= 512 MB and peer frame p99 < 100 ms, with sim/real and loop gates |
| OT3-499 puppet error, owner vs viewer | `MEASURE_ON=1 SCENARIOS="s471" ... run-harness.sh` once per link: clean, `MEASURE_RTT_MS=150`, `MEASURE_RTT_MS=150 MEASURE_LOSS_PCT=2`; then `(cd server && npx tsx bots/measure.ts drift <metrics scrape> --link rtt150)` | `wasm-build/harness-out/measure-puppet-<rtt>ms-<loss>pct.json`, `drift.json` | s471 per phase (stand, walk, run, sneak, jump): dist p95 <= 160 / 320 / 480 u (clean / 150 ms / 150 ms + 2 % loss), lag <= 400 / 700 / 1000 ms, posture flags off <= 20 %, every jump seen. Drift report: window-p95 median <= 64 / 128 / 192 u, tail <= 256 / 512 / 768 u, mean delay <= 0.2 / 0.3 / 0.4 s. First-run thresholds: tighten to the first measured numbers plus headroom |
| OT3-642 browser tab memory | `MEASURE_ON=1 MEASURE_TIER=low\|mid\|high SCENARIOS="s742" ... run-harness.sh` once per tier (`MEASURE_TOUR_MIN=120`, `MEASURE_CROWD=10,25,50`) | `wasm-build/harness-out/measure-tab-memory-<tier>.json` | the tour ends within the tier budget (play/index.html `omwMemory`, provisional low 2048 / mid 3072 / high 4096 MB) and the last hour grows <= 50 MB/h (`MEASURE_SLOPE_MAX`); `crowd.mbPerPuppet` is the cost per visible player. Fill the table in server/README.md "Browser tab memory" |
| OT3-648 frame hitches while travelling | `MEASURE_ON=1 [MEASURE_TIER=low\|mid\|high] [MEASURE_NET_KBPS=20000 MEASURE_NET_RTT_MS=60] SCENARIOS="s850" ... run-harness.sh` (`MEASURE_NET=off` for the bare loopback; `MEASURE_PASSES=cold,warm`, `MEASURE_DOORS=10`, `MEASURE_CROWD_BOTS=30`, `MEASURE_ROUTE="x,y;..."`) | `wasm-build/harness-out/measure-hitches-<tier>-<kbps>kbps-<rtt>ms.json` | warm pass: no frame without the loading overlay over 250 ms and every door under 3 s (`MEASURE_MAX_FRAME_MS`, `MEASURE_MAX_DOOR_S`; provisional, from the ticket). Per pass and segment (route Seyda Neen to Balmora, doors, crowd): p50/p95/p99/max, frames over 100/250/500 ms, door seconds, and every frame over 100 ms with its causes (asset-fetch with URL/offset/bytes/ms, cell-crossing, door-load, teleport, actor-spawn, loading-screen). Publish in server/README.md next to the render-LOD costs |

The soak commands also take `--gates simRealMin=0.9,loopP99MaxMs=80` and `--dry-run` (prints every
command and touches nothing). `--netem "delay 75ms loss 2%"` or `SOAK_ENV="OMWMP_NET_DELAY_MS=150 OMWMP_NET_STALL=200/3.3"`
shapes the link of any soak. Each soak step directory also holds `db.before.json` / `db.after.json`
(`bots/db-probe.mjs`: file sizes, cell doc sizes, character counts).

## Limits worth knowing

- s470 slows the CPU only; the GPU is the box's. Under SwiftShader the figure is a floor. The number to publish
  comes from a real low-end laptop (`MEASURE_THROTTLE=1`).
- Packet loss on TCP is a retransmit stall in the harness (`src/net/netdelay.ts`), not dropped segments;
  `measure-loss.sh LINK=netem` drops real packets on the server's egress.
- s850 shapes the link with CDP on the page and on the streamfs worker (`netShaped` in the result says what took); its route is waypoints across the Ascadian Isles, not the road, and a stuck leg is a marked teleport.
- s471 does not cover levitation or combat (no scripted drive for them); its distances are read from the 10 Hz test mirrors.
- The "122 both = unreferenced scripts" check of OT3-440 (listing `runningScript()` ids per class) is not part of the census.
