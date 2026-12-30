// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-2570: the same movements filmed without and with ?animblend=1, for a person to judge (s2570; motion cannot be
// judged from one still). The plan, what runs in the page and the page to show; server/test/motionplan.test.ts pins it.

/** What the switch writes into the engine's settings.cfg. */
export const LINE = 'smooth animation transitions = true';
/** The two takes: one camera client after the other. */
export const TAKES = [{ side: 'off', query: '&animblend=0' }, { side: 'on', query: '&animblend=1' }];

/** Flat ground east of Seyda Neen (cell -1,-9): from the retail land and references, nothing stands on 640 x 740 units
 *  round it, the height varies by 24, and the next person lives 2,400 away. */
export const FIELD = { x: -6128, y: -70016, z: 180 };
export const REGION = 'Bitter Coast Region';
/** The camera looks north at whoever acts, 250 units away. */
export const CAMERA = { x: FIELD.x, y: FIELD.y - 250, z: FIELD.z, yaw: 0, pitch: 3 };
/** The mark of the one who acts: left in the picture, facing right. */
export const MARK = { x: FIELD.x - 110, y: FIELD.y, z: FIELD.z, yaw: 90, pitch: 0 };
export const WEAPONS = ['iron longsword', 'iron claymore', 'iron dagger'];

/** `face:` (player.lua) turns the body in one frame and is deaf in the next, so a turn is `steps` of them 150 ms apart
 *  from yaw `a` to `b`, and the last heading once more: at 14 frames a second and up it ends where it says. */
export function turn(at, a, b, spot, steps = 7, ms = 150) {
  const face = (t, deg) => {
    const y = (deg * Math.PI) / 180;
    return [t, `face:${Math.round(spot.x + 1e5 * Math.sin(y))},${Math.round(spot.y + 1e5 * Math.cos(y))},${spot.z + 100}`];
  };
  return [...Array.from({ length: steps }, (_, i) => face(at + i * ms, a + ((b - a) * (i + 1)) / steps)), face(at + (steps - 1) * ms + 200, b)];
}
// [ms after the start, command]. The same for a friend and for the player's own figure: walk, stop, turn to the camera,
// draw, a full blow, a quick blow, put away, jump, turn, walk off sneaking.
const ACT = [[600, 'walk:0,1,1300'], ...turn(2500, 90, 180, MARK), [4000, 'stance:weapon'], [5700, 'press:700'], [7600, 'press:150'],
  [9000, 'stance:none'], [10500, 'jump'], ...turn(11800, 180, 270, MARK), [13300, 'walk:0,1,1300:sneak']];
const LOOK_AT = [[600, 'starts to walk'], [1900, 'stops'], [2500, 'turns'], [4000, 'draws'], [6400, 'strikes'], [9000, 'puts it away'], [13300, 'sneaks off']];

/** `who` acts, `camera` films. `at`: moments shown as a row of stills. `turnsTo`, `ends`: a heading and the weapon at the end, checked. */
export const SCENES = [
  { name: 'friend', who: 'actor', from: MARK, view: CAMERA, seconds: 15.5, turnsTo: 180, acts: ACT, at: LOOK_AT,
    what: 'another player, seen by a friend: walks, stops, turns, draws, a full blow, a quick blow, puts the sword away, jumps, sneaks off' },
  { name: 'hands', who: 'camera', from: MARK, view: MARK, seconds: 10.5, ends: WEAPONS[1],
    acts: [[500, 'stance:weapon'], [2200, 'press:700'], [3900, 'press:150'], [5200, `use:${WEAPONS[1]}`], [5500, `use:${WEAPONS[2]}`], [5800, `use:${WEAPONS[0]}`], [6100, `use:${WEAPONS[1]}`],
      [7600, 'jump'], [9000, 'stance:none']],
    at: [[500, 'draws'], [2900, 'strikes'], [5200, 'changes weapons four times in a second'], [9000, 'puts it away']],
    what: 'the player\'s own hands: draw, a full blow, a quick blow, four weapon changes in a second, a jump, put away' },
  { name: 'own', who: 'camera', from: MARK, view: MARK, third: true, seconds: 15.5, turnsTo: 180, acts: ACT, at: LOOK_AT, what: 'the player\'s own figure from behind, the same movements as the friend' },
];
/** OT3-3787: legs that go where the body goes. Straight across the picture both times, the body turned 45 degrees away from the way. */
const START = { x: FIELD.x - 230, y: FIELD.y, z: FIELD.z, yaw: 45, pitch: 0 };
const ANGLE = [{ name: 'angle', who: 'actor', from: START, view: CAMERA, seconds: 11, turnsTo: 90, unarmed: true,
  acts: [[600, 'walk:1,1,1400:run'], [3000, 'walk:-1,-1,1400:run'], ...turn(5400, 45, 90, START), [7400, 'walk:0,1,1400:run']],
  at: [[1000, 'runs forward and to the right'], [3400, 'runs backwards and to the left'], [7800, 'runs straight on, the same in both']],
  what: 'another player runs at an angle, backwards at an angle, then straight on: does the foot on the ground stay where it is' }];
