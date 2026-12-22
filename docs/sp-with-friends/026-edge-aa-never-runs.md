# 026: Edge anti-aliasing never runs: every live client fails to parse edgeaa.omwfx at line 1

| | |
|---|---|
| Category | graphics; live player trouble (release 3c log read) |
| Severity | medium: the whole default game (WebGL2 and WebGPU) has no anti-aliasing at all. OT3-1068 shipped the pass to fix exactly that, and it has never run for anyone. No crash and no gameplay effect: jagged edges everywhere, the problem OT3-1068 was opened for |
| Who | every player, every boot, with `[Post Processing] edge antialiasing` on (the default) |
| Status | fixed, unbaked (e0a2ba654: engine rebake, C++) |
| Ticket | OT3-1063 (queue item 3: the live logs); the feature is OT3-1068 |

## Where

- `openmw/components/fx/lexer.cpp` `Lexer::scanToken`: the tokenizer the technique parser (`Fx::Technique::parse`)
  uses for everything outside a shader's body.
- `openmw/files/data/shaders/edgeaa.omwfx` (and its packed copy `fsroot/resources/vfs/shaders/edgeaa.omwfx`): opens
  with the project's licence header, two `//` lines.

## What the live log shows

Release 3c (engine `7b1f2acfa470`), `docker logs opentes3-mp` 10:09-12:10 UTC 2026-12-01, the clients' forwarded
engine log. Every boot that forwarded its engine start logged:

```
[14:05:26.723 E] Failed parsing technique 'edgeaa' Line 1 Col 0. unexpected token </>
```

(sessions hzggteb9 11:05, oca5m24b 11:39, 3ce8uxeb 11:47; Apple M1 and M5). No other technique fails.

## Root cause

The fx lexer skipped comments only in `jump()`, which takes a shader block's body whole. `scanToken`, which reads
everything between and inside the other blocks (uniforms, samplers, the `technique` block, block headers), knew
whitespace and tokens only: a `/` hit `default: error("unexpected token <...>")`. So a technique file can have no
comment outside a shader body.

The other shipped techniques never met it by luck: their repo copies carry the "Modified by Virtastic" header too
(`adjustments.omwfx`, `bloomlinear.omwfx` would fail the same way), but the engine loads the hand-kept `fsroot` mirror,
whose copies of those have no header. `edgeaa.omwfx` is new (OT3-1068), so its fsroot copy is the repo file, header
and all (`edgeaa.test.ts` even asserts the two are alike). The technique was marked invalid and `loadChain` went on
without it. OT3-1068's tests read the shader and the engine as source, and s1068 (MEASURE_ON) was never run, so
nothing compiled the file through the real lexer before release.

## Fix (e0a2ba654)

`scanToken` skips `// ...` to the end of the line and `/* ... */` (counting the lines inside it; an unterminated one
is an error) before it reads a token, wherever the parser meets them. A lone `/` is still "unexpected token". Nothing
else in the grammar uses `/`, so no valid technique parses differently. The shader file is unchanged (the licence
header stays).

## Proof

- `server/test/fxlexer.test.ts` (3/0) compiles the real `lexer.cpp` on the host and walks every shipped `.omwfx`
  in both trees the way `Technique::parse` does (a shader body through `jump()`, block headers, every other token
  scanned), plus comments before, between and inside blocks, a lone `/`, an unterminated comment and the line count
  after a block comment. On the old lexer all three fail: `edgeaa.omwfx` (both copies), `adjustments.omwfx` and
  `bloomlinear.omwfx` (repo copies) at "Line 1 Col 0. unexpected token </>", as on the live clients.
- After the bake: the boot log has `[pp] edge antialiasing on` and no "Failed parsing technique"; s1068 (OT3-1068's
  measure scenario) can then show the pass working.

## Rebake

Engine (C++ `components/fx`). The peer image carries the same engine but does not render.
