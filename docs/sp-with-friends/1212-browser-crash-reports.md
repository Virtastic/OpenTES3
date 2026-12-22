# 1212: the browser knows why a page died, and nobody asked

**Status:** fixed, not deployed (`deploy/Caddyfile` in the next engine image, `server/src/net/http.ts` with a server rebuild).
OT3-2317.

**What was missing:** finding 1211's mark says that a page was killed, not why, and only if the player comes back. Chrome and
Edge post a crash report with the reason (`oom`, `unresponsive`, none for any other crash) to the address the page names in a
`Reporting-Endpoints` header. No page named one.

**Fix:** the pages name `/clientlog`, on the site itself. The server turns each crash report into one line,
`[crash] reason=... hidden=... ago=... browser=Chrome/159`, under the same limits as every other line there. It does not log the page's
address or the browser's whole name, and drops every other kind of report.

**Proof:** `server/test/crashreport1212.test.ts` (failed before). The report's shape is the one Chromium 159 sent to a local https page
with this header after its process was crashed. The two reasons are from the specification: neither an out-of-memory kill nor an
unresponsive close was produced here. Firefox and Safari send no crash reports. Over plain http nothing is sent.
