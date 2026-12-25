// OT3-1849 (finding 436): A CHOICE MENU NOBODY ANSWERED IS KEPT. A retail line can write a journal
// stage and open a menu at once (EB_Deed 20), and at that stage the topic never offers the menu
// again. Party credit put a friend on the stage without the menu, and refused them the answer that
// is an ending (finding 094); a page closed in the menu left the talker there. The menu is now kept
// on the character (PlayerDoc.openMenus), handed to a credited friend and sent back at join.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PlayerStore } from '../src/persist/playerstore';
import { CellStore } from '../src/persist/cellstore';
import { Quests } from '../src/core/quests';
import type { Player, Roster } from '../src/core/players';
import { tmpDataDir } from './helpers';
import { tmpDir } from './tmpdirs';
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MWMP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwmp');
const CXX = process.env.CXX || 'c++';
const cxx = !existsSync(join(MWMP, 'openmenu.hpp')) ? { skip: 'openmw/ is not part of the server image' }
  : spawnSync(CXX, ['--version']).status !== 0 ? { skip: `no host C++ compiler (${CXX})` } : {};
const MW = process.env.OMW_MWDATA;
const retail = MW && existsSync(join(MW, 'Bloodmoon.esm')) ? {} : { skip: 'no retail masters (OMW_MWDATA)' };

type Sent = { name: string; body: Record<string, unknown> };
const MENU = { topic: 'get that contract', info: '1234567890123', quest: 'eb_deed', stage: 20 };

function world(party: string[]) {
  const dir = tmpDataDir();
  const players = new PlayerStore(dir, 'w1');
  const cells = new CellStore(dir);
  const list: Player[] = [];
  const sent = new Map<string, Sent[]>();
  const add = (acct: string, cellKey = '0,0'): Player => {
    const box: Sent[] = [];
    sent.set(acct, box);
    const p = { id: list.length + 1, name: acct, accountKey: acct, charId: acct, rank: 0, inWorld: true, cellKey, lastInputAt: Date.now(),
      peer: { sendEvent: (name: string, body: Record<string, unknown>) => void box.push({ name, body }) } } as unknown as Player;
    list.push(p);
    return p;
  };
  const roster = { inWorld: () => list, activeForAccount: (a: string) => list.find((p) => p.accountKey === a) } as unknown as Roster;
  const quests = new Quests({ roster, cells, players, regressAllowed: () => false,
    partyMembers: (a: string) => (party.includes(a) ? party : [a]), helperReward: () => {}, partyCreditRule: () => 'adjacent',
    questStages: (q: string) => (q === 'eb_deed' ? [10, 15, 20, 30, 40, 50] : undefined),
    choiceStage: (q: string, i: number) => q === 'eb_deed' && i === 40, finishingStage: (q: string, i: number) => q === 'eb_deed' && i >= 40,
    choiceBetween: (q: string, a: number, b: number) => q === 'eb_deed' && [30, 40].includes(a) && [30, 40].includes(b) } as never);
  const journal = (p: Player, index: number, questId = 'EB_Deed') =>
    quests.handleEvent(p, 'JournalEntry', new Map<string, unknown>([['questId', questId], ['index', index]]) as never);
  const menu = (p: Player, m: Record<string, unknown> | undefined, npc = 'alusaron') => quests.handleEvent(p, 'DialogueMenu',
    new Map<string, unknown>([['npc', npc], ...(m ? [['menu', new Map(Object.entries(m))] as [string, unknown]] : [])]) as never);
  return { quests, players, add, journal, menu,
    at: (acct: string, idx: number) => players.update(acct, (d) => { (d.journal ??= {})['EB_Deed'] = idx; }),
    stage: (acct: string) => players.getCached(acct)?.journal?.['EB_Deed'],
    kept: (acct: string) => players.getCached(acct)?.openMenus ?? {},
    menus: (acct: string) => (sent.get(acct) ?? []).filter((e) => e.name === 'DialogueMenus').flatMap((e) => e.body.menus as Array<Record<string, unknown>>),
    close: async () => { await players.close(); await cells.close(); } };
}

