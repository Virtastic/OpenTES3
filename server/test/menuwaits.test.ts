// OT3-1063 (finding 171): a shrine's open question (QuestionState 10/20) is never filed or replayed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
// @ts-ignore -- a plain .mjs tool, no types
import { menuLocals, menuLocalRefs } from '../tools/scan-quests.mjs';
import { ContentTable } from '../src/core/content-table';
import { memberReplay, withoutMenuWaits } from '../src/phase/viewmirror';

const SHRINE = `Begin shrineImperial
short button
short QuestionState
if ( OnActivate == 0 )
	if ( QuestionState == 0 )
		Return
	endif
endif
if ( QuestionState == 0 )
	MessageBox "Would you like to make a donation of %.0f and receive a blessing?" donation "Yes" "No"
	set QuestionState to 10
endif
if ( QuestionState == 10 )
	Set button to GetButtonPressed
	if ( button == 0 )
		MessageBox "What blessing do you ask for?" "Cure Disease" "Cure Blight"
		set QuestionState to 20
	elseif ( button == 1 )
		set QuestionState to 0
	endif
	Return
endif
if ( QuestionState == 20 )
	Set button to GetButtonPressed
	Set QuestionState to 0
endif
end`;

test('menuLocals: the shrine question states, not a doOnce', () => {
  assert.deepEqual(menuLocals(SHRINE), { questionstate: [10, 20] });
  const plant = 'short doOnce\nshort messageOn\nshort button\nif ( doOnce == 0 )\nMessageBox "Plant?" "Yes" "No"\nset messageOn to 1\nset doOnce to 1\nendif\nif ( messageOn == 1)\nset button to GetButtonPressed\nendif';
  assert.deepEqual(menuLocals(plant), { messageon: [1] });
});

test('menuLocals (finding 173): a value set BEFORE the box, and an elseif wait block', () => {
  const cavein = 'short state\nshort button\nif ( state == 0 )\n\tif ( OnActivate == 1 )\n\t\tset state to 1\n\t\tMessageBox "Place satchel charge?" "Yes" "No"\n\tendif\n\treturn\nendif\nif ( state == 1 )\n\tset button to GetButtonPressed\n\tif ( button == 1 )\n\t\tset state to 0\n\telseif ( button == 0 )\n\t\tset state to 2\n\tendif\nendif';
  assert.deepEqual(menuLocals(cavein), { state: [1] });
  const elseifWait = 'short q\nshort button\nif ( q == 0 )\n\tMessageBox, "Spin?", "OK", "No Way"\n\tset q to 1\nelseif ( q == 1 )\n\tset button to GetButtonPressed\n\tif ( button >= 0 )\n\t\tset q to 2\n\tendif\nendif';
  assert.deepEqual(menuLocals(elseifWait), { q: [1] });
  // a set before the box but outside its block is not taken
  assert.deepEqual(menuLocals('short q\nshort b\nset q to 1\nif ( x == 0 )\nMessageBox "A?" "Y" "N"\nendif\nif ( q == 1 )\nset b to GetButtonPressed\nendif'), {});
});

test('menu-wait values are neither replayed nor kept by the content table', () => {
  const placed = new Map([['1:5', { id: 'furn_imp_altar_cure_01', cell: 'fort frostmoth, imperial cult shrine' }]]);
  const table = menuLocalRefs(placed, new Map([['shrineimperial', SHRINE]]), new Map([['shrineimperial', ['furn_imp_altar_cure_01']]]));
  const ct = ContentTable.defaults();
  ct.setMenuLocals(table);
  const ck = 'Fort Frostmoth, Imperial Cult Shrine';
  assert.equal(ct.isMenuWait(ck, '1:5', 'QuestionState', 10), true);
  assert.equal(ct.isMenuWait(ck, '1:5', 'QuestionState', 0), false);
  assert.equal(ct.isMenuWait('Fort Frostmoth', '1:5', 'QuestionState', 10), true, 'finding 2651: the same object, standing elsewhere');
  assert.equal(ct.isMenuWait('Fort Frostmoth', '1:6', 'QuestionState', 10), false, 'another object');
  const stuck = { '1:5': { QuestionState: 10, other: 3 } };
  assert.deepEqual(withoutMenuWaits(ck, stuck, ct.isMenuWait.bind(ct)), { '1:5': { other: 3 } });
  const r = memberReplay({ [ck]: stuck }, () => new Set(['questionstate', 'other']), () => false, ct.isMenuWait.bind(ct));
  assert.deepEqual(r, { [ck]: { '1:5': { other: 3 } } });
});

