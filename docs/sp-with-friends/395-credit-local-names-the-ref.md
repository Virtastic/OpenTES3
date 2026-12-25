# 395: the activator stage-local credit copied any same-named local (OT3-1782)

- **Where:** `server/tools/scan-quests.mjs` (`activatorCreditLocals`), `server/src/core/quests.ts` (`creditWants`,
  `creditLocals`, `noteOwnLocal`).
- **What:** finding 394 credited Sotha Sil's body `state` by NAME: party credit mirrored any `state` the writer set within
  the 5 s window (`LOCAL_CREDIT_MS`). `state` is a common local; A setting another object's `state` in that window
  (before or after the Journal) leaked that object's value onto the friend.
- **Who:** partied friends credited TR_SothaSil 50 or TR_ShowPower 90. **Severity:** low (narrow window, wrong local).
- **Fix:** with placed refs the scanner names the ref: `creditLocals` entries are `state@c:14127:1` and
  `poweron@c:24742:1` on retail (one ref each). The server matches a bare name (096: the speaker's local) or a
  `name@refKey` entry for that ref only.
- **Proof:** `questcredit.test.ts` (finding 395: two other refs' `state` around the stage stay the writer's) and
  `bodystatecredit394.test.ts` (scanner emits `state@<refKey>`), both failed first; tsc ok; Lua runner complete.
  Needs a peer (tier2) rebuild (tables + server); no engine rebake. Scenario s1702 (unrun, also covers 394).

## Sweep: stages whose writer sets its own local that another script reads

Retail, 3 ESMs, writer = stage `set` effect (script: attached objects; info: the speaker), reader = a script not attached
to that object reading `"<obj>".<local>`. In the table: `tr_sothasil 50 state`, `tr_showpower 90 poweron`. Still missing
(candidates; each needs a judgement whether a credited friend should get the writer's value -- e.g. a mercenary's
contract should not, the Telvanni monopoly votes probably should):

- bm_bearhunt1 45 active_bm_tracker1.state  writer=script:trackerscript cls=client readers=tracksound1script,tracksound2script readerCls=both
- bm_bearhunt1 60 active_bm_tracker1.state  writer=script:trackerscript cls=client readers=tracksound1script,tracksound2script readerCls=both
- bm_bearhunt1 70 active_bm_tracker1.state  writer=script:trackerscript cls=client readers=tracksound1script,tracksound2script readerCls=both
- bm_bearhunt1 80 active_bm_tracker1.state  writer=script:trackerscript cls=client readers=tracksound1script,tracksound2script readerCls=both
- bm_frostgiant1 1 bm_riekling_krish_uniqu.opendoor  writer=script:krishscript cls=client readers=karstaagdoor2script readerCls=client
- bm_smugglers 93 gualtierus spurius.fightmod  writer=info:make a deal:1016716040111612897 cls=- readers=smugscript readerCls=client
- bm_wildhunt 62 tharsten heart-fang2.fangtalk  writer=script:heartfanghuntscript cls=client readers=hircinechestscript readerCls=client
- bm_wildhunt 64 tharsten heart-fang2.fangtalk  writer=info:fight through:31349130311423327956 cls=- readers=hircinechestscript readerCls=client
- bm_wildhunt 65 tharsten heart-fang2.fangtalk  writer=info:greeting 1:1233013037240165527 cls=- readers=hircinechestscript readerCls=client
- bm_wildhunt 66 tharsten heart-fang2.fangtalk  writer=info:greeting 1:12211297551019628342 cls=- readers=hircinechestscript readerCls=client
- hr_stronghold 231 aryni orethi.agreedwife  writer=info:need wives:20973202501185130745 cls=- readers=strongholdwifeteleport,virasgulsscript readerCls=client
- hr_stronghold 232 fathusa girethi.agreedwife  writer=info:need wives:11617186981117310441 cls=- readers=strongholdwifeteleport,virasgulsscript readerCls=client
- ht_monopoly 31 brara morvayn.magemonopolyvote  writer=info:appeal to fairness:11379118941493716842 cls=- readers=countmonopolyvotes readerCls=client
- ht_monopoly 32 miner arobar.magemonopolyvote  writer=info:appeal to fairness:393430144115402295 cls=- readers=countmonopolyvotes readerCls=client
- ht_monopoly 33 garisa llethri.magemonopolyvote  writer=info:appeal to fairness:2587354591289514424 cls=- readers=countmonopolyvotes readerCls=client
- ht_monopoly 34 hlaren ramoran.magemonopolyvote  writer=info:appeal to fairness:12993130321037930670 cls=- readers=countmonopolyvotes readerCls=client
- merc_calvus 11 calvus horatius.contract_calvus  writer=info:available for hire:764412791127635506 cls=- readers=contract_calvus readerCls=client
- merc_calvus 1 calvus horatius.contract_calvus  writer=info:available for hire:180439746220217800 cls=- readers=contract_calvus readerCls=client
- ms_adulterer 110 taren andoren.walkstate  writer=info:greeting 1:1097399541851918776 cls=- readers=velnyawalkscript readerCls=client
- ms_adulterer 1 taren andoren.walkstate  writer=script:tarenscript cls=client readers=velnyawalkscript readerCls=client
- ms_adulterer 20 taren andoren.walkstate  writer=script:tarenscript cls=client readers=velnyawalkscript readerCls=client
- tr_bamz 50 fab_cent_fight_watcher.fight_state  writer=script:fab_cent_fight_watch cls=client readers=cent_fab_attack,fab_cent_attack,fab_cent_fight_die readerCls=world
- tr_champion 20 king hlaalu helseth.fightday  writer=info:fight my champion:110562582019886957 cls=- readers=barassscript readerCls=client