for (const first of ['journal', 'menu'] as const) {
  test(`finding 436: a friend credited a menu's stage gets the menu too (the ${first} report first)`, async () => {
    const w = world(['ann', 'ben']);
    const ann = w.add('ann'); w.add('ben');
    w.at('ann', 15); w.at('ben', 15);
    if (first === 'journal') { w.journal(ann, 20); w.menu(ann, MENU); } else { w.menu(ann, MENU); w.journal(ann, 20); }
    assert.equal(w.stage('ben'), 20, 'party credit moves the friend onto the stage');
    assert.deepEqual(w.menus('ben'), [{ npc: 'alusaron', ...MENU }], 'and the menu goes with it, once');
    // Ann turns it down: an ending, never made for Ben, who still has the question to answer.
    w.menu(ann, undefined); w.journal(ann, 40);
    assert.equal(w.stage('ben'), 20);
    assert.deepEqual(w.kept('ben'), { alusaron: MENU }, "Ann's answer does not take Ben's menu");
    assert.deepEqual(w.kept('ann'), {}, 'her own is answered');
    await w.close();
  });
}

test('finding 436: an answer that is shared moves the friend on, and their menu goes', async () => {
  const w = world(['ann', 'ben']);
  const ann = w.add('ann'); w.add('ben');
  w.at('ann', 15); w.at('ben', 15);
  w.journal(ann, 20); w.menu(ann, MENU); w.menu(ann, undefined); w.journal(ann, 30);
  assert.equal(w.stage('ben'), 30);
  assert.deepEqual(w.kept('ben'), {});
  await w.close();
});

test('finding 436: nobody else gets the menu: a stranger, or a friend who reached the stage on their own', async () => {
  const w = world(['ann', 'own']);
  const ann = w.add('ann'); w.add('own'); w.add('stranger');
  w.at('ann', 15); w.at('own', 20); w.at('stranger', 15);
  w.journal(ann, 20); w.menu(ann, MENU);
  assert.deepEqual([w.menus('own'), w.menus('stranger')], [[], []]);
  await w.close();
});

test('finding 436: the menu comes back at join while the quest is at its stage, and not after', async () => {
  const w = world([]);
  const ann = w.add('ann');
  w.at('ann', 15);
  w.journal(ann, 20); w.menu(ann, MENU);
  w.quests.sendOpenMenus(ann); // the relog
  assert.deepEqual(w.menus('ann'), [{ npc: 'alusaron', ...MENU }]);
  w.at('ann', 30);
  w.quests.sendOpenMenus(ann);
  assert.equal(w.menus('ann').length, 1, 'the quest moved on: nothing more is sent');
  assert.deepEqual(w.kept('ann'), {}, 'and it is dropped from the record');
  await w.close();
});

test('finding 436: a menu whose line took an item has no stage, and is kept until it is answered', async () => {
  const w = world(['ann', 'ben']);
  const ann = w.add('ann'); w.add('ben');
  const YES_NO = { topic: 'report to caius cosades', info: '43741759216181215' };
  w.menu(ann, YES_NO, 'caius cosades');
  w.quests.sendOpenMenus(ann);
  assert.deepEqual(w.menus('ann'), [{ npc: 'caius cosades', ...YES_NO }]);
  assert.deepEqual(w.menus('ben'), [], 'a friend gave Caius nothing');
  w.menu(ann, { ...YES_NO, quest: 'eb_deed' }, 'nobody'); // half a stage is no stage
  w.menu(ann, undefined, 'caius cosades');
  assert.deepEqual(w.kept('ann'), {});
  await w.close();
});

// Finding 884: the menu goes out at once and outlives the page, the pack is a 2 s diff that does not. A page closed
// between the two left the record with BOTH: Galms Seles's "Continue" for 1000 gold (win: 2000) and the 1000 gold.
const SHELLS = { topic: 'game of shells', info: '1457824261416116408', item: 'gold_001', left: 500 };
const CONTINUE = { npc: 'galms seles', topic: SHELLS.topic, info: SHELLS.info };
const pack = (w: ReturnType<typeof world>, p: Player, n: number) => {
  w.players.update(p.charId, (d) => { d.inventory = n > 0 ? [{ id: 'gold_001', n }] : []; });
  w.quests.packDeclared(p);
};

test('finding 884: a menu whose payment never reached the record is gone at the next join: the item is there, he asks for it again', async () => {
  const w = world([]);
  const ann = w.add('ann');
  pack(w, ann, 1500);
  w.menu(ann, SHELLS, 'galms seles');
  w.quests.sendOpenMenus(ann); // the page closed before the pack was declared
  assert.deepEqual(w.menus('ann'), [], 'no free round');
  assert.deepEqual(w.kept('ann'), {});
  await w.close();
});

test('finding 884: ...nor is it kept for a later join when the pack comes back unpaid', async () => {
  const w = world([]);
  const ann = w.add('ann');
  pack(w, ann, 1500);
  w.menu(ann, SHELLS, 'galms seles'); // the closed tab's tail, replayed after the join
  pack(w, ann, 1500); // the restored pack, declared
  pack(w, ann, 300); // spent elsewhere
  w.quests.sendOpenMenus(ann);
  assert.deepEqual(w.menus('ann'), []);
  await w.close();
});

