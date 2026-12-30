// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3418: THE WAYS THE PLANNER DOES NOT FIND, read by hand in the retail lines and scripts. quest-plans.mjs takes one
// speaker, one man and the shortest way; these stages want a woman, a bribe, a price on the head, somebody who is not
// liked, somebody dead early, a guard without a name, or a question asked a second time. `quest-plans.mjs --hand`
// makes the plans, and only these: the other modes are as they were.
//
// Record ids, line ids and choice numbers only. Where somebody stands is looked up in the data, and a way whose line is
// missing, is another speaker's, or does not write its stage is not made but named (`missing`).
//
// `needs`: 'woman' or 'bribe'. No command of the browser runner makes its character a woman, and none presses the bribe in
// the Persuasion box: s710 blocks such a plan and says so. The model (bots/questmodel.ts) plays them.
// `bounty`: the price on the head, set after the deaths of the step. `cast`: the spell put on the owner of the script.
//
// What a character already has on the way is a seam (`journal` of the quest itself: the stage before is played by the
// quest's own plan).

const j = (quest, value) => ({ k: 'journal', quest, value });
const item = (id, n = 1) => ({ k: 'item', id, n });
const member = (id, rank = 1) => ({ k: 'faction', id, rank });
const liked = (npc, value) => ({ k: 'disposition', npc, value });
const dead = (npc) => ({ k: 'dead', npc });
/** A talk: the stage its last line writes, who, the topic (null: the greeting), the line, the answers [number, line]. */
const talk = (stage, npc, topic, line, choices = [], seams = [], more = {}) => ({ act: 'talk', stage, npc, topic, line, choices, seams, ...more });

const HORTATOR = 'telvanni hortator', INCARNATE = j('a2_6_incarnate', 50);
const sadrith = (stage, n, line) => ({ quest: 'town_sadrith', stage, steps: [
  talk(stage, 'angaredhel', 'work', '2132219571122579920', [[3, '9713105022672519536'], [n, line]], [j('town_sadrith', 35), item("bk_uleni's_papers")])] });

