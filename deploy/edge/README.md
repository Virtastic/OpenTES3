# Edge config for play.opentes3.com (OT3-93)

v2 is served at **https://play.opentes3.com** (game, front page, sign-in). The bare
**opentes3.com** (and www) 301-redirects there, keeping path and query. There is no CDN:
the shared edge Caddy (`nl-caddy`) terminates TLS with its own automatic certificates and
proxies to the v2 engine container, next to the v1 `morrowind.virtastic.app` site.

`opentes3.caddy` is the site config. Nothing in the repo applies it; the steps below are manual.

## Maintainer steps

1. **DNS** at the opentes3.com registrar/DNS host (not Cloudflare-proxied; plain DNS):
   - `play.opentes3.com` A -> the box's IPv4, AAAA -> its IPv6 (only if nl-caddy is reachable on IPv6)
   - `opentes3.com` A/AAAA -> the same addresses
   - `www.opentes3.com` CNAME -> `opentes3.com` (optional; drop it from the site block if unused)
   - Remove any old records for these names (e.g. Cloudflare-proxied ones) and lower TTL first if changing.
2. **v2 container on nl-caddy's network**: the v2 engine container must be attached to the docker
   network nl-caddy uses (the v1 one is `nostalgia`), and its name must match `OPENTES3_UPSTREAM`
   (default `opentes3:8080`). Its own `MP_UPSTREAM` must name the v2 gateway container.
3. **Add the site to nl-caddy**: copy `opentes3.caddy` next to its Caddyfile and add
   `import opentes3.caddy` (or paste the blocks), set `OPENTES3_UPSTREAM` if not the default,
   then `caddy validate` and `caddy reload` (reload, not restart, so v1 players are not dropped).
   Ports 80 and 443 must reach nl-caddy for the ACME challenge. Check the certificates issued
   (`docker logs nl-caddy | grep -i certificate`).
4. **Gateway config** (`config.toml` on the v2 server): `[locker] hosts` must include
   `play.opentes3.com` (the default now lists it), and `[auth] returnUrl` should be empty
   (derived from the request origin) or `https://play.opentes3.com/`, never the bare apex.
5. **OAuth redirect URIs**:
   - Google Cloud Console -> Credentials -> the OAuth client: add authorized redirect URI
     `https://play.opentes3.com/auth/google/callback` (and JavaScript origin `https://play.opentes3.com`).
   - Discord Developer Portal -> the application -> OAuth2 -> Redirects: add
     `https://play.opentes3.com/auth/discord/callback`.
   - In the v2 `config.toml`, `[auth.google].redirectUri` and `[auth.discord].redirectUri` must
     include those URIs. They may list several (space/comma separated, OT3-96); the server picks
     the one matching the request origin, so keep any old one alongside while migrating.
6. **Deploy gate**: in `ci/jenkins/config.env` set `SMOKE_URL=https://play.opentes3.com`,
   `PUBLIC_HOST=play.opentes3.com`, `APEX_HOST=opentes3.com`. Check by hand once:
   `ci/jenkins/host-gate.sh play.opentes3.com opentes3.com`.