/** What s2570 can film: S2570_LOOK. */
export const LOOKS = {
  animblend: { line: LINE, takes: TAKES, scenes: SCENES, on: 'with easing' },
  legturn: { line: 'web leg turn = true', takes: [{ side: 'off', query: '&legturn=0' }, { side: 'on', query: '&legturn=1' }], scenes: ANGLE, on: 'legs turned' },
};
/** A row of stills: `n` pictures, `step` ms apart. The easing takes 50 to 400 ms, a friend is drawn up to 300 ms late. */
export const STRIP = { n: 12, step: 60 };
export const clipName = (scene, side) => `${scene}-${side}.webm`;
export const stillName = (scene, side, at, i) => `${scene}-${side}-${String(at).padStart(5, '0')}-${String(i).padStart(2, '0')}.jpg`;

/** In the page of the one who acts: every command at its moment. */
export const actScript = (acts) => `(function(){${JSON.stringify(acts)}.forEach(function(a){setTimeout(function(){window.omw.send(a[1])},a[0])});return 1})()`;
/** In the page of the camera: the game's canvas as a webm (window.__omwFilming is the scene's name once it runs), then played once to take the stills out of it (a WebGL
 *  canvas read outside its own frame is empty). JSON { webm, stills: [{ at, i, jpg }] }, base64. */
export const filmScript = (scene, own) => `new Promise(function(done,fail){
  var kind=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(function(t){return MediaRecorder.isTypeSupported(t)});
  var stream=document.getElementById('canvas').captureStream(60),parts=[],rec=new MediaRecorder(stream,{mimeType:kind,videoBitsPerSecond:8e6});
  var b64=function(blob){return new Promise(function(ok){var r=new FileReader();r.onload=function(){ok(String(r.result).split(',')[1]||'')};r.readAsDataURL(blob)})};
  var due=[];${JSON.stringify(scene.at)}.forEach(function(m){for(var i=0;i<${STRIP.n};i++)due.push({at:m[0],i:i,ms:m[0]+i*${STRIP.step}})});due.sort(function(a,b){return a.ms-b.ms});
  rec.ondataavailable=function(e){if(e.data.size)parts.push(e.data)};rec.onerror=function(e){fail(e.error||e)};
  rec.onstop=function(){stream.getTracks().forEach(function(t){t.stop()});var blob=new Blob(parts,{type:'video/webm'}),v=document.createElement('video'),cv=document.createElement('canvas'),stills=[];
    var end=function(){clearTimeout(cap);URL.revokeObjectURL(v.src);b64(blob).then(function(w){done(JSON.stringify({webm:w,stills:stills}))})},cap=setTimeout(end,${Math.round(scene.seconds * 3000)});
    var frame=function(_,m){while(due.length&&m.mediaTime*1000>=due[0].ms){var d=due.shift();cv.width=400;cv.height=Math.round(400*v.videoHeight/v.videoWidth);cv.getContext('2d').drawImage(v,0,0,cv.width,cv.height);
      stills.push({at:d.at,i:d.i,jpg:cv.toDataURL('image/jpeg',.8).split(',')[1]})}v.requestVideoFrameCallback(frame)};
    v.muted=true;v.onended=end;v.onerror=end;v.requestVideoFrameCallback(frame);v.src=URL.createObjectURL(blob);v.play().catch(end)};
  rec.onstart=function(){window.__omwFilming=${JSON.stringify(scene.name)};${own ? actScript(scene.acts) : ''};setTimeout(function(){rec.stop()},${scene.seconds * 1000})};rec.start()})`;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** The page for the maintainer: both films of a scene side by side, started together, slower on a click; stills below. */
export function motionSheet(shots, renderer, look = LOOKS.animblend) {
  const cell = (s, side) => (shots[s.name]?.[side]?.clip ? `<figure><figcaption>${side === 'on' ? look.on : 'as it is today'}</figcaption><video src="${esc(shots[s.name][side].clip)}" muted playsinline></video></figure>` : `<p>no film (${side})</p>`);
  const strip = (s, [at, what]) => `<h3>${esc(what)}</h3>${TAKES.map(({ side }) => `<div class="s"><b>${side === 'on' ? 'new' : 'today'}</b>${
    (shots[s.name]?.[side]?.stills ?? []).filter((x) => x.at === at).map((x) => `<img src="${esc(x.file)}" alt="">`).join('')}</div>`).join('')}`;
  const body = look.scenes.filter((s) => shots[s.name]).map((s) => `<section><h2>${esc(s.name)}</h2><p>${esc(s.what)}</p><p><button data-r="1">play</button> <button data-r="0.25">play at a quarter of the speed</button></p>
<div class="v">${TAKES.map((t) => cell(s, t.side)).join('')}</div>${s.at.map((m) => strip(s, m)).join('')}</section>`).join('\n');
  return `<!doctype html><meta charset="utf-8"><title>Movements, today and ${esc(look.on)}</title>
<style>:root{color-scheme:light dark}body{font:14px system-ui,sans-serif;margin:16px;background:Canvas;color:CanvasText}.v{display:flex;gap:8px}figure{margin:0}video{width:47vw}
.s{display:flex;gap:2px;align-items:center;overflow-x:auto}.s b{width:4em;flex:none}.s img{width:150px}h3{margin:12px 0 4px}</style>
<h1>Movements, today and ${esc(look.on)} (${esc(renderer)})</h1><p>Rows of stills: ${STRIP.step} ms from one to the next.</p>
${body}
<script>document.querySelectorAll('button').forEach(function(b){b.onclick=function(){b.closest('section').querySelectorAll('video').forEach(function(v){v.playbackRate=+b.dataset.r;v.currentTime=0;v.play()})}})</script>
`;
}