export const HAND_WAYS = [
  // Six stages only a woman is given.
  { quest: 'b7_aryonhort', stage: 50, needs: 'woman', steps: [
    talk(50, 'aryon', HORTATOR, '1912932156604710196', [[2, '20411115782606626116']], [INCARNATE])] },
  { quest: 'b7_drathahort', stage: 50, needs: 'woman', steps: [
    talk(5, 'raven omayn', HORTATOR, '2150930643157923575', [[2, '3077210814724120539']], [INCARNATE]),
    talk(50, 'dratha', HORTATOR, '30914210303075015464')] },
  { quest: 'hh_disguisedarmor', stage: 11, needs: 'woman', steps: [
    talk(11, 'nileno dorvayn', 'say that again', '756310263772131418', [[1, '19821293371703031681']], [member('hlaalu')])] },
  { quest: 'mv_victimromance', stage: 110, needs: 'woman', steps: [
    talk(10, 'maurrie aurmine', null, '21922250931343914764'),
    talk(20, 'maurrie aurmine', 'bandit nearby', '3081131253116599307'),
    talk(40, 'maurrie aurmine', "maurrie's jewels", '31393271201148415693', [[1, '3246023492512728471']]),
    talk(60, 'nelos onmar', "maurrie's glove", '2330831989973316120'),
    talk(100, 'maurrie aurmine', 'note from nelos', '2829522118217825567'),
    talk(110, 'barnand erelie', 'maurrie aurmine', '482124058322145462')] },
  // Whoever he likes less than 40 (a new character stands at 45).
  { quest: 'b7_baladashort', stage: 30, steps: [
    talk(30, 'baladas demnevanni', HORTATOR, '1869485903228031883', [[2, '21981902582582239']], [INCARNATE, liked('baladas demnevanni', -30)])] },
  // The key bought from the servant; and given back to his master.
  { quest: 'tg_manorkey', stage: 50, needs: 'bribe', steps: [
    talk(10, 'habasi', 'nerano manor', '22041254742844331183', [], [member('thieves guild')]),
    talk(30, 'sovor trandel', 'nerano manor', '2113329412389429573', [], [liked('sovor trandel', 70)]),
    talk(50, 'sovor trandel', 'bribe success', '224091285626087204')] },
  { quest: 'tg_manorkey', stage: 70, steps: [
    talk(10, 'habasi', 'nerano manor', '22041254742844331183', [], [member('thieves guild')]),
    talk(70, 'ondres nerano', 'sovor trandel', '25761123232711720371', [[3, '2557946932006426333'], [1, '14843235153159213783']], [j('tg_manorkey', 50), item('key_neranomanor')])] },
  // The five in the Council Club, by somebody who is looked for: without a price on the head the line before this one is said (35), and
  // from 1000 on he greets nobody ("Goodbye", no topic).
  { quest: 'town_balmora', stage: 30, steps: [
    talk(30, 'larrius varro', 'work', '234153887565011361', [], ['vadusa sathryon', 'marasa aren', 'madrale thirith', 'sovor trandel', 'thanelen velas'].map(dead), { bounty: 40 })] },
  { quest: 'fg_duniraisupply', stage: 100, steps: [
    talk(10, 'hrundi', 'dunirai caverns', '3454249193232319073', [], [j('fg_tenimbounty', 100), member('fighters guild')]),
    talk(50, 'nelacar', 'sujamma', '12186127903207729714', [[1, '1173828402961619074']]),
    talk(100, 'hrundi', 'dunirai caverns', '149801966424020181')] },
  // Uleni's papers handed over: one of three rings.
  sadrith(80, 10, '6322286981906011552'), sadrith(85, 11, '3272132299150223291'), sadrith(90, 12, '188935824266231469'),
  // She was in the Legion with him, and he had a dagger.
  { quest: 'ms_estatesale', stage: 40, steps: [
    talk(10, 'geon auline', 'collector', '2311161141269921179'),
    talk(20, 'geon auline', 'droth dagger', '396017539366711941', [[1, '218692149495794048']]),
    talk(35, 'arnsa thendas', 'know my husband', '1462724598217851392', [[1, '9834119352974318464']], [liked('arnsa thendas', 80)]),
    talk(40, 'arnsa thendas', 'particular item', '414645092472315247')] },
  // Given back to his owner, and the Twin Lamps hear of it.
  { quest: 'mv_runawayslave', stage: 140, steps: [
    talk(105, 'savile imayn', 'reeh-jah', '44032433680631332', [], [j('mv_runawayslave', 103)]),
    talk(140, 'im_kilaya', 'reeh-jah', '2256027995154351460')] },
  // Refused, then made invisible all the same. The greeting and the refusal are one talk: at 15 his next greeting writes 30.
  { quest: 'mv_strayedpilgrim', stage: 27, steps: [
    talk(26, 'edras oril', 'my friend', '288441615265463765', [[4, '224272097152391867']], [], { before: [{ stage: 15, topic: null, line: '221321110190924103' }] }),
    { act: 'script', stage: 27, script: 'edras_oril', npc: 'edras oril', cast: 'invisibility' }] },
  // Somebody dead early. In a party the server spares the friend this death (it ends their quest), and in the leader's world he lies dead: whoever
  // wants the same end does it after they have parted.
  { quest: 'il_protectentius', stage: 200, steps: [
    talk(10, 'frald the white', 'saprius entius', '370620822444110286', [], [j('il_falseordinator', 100)]), // his line brings Saprius out
    talk(200, 'frald the white', 'saprius entius', '150358888333516568', [], [dead('saprius entius'), j('il_protectentius', 70)])] },
  { quest: 'eb_invisible', stage: 140, steps: [
    talk(10, 'cassius olcinius', null, '8099179422048416076', [], [], { forced: true }),
    talk(140, 'cassius olcinius', 'made invisible', '262864122257310661', [], [dead('fevyn ralen')])] },
  { quest: 'tr_shrinedead', stage: 116, steps: [
    talk(30, 'gavas drin', 'shrine of the dead', '258756018263922673'),
    talk(116, 'gavas drin', 'shrine of the dead', '1143028911208902181', [], [dead('urvel dulni')])] },
  // Four that were open until 24 December 2026. The planner asks the commander, whose own line comes first. The guards end every
  // talk with the greeting until the commander has asked for help with their morale (BM_Morale 10).
  { quest: 'bm_smugglers', stage: 50, steps: [
    talk(10, 'falx carius', 'weapons being smuggled', '14175157721824729733'),
    talk(20, 'falx carius', 'bit of help', '1231127201388311321'),
    talk(30, 'saenus lusius', 'assist you', '29269206844150370', [[1, '1379215723152159737']]),
    talk(50, 'bm_imperial guard', 'weapons being smuggled', '3248155271616910453', [], [liked('bm_imperial guard', 80), j('bm_morale', 10)], { cell: 'fort frostmoth, general quarters' })] },
  // Beaten, not killed: his script speaks below 50 points of health.
  { quest: 'hr_honorchallenge', stage: 80, steps: [
    talk(10, 'athyn sarethi', 'slander', '600369532483928811', [], [j('hr_clearsarethi', 100), member('redoran')]),
    talk(50, 'ondres nerano', 'slander', '1937149461134930686', [[1, '181328359263694524']]),
    { act: 'script', stage: 70, script: 'ondresneranoscript', npc: 'ondres nerano', strike: { below: 50 } },
    talk(80, 'ondres nerano', null, '1217817362189026777', [], [], { forced: true }),
    talk(100, 'athyn sarethi', 'slander', '11911311711573818698')] },
  // The head slave set free, not killed.
  { quest: 'hr_calderadisrupt', stage: 50, steps: [
    talk(10, 'garisa llethri', 'caldera ebony mines', '4314108323063113900', [[1, '240069588124013849']], [item('bk_calderarecordbook2'), j('hr_calderacorrupt', 10), member('redoran', 6)]),
    talk(50, 'dahleena', 'go free', '452829757792223617', [[1, '2112269131757221074']], [item('key_calderaslaves_01')]),
    talk(100, 'garisa llethri', 'caldera ebony mines', '1506815143110037420')] },
  // Her things brought by somebody she has never spoken to: once the thief is dead she no longer calls to passers-by.
  { quest: 'mv_banditvictim', stage: 105, steps: [
    talk(105, 'aeta wave-breaker', 'family heirlooms', '25411176202983810436', [], [dead("dro'zhirr"), item('expensive_amulet_aeta'), item('expensive_ring_aeta')])] },
];

