# 1253: coming back with the other sign-in looked like lost characters

- **Where:** `server/src/auth/routes.ts` (callback), `server/web/play.js`.
- **What:** an account belongs to the sign-in that made it. A player who made theirs with Google and pressed "Discord"
  weeks later, with the same verified e-mail address at both, was a stranger. On an invite-only server they were
  refused for having no invite code, which they had used long ago. On an open server (or through the invite link) they
  got a second account without a word: an empty character list.
- **Who:** returning players. **Severity:** medium (nothing is lost, but it looks as if everything is). Not counted
  live: the log does not name the provider of a refused sign-in, and no address showed both.
- **Fix (OT3-2339):** when a new sign-in proves an e-mail address that a provider also verified for an existing account,
  the page says which sign-in made that account, and offers "Make a second account" for whoever wants one, behind the
  same invite code and limits as any new account. Nobody is signed in by e-mail address (H6 stands), and an address
  somebody only typed in is never used. Where the two addresses differ the server cannot know; the refusal for a
  missing code now says "Played here before? That was another account: use the sign-in you started with."
- **Proof:** `auth.test.ts` (invite-only and open sign-up, both failing before), `signindoor.test.ts`. Server rebuild only.
