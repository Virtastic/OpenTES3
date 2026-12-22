# 1252: the invite limit turns invited guests away when many come at once

- **Where:** `server/src/auth/invite.ts`: five codes per address (then one every 12 minutes), 20 codes an hour for the
  whole server. Every code counts, right or wrong.
- **What:** on an invite-only server the 21st new player within an hour is told that their code was not checked and to
  wait, with the right code in hand. Of 200 invited people at once 20 get in; after that three more in each ten
  minutes. A server with open sign-up takes all 200 (about 5 s). Returning players are never held up.
- **Also:** four connections with five wrong codes each use up the hour for everybody, and can go on doing so. A code
  refused by the limit of the whole server still costs its sender one of their own five.
- **Is the ceiling needed?** A generated code is 12 characters out of 31 (about 59 bits). At a thousand wrong codes an
  hour the chance of a hit in a year is about one in ninety billion; the five per address do not change that either.
  Both limits matter only for a short code written into the config by hand.
- **Who:** every new player on the night of a release. **Severity:** high. Not met live so far (at most 19 refused
  sign-ins in a day; the 7 locked tries were all the limit per address).
- **State (OT3-2331):** the limits are the maintainer's to change. Prepared, not merged, on branch
  `ot3-fan-b3-signin-invitelimit`: a right code does not count, a code that was not compared costs nothing, wrong ones
  are held to 20 per address (then one every three minutes) and 600 an hour for the server.
- **Proof:** `signinrush.test.ts` holds today's numbers: 200 of 200 (open), 20 of 200 (invite-only), and for a party of
  12 behind one address 5 in the first minute (`[limits] loginPerMinPerIp`), the others told to wait a minute.