for (const order of ['the menu first', 'the pack first'] as const) {
  test(`finding 884: a paid menu stays, whatever the pack gains afterwards (${order})`, async () => {
    const w = world([]);
    const ann = w.add('ann');
    pack(w, ann, 1500);
    if (order === 'the menu first') { w.menu(ann, SHELLS, 'galms seles'); pack(w, ann, 500); } else { pack(w, ann, 500); w.menu(ann, SHELLS, 'galms seles'); }
    pack(w, ann, 5000);
    w.quests.sendOpenMenus(ann);
    assert.deepEqual(w.menus('ann'), [CONTINUE]);
    await w.close();
  });
}

test('finding 436: a made-up menu is refused, and the record stays small', async () => {
  const w = world([]);
  const ann = w.add('ann');
  for (const bad of [{ ...MENU, stage: 21 }, { ...MENU, stage: '20' }, { ...MENU, info: '' }, { ...MENU, topic: 'x'.repeat(300) }, { ...MENU, quest: 7 }]) w.menu(ann, bad);
  assert.deepEqual(w.kept('ann'), {});
  for (let i = 0; i < 40; i++) w.menu(ann, MENU, `npc ${i}`);
  assert.equal(Object.keys(w.kept('ann')).length, 16);
  assert.ok(w.kept('ann')['npc 39'], 'the newest is kept');
  await w.close();
});

const DRIVER = `
#include "openmenu.hpp"
#include <cstdio>
static int failed = 0;
#define CHECK(c) do { if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
int main()
{
    using namespace MWMP;
    CHECK(choiceLinesOf("Journal \\"EB_Deed\\" 20\\r\\nChoice \\"Yes.\\" 1 \\"No.\\" 2\\r\\nPlayer->AddItem \\"gold_001\\" 5") == "Choice \\"Yes.\\" 1 \\"No.\\" 2\\n");
    CHECK(choiceLinesOf("  choice, \\"a\\" 1\\nChoice \\"b\\" 2") == "  choice, \\"a\\" 1\\nChoice \\"b\\" 2\\n");
    CHECK(choiceLinesOf(";Choice \\"a\\" 1\\nset ChoiceMade to 1\\nchoicemade").empty());
    CHECK(choiceLinesOf("").empty());
    CHECK((choiceValuesOf("Choice, \\"Yes 7\\", 3, \\"No\\", 4\\nChoice \\"b\\" 12\\n") == std::vector<int>{ 3, 4, 12 }));
    CHECK(choiceValuesOf("").empty());
    CHECK(openMenuOf("Alusaron") == nullptr);
    openMenus()[openMenuKey("Alusaron")] = OpenMenu{ "get that contract", "11", "eb_deed", 20 };
    CHECK(openMenuOf("alusaron") != nullptr && openMenuOf("ALUSARON")->mStage == 20);
    CHECK(openMenuOf("alusaro") == nullptr);
    return failed == 0 ? 0 : 1;
}
`;

