# 023: A new account's sale to a merchant is refused with "That cannot be moved directly."

| | |
|---|---|
| Category | economy and merchants; new accounts (containment); messages |
| Severity | medium: a new player cannot sell anything on their first day (finding 009, OT3-1102, a decision) and is not told why. Live, a player retried the same sale five times at two merchants |
| Who | every new account (its first 24 hours) and every account under a moderator review, at every merchant, and when dropping or mailing items |
| Status | fixed, unbaked: ed4ba8f96 (branch ot3-fan-sp1063i). Engine rebake (client Lua strings) and the page (play/l10n.js) |
| Ticket | OT3-1063 (live log of release 3c). The rule itself is OT3-1102 (finding 009, DECISION) |

## Where

- `server/src/core/worldstate.ts` `containerOp`: a put into a SHARED row (a merchant's stock) by a contained
  account is refused with reason `contained` and logged as `contain.put_refused`.
- `openmw/files/data/scripts/mp/objects.lua` (the container op reply): `contained` maps to
  `cl.container.contained`, which was "That cannot be moved directly."
- `server/src/l10n/en.json`: `cl.drop.contained` ("...cannot place items in a shared world right now") and
  `cl.mail.fail.contained` ("...cannot send items right now") did not say why either. The two trade refusals
  already did: "(a new account's first day, or a moderator review)".

## What happened live (release 3c, 2026-12-01, `docker logs opentes3-mp`)

- SaintVeloth (account `outlander-eca886`, a new account with 4 gold) was refused 26 puts in about 40 minutes:
  - 11:06-11:07 in Seyda Neen (Arrille's): a silverware cup, a book, a candle;
  - 11:39-11:42: a scroll of Divine Intervention three times at the Balmora Mages Guild, then Almsivi
    Intervention, a panacea and Icarian Flight, then Divine Intervention again at Ra'Virr's;
  - 11:45 at Ra'Virr's: about 20 items at once (the chargen dagger, plates, cups, soul gems, scrolls), and
    one `world.merchant_gold_refused` (exceeds_sold: the merchant's payment for the refused sale).
- A second account joined from the same address at 11:39 (WHEEZYOUTTAHERE, in character creation): two friends
  playing together, which is exactly this ticket's case.
- Each refusal said only "That cannot be moved directly." The item comes back to the pack (objects.lua, OT3-278),
  so nothing was lost, but nothing explained the rule.

## Root cause

The containment refusal for a container op reused a generic string written for something else (a direct move),
while the trade refusals named their reason.

## Fix (ed4ba8f96)

- `cl.container.contained`: "Your account cannot sell or give items for now (a new account's first day, or a
  moderator review). The item stays with you."
- `cl.drop.contained` and `cl.mail.fail.contained` name the same reason.
- en.json is the source; strings.lua, play/l10n.js and server/web/l10n.js regenerated (`tools/gen-l10n.ts`).
  fr and de have no translation of these keys (they fall back to English, as before).

## Proof

- `server/test/l10n.test.ts` 9/0: "finding 023: every containment refusal names its reason" (every `*.contained`
  key). It fails on the old strings. hud874 3/0, Lua runner 3920/0.

## Not changed

- Whether a new account may sell at all: the maintainer's decision in OT3-1102 (finding 009). The live log is
  fresh evidence for it: on its first day a new player could not sell even its starting dagger, and had 4 gold.
