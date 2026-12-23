// The Stairs features (js/v6-stairs.js): the logging forms in the Observatory's Details for the staircase picked there, the history in
// the Stairs section of the Campus page (tests/83-stairs-in-campus): two halves side by side, CASUAL STAIRS (GPS check-in first, then by hand) and the
// WORKOUT & HEART RATE half (Pace & Breathe timer, heart rate before / after with LOG BPM, calorie estimate behind a ?),
// all logging one kind of stair session. Running lives on the Training Hall page. No Pulse page, no demo stairway, no
// invented numbers.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, closeBrowser, go, RETURNING, state, entry, fillSteps, pickStair, stairHistory } from './helpers.mjs';

after(closeBrowser);
const AT_ST20 = { latitude: 5.35202, longitude: 100.53838, accuracy: 12 };
// boot: the workout half (the old Pulse route opens it); bootC: the casual half. Both also open the Stairs section (the
// history: summary, chart, measured stairways, chronicle) under the Observatory, whose Details hold the forms.
const boot = async (o = {}) => { const r = await openApp(o); await r.page.waitForSelector('.wl'); await go(r.page, 'pulse'); await stairHistory(r.page); return r; };
const bootC = async (o = {}) => { const r = await openApp(o); await r.page.waitForSelector('.wl'); await go(r.page, 'stair'); await stairHistory(r.page); return r; };
// the energy estimates live only in the "?" panel: open it fresh and return its text
const est = async page => { await page.keyboard.press('Escape'); await page.click('#wk-kcal .hwh'); await page.waitForSelector('#hwh-pop:not([hidden])'); return page.textContent('#hwh-pop'); };
// the history (the Stairs section's Session Chronicle) as text, opening the section first
const hist = async page => { await stairHistory(page); return page.textContent('#stlog'); };
// the page's HTML order of some markers
const orderOf = (page, ids) => page.evaluate(ids => { const h = document.querySelector('#main').innerHTML; return ids.map(i => h.indexOf(i)); }, ids);
const stairs = s => s.e.filter(e => e.c === 'stair');
// how much of a canvas is not the background: a drawn trace has bright pixels
const lit = (page, id) => page.evaluate(i => { const c = document.getElementById(i), x = c.getContext('2d'), d = x.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let k = 0; k < d.length; k += 4) if (d[k] + d[k + 1] + d[k + 2] > 300) n++; return n; }, id);