test('finding 436: the engine runs only the Choice lines again, and finds a speaker in any case', cxx, () => {
  const dir = tmpDir('openmenu-');
  try {
    writeFileSync(join(dir, 'main.cpp'), DRIVER);
    const bin = join(dir, 'a.out');
    const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Werror', '-I', MWMP, join(dir, 'main.cpp'), '-o', bin], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const run = spawnSync(bin, [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout.slice(0, 2000));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Why the menu has to be kept: on the retail data these speakers never offer it again.
test('finding 436 on the retail masters: at the menu\'s stage the topic has no way back to the menu', retail, async () => {
  const { loadDialogue, answer } = await import('../tools/dialogue-filter.mjs' as string) as {
    loadDialogue: (f: string[]) => { dials: Map<string, { infos: Map<string, { result: string }> }> };
    answer: (db: unknown, q: unknown) => { info: string | null; result?: string } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const db = loadDialogue(defaultContentList(MW!));
  const at = (npc: string, topic: string, quest: string, stage: number, choice?: number) => answer(db, { npc, topic, state: { journal: { [quest]: stage }, choice } });
  for (const [npc, topic, quest, before, stage, answers] of [
    ['llaalam dredil', 'running an errand', 'eb_express', 0, 10, [20, 30]],
    ['alusaron', 'get that contract', 'eb_deed', 15, 20, [30, 40]],
    ['volrina quarra', 'use to me', 'va_vampcult', 0, 10, [20, 30]],
    ['marsus tullius', 'thieving ashlanders', 'mv_innocentashlanders', 10, 20, [30, 40]],
  ] as Array<[string, string, string, number, number, number[]]>) {
    const offer = at(npc, topic, quest, before);
    assert.match(offer.result ?? '', new RegExp(`journal\\s+"?${quest}"?\\s+${stage}\\b[\\s\\S]*choice`, 'i'), `${npc}: the line writes ${stage} and opens the menu`);
    const again = at(npc, topic, quest, stage);
    assert.doesNotMatch(again.result ?? '', /choice|journal/i, `${npc}: said again at ${stage}, "${topic}" offers nothing`);
    // The kept menu still leads on: the engine looks the answer up under the same topic.
    for (const [i, to] of answers.entries()) assert.match(at(npc, topic, quest, stage, i + 1).result ?? '', new RegExp(`journal\\s+"?${quest}"?\\s+${to}\\b`, 'i'), `${npc}: answer ${i + 1} writes ${to}`);
  }
});

test('finding 436 on the retail masters: Caius and Divayth Fyr take the item before they ask, and never ask again without it', retail, async () => {
  const { loadDialogue, answer } = await import('../tools/dialogue-filter.mjs' as string) as { loadDialogue: (f: string[]) => unknown;
    answer: (db: unknown, q: unknown) => { info: string | null; result?: string } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const db = loadDialogue(defaultContentList(MW!));
  for (const [npc, topic, quest, stage, item, choice] of [
    ['caius cosades', 'report to caius cosades', 'a1_1_findspymaster', 1, 'bk_a1_1_caiuspackage', 1],
    ['divayth fyr', 'potion', 'a2_3_corpruscure', 25, 'dwemer_boots of flying', undefined],
  ] as Array<[string, string, string, number, string, number | undefined]>) {
    const ask = (n: number, c?: number) => answer(db, { npc, topic, state: { journal: { [quest]: stage }, items: { [item]: n }, choice: c, disposition: { [npc]: 80 } } });
    const takes = (ask(1, choice).result ?? '').replace(/;.*$/gm, '');
    assert.match(takes, /removeitem[\s\S]*choice/i, `${npc} takes ${item}, then asks`);
    assert.doesNotMatch(takes, /journal/i);
    assert.doesNotMatch(ask(0).result ?? '', /choice/i, `${npc}: without ${item} the topic leads nowhere`);
  }
});

test('finding 436 on the retail masters: s1725 and s1726 name the lines of the data', { skip: 'skip' in retail ? retail.skip : !existsSync(join(MWMP, 'openmenu.hpp')) && 'wasm-build/ is absent' }, async () => {
  const { loadDialogue, answer } = await import('../tools/dialogue-filter.mjs' as string) as { loadDialogue: (f: string[]) => unknown;
    answer: (db: unknown, q: unknown) => { info: string | null; result?: string } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  type Q = { npc: string; topic: string; quest: string; from: number; stage: number; offer: string; answers: Record<string, [string, number]> };
  const s = await import(join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-scenarios', 's1725-unanswered-menu-is-asked-again.mjs')) as { ERRAND: Q; DEED: Q };
  const db = loadDialogue(defaultContentList(MW!));
  for (const q of [s.ERRAND, s.DEED]) {
    assert.equal(answer(db, { npc: q.npc, topic: q.topic, state: { journal: { [q.quest]: q.from } } }).info, q.offer);
    for (const [n, [info, to]] of Object.entries(q.answers)) {
      const r = answer(db, { npc: q.npc, topic: q.topic, state: { journal: { [q.quest]: q.stage }, choice: Number(n) } });
      assert.equal(r.info, info);
      assert.match(r.result ?? '', new RegExp(`journal\\s+"?${q.quest}"?\\s+${to}\\b`, 'i'));
    }
  }
  const c = await import(join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-scenarios', 's1726-caius-asks-again-after-the-package.mjs')) as
    { CAIUS: string; TOPIC: string; QUEST: string; PACKAGE: string; INFO: Record<'first' | 'takes' | 'joins' | 'nothing', string> };
  const caius = (n: number, choice?: number) => answer(db, { npc: c.CAIUS, topic: c.TOPIC, state: { journal: { [c.QUEST]: 1 }, items: { [c.PACKAGE]: n }, choice } }).info;
  assert.deepEqual([caius(1), caius(1, 1), caius(0, 3), caius(0)], [c.INFO.first, c.INFO.takes, c.INFO.joins, c.INFO.nothing]);
});
