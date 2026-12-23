# 2131: the dashboard said that nobody was ever turned away at the sign-in

- **Where:** `server/web/app.js` `pageSignups`; `server/src/server.ts` `signups`; `server/src/net/admin/routes.ts`.
- **What:** "Sign-ups refused since ..." asked the world. Sign-ups are refused in the front door (`server/src/auth/routes.ts`, `fail`), another process with its own
  counters, so on the live layout the three numbers are always 0. The two reasons that matter on an invite-only server, no or a wrong code and too many codes tried,
  were not in the list at all.
- **How to reproduce:** gateway and world as they run live; sign in with a wrong code; open Signups & abuse.
- **Who:** the operator, on the evening when many people come with a code and somebody asks "why can't I get in?". **Severity:** high for that
  evening, nothing for the game. The live build 8093645c has it.
- **Fix (OT3-3241, server and dashboard page):** a route of its own, `GET /admin/api/signups/refused`, answered by the process the page came from (front door
  live, the one server otherwise), with all five reasons. The world no longer answers a number it cannot know.
- **Proof:** `server/test/turnedaway2131.test.ts`, with a front door and a world side by side (red with the old page). In a test both share one process and so one
  set of counters: that the front door's own number is shown follows from which of the two is asked, which the test checks.
