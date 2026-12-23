# 2204: the leader had taken the guide before the friend's page was in the hall, and nobody asked the friend to follow

- **Where:** `offerFollow` in `server/src/core/social.ts`.
- **What:** two friends walk to the guild guide. The leader's computer is quick: in, one click, gone. The friend's page still loads the hall. When it is done the friend stands there alone, with no "Follow" card, and has to find out
  where the leader went. The same at a strider or a boat behind a door.
- **Why:** the card goes to party members who stand where the trip began, in the second it begins. For the server the friend was still in the street.
- **Who:** a party with one slow computer or line, at every guide. **Severity:** low to medium: nothing is lost, the evening stops.
- **Fix (OT3-3364, server):** whoever of the party comes to that place within the minute an offer lasts is asked then, once, at the same fare, with the same hours and landing. Not after leaving the party, and never a stranger. Every
  check of the answer is the old one.
- **The price:** a party member who was somewhere else and comes to the port in that minute by chance gets the card as well. They can say no.
- **Proof:** `server/test/latetoport2204.test.ts` on a real server, 300 ms, 1 s and 3 s late. Not played in a browser. **Needs:** a server rebuild only.