test('retail: Fort Frostmoth altar and the temple shrines are found', { skip: !existsSync(process.env.OMW_MWDATA ? `${process.env.OMW_MWDATA}/Bloodmoon.esm` : '/nonexistent') }, async () => {
  // @ts-ignore -- a plain .mjs tool, no types
  const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs');
  const texts = new Map<string, string>();
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const rec of readRecords(`${process.env.OMW_MWDATA}/${f}`)) {
    if (rec.type === 'SCPT') texts.set((sub(rec, 'SCHD') as Buffer).toString('latin1', 0, 32).replace(/\0.*/s, '').toLowerCase(), zstr(sub(rec, 'SCTX')));
  }
  assert.deepEqual(menuLocals(texts.get('shrineimperial')), { questionstate: [10, 20] });
  assert.deepEqual(menuLocals(texts.get('shrinetemple')), { questionstate: [10, 20] });
  // finding 173: every retail script that polls GetButtonPressed has its menu-wait values found
  // (48 SCPT records across the three masters; 45 before, cavein_script's state 1 among the misses)
  assert.deepEqual(menuLocals(texts.get('cavein_script')), { state: [1] });
  assert.deepEqual(menuLocals(texts.get('wolfdoorscript')), { controlvar: [1] });
  const missed = [...texts].filter(([, t]) => /getbuttonpressed/i.test(t) && Object.keys(menuLocals(t)).length === 0).map(([id]) => id);
  assert.deepEqual(missed, []);
  // finding 175: per-visit values (reset by the script's own CellChanged block) are never filed
  const gnisis = menuLocals(texts.get('shrinegnisissecret'));
  assert.deepEqual(gnisis.doonce, [1, 2]);
  assert.deepEqual(menuLocals(texts.get('daedraazura')), { talk: [1] });
  assert.deepEqual(menuLocals(texts.get('lugrubscript')).doonce, [-1, 1]);
  // finding 187: a local that only describes a relative move nobody keeps is never filed
  // proof 13 (s1595): and its timer, every value of it ('*'): replayed past its limit it ends the next move at once
  assert.deepEqual(menuLocals(texts.get('shishi_door')), { doonce: [1, 2], timer: ['*'] });
  assert.deepEqual(menuLocals(texts.get('movetriolith')), { on: [1, 2], timer: ['*'] });
  assert.deepEqual(menuLocals(texts.get('bardoor')), { on: [1], open: [1], timer: ['*'] });
  assert.deepEqual(menuLocals(texts.get('holamayancover')).timer, ['*']);
  assert.deepEqual(menuLocals(texts.get('holamayancover')).open, [1]);
  // findings 819 and 2761: the crank half turned is a pose; that the wall is out of the way (2) is the character's
  assert.deepEqual(menuLocals(texts.get('nchulfetingthright')), { doonce: [1], counter: ['*'] });
  // finding 1452: a lever that floods its room starts over with the water (DECISIONS OT3-943)
  assert.deepEqual(menuLocals(texts.get('torch_lever')), { state: [1], direction: [1], waterlift: ['*'], newwaterlevel: ['*'] });
  assert.deepEqual(menuLocals(texts.get('changewater_-550_400')).changelevel, [1]);
  // finding 2651: Rolf's "it was night" is the hour's, not the character's; no other script of the three files has such a number
  const byHour = [...texts].filter(([, t]) => /gamehour/i.test(t)).filter(([, t]) => JSON.stringify(menuLocals(t)) !== JSON.stringify(menuLocals(t.replace(/gamehour/ig, 'SomeGlobal'))));
  assert.deepEqual(byHour.map(([id]) => [id, menuLocals(texts.get(id))]), [['rolfscript', { rolftime: ['*'] }]]);
  // pose scripts with a lasting effect are left alone (the plague rock's global)
  assert.deepEqual(menuLocals(texts.get('plaguerock1')), {});
});