/** The ways as plans' steps. `find`: { info(id, topic) -> { topic, actor, disposition, stages: [{ quest, index }] } | undefined,
 *  place(npc, cell?) -> { cell, pos, refKey? } | undefined, script(id) -> boolean }. */
export function handSteps(way, find) {
  const missing = [];
  const line = (id, npc, topic) => {
    const i = find.info(id, topic); // one line can stand under two topics (Maurrie Aurmine's "jewels")
    if (!i) missing.push(`no line ${id}`);
    else if (topic === null ? !/^greeting \d$/.test(i.topic) : i.topic !== topic) missing.push(`line ${id} is under "${i.topic}", not "${topic ?? 'a greeting'}"`);
    else if (i.actor && i.actor !== npc) missing.push(`line ${id} is ${i.actor}'s, not ${npc}'s`);
    return i;
  };
  const place = (npc, cell) => { const p = find.place(npc, cell); if (!p) missing.push(`${npc} stands nowhere${cell ? ` in ${cell}` : ''}`); return p ?? { cell: null, pos: null }; };
  const writes = (i, stage) => { if (i && !i.stages.some((w) => w.quest === way.quest && w.index === stage)) missing.push(`the last line of ${stage} does not write it`); };
  const steps = way.steps.map((s) => {
    const { cell, pos, refKey } = place(s.npc, s.cell);
    if (s.act === 'script') {
      if (!find.script(s.script)) missing.push(`no script ${s.script}`);
      return { act: 'script', stage: s.stage, script: s.script, seams: [], reach: { npc: s.npc, cell, pos, ...(refKey ? { refKey } : {}), ...(s.strike ? { strike: s.strike } : { cast: s.cast }) } };
    }
    const asked = [line(s.line, s.npc, s.topic), ...s.choices.map(([, id]) => line(id, s.npc, s.topic))];
    writes(asked.at(-1), s.stage);
    const step = { act: 'talk', stage: s.stage, npc: s.npc, cell, pos, topic: s.topic, expectInfo: s.line, choices: s.choices.map(([n, id]) => ({ n, expectInfo: id })),
      seams: s.seams.map((x) => (x.k === 'dead' ? { ...x, ...place(x.npc) } : { ...x })) };
    const mood = Math.max(0, ...asked.map((i) => i?.disposition ?? 0));
    if (mood > 0) step.mood = mood;
    if (s.before) step.before = s.before.map((b) => { writes(line(b.line, s.npc, b.topic), b.stage); return { stage: b.stage, topic: b.topic, expectInfo: b.line, choices: [] }; });
    if (s.bounty) step.bounty = s.bounty;
    if (s.forced) step.forced = true;
    return step;
  });
  return { steps, missing };
}
