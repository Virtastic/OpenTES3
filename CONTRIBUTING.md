# Contributing

Thanks for your interest in OpenTES3!

## Bugs & ideas

- **Bug reports** → [Issues](https://github.com/Virtastic/OpenTES3/issues).
  Use the bug template — browser, GPU, and the URL/flags you ran with matter a
  lot here (desktop Chrome/Edge 133+ and Firefox 134+ are supported; Safari and
  mobile are not).
- **Questions & discussion** → [Discussions](https://github.com/Virtastic/OpenTES3/discussions).

## Pull requests

PRs are welcome. A few ground rules:

- Supported targets are **desktop Chrome/Edge 133+ and Firefox 134+**; changes
  for Safari or mobile are out of scope unless they carry zero risk to the
  desktop path.
- Engine changes must be gated `#ifdef __EMSCRIPTEN__` (C++) or `#if @useGLES`
  (GLSL) so the desktop OpenMW code path stays byte-for-byte intact — see
  [`WASM_ADAPTATIONS.md`](WASM_ADAPTATIONS.md) for the house style.
- By contributing you agree your work is licensed under the license of the files
  you change: **AGPL-3.0-or-later** in `server/` (except the few files whose header
  says GPL-3.0-or-later), **GPL-3.0-or-later** everywhere else, with the additional
  terms in [`NOTICE`](NOTICE).
- Build instructions are in the [README](README.md). A PR that can't be built
  isn't dead on arrival — CI/deploy runs are maintainer-only, so a maintainer
  will build and test your change.
- The multiplayer server (`server/`) is TypeScript on Node and, unlike the
  engine, is quick to work on — no Emscripten toolchain needed:

  ```bash
  cd server && npm install && npx tsc --noEmit && npm test
  ```

  Changes there are expected to come with a test. The suite is fast and runs on
  plain `node --test`; anything touching authority, per-account isolation or the
  protocol needs one, because those are the places where a bug is a security
  bug rather than a glitch.

## What maintainers handle

Deployment (opentes3.com), release publishing, and CI on the
self-hosted runner are maintainer-only for security reasons.