test('menuLocals (finding 187): the done-state of a relative move is a pose, not character state', () => {
  const shishi = 'short doOnce\nfloat timer\nif ( OnActivate == 1 )\n\tif ( doOnce == 0 )\n\t\tset doOnce to 1\n\tendif\nendif\nif ( doOnce == 1 )\n\tset timer to timer + GetSecondsPassed\n\t"in_velothi_platform_Shishi"->Move Z -50\n\tif ( timer > 5 )\n\t\tSet doOnce to 2\n\tendif\nendif';
  assert.deepEqual(menuLocals(shishi), { doonce: [1, 2], timer: ['*'] });
  // proof 13 (s1595): the timer, replayed past 5 after a relog, ended the next lowering after one frame
  // (z -1152 -> -1153): every value of it is pose-only, and the content table never files any of them.
  const t = ContentTable.defaults();
  t.setMenuLocals({ shishi: { 'c:84600:0': menuLocals(shishi) } });
  assert.equal(t.isMenuWait('Shishi', 'c:84600:0', 'Timer', 5.0123), true);
  assert.equal(t.isMenuWait('shishi', 'c:84600:0', 'doonce', 2), true);
  assert.equal(t.isMenuWait('shishi', 'c:84600:0', 'other', 5), false);
  // any lasting effect (an item, a global, an Enable/Disable) keeps the local filed
  assert.deepEqual(menuLocals(shishi.replace('Set doOnce to 2', 'Set doOnce to 2\n\tplayer->AddItem gold_001 5')), {});
  assert.deepEqual(menuLocals(shishi.replace('Set doOnce to 2', 'Set doOnce to 2\n\tset SomeGlobal to 1')), {});
  assert.deepEqual(menuLocals(shishi.replace('Move Z -50', 'Disable')), {});
});

test('menuLocals (finding 1452): a lever that moves the water starts over when the water does', () => {
  const lever = 'short state\nshort direction\nif ( OnActivate == 1 )\n\tif ( state == 0 )\n\t\tset state to 1\n\t\tset direction to 1\n\t\t"somebody"->SetHealth 25\n\telse\n\t\tMessageBox "stuck"\n\tendif\nendif\nif ( direction == 1 )\n\tModWaterLevel 5\n\tif ( GetWaterLevel >= 850 )\n\t\tset direction to 0\n\tendif\nendif';
  assert.deepEqual(menuLocals(lever), { state: [1], direction: [1] });
  // a script that only reads the water, or that does something no second pull does again, keeps its memory
  assert.deepEqual(menuLocals(lever.replace('ModWaterLevel 5', 'PlaySound "x"')), {});
  assert.deepEqual(menuLocals(lever.replace('set state to 1', 'set state to 1\n\t\tplayer->AddItem gold_001 5')), {});
});

test('menuLocals (finding 175): a local reset by CellChanged is per visit; one set elsewhere is not', () => {
  const t = 'short doOnce\nshort kept\nfloat timer\nif ( CellChanged == 1 )\n\tSetPos Z 337\n\tSet doOnce to 0\nendif\nif ( OnActivate == 1 )\n\tif ( doOnce == 0 )\n\t\tset doOnce to 1\n\tendif\nendif\nif ( doOnce == 1 )\n\tset timer to ( timer + GetSecondsPassed )\n\tset doOnce to 2\n\tset kept to 1\nendif';
  assert.deepEqual(menuLocals(t), { doonce: [1, 2] });
  // a reset in another block (not the CellChanged one) does not count
  assert.deepEqual(menuLocals('short d\nif ( x == 1 )\nset d to 0\nendif\nset d to 1'), {});
});

test('menuLocals (finding 2651): a number that only says which half of the day it was is not kept', () => {
  const rolf = 'short night\nshort other\nif ( night == 0 )\n\tif ( GameHour >= 21 )\n\t\tset night to 1\n\telseif ( GameHour <= 6 )\n\t\tset night to 1\n\tendif\nelseif ( night == 1 )\n\tif ( GameHour < 21 )\n\t\tif ( GameHour > 6 )\n\t\t\tset night to 0\n\t\tendif\n\tendif\nendif';
  assert.deepEqual(menuLocals(rolf), { night: ['*'] });
  // set once and for all (Taren Andoren is there from a night on), set by anything else too, or to a number that is counted: kept
  assert.deepEqual(menuLocals(rolf.replace('set night to 0', 'set other to 0')), {});
  assert.deepEqual(menuLocals(`${rolf}\nif ( OnActivate == 1 )\n\tset night to 1\nendif`), {});
  assert.deepEqual(menuLocals(`${rolf}\nset night to 0`), {});
  assert.deepEqual(menuLocals(rolf.replace('elseif ( GameHour <= 6 )', 'else')), {});
  assert.deepEqual(menuLocals(rolf.replace('set night to 0', 'set night to ( night - 1 )')), {});
});
