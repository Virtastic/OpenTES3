# Hosted /mwdata from a bucket (OT3-44)

A new player pulls 0.3-0.95 GB of hosted game data. At 10 000 new players a month that is 3-9.5 TB
leaving the origin. v2 uses no Cloudflare, so the bulk bytes can move to an S3-compatible bucket (OVH
Object Storage) behind a configurable **data origin**. Everything below is code and config; nothing
here uploads anything until an operator runs it with real credentials.

## What moves and what stays

| path | where it is served |
|---|---|
| `/mwdata-manifest.json`, `/mwdata-mods.json` | always the origin, behind the account gate (`mayServe`) |
| `/mwdata/mods/**` | always the origin: mod files change under the same URL and revalidate |
| every other `/mwdata/**` file (the BSAs, ESMs, music, sound, video) | the data origin when `[content] dataOrigin` is set and answers; otherwise the origin |

The page learns the data origin from an `X-Mwdata-Origin` header on the manifest, probes it with a
one-byte `Range` read of the first file (206 within 4 s), and uses it only if that works. Any failure
(blocked, slow, 404, no CORS) logs `[mw] data origin ... unusable` and the boot continues same-origin.
The browser's persistent chunk cache (OPFS) is keyed by the **same-origin** URL either way, so moving
the library to or from the bucket never re-downloads what a player already has. (A separate host
alone would have killed that cache; `StreamFS.mount(..., canon)` is why it does not.)

## Operator steps

1. **Bucket.** Create a bucket in OVH Object Storage (S3 API) in the same region as the VPS. Make
   its objects publicly readable (see "Account gate" below for what that means), or put the Caddy
   data host in front (step 4) and keep the bucket private to it.
2. **CORS.** The page is cross-origin isolated (COEP `require-corp`), so cross-origin reads must be
   CORS requests. Generate the rules and apply them with your S3 tooling (`aws s3api
   put-bucket-cors --bucket B --cors-configuration file://cors.json --endpoint-url ...`):
   `node server/tools/mwdata-upload.mjs --print-cors https://play.opentes3.com > cors.json`.
   It allows GET/HEAD from the exact page origin, allows `Range`, `If-Range`, `If-None-Match`, and
   exposes `Content-Range`, `Content-Length`, `Accept-Ranges`, `ETag`.
3. **Upload** (dry run first; it sends nothing):
   ```
   node server/tools/mwdata-upload.mjs --dir '<Data Files>' --bucket B \
        --endpoint https://s3.gra.io.cloud.ovh.net --region gra --prefix mwdata
   S3_ACCESS_KEY_ID=... S3_SECRET_ACCESS_KEY=... node server/tools/mwdata-upload.mjs ... --yes
   ```
   Keys are `<prefix>/<path>`, the manifest's paths. Each object gets
   `Cache-Control: public, max-age=31536000, immutable` and `x-amz-meta-v` (the size.mtime tag the page
   puts in `?v=`). A re-run HEADs every object and uploads only what changed. The folder walk matches
   the manifest's (dot-folders and `mods/` skipped). Credentials come from the environment only.
4. **Data host** (optional but usual). A bucket cannot reliably set `Vary: Origin` or
   `Cross-Origin-Resource-Policy`. `deploy/edge/mwdata-origin.caddy` is a Caddy site block that
   proxies a host such as `data.opentes3.com` to the bucket and adds CORS, CORP `cross-origin`,
   `Vary: Origin` and immutable caching; Range passes through. A pull-through CDN in front of that
   host must cache by full URL (the `?v=` is part of the key) and forward those headers.
5. **Turn it on.** In the server's `config.toml`: `[content]` `dataOrigin = "https://data.opentes3.com"`
   (an origin only: no path, https unless loopback). It is read per request: the next manifest
   carries the header. Turn it off by setting `""` or removing the line.
6. **Measure** against the live host, with a verified-account cookie:
   `node server/tools/mwdata-bench.mjs --base https://play.opentes3.com --cookie '...' --clients 20 --json out.json`
   Add `--data-base https://data.opentes3.com` to take the manifest from the gated origin and read the
   chunks from the data host, as the page does (the cookie goes only to `--base`). Acceptance: PASS, and the origin access log shows no `/mwdata/` bytes
   for a verified account's boot; 2 MB Range chunks and the OPFS cache still work (`__streamfsStats`).

## Account gate (read before step 1)

The original design refused unverified requests at the edge Worker (HMAC cookie). With a plain
public bucket the **manifest is still gated** (an unverified account gets 404 and never learns the
file list), but an object URL is readable by anyone who guesses it. Retail Morrowind files are
distributed to verified owners only (docs/LEGAL.md), so this is a decision for the maintainer, not
a default. Options, in order of safety: keep the bucket private behind the Caddy data host and add a
`forward_auth` to the gateway (not built); sign short-lived URLs (not built, and it breaks the
persistent cache key unless `canon` is used, which it is); or accept obscurity (not recommended).
Until that is decided, leave `dataOrigin` empty: the config check (`server/src/configcheck.ts`, rule
`content.data_origin`, OT3-586) reports a non-empty value as an ERROR for the production profile and a
WARN for a playtest, so `deploy-compose.sh` stops on it.

## Config and code map

- `server/src/net/data-origin.ts`: parse/validate `dataOrigin`, object keys, URLs, bucket CORS, edge headers.
- `server/src/net/mwdata-routes.ts`: `X-Mwdata-Origin` on the manifest (and its 304).
- `play/index.html`, `play/streamfs.js`: header, probe, same-origin fallback, same-origin cache key.
- `server/tools/mwdata-upload.mjs`: dry-run-by-default uploader (SigV4, streamed, skips current objects).
- `server/test/data-origin.test.ts`: unit tests, including the uploader against a local fake bucket.
