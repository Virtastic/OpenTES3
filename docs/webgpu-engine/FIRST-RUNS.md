# The first runs, in order

Written on 24 December 2026. **Nothing of the new path has run yet, and no compiler for the browser has seen it (still so on 25 December).** One switch at a time, so that the first fault has one
possible cause. Limits and reasons: [`GATE-STEP1.md`](GATE-STEP1.md). Switches: the table in [`PLAN.md`](PLAN.md). Nothing here is on for players.

| | run | what is looked at | go on when |
|---|---|---|---|
| 1 | `bash wasm-build/wgen-compile.sh` | its table | the last line is "all compiled" |
| 2a | `wgen-evening.sh compile ready shaders`, then the played card and naga (below) | every shader copy of THIS bake goes through naga; the device code runs against a card that is only played | nothing failed and nothing was skipped |
| 2b | `wgen-evening.sh bake`, its output kept | the link is new here too: names that are declared and nowhere written (below) | engine and peer exist, and no name is missing |
| 3 | **no switch**: `wgen-evening.sh ceiling` | today's path draws as before; `S2581 decides`: what step 1 can save at all | it ran on WebGPU. A bad ceiling stops the gate, not the pictures |
| 4 | **`?wgen=1` alone**, the first picture; Balmora with and without is among the places: `wgen-evening.sh check pictures` | `differ=0` with 1000 or more compared; pictures old against new in all places; `on`, `draws` above 0, `missing` 0, `skipped` not growing | no patch that nobody can explain |
| 5 | **`&wgenground=1`**: `wgen-evening.sh parts` (first half) | seams between pieces of land, paths and field edges (several layers), the far land; `ground` above 0 | the same picture |
| 6 | **`&wgencut=1`** beside it: the second half of `parts` | leaves, fences, banners: their edges near and far; holes that are closed or edges that shimmer | the same picture |
| 7 | **`&wglampshadow=2`**, by hand, in Balmora's Mages Guild and a tavern | NOT the same picture: lamps throw shadows now. Shadows that stand still, start at the thing's foot, no stripes on floors; `lampShadows.waiting` goes to 0 | it is right to the eye; whether players get it is the maintainer's word |
| 8 | **`&wgenshadow=1`** without 5 to 7: `wgen-evening.sh casters` | the shadows of houses at noon while turning; `sun.missing` 0, `sun.old` 0 after the first seconds; the line `S2581 door`, clear and in rain | the same picture, and "more" is faster than "on" |
| 9 | all that passed, together, by hand, then `wgen-evening.sh gate` for the night | the table at the top of `GATE-STEP1.md` | the numbers go to the maintainer |

Steps 5 to 7 bring no number for the gate. When the evening gets short they wait, and 8 comes right after 4: the sun's casters may decide whether step 1 is worth it.
**The release's mend of the WebGPU crash of 25 December is on this branch: `fadaed812`, which is `58edf8bd4` unchanged (OT3-3505).** An older commit of the branch must not be played with effects switched
off and on or Quality changed: it writes through a place that is gone. It is proven without `?wgprepare`, which can hide the crash, and has not run here yet. The rest of the branch was read for the same fault
(an address kept over a program link that is skipped): the new path keeps none, it reads StateSets and copies values.

**Step 1, when a file does not compile.** The script goes on to the last file, so wait for the whole table, then read `compile-<commit>.log` beside it. Mend headers first: one error in a header stands under every
file that includes it. `died` is no error of the file (memory, network for the port): start the script again, it goes on. `the tools do not work here` says nothing about our files. Mend everything the table
names in one go, one commit a part, and run it again: a new commit has a new table, from the first file on. Two errors that this machine's compilers do not see: `uint64_t` and `size_t` are two types there
(`std::min` of one of each), and a standard header that only came through another. If the table is not clean after two rounds, that is the evening: the branch waits and `ot3-january` goes on without it.

**Step 2a, the played card and naga.** Between two calls of the evening script (while it runs, `QUIET` is there and tests wait), in its tree:
```
cd server && OMW_WEBGPU_INCLUDE=$HOME/opentes3-work/syn-inc/webgpu-include ~/opentes3-work/bin/room.sh 3 -- npx tsx --test --test-concurrency=2 test/webgpu-gen*.test.ts
```
`skipped` has to be 0: without the baked modules, naga or `webgpu.h` the very tests that count here pass by themselves. A red one here costs minutes, the same fault in the bake an hour.

