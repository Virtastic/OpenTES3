# What waits for a laptop with an integrated GPU

Nothing here has run. The harness machine has a desktop card; computed milliseconds are a minimum, not a measurement.
Each row is a pair of the same run, with and without. Plugged in, nothing else running, `HARNESS_LANES=1 HARNESS_RETRY=0`.
"GPU" is the `gpuMs` of the run's lines.

| run | what it decides | computed for a UHD 620, 1080p |
|---|---|---|
| s2097 as it is | whether low holds 30 fps there at all | ground and objects about 6 ms a full screen, 9 with overdraw; water over half the screen 6 ms, 19 in rain |
| s2097 `MEASURE_LOW_WEATHER=rain`, `MEASURE_AB_QUERY='rainlite=1'` | the cheaper rain (OT3-2503) | |
| s2097 `MEASURE_AB_QUERY='watercut=1'`, `'shore=1'` | water savings and the shore on low (OT3-2486, 2489) | |
| s2097 `MEASURE_LOW_PITCH=60`, `MEASURE_AB_QUERY='grain=1'` against `'grain=0'` | the fine grain on low (OT3-2213) | 0.3 to 0.5 ms (its author, indoors) |
| s2581 `MEASURE_TIER=low` (off,on,on,off) | whether the new path may be on for low: GPU time not over today's, no view slower. A build with findings 1320 to 1322 and 1422 (`5d7a666c6`), as for the gate (GATE-STEP1.md) | after the WGSL is there (OT3-2584) |