test('one page, two halves side by side; GPS first; Pulse opens the heart rate; Running is on the Training Hall; nothing pre-selected', async () => {
  const { page, ctx, errors } = await bootC();
  // casual half: halves, then GPS check-in, then the hand log
  const o1 = await orderOf(page, ['id="stt-casual"', 'id="stt-workout"', 'id="st-casual"', 'id="v6gps"', 'id="stman"']);
  assert.ok(o1.every((v, i) => v >= 0 && (i === 0 || v > o1[i - 1])), 'halves → GPS check-in → hand log: ' + o1);
  const box = id => page.$eval(id, e => { const r = e.getBoundingClientRect(); return { x: r.left, w: r.width, y: r.top }; });
  const [c, w] = [await box('#stt-casual'), await box('#stt-workout')];
  assert.ok(Math.abs(c.y - w.y) < 2 && w.x > c.x + c.w - 2, 'the two halves are side by side, not one above the other');
  assert.equal(await page.getAttribute('#stt-casual', 'aria-current'), 'page');
  assert.match(await page.textContent('#stsec-t b'), /^Stairs$/, 'the section is titled Stairs');
  assert.doesNotMatch(await page.textContent('main'), /Stair Mountain|summit path|WANDERER|STAIR QUEST|Casual climbing/);
  assert.match(await page.textContent('#st-casual'), /Check in by GPS[\s\S]*log a climb by hand/);
  assert.equal(await page.locator('#st-run, #v6run, #v6rb').count(), 0, 'no Running on the Stairs page');
  // no demo / placeholder stairway, no default selection
  assert.equal(await page.evaluate(() => STAIRS.some(s => s.angle === 7.26 || (s.id === 'ST01' && s.name !== 'Tangga dalam Blok E'))), false);
  assert.doesNotMatch(await page.textContent('#main'), /7\.26/);
  assert.equal(await page.locator('.sqlist .chip, .stcats').count(), 0, 'no stairway list to scroll: staircases are picked on the map');
  assert.match(await page.textContent('.stloc'), /No staircase picked yet/);
  assert.equal(await page.locator('#wk-loc').count(), 0, 'the workout is the other half');
  // the workout half
  await page.click('#stt-workout');
  assert.equal(await page.getAttribute('#stt-workout', 'aria-current'), 'page');
  const o2 = await orderOf(page, ['id="stt-workout"', 'PACE &amp; BREATHE', 'id="sthrc"', 'id="stseal"']);
  assert.ok(o2.every((v, i) => v >= 0 && (i === 0 || v > o2[i - 1])), 'halves → workout → heart rate → seal: ' + o2);
  assert.match(await page.textContent('#wk-loc'), /No staircase picked yet/);
  assert.equal(await page.locator('#stman').count(), 0);
  // no Pulse page, no separate pulse form or history, no Measure Pulse button
  for (const sel of ['#pb', '[data-a="savepulse"]', '#ecg', '#sd', '#sn']) assert.equal(await page.locator(sel).count(), 0, sel);
  assert.doesNotMatch(await page.textContent('#main'), /MEASURE PULSE|HISTORY \(Time \| Activity \| BPM\)|No pulse entries/);
  await go(page, 'health');
  const tiles = await page.$$eval('#hub [data-v]', b => b.map(x => x.dataset.v + ':' + x.querySelector('b').textContent));
  assert.deepEqual(tiles.map(t => t.split(':')[0]), ['food', 'sleep', 'stair', 'exercise', 'stress', 'body', 'stats', 'score']);
  assert.ok(tiles.includes('stair:Stairs'));
  // old routes: Pulse (Heartstone Hall) opens the heart-rate card; Running opens the Training Hall's Running Road
  await go(page, 'pulse');
  assert.equal(await page.evaluate(() => S.v), 'campus', 'the Campus page, logging in the Observatory');
  assert.equal(await page.getAttribute('#stt-workout', 'aria-current'), 'page');
  assert.deepEqual(await page.evaluate(() => [scrollY, !!document.querySelector('#cmplog #sthrc')]), [0, true], 'Pulse opens the top, with the heart-rate card in Details');
  await page.evaluate(() => { window.L = { map: () => ({ on() {}, remove() {}, fitBounds() {}, setView() {} }), tileLayer: () => ({ addTo() {} }), polyline: () => ({ addTo() { return this; }, getBounds() {} }) }; });
  await go(page, 'run');
  assert.equal(await page.evaluate(() => S.v), 'exercise');
  assert.ok(await page.evaluate(() => Math.abs(document.getElementById('xrun-h').getBoundingClientRect().top) < 40), 'Running opens its section');
  assert.equal(await page.locator('#v6run [data-a="runstart"]').count(), 1, 'running controls intact');
  // the map is not loaded for someone who only trains
  assert.equal(await page.locator('#map [data-a="runmap"], #map').count() > 0, true);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('casual climb by hand: needs a stairway and valid counts, saves one unified session, no pulse entry', async () => {
  const { page, ctx, errors } = await bootC();
  await fillSteps(page, '#ss', '12'); await page.fill('#sc', '2');
  await page.click('[data-a="savestair"]');
  assert.equal((await state(page)).e.length, 0, 'no stairway chosen: nothing saved, nothing invented');
  await pickStair(page, 'ST20');
  assert.match(await page.textContent('.stloc'), /penjana elektrik[\s\S]*Moderate[\s\S]*5\.35199/);
  await fillSteps(page, '#ss', '0'); await page.click('[data-a="savestair"]');
  assert.equal((await state(page)).e.length, 0, 'invalid counts rejected');
  await fillSteps(page, '#ss', '12'); await page.fill('#sc', '2');
  assert.match(await page.textContent('#tot'), /12 steps × 2 climbs = 24 steps/);
  await page.click('#stman .hwwb'); await page.fill('#stman [data-hww-in="d"]', '2026-09-30'); await page.fill('#stman [data-hww-in="t"]', '07:15');
  await page.click('[data-a="savestair"]');
  const s = await state(page), e = s.e[0];
  assert.equal(s.e.length, 1);
  assert.equal(e.c, 'stair'); assert.equal(e.v, 24); assert.equal(e.d, '2026-09-30'); assert.equal(e.t, '07:15'); assert.equal(e.n, '');
  assert.deepEqual([e.m.sid, e.m.kind, e.m.src, e.m.steps, e.m.climbs, e.m.hrB, e.m.hrA, e.m.kcal, e.m.lat], ['ST20', 'casual', 'manual', 12, 2, null, null, null, 5.3519878]);
  assert.match(await hist(page), /penjana elektrik[\s\S]*CASUAL[\s\S]*BY HAND[\s\S]*24 steps \(2 × 12\)/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('GPS check-in writes the same session shape (casual, gps) and selects that stairway', async () => {
  const { page, ctx, errors } = await openApp();
  await ctx.grantPermissions(['geolocation']); await ctx.setGeolocation(AT_ST20);
  await page.waitForSelector('.wl'); await go(page, 'stair');
  await page.click('#v6gps [data-a="gpsfind"]'); await page.click('[data-a="gpsok"]');
  await page.waitForSelector('#v6gps .v6gpl');
  await page.click('[aria-label="Check in at Tangga sebelah rumah penjana elektrik ke Dewan Kenanga"]');
  await fillSteps(page, '#gps-s', '20'); await page.fill('#gps-c', '2');
  await page.click('[data-a="gpsconfirm"]');
  await page.waitForFunction(() => /Checked in at/.test(document.querySelector('#v6gps').textContent));
  const e = (await state(page)).e[0];
  assert.deepEqual([e.v, e.n, e.m.sid, e.m.kind, e.m.src, e.m.chk, e.m.hrB, e.m.hrA, e.m.kcal], [40, '', 'ST20', 'casual', 'gps', 'gps', null, null, null]);
  const norm = await page.evaluate(() => HWStairs.all()[0]);
  assert.deepEqual([norm.kind, norm.src, norm.total, norm.lat], ['casual', 'gps', 40, 5.3519878]);
  assert.equal(await page.evaluate(() => HWCampus.selected), 'ST20', 'the check-in picks that staircase in the Observatory');
  await page.click('#stt-workout');
  assert.match(await page.textContent('#wk-loc'), /penjana elektrik/, 'the workout uses the stairway checked in at');
  assert.match(await hist(page), /CASUAL[\s\S]*GPS CHECK-IN/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('workout: timer, heart rate before and after (two traces), calorie estimate, one session saved, survives a refresh', async () => {
  const { page, ctx, errors } = await boot();
  // nothing entered: no numbers are made up
  assert.match(await page.textContent('#sthrc'), /BEFORE WORKOUT[\s\S]*AFTER WORKOUT/);
  assert.equal(await page.getAttribute('#st-tr-b', 'data-bpm'), '');
  assert.match(await page.getAttribute('#st-tr-a', 'aria-label'), /not entered/);
  assert.doesNotMatch(await page.textContent('#wk-kcal'), /≈|kcal/, 'no energy numbers until ? is pressed');
  assert.match(await est(page), /Pace & Breathe timer, or type the workout time/);
  await page.keyboard.press('Escape');
  await pickStair(page, 'ST24');
  await page.fill('#wk-b', '72');
  await page.click('[data-a="pace"][data-i="2"]');
  await page.click('[data-a="pstart"]');
  await page.waitForTimeout(2200);
  assert.match(await page.textContent('#wk-time'), /^0:0[1-3]$/, 'the rhythm guide times the workout');
  await page.click('[data-a="pstop"]');
  assert.equal(await page.inputValue('#wk-b'), '72', 'typed values survive the re-render');
  // the workout draft survives a reload of the tab (a person refreshes seconds later; Chromium writes sessionStorage to the
  // tab's store shortly after a change, so an instant reload can miss the newest write)
  await page.waitForTimeout(1500);
  await page.reload(); await page.waitForSelector('.wl'); await go(page, 'pulse');
  assert.equal(await page.inputValue('#wk-b'), '72');
  assert.ok(await page.evaluate(() => HWStairs.draft.secs) >= 1, 'timer kept');
  await pickStair(page, 'ST24');
  await page.click('[data-a="pace"][data-i="2"]');
  await page.fill('#wk-a', '130');
  await page.waitForTimeout(300);
  assert.equal(await page.getAttribute('#st-tr-b', 'data-bpm'), '72');
  assert.equal(await page.getAttribute('#st-tr-a', 'data-bpm'), '130');
  assert.ok(await lit(page, 'st-tr-b') > 50 && await lit(page, 'st-tr-a') > 50, 'both traces drawn');
  assert.match(await page.textContent('#st-delta'), /72[\s\S]*130[\s\S]*\+58/);
  await fillSteps(page, '#wk-s', '30'); await page.fill('#wk-c', '3'); await page.fill('#wk-d', '8');
  // RETURNING profile (onboarding done): 60 kg, 165 cm, 16 y, male. BMR = 600 + 1031.25 − 80 + 5 = 1556.25 kcal/day
  // A = 9.3 MET × 1556.25/1440 × 8 = 80.4; B (Keytel, HR 130) = (−55.0969 + 82.017 + 11.928 + 3.2272)/4.184 × 8 = 80.5
  assert.doesNotMatch(await page.textContent('#wk-kcal'), /≈ 80/, 'the estimate stays hidden behind ?');
  const kc = await est(page);
  assert.match(kc, /ESTIMATED ENERGY USED[\s\S]*≈ 80[\s\S]*kcal[\s\S]*estimate, not a measurement[\s\S]*under-18s/);
  await page.keyboard.press('Escape');
  await page.click('[data-a="stwsave"]');
  const s = await state(page), e = stairs(s)[0];
  assert.equal(stairs(s).length, 1);
  assert.equal(s.e.filter(x => x.c === 'pulse').length, 0, 'no separate pulse entry');
  assert.deepEqual([e.v, e.m.sid, e.m.kind, e.m.src, e.m.pace, e.m.dur, e.m.hrB, e.m.hrA, e.m.hrS, e.m.kcal.m], [90, 'ST24', 'workout', 'manual', 'Vigorous', 8, 72, 130, 'manual', 'met+hr']);
  assert.ok(e.m.kcal.v >= 79 && e.m.kcal.v <= 81, JSON.stringify(e.m.kcal));
  assert.equal(await page.inputValue('#wk-b'), '', 'the form is cleared after saving');
  assert.match(await hist(page), /Tangga dalam Blok A[\s\S]*WORKOUT[\s\S]*VIGOROUS[\s\S]*90 steps[\s\S]*8 min[\s\S]*Before[\s\S]*72[\s\S]*After[\s\S]*130/);
  assert.doesNotMatch(await hist(page), /≈ ?80|kcal est/, 'the session card shows no energy number until ? is pressed');
  await stairHistory(page); await page.click('#stlog [data-hwh^="sk-"]');
  assert.match(await page.textContent('#hwh-pop'), /About 80 kcal[\s\S]*not a measurement/);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#sthrg svg .hb').count(), 1, 'chart: before point');
  assert.equal(await page.locator('#sthrg svg .ha').count(), 1, 'chart: after point');
  // everything that reads heart rate now reads the session
  await go(page, 'home');
  assert.match(await page.textContent('#tstat'), /Heart rate\s*130[\s\S]*after workout/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('missing data: no confirmed profile asks for it (no defaults used); invalid heart rate rejected; no wearable values invented', async () => {
  const seed = { ...RETURNING, s: { ...RETURNING.s, onb: 0 }, e: [entry('water', 250, 0)] };
  const { page, ctx, errors } = await boot({ seed });
  await page.fill('#wk-d', '10');
  const kc = await est(page);
  assert.match(kc, /NEEDS YOUR PROFILE[\s\S]*never guesses/);
  await page.click('#hwh-pop [data-a="stprofopen"]');
  assert.equal(await page.inputValue('#pf-a'), '', 'the app default age is not shown as if it were yours');
  assert.equal(await page.inputValue('#pf-w'), '');
  await page.fill('#pf-a', '30'); await page.fill('#pf-h', '170');
  await page.click('[data-a="stprof"]');
  assert.equal((await state(page)).p.cfm, undefined, 'incomplete profile not saved');
  await page.selectOption('#pf-s', 'f'); await page.fill('#pf-w', '58');
  await page.click('[data-a="stprof"]');
  const p = (await state(page)).p;
  assert.deepEqual([p.age, p.sex, p.h, p.w, p.cfm], [30, 'f', 170, 58, 1]);
  // F, 58 kg, 170 cm, 30 y: BMR = 580 + 1062.5 − 150 − 161 = 1331.5; Moderate 6.8 MET × 10 min → 62.9 kcal (no heart rate: one method)
  const k2 = await est(page);
  assert.match(k2, /≈ 63[\s\S]*kcal/);
  assert.doesNotMatch(k2, /range|under-18s/);
  await page.keyboard.press('Escape');
  await pickStair(page, 'ST03');
  await fillSteps(page, '#wk-s', '10'); await page.fill('#wk-c', '1');
  await page.fill('#wk-a', '400');
  await page.click('[data-a="stwsave"]');
  assert.equal(stairs(await state(page)).length, 0, '400 BPM rejected');
  await page.fill('#wk-a', '');
  await page.click('[data-a="stwsave"]');
  const e = stairs(await state(page))[0];
  assert.deepEqual([e.m.kind, e.m.hrB, e.m.hrA, e.m.hrS, e.m.dur, e.m.kcal.v, e.m.kcal.m], ['workout', null, null, undefined, 10, 63, 'met']);
  assert.equal(await (await stairHistory(page), page).locator('#stlog .stsh').count(), 0, 'no heart-rate bars for a workout without heart rate');
  assert.match(await page.textContent('#sthrg'), /No heart rates yet/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('estimate(): the formula, and it refuses to work without its inputs', async () => {
  const { page, ctx, errors } = await boot();
  const r = await page.evaluate(() => {
    const P = { age: 25, sex: 'm', h: 180, w: 75 };
    return {
      easy: HWStairs.estimate({ pace: 'Easy', dur: 10 }, P),
      hr: HWStairs.estimate({ pace: 'Moderate', dur: 10, hrA: 140 }, P),
      lowhr: HWStairs.estimate({ pace: 'Moderate', dur: 10, hrA: 70 }, P),
      noP: HWStairs.estimate({ pace: 'Easy', dur: 10 }, null), noD: HWStairs.estimate({ pace: 'Easy' }, P), noPace: HWStairs.estimate({ dur: 5 }, P), MET: HWStairs.MET };
  });
  // M 75 kg 180 cm 25 y: BMR = 750 + 1125 − 125 + 5 = 1755 → 1.21875 kcal/min. Easy 4.5 MET × 10 min = 54.8
  assert.deepEqual([r.easy.v, r.easy.m, r.easy.minor], [55, 'met', false]);
  // Moderate: 6.8 × 1.21875 × 10 = 82.9; Keytel: (−55.0969 + 88.326 + 14.91 + 5.0425)/4.184 × 10 = 127.1 → mean 105
  assert.deepEqual([r.hr.v, r.hr.lo, r.hr.hi, r.hr.m], [105, 83, 127, 'met+hr']);
  assert.equal(r.lowhr.m, 'met', 'a heart rate below 90 BPM is outside the heart-rate equation, so it is not used');
  assert.deepEqual([r.noP.need, r.noD.need, r.noPace.need], ['profile', 'duration', 'pace']);
  assert.deepEqual(r.MET, { Easy: 4.5, Moderate: 6.8, Vigorous: 9.3 });
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('old data: stair sessions and pulse entries kept untouched; sessions read through one model; pulse history not listed', async () => {
  const old = [
    entry('stair', 24, 2, { sid: 'ST01', loc: 'Tangga Selangkah Menara Gading', diff: 'MILD', steps: 12, climbs: 2, dur: 5, pace: 'Easy', hrB: 70, hrA: 96 }),
    entry('pulse', 96, 2, { st: 'After stairs' }),
    entry('stair', 40, 1, { sid: 'ST20', loc: 'Tangga sebelah rumah penjana elektrik ke Dewan Kenanga', diff: 'MODERATE', steps: 20, climbs: 2, dur: 0, pace: 'Easy', hrB: null, hrA: null, chk: 'gps' }, '09:30'),
    entry('pulse', 64, 1, { st: 'Resting' }, '07:00')];
  old[1].n = 'from stair session'; old[1].t = old[0].t;
  const seed = { ...RETURNING, e: old, b: { 'Stair Starter': '2026-01-01' } };
  const { page, ctx, errors } = await boot({ seed });
  const before = JSON.stringify(seed.e);
  const S2 = await page.evaluate(() => HWStairs.all().map(s => [s.kind, s.src, s.hrB, s.hrA, s.loc]));
  assert.deepEqual(S2, [['workout', 'manual', 70, 96, 'Tangga Selangkah Menara Gading'], ['casual', 'gps', null, null, 'Tangga sebelah rumah penjana elektrik ke Dewan Kenanga']]);
  const txt = await hist(page);
  assert.match(txt, /Tangga Selangkah Menara Gading[\s\S]*WORKOUT/, 'a session logged at the removed placeholder stairway keeps its name');
  assert.doesNotMatch(await page.textContent('#main'), /After stairs|Resting/, 'old pulse entries are not listed');
  for (const v of ['home', 'stats', 'guide', 'kingdom', 'badges', 'quests', 'set']) await go(page, v);
  await go(page, 'set');
  assert.doesNotMatch(await page.textContent('#main'), /from stair session/, 'pulse entries hidden from the entry list');
  assert.equal(await page.locator('select[data-ch="fc"] option:text-is("pulse")').count(), 0);
  await page.reload(); await page.waitForSelector('.wl'); await go(page, 'stair');
  const s = await state(page);
  assert.equal(JSON.stringify(s.e), before, 'nothing in the save was rewritten or deleted (page visits and a reload)');
  // Heartstone Hall still counts the old pulse days and the workout day
  assert.equal(await page.evaluate(() => rng(7).filter(d => logd('pulse', d)).length), 2);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('360 px: no sideways scroll, the two halves stay side by side, heart-rate cards fit', async () => {
  const { page, ctx, errors } = await boot({ viewport: { width: 360, height: 760 }, context: { isMobile: true, hasTouch: true } });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  const w = await page.evaluate(() => [...document.querySelectorAll('.sthr,.nst,#stseal,.stlogb,.stcount')].map(e => e.getBoundingClientRect()).map(r => r.right <= innerWidth + 1 && r.left >= -1));
  assert.ok(w.length > 5 && w.every(Boolean));
  const y = await page.$$eval('.sttabs .nst', b => b.map(x => Math.round(x.getBoundingClientRect().top)));
  assert.equal(y.length, 2); assert.ok(Math.abs(y[0] - y[1]) < 2, 'two halves in one row at 360 px');
  await page.tap('#stt-casual');
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'the casual half fits too');
  assert.ok(await page.evaluate(() => document.getElementById('v6gps') && document.getElementById('stman')));
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('stairway counts agree (36 total, 33 mapped), every stairway shows θ and its band, goal is labelled as a personal goal', async () => {
  const { page, ctx, errors } = await bootC();
  const d = await page.evaluate(() => ({ n: STAIRS.length, k: HWGps.counts(),
    by: CATS.map(c => stairsOf(c[1]).length), bad: STAIRS.filter(s => stairsOf(s.cat).includes(s) && ({ MILD: s.angle < 26, MODERATE: s.angle >= 26 && s.angle <= 31.2, VIGOROUS: s.angle > 31.2 })[s.cat] !== true).map(s => s.id) }));
  assert.deepEqual([d.n, d.k.total, d.k.mapped, d.k.unmapped, d.k.found], [36, 36, 33, 3, 0]);
  assert.deepEqual(d.by, [11, 12, 13]);
  assert.deepEqual(d.bad, [], 'stored category matches the angle band');
  const gps = await page.textContent('#v6gps');
  assert.match(gps, /33 of 36 stairways are on the map/);
  assert.match(gps, /discovered by GPS check-in: 0 of 33 on the map \(36 stairways in total\)/);
  const man = await page.textContent('#stman');
  assert.match(man, /36 stairways[\s\S]*Mild 11 \+ Moderate 12 \+ Vigorous 13/);
  assert.match(man, /Mild < 26°, Moderate 26–31\.2°, Vigorous > 31\.2°/);
  assert.match(man, /θ = tan⁻¹\(rise ÷ run\), from the stairway's stored data/);
  // every stairway shows θ in the Observatory's list, and θ with its band once picked
  await page.click('[data-a="cmptab"][data-t="list"]'); // ALL STAIRCASES (below the Details)
  const t = await page.$$eval('#cmplist .cmpmeta', e => e.map(x => x.textContent));
  assert.equal(t.length, 36);
  assert.ok(t.every(x => /θ \d+\.\d\d°/.test(x)), t.join('|'));
  for (const id of ['ST02', 'ST20', 'ST24']) { await pickStair(page, id); assert.match(await page.textContent('#cmplog .stloc'), /θ \d+\.\d\d° \(real\)/); assert.match(await page.textContent('#cmplog .stloc'), /Mild|Moderate|Vigorous/); }
  await stairHistory(page); // the summary and the goal are in the Stairs section (the history)
  assert.match(await page.textContent('.sthud, .ststats'), /steps[\s\S]*Today[\s\S]*sessions[\s\S]*workouts[\s\S]*BPM/);
  assert.match(await page.textContent('.stgoal'), /Personal goal: 0 of 100 steps[\s\S]*not a health measurement/);
  const small = await page.$$eval('#main button', b => b.filter(x => x.offsetParent && x.getBoundingClientRect().height < 44 && x.closest('.stjump,.cmplog .nst,.cmpitem')).length);
  assert.equal(small, 0, 'the halves and the staircase buttons are at least 44px tall');
  assert.deepEqual(errors, []);
  await ctx.close();
});

// Group 14 report methods: VO2 / kJ (Uth et al. 2004), the pulse as periodic motion, the measured-stairways table
test('project method: VO2 and kJ appear only with both heart rates and a profile weight; never saved or fed to the kcal estimate', async () => {
  const { page, ctx, errors } = await boot();
  await pickStair(page, 'ST24'); await page.click('[data-a="pace"][data-i="2"]');
  await page.fill('#wk-b', '72');
  await est(page);
  assert.equal(await page.locator('#hwh-pop .stproj').count(), 0, 'one heart rate is not enough');
  await page.fill('#wk-a', '130');
  assert.doesNotMatch(await page.textContent('#wk-kcal'), /VO₂|OUR PROJECT/, 'the project method is shown only inside ?');
  const box = await est(page);
  assert.match(box, /OUR PROJECT'S METHOD[\s\S]*VO₂ ≈ 27\.6 mL\/kg\/min \(1\.66 L\/min\)/);
  assert.doesNotMatch(await page.textContent('#hwh-pop .stproj'), /kJ \(/, 'no duration: VO₂ only');
  await page.keyboard.press('Escape');
  await page.fill('#wk-d', '8');
  await est(page);
  // 15.3 × 130/72 = 27.625 mL/kg/min; × 60 kg ÷ 1000 = 1.6575 L/min; × 8 min × 20.1 = 266.5 kJ; ÷ 4.184 = 63.7 kcal
  assert.match(await page.textContent('#hwh-pop .stproj'), /Energy released ≈ 267 kJ \(64 kcal\) in 8 min[\s\S]*VO₂ = 15\.3 × after ÷ before · energy = VO₂ × time × 20\.1 kJ\/L[\s\S]*Uth et al\., 2004[\s\S]*not a true maximum, so this is rough/);
  assert.match(await page.textContent('#hwh-pop'), /ESTIMATED ENERGY USED[\s\S]*OUR PROJECT'S METHOD/, 'the MET + Keytel estimate stays, the project method sits beside it');
  await page.keyboard.press('Escape');
  assert.deepEqual(await page.evaluate(() => { const v = HWStairs.projectVO2({ hrB: 72, hrA: 130, dur: 8 }); return [v.ml, v.lmin, v.kj, v.kcal].map(x => +x.toFixed(4)); }), [27.625, 1.6575, 266.526, 63.7012]);
  assert.equal(await page.evaluate(() => HWStairs.projectVO2({ hrB: 72, hrA: 130, dur: 8 }, null)), null, 'no profile: nothing');
  await fillSteps(page, '#wk-s', '30'); await page.fill('#wk-c', '3');
  await page.click('[data-a="stwsave"]');
  const e = stairs(await state(page))[0];
  assert.equal(JSON.stringify(e.m).includes('27.6'), false, 'the project value is not saved');
  assert.ok(e.m.kcal.v >= 79 && e.m.kcal.v <= 81, 'logged kcal is still MET + Keytel: ' + JSON.stringify(e.m.kcal));
  assert.doesNotMatch(await hist(page), /VO₂ ≈ 27/, 'the session card shows the project method only inside ?');
  await stairHistory(page); await page.click('#stlog [data-hwh^="sp-"]');
  assert.match(await page.textContent('#hwh-pop'), /VO₂ ≈ 27\.6 mL\/kg\/min[\s\S]*267 kJ \(64 kcal\) in 8 min/);
  await page.keyboard.press('Escape');
  assert.deepEqual(errors, []); await ctx.close();
});

test('pulse as periodic motion: f, T and ω under each trace with a help button', async () => {
  const { page, ctx, errors } = await boot();
  assert.match(await page.textContent('#st-pm-b'), /Enter a heart rate/);
  await page.fill('#wk-b', '60'); await page.fill('#wk-a', '120');
  assert.equal(await page.textContent('#st-pm-b'), '1.00 Hz · T 1.00 s · ω 6.28 rad/s');
  assert.equal(await page.textContent('#st-pm-a'), '2.00 Hz · T 0.50 s · ω 12.57 rad/s');
  await page.fill('#wk-a', '112');
  assert.equal(await page.textContent('#st-pm-a'), '1.87 Hz · T 0.54 s · ω 11.73 rad/s');
  await page.click('.stpm button');
  assert.match(await page.textContent('body'), /approximately periodic motion[\s\S]*faster pulse[\s\S]*RR = 60 ÷ BPM/i);
  assert.equal(await page.locator('.stpm button').count(), 2, 'one help button under each trace');
  assert.deepEqual(errors, []); await ctx.close();
});

test('picking a staircase in the Observatory chooses it for every form (line, workout); HWStairs.choose(id) rejects an unknown id; nothing is written', async () => {
  const { page, errors } = await bootC();
  assert.deepEqual(await page.evaluate(() => [HWStairs.choose('ST99'), HWStairs.pick]), [false, null], 'an unknown id chooses nothing');
  await pickStair(page, 'ST19');
  const name = await page.evaluate(() => STAIRS.find(s => s.id === 'ST19').name);
  assert.deepEqual(await page.evaluate(() => [HWStairs.pick, HWCampus.selected]), ['ST19', 'ST19']);
  assert.match(await page.textContent('#cmplog .stloc'), /Block Aisyah|Blok Aisyah/);
  assert.match(await page.textContent('#cmpdet'), new RegExp(name.replace(/[()/]/g, '.')), 'its Details hold the forms');
  await page.click('#stt-workout');
  assert.match(await page.textContent('#wk-loc'), /Block Aisyah|Blok Aisyah/, 'the workout half has it too');
  await page.evaluate(() => acts.cmpclear()); // from the file there is no map pill: clear by its action
  assert.equal(stairs(await state(page)).length, 0, 'choosing writes nothing');
  assert.deepEqual(errors, []);
});
test('measured stairways card: the three report stairs, report rank vs app band', async () => {
  const { page, ctx, errors } = await openApp();
  await go(page, "campus");
  await page.evaluate(() => HWCampusHud.aware(false));
  await stairHistory(page); // the measured stairways are in the Stairs section (the history)
  const rows = await page.$$eval('#ststudy tbody tr', r => r.map(x => [...x.cells].map(c => c.textContent.replace(/\s+/g, ' ').trim())));
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map(r => r.slice(1)), [['0.169', '0.311', '0.354', '28.5', 'Vigorous', 'Moderate'], ['0.157', '0.305', '0.343', '27.2', 'Moderate', 'Moderate'], ['0.149', '0.300', '0.335', '26.4', 'Mild', 'Moderate']]);
  assert.match(rows.map(r => r[0]).join('|'), /A · Generator stairs \(ST20\)\|C · Block Aisyah stairs \(ST19\)\|B · Block Kenanga stairs \(ST14\)/);
  // the report angles are the stored ones
  assert.deepEqual(await page.evaluate(() => ['ST20', 'ST19', 'ST14'].map(i => STAIRS.find(s => s.id === i).angle)), [28.52, 27.23, 26.43]);
  assert.match(await page.textContent('#ststudy'), /The report ranks these three stairs against each other\. The app uses fixed bands for all 36 campus stairways \(mild < 26°, moderate 26–31\.2°, vigorous > 31\.2°\), so all three are moderate here\./);
  assert.equal(await page.evaluate(() => document.querySelector('#ststudy details').open), false, 'collapsed by default');
  assert.equal(await page.evaluate(() => document.querySelector('#stlog').compareDocumentPosition(document.querySelector('#ststudy')) & Node.DOCUMENT_POSITION_FOLLOWING), 4);
  assert.deepEqual(errors, []); await ctx.close();
});

// Heart-rate recovery (Full Report v5, 4.2): the pulse one minute after stopping, and a prompt for the resting pulse
const wkEntry = (n, m, t = '12:00') => entry('stair', 90, n, { sid: 'ST24', loc: 'Tangga dalam Blok A', diff: 'MODERATE', steps: 30, climbs: 3, kind: 'workout', src: 'manual', pace: 'Moderate', dur: 8, ...m }, t);
const NOTE = /A guide only\. It varies with fitness, caffeine, sleep and how hard you climbed\. If you feel dizzy, have chest pain or feel unwell, stop and see a health professional\./;

test('recovery: optional "1 minute after" field, saved in m.hrR1, validated like the other heart rates', async () => {
  const { page, ctx, errors } = await boot();
  assert.match(await page.textContent('#sthrc'), /1 minute after you stop \(BPM\)[\s\S]*Rest quietly, count your pulse again one minute later\. Your heart should slow down after you stop\./);
  assert.deepEqual(await page.$eval('#wk-r', e => [e.type, e.min, e.max, e.required]), ['number', '30', '220', false]);
  await pickStair(page, 'ST24'); await page.click('[data-a="pace"][data-i="2"]');
  await fillSteps(page, '#wk-s', '30'); await page.fill('#wk-c', '3');
  await page.fill('#wk-r', '400'); await page.click('[data-a="stwsave"]');
  assert.equal(stairs(await state(page)).length, 0, '400 BPM rejected');
  await page.fill('#wk-r', '');
  await page.click('[data-a="stwsave"]');
  const e0 = stairs(await state(page))[0];
  assert.equal('hrR1' in e0.m && e0.m.hrR1 != null, false, 'optional: a workout without it saves as before');
  await pickStair(page, 'ST24'); await page.click('[data-a="pace"][data-i="2"]');
  await fillSteps(page, '#wk-s', '30'); await page.fill('#wk-c', '3');
  await page.fill('#wk-b', '72'); await page.fill('#wk-a', '130'); await page.fill('#wk-r', '98');
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => JSON.parse(sessionStorage.getItem('hw_wk_draft')).hrR1), '98', 'kept with the draft');
  await page.click('[data-a="stwsave"]');
  const e = stairs(await state(page))[1];
  assert.deepEqual([e.m.hrB, e.m.hrA, e.m.hrR1], [72, 130, 98]);
  assert.equal(await page.inputValue('#wk-r'), '', 'cleared after saving');
  assert.deepEqual(errors, []); await ctx.close();
});

test('recovery line: a drop, no drop, and nothing when the minute-after number is missing', async () => {
  const { page, ctx, errors } = await boot();
  await page.fill('#wk-a', '130');
  assert.equal((await page.textContent('#st-rec')).trim(), '', 'no number: no line');
  await page.fill('#wk-r', '98');
  const t = await page.textContent('#st-rec');
  assert.match(t, /Your heart rate fell by 32 BPM in one minute \(from 130 to 98\)\./);
  assert.match(t, /If you feel dizzy, have chest pain or feel unwell, stop and see a health professional\./, 'the safety line stays visible');
  await page.click('#st-rec .hwh'); await page.waitForSelector('#hwh-pop:not([hidden])');
  assert.match(await page.textContent('#hwh-pop'), /A guide only\. It varies with fitness, caffeine, sleep and how hard you climbed\./, 'the caveat is in the "?" panel');
  await page.keyboard.press('Escape');
  assert.doesNotMatch(t, /good|bad|diagnos[ie]s|healthy|unhealthy/i, 'no judgement');
  await page.fill('#wk-r', '131');
  assert.match(await page.textContent('#st-rec'), /Your heart rate did not fall in this minute\. Rest a little longer and count again\./);
  assert.doesNotMatch(await page.textContent('#st-rec'), /fell by/);
  await page.fill('#wk-r', '130');
  assert.match(await page.textContent('#st-rec'), /did not fall/, 'a drop of 0 is not a fall');
  await page.fill('#wk-a', ''); await page.fill('#wk-r', '98');
  assert.equal((await page.textContent('#st-rec')).trim(), '', 'needs the after number too');
  assert.deepEqual(errors, []); await ctx.close();
});

test('recovery: history table column and chart marker only when a listed workout has it; old entries unchanged', async () => {
  const old = [wkEntry(3, { hrB: 70, hrA: 120 })];
  const { page, ctx, errors } = await boot({ seed: { ...RETURNING, e: old } });
  const before = JSON.stringify(old);
  await stairHistory(page); // the heart-rate chart and table are in the Stairs section (the history)
  assert.deepEqual(await page.$$eval('#sthrg th', t => t.map(x => x.textContent)), ['Date', 'Before', 'After']);
  assert.equal(await page.locator('#sthrg svg .hr1').count(), 0);
  assert.doesNotMatch(await page.textContent('#sthrg'), /1 min after/);
  assert.match(await hist(page), /Before[\s\S]*70[\s\S]*After[\s\S]*120/);
  assert.equal(JSON.stringify((await state(page)).e), before, 'old entry untouched');
  await ctx.close();
  const seed = { ...RETURNING, e: [wkEntry(3, { hrB: 70, hrA: 120 }), wkEntry(1, { hrB: 72, hrA: 130, hrR1: 98 })] };
  const r = await boot({ seed });
  assert.deepEqual(await r.page.$$eval('#sthrg th', t => t.map(x => x.textContent)), ['Date', 'Before', 'After', '1 min after']);
  assert.deepEqual(await r.page.$$eval('#sthrg tr:nth-child(2) td', t => t.map(x => x.textContent)).then(x => x.slice(1)), ['72', '130', '98']);
  assert.deepEqual(await r.page.$$eval('#sthrg tr:nth-child(3) td', t => t.map(x => x.textContent)).then(x => x.slice(1)), ['70', '120', '–']);
  assert.equal(await r.page.locator('#sthrg svg .hr1').count(), 1, 'one marker, for the workout that has it');
  assert.match(await r.page.getAttribute('#sthrg .sthrsvg', 'aria-label'), /one minute after/);
  assert.match(await r.page.textContent('#sthrg .sthrsvg .pt:last-of-type title'), /after 130 · 1 min after 98 BPM/);
  assert.match(await r.page.textContent('#sthrg .stleg'), /1 min after/);
  assert.deepEqual(r.errors, []); await r.ctx.close();
});

test('recovery: 7-day average tile needs 2 qualifying workouts, shows nothing otherwise, and gives no XP or score weight', async () => {
  const tile = p => p.locator('#st-recavg').count();
  let r = await boot({ seed: { ...RETURNING, e: [wkEntry(1, { hrB: 70, hrA: 130, hrR1: 100 })] } });
  assert.equal(await tile(r.page), 0, 'one workout: no tile');
  assert.doesNotMatch(await r.page.textContent('.ststats'), /recovery|drop/i);
  await r.ctx.close();
  r = await boot({ seed: { ...RETURNING, e: [wkEntry(1, { hrB: 70, hrA: 130, hrR1: 100 }), wkEntry(2, { hrB: 70, hrA: 140 }), wkEntry(12, { hrB: 70, hrA: 150, hrR1: 100 })] } });
  assert.equal(await tile(r.page), 0, 'a workout without it, and one older than 7 days, do not count');
  await r.ctx.close();
  r = await boot({ seed: { ...RETURNING, e: [wkEntry(1, { hrB: 70, hrA: 130, hrR1: 100 }), wkEntry(2, { hrB: 70, hrA: 140, hrR1: 105 })] } });
  assert.equal(await tile(r.page), 1);
  assert.match(await r.page.textContent('#st-recavg'), /33[\s\S]*BPM drop[\s\S]*Average recovery, last 7 days/);
  assert.deepEqual(r.errors, []); await r.ctx.close();
  // saving a recovery value gives the same XP as saving without it
  const xp = async v => { const q = await boot(); await pickStair(q.page, 'ST24'); await q.page.click('[data-a="pace"][data-i="2"]');
    await fillSteps(q.page, '#wk-s', '30'); await q.page.fill('#wk-c', '3'); await q.page.fill('#wk-a', '130'); await q.page.fill('#wk-r', v);
    await q.page.click('[data-a="stwsave"]'); const x = (await state(q.page)).xp; await q.ctx.close(); return x; };
  assert.equal(await xp('98'), await xp(''), 'no XP for the recovery value');
});

test('resting pulse hint (inside ?): only with an after number and no before number; the button focuses the field', async () => {
  const { page, ctx, errors } = await boot();
  const hint = async () => { await est(page); const n = await page.locator('#hwh-pop #st-rhint').count(); await page.keyboard.press('Escape'); return n; };
  const proj = async () => { await est(page); const n = await page.locator('#hwh-pop .stproj').count(); await page.keyboard.press('Escape'); return n; };
  assert.equal(await hint(), 0, 'nothing entered');
  await page.fill('#wk-b', '72');
  assert.equal(await hint(), 0, 'before only');
  await page.fill('#wk-a', '130');
  assert.equal(await hint(), 0, 'both filled: the project panel takes over');
  assert.equal(await proj(), 1);
  await page.fill('#wk-b', '');
  assert.equal(await hint(), 1);
  assert.equal(await proj(), 0);
  const t = await est(page);
  assert.match(t, /Add your resting pulse \(count it before you start\) to see VO₂ and energy by our project's method\./);
  assert.doesNotMatch(t, /Use today's resting pulse/, 'no resting pulse logged today: no one-tap offer');
  await page.click('#hwh-pop #st-rhint [data-a="stfocusb"]');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'wk-b');
  await page.fill('#wk-a', '');
  assert.equal(await hint(), 0, 'after number removed: hint gone');
  assert.deepEqual(errors, []); await ctx.close();
});

test('resting pulse: one tap uses the pulse logged today (same reading as the Health Score), never filled silently', async () => {
  const seed = { ...RETURNING, e: [wkEntry(0, { hrB: 64, hrA: 110 }, '08:00'), wkEntry(0, { hrB: 68, hrA: 115 }, '09:00')] };
  const { page, ctx, errors } = await boot({ seed });
  assert.equal(await page.inputValue('#wk-b'), '', 'not filled on load');
  await page.fill('#wk-a', '130');
  assert.equal(await page.inputValue('#wk-b'), '', 'not filled when the after number is typed');
  const rest = await page.evaluate(() => rest(today()));
  assert.equal(rest, 66, 'the Health Score reading: the average of today\'s before-workout numbers');
  assert.match(await est(page), new RegExp('Use today\'s resting pulse \\(' + rest + ' BPM\\)'));
  assert.equal(await page.inputValue('#wk-b'), '', 'offering is not filling');
  await page.click('#hwh-pop #st-rhint [data-a="strest"]');
  assert.equal(await page.inputValue('#wk-b'), String(rest));
  await est(page);
  assert.equal(await page.locator('#hwh-pop #st-rhint').count(), 0);
  assert.match(await page.textContent('#hwh-pop .stproj'), /VO₂ ≈ /);
  await page.keyboard.press('Escape');
  assert.match(await page.textContent('#st-hs-b'), /Counted and typed in by you|Not entered/, 'it is the user\'s number now');
  assert.deepEqual(errors, []); await ctx.close();
  // yesterday's pulse is not offered
  const r = await boot({ seed: { ...RETURNING, e: [wkEntry(1, { hrB: 64, hrA: 110 })] } });
  await r.page.fill('#wk-a', '130');
  assert.doesNotMatch(await est(r.page), /Use today's resting pulse/);
  await r.ctx.close();
});

test('recovery + hint at 390 px: no sideways scroll, no console errors', async () => {
  const seed = { ...RETURNING, e: [wkEntry(0, { hrB: 64, hrA: 110, hrR1: 90 }), wkEntry(1, { hrB: 70, hrA: 130, hrR1: 98 })] };
  const { page, ctx, errors } = await boot({ seed, viewport: { width: 390, height: 800 }, context: { isMobile: true, hasTouch: true } });
  await page.fill('#wk-a', '135'); await page.fill('#wk-r', '99');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  const fits = await page.evaluate(() => [...document.querySelectorAll('#sthrc,#sthrg,#wk-kcal,#st-rhint,#st-rec,.ststats,#st-recavg,#wk-r')].map(e => e.getBoundingClientRect()).map(r => r.right <= innerWidth + 1 && r.left >= -1));
  assert.ok(fits.length >= 6 && fits.every(Boolean), String(fits));
  assert.deepEqual(errors, []); await ctx.close();
});

test('schema: hrR1 is kept when valid and repaired when it could carry markup', async () => {
  const { page, ctx } = await boot();
  const r = await page.evaluate(() => { const ok = { id: 'a1', c: 'stair', v: 1, m: { hrR1: 98 }, d: '2026-09-30', t: '07:00' }, bad = { id: 'a2', c: 'stair', v: 1, m: { hrR1: '<img src=x onerror=alert(1)>' }, d: '2026-09-30', t: '07:00' };
    return [HWSchema.cleanEntry(ok, 0), ok.m.hrR1, HWSchema.cleanEntry(bad, 1), bad.m.hrR1]; });
  assert.deepEqual(r, [0, 98, 1, 0]);
  await ctx.close();
});

test('before / after / 1-minute BPM tally with Heartstone Hall on the kingdom map, the Health Score reading and the home tile', async () => {
  const { page, ctx, errors } = await boot();
  await pickStair(page, 'ST24'); await page.click('[data-a="pace"][data-i="2"]');
  await fillSteps(page, '#wk-s', '30'); await page.fill('#wk-c', '3');
  await page.fill('#wk-b', '72'); await page.fill('#wk-a', '130'); await page.fill('#wk-r', '98');
  await page.click('[data-a="stwsave"]');
  assert.equal(await page.evaluate(() => rest(today())), 72, 'the Health Score resting reading is the before number');
  await go(page, 'home');
  assert.match(await page.textContent('#tstat'), /Heart rate\s*130[\s\S]*after workout/);
  await go(page, 'kingdom');
  await page.click('[data-a="kreg"][aria-label="Details for Heartstone Hall"]');
  const t = await page.textContent('#mo');
  assert.match(t, /last workout 72 → 130 BPM[\s\S]*fell 32 BPM after 1 min/);
  assert.doesNotMatch(t, /Ruined/, 'the hall is restored by the workout heart rates');
  assert.deepEqual(errors, []); await ctx.close();
  // a workout saved without the minute-after number reads exactly as before
  const r = await boot({ seed: { ...RETURNING, e: [wkEntry(0, { hrB: 70, hrA: 120 })] } });
  await go(r.page, 'kingdom'); await r.page.click('[data-a="kreg"][aria-label="Details for Heartstone Hall"]');
  const u = await r.page.textContent('#mo');
  assert.match(u, /last workout 70 → 120 BPM \(\d\d-\d\d\)/); assert.doesNotMatch(u, /fell/);
  await r.ctx.close();
});

// Heartstone Hall: LOG BEFORE / LOG AFTER (the numbers that are counted)
test('Heartstone Hall: LOG BEFORE / LOG AFTER save counted pulse entries; sealing a workout links them so nothing is counted twice', async () => {
  const { page, ctx, errors } = await boot();
  const pulses = async () => (await state(page)).e.filter(e => e.c === 'pulse');
  const logBtn = k => page.click(`[data-a="hrlog"][data-k="${k}"]`);
  assert.match(await page.textContent('.stcount'), /Nothing counted yet today/);
  await logBtn('b');
  assert.equal((await pulses()).length, 0, 'no number: nothing is logged');
  await page.fill('#wk-b', '20'); await logBtn('b');
  assert.equal((await pulses()).length, 0, 'outside 30 to 220 BPM: refused');
  const xp0 = (await state(page)).xp;
  await page.fill('#wk-b', '72'); await logBtn('b');
  await page.fill('#wk-a', '130'); await logBtn('a');
  const L = await pulses();
  assert.deepEqual(L.map(e => [e.v, e.m.when, e.m.st, e.m.src]), [[72, 'before', 'Before workout', 'manual'], [130, 'after', 'After workout', 'manual']]);
  assert.equal((await state(page)).xp - xp0, 10, '+5 XP for the first before and the first after of the day (more logs the same day give none)');
  assert.match(await page.textContent('.stcount'), /Before: 72 BPM · After: 130 BPM · change \+58/);
  assert.match(await page.textContent('#st-logs'), /BEFORE\s*72 BPM[\s\S]*AFTER\s*130 BPM|AFTER\s*130 BPM[\s\S]*BEFORE\s*72 BPM/);
  // worked example: what the rest of the app counts (units: BPM)
  const c = await page.evaluate(() => ({ rest: rest(today()), hr: hr(today()), s: hrS(today()), pulse: logd('pulse', today()), last: hrLast() }));
  assert.deepEqual([c.rest, c.hr, c.s, !!c.pulse, c.last.b, c.last.a, c.last.s], [72, 130, 2, true, 72, 130, 'log']);
  await go(page, 'home');
  assert.match(await page.textContent('#main'), /Heart rate[\s\S]{0,40}130[\s\S]{0,12}BPM/, 'the home tile shows the logged after-workout BPM');
  await go(page, 'pulse');
  // a second "before" the same day is counted too (an average), without more XP
  await page.fill('#wk-b', '76'); await logBtn('b');
  assert.equal(await page.evaluate(() => A('pulse', today()).filter(e => e.m.when === 'before').length), 2, 'two before-workout logs today');
  assert.equal(await page.evaluate(() => rest(today())), 74, 'the average of the logged before-workout numbers: (72 + 76) ÷ 2 = 74');
  // seal a workout with the numbers that were logged last (76 before, 130 after): those two logs now count through the workout
  await page.fill('#wk-a', '130');
  await pickStair(page, 'ST24'); await page.click('[data-a="pace"][data-i="2"]');
  await fillSteps(page, '#wk-s', '30'); await page.fill('#wk-c', '3'); await page.fill('#wk-d', '8');
  await page.click('[data-a="stwsave"]');
  const s = await state(page), w = s.e.find(e => e.c === 'stair');
  const linked = s.e.filter(e => e.c === 'pulse' && e.m.sess);
  assert.deepEqual(linked.map(e => e.v).sort((a, b) => a - b), [76, 130], 'the two logs the workout used');
  assert.ok(linked.every(e => e.m.sess === w.id), 'and both point at the workout');
  assert.equal(s.e.filter(e => e.c === 'pulse').length, 3, 'nothing was deleted or duplicated');
  const k = await page.evaluate(() => ({ b: hrv(today(), 'hrB'), a: hrv(today(), 'hrA'), s: hrS(today()) }));
  assert.deepEqual(k.b.sort(), [72, 76], 'the workout (76) and the one log it did not use (72), each once');
  assert.deepEqual(k.a, [130], 'the after-workout 130 is counted once, not twice');
  assert.equal(k.s, 2, 'the workout and the unused log');
  // a log can be deleted; the numbers follow
  await go(page, 'pulse');
  const del = page.locator('#st-logs .stlg', { hasText: '72' }).locator('[data-a="del"]');
  await del.click();
  assert.equal((await pulses()).length, 2);
  assert.equal(await page.evaluate(() => hrv(today(), 'hrB').join()), '76');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('Heartstone Hall: logged BPM lists in the entry log; old pulse entries without a "when" are still not read or listed', async () => {
  const old = [entry('pulse', 88, 3, { st: 'Resting' }, '07:00')];
  const { page, ctx, errors } = await boot({ seed: { ...RETURNING, e: old } });
  assert.equal(await page.evaluate(() => hrv(st.e[0].d, 'hrB').length + hrS(st.e[0].d)), 0, 'an old pulse entry (no when) is not read as a before / after number');
  await page.fill('#wk-a', '118'); await page.click('[data-a="hrlog"][data-k="a"]');
  await go(page, 'set');
  assert.match(await page.textContent('#v6log'), /After workout/);
  assert.doesNotMatch(await page.textContent('#v6log'), /Resting/);
  assert.deepEqual(errors, []);
  await ctx.close();
});