**Step 2b, the link.** `link-openmw.sh` links with `-sERROR_ON_UNDEFINED_SYMBOLS=0`: a name that is written nowhere does NOT stop the bake. It is a warning, and the page stops when the name is first called.
The bake's output cannot rule it out: BuildKit cuts a step's log at 2 MB, and the link comes after all the compiling. A line `undefined symbol` in it is a finding, whatever the name; none proves nothing. So
the finished loader is asked, and first it is learned what to ask for (**not tried yet**):
1. A control with one name left out on purpose, before the bake, with the link's own flags:
```
docker run --rm --entrypoint bash openmw-builder64:1 -c 'cd /tmp && echo "extern \"C\" void omwLeftOut(); int main() { omwLeftOut(); }" > a.cpp &&
  em++ -m64 -pthread -fwasm-exceptions -O3 -sASSERTIONS=0 -sERROR_ON_UNDEFINED_SYMBOLS=0 -sENVIRONMENT=web,worker a.cpp -o a.js; grep -o ".\{0,80\}omwLeftOut.\{0,80\}" a.js; grep -c "missing function" a.js'
```
   It has to warn, and to show how the loader names what is missing. If the last number is 0, `missing function` is the wrong text: take the one that the line before it shows.
2. The same text in the engine (its loader lies under `/srv/e/<hash>/`), and in the engine of `ot3-january` or the release beside it:
```
docker run --rm --entrypoint sh <engine> -c 'grep -o "missing function[: A-Za-z0-9_$]*" /srv/e/*/openmw.js | sort -u'
```
   Go on when the new engine names nothing that the other one does not. A 0 without the control says nothing.

Whoever keeps the bake's output with `| tee bake.log` needs `set -o pipefail`, or a failed bake looks like a good one.

By hand: `?renderer=webgpu&wgen=1&...`, then `__omwWgenShow = false` and `true` in the console changes between old and new on the same spot; numbers in `__omwWgen`.
Compare pictures only with the old path of the same image: `ot3-january` has more than a hundred commits that this branch has not.

**This ends the evening at once.** Write down the step and the line, mend, and begin again at 1 with the new commit:

1. A file that does not compile or a bake that does not link. The branch stays away from `ot3-january`.
2. Anything wrong **without a switch**: another picture than the last release, slower, or WebGL 2 where WebGPU was asked for. That is the only fault here that would reach players.
3. `differ` above 0 in the check: the new path draws with other materials, and its pictures and numbers mean nothing.
4. The page loses the graphics device, or the browser refuses a frame (lines that begin with `[gpu] error type=`), with any switch: one such frame is one too many.
5. Whole houses that are missing or drawn twice, or a group that stays claimed and is not drawn (`missing` above 0 for more than a moment).
6. Less than 16 GB of disk free, or somebody else needs the machine: the script stops by itself.

**This does not end it:** `why` says something for a moment (the old path draws then); `[gpu] wgen: stays on the old path: ...` (a shape that the new path does not know: count
them, they are lost gain); `a hook is missing` (the picture is right; note the number behind `why=`); a part of 5 to 8 that fails while `?wgen=1` alone is good: leave that part out and go on.

## What the first evening said (26 December 2026, 00:08 to 00:46 UTC, engine of `e185211aa`, with the asset pack)

**Steps 1 to 3 are done, step 4 stopped at the check. There is no picture of the new path yet.** The bake names no missing function (the control of 2b does), and without a switch the page runs on WebGPU with no error.

| Balmora street | cull + draw | solid statics, main view, at most | with the sun's maps | rows apart | |
|---|---|---|---|---|---|
| low, first | 8.50 ms | 1.53 ms, 18.1 % | 18.1 % | 21.3 % | says nothing |
| low, second | 9.55 ms | 0.96 ms, 10.1 % | 10.1 % | 2.4 % | cannot reach 25 % |
| mid | 14.87 ms | 1.73 ms, 11.7 % | 11.7 % | 6.5 % | cannot reach 25 % |
| high, first | 16.64 ms | 1.88 ms, 11.3 % | 22.7 % | 7.0 % | too near to say with the casters |
| high, second | 16.37 ms | 2.59 ms, 15.9 % | 21.6 % | 4.3 % | too near to say with the casters |

The new path's own work is not in these. Loose things, lamps and containers are not in the milliseconds either, and step 1 takes those that stand still. At the price of a solid static
they would bring the main view to about 19 % on low, 22 % on mid and 23 % on high: an estimate, nobody measured it, and still under 25 %.

**The check:** low 246,920 draws compared, 0 differ. Mid 245,176 compared, 7,088 differ, all by the shader: the new path's plain solid one, where today draws an alpha test. Suspected and not shown: the check
knew its shapes by address and took a new shape for a dead one. `85a2f6f1f` counts such draws apart (`reused`) and names a living shape that differs, so the next run on mid tells which it was.
