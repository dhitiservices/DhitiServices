// Film style (video spec "style": "film"): timing, page build, fact-check visibility, audio loudness.
// Self-contained and browser-free: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

process.env.DRY_RUN = '1';
process.env.LOG_QUIET = '1';

const { planFilm, buildFilm, FILM_TYPES } = await import('../src/render/film-scenes.js');
const { filmWarnings } = await import('../src/render/film.js');
const { composeFilmAudio, mixFilmAudio, SFX_KINDS } = await import('../src/render/film-audio.js');
const core = await import('../src/claims-core.js');

const SPEC = {
  style: 'film',
  caption: 'Full guide: https://www.dhitiservices.com/blog/example-post/',
  outro_text: 'Read the full **routine**',
  outro_vo_line: 'Read the full routine on dhitiservices.com.',
  scenes: [
    { type: 'glass', clip: '/nonexistent.mp4', headline: 'Same question.\n**Different** answers.', card: { kind: 'chat', title: 'Chat', label: 'Example', messages: [{ from: 'traveller', text: 'Hello?' }, { from: 'agent', text: 'Yes.' }, { from: 'agent2', text: 'No.' }] }, vo_line: 'Same question, different answers.' },
    { type: 'kinetic', eyebrow: 'What changed', text: 'The rules **changed**.', sub: 'A document', vo_line: 'The rules changed.' },
    { type: 'cards', cards: [{ heading: 'One', card: { kind: 'rows', rows: [{ label: 'Owner', value: 'Airline', status: 'ok' }] } }, { heading: 'Two', card: { kind: 'stat', stat: '14 working days' } }, { heading: 'Three', card: { kind: 'toggle', switch: 'Default', result: 'Choice' } }], vo_line: 'Three facts in a row.' },
    { type: 'kinetic', eyebrow: 'The trap', text: 'The **trap**.', card: { kind: 'rows', rows: [{ label: 'Scope', value: 'Unclear', status: 'warn' }] }, vo_line: 'The trap is here.' },
    { type: 'card', headline: 'Log **both**.', card: { kind: 'timeline', title: 'Case', label: 'Example', steps: [{ label: 'A', status: 'Logged' }, { label: 'B', status: 'Tracked' }] }, vo_line: 'Log both dates.' },
    { type: 'card', headline: 'Use a **note**.', card: { kind: 'checklist', title: 'Note', rows: ['One', 'Two'] }, vo_line: 'Use a note.' },
    { type: 'stack', text: 'One note.\n**One answer.**', vo_line: 'One note. One answer.' },
    { type: 'brand', intro: 'Meet', stat: '200+ trained specialists', pills: ['Support', 'Back office'], payoff: 'Handled.', vo_line: 'More than two hundred trained specialists.' },
  ],
};
const ASSETS = {
  css: '', runtime: '', fontCss: '', fontFamily: 'x', grain: 'data:,', url: 'dhitiservices.com/blog/example-post', outroText: 'Read the full **routine**',
  logo: { letters: 'data:,', lettersWhite: 'data:,', leaf: 'data:,', reverse: 'data:,', color: 'data:,', leafOrigin: '20% 60%', w: 640, h: 271 },
};

test('planFilm: authored timing, frame-snapped, end card appended', () => {
  const p = planFilm(SPEC);
  assert.equal(p.scenes.length, SPEC.scenes.length);
  assert.equal(p.end.type, 'end');
  for (const s of p.scenes) assert.ok(Math.abs(s.dur * 30 - Math.round(s.dur * 30)) < 1e-6, 'durations are whole frames');
  assert.equal(p.scenes[0].a, 0);
  assert.ok(p.total > 20 && p.total < 40, `total ${p.total}`);
  assert.throws(() => planFilm({ scenes: [{ type: 'nope' }] }), /unknown type/);
});

test('planFilm: re-times to a voiceover by vo_line words, never below the minimums', () => {
  const p = planFilm(SPEC, 26);
  const content = p.scenes.reduce((a, s) => a + s.dur, 0);
  assert.ok(Math.abs(content + p.end.dur - p.total) < 0.01);
  assert.ok(p.end.dur >= 3.2);
  assert.ok(p.total > 26 && p.total < 33, `total ${p.total}`);
  const brand = p.scenes.find((s) => s.type === 'brand');
  assert.ok(brand.dur >= 3.6);
  assert.ok(p.scenes.every((s) => s.k > 0));
});

test('buildFilm: every animated element exists, the thumbnail is posed, cues and SFX are complete', () => {
  const p = planFilm(SPEC);
  const b = buildFilm(p, SPEC, ASSETS);
  const ids = new Set([...b.page.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
  const missing = b.data.els.map((e) => e.id).filter((id) => !ids.has(id));
  assert.deepEqual(missing, []);
  for (const l of b.data.layers) assert.ok(ids.has(l.id), `layer ${l.id}`);
  assert.ok(b.data.thumb && b.data.thumb.until > 0.3 && b.data.thumb.ids.length > 5, 'hook card is posed for the thumbnail');
  assert.equal(b.footage.length, 1);
  assert.ok(b.cues.reveal > p.scenes.find((s) => s.type === 'brand').a);
  assert.ok(b.cues.riser[1] === b.cues.reveal);
  assert.ok(b.cues.tension, 'the "trap" scene darkens the music');
  assert.equal(b.cues.hits.length, 1);
  for (const e of b.sfx) assert.ok(SFX_KINDS.includes(e.kind), e.kind);
  for (const e of b.data.els) for (const keys of Object.values(e.t)) for (let i = 1; i < keys.length; i++) assert.ok(keys[i][0] >= keys[i - 1][0], 'keys sorted');
  assert.ok(FILM_TYPES.includes('glass'));
});

test('film text is visible to the claims check (numbers live in strings)', () => {
  const groups = core.creativeTextGroups('video', SPEC);
  const all = groups.flatMap((g) => g.fields.map((f) => f.text)).join(' | ');
  assert.match(all, /14 working days/);
  assert.match(all, /200\+ trained specialists/);
  assert.match(all, /Same question/);
  const errs = core.derivedTextErrors(groups, [{ id: 'x', kind: 'fact', verified: true, claim_text: 'The rules changed.' }], { what: 'video' });
  assert.ok(errs.some((e) => /14/.test(e)), 'an unbacked number is refused');
});

test('filmWarnings: footage limits and the script join', () => {
  assert.deepEqual(filmWarnings({ ...SPEC, voiceover_script: [...SPEC.scenes.map((s) => s.vo_line), SPEC.outro_vo_line].join(' ') }), []);
  const w = filmWarnings({ ...SPEC, voiceover_script: 'something else', scenes: [...SPEC.scenes, ...Array(3).fill({ type: 'glass', duration: 5 })] });
  assert.ok(w.some((x) => /footage moments/.test(x)) && w.some((x) => /4 s or less/.test(x)) && w.some((x) => /voiceover_script/.test(x)));
});

test('film audio: composed bed + SFX master to about -16 LUFS, deterministic', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dhiti-film-audio-'));
  try {
    const cues = { pulseAt: 1, tension: [2, 3], riser: [4.2, 5], reveal: 5, hits: [6], outroAt: 6.5 };
    const events = [{ kind: 'whoosh', t: 0.5 }, { kind: 'tick', t: 1.2 }, { kind: 'chime', t: 2 }, { kind: 'roll', t: 3 }, { kind: 'thud', t: 6 }];
    const a = await composeFilmAudio({ total: 8, cues, events, dir });
    const m = await mixFilmAudio({ music: a.music, sfx: a.sfx, total: 8, dir });
    assert.ok(Math.abs(m.stats.lufs + 16) <= 1, `lufs ${m.stats.lufs}`);
    assert.ok(m.stats.true_peak <= -1, `true peak ${m.stats.true_peak}`);
    const first = await fs.readFile(a.music);
    const b = await composeFilmAudio({ total: 8, cues, events, dir: await fs.mkdtemp(path.join(dir, 'b-')) });
    assert.ok(first.equals(await fs.readFile(b.music)), 'same timeline, same samples');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('reel style follows the planned publish month; saved reels keep theirs; default otherwise', async () => {
  const { resolveReelStyle, REEL_STYLES, DEFAULT_REEL_STYLE } = await import('../src/render/reel-styles.js');
  const { config } = await import('../src/config.js');
  assert.equal(DEFAULT_REEL_STYLE, 'classic');
  assert.equal(config.reelStyleByMonth['2026-12'], 'film');
  for (const s of Object.values(config.reelStyleByMonth)) assert.ok(REEL_STYLES[s], `unknown style ${s} in the month map`);
  const film = { scenes: SPEC.scenes };
  const classic = { scenes: [{ on_screen_text: 'Hook', clip: 'a.mp4' }] };
  assert.deepEqual(resolveReelStyle(film, { publishDate: '2026-12-02' }), { style: 'film', source: 'month', month: '2026-12' });
  assert.equal(resolveReelStyle(classic, { publishDate: '2027-01-05' }).style, 'classic');
  assert.equal(resolveReelStyle(classic, { publishDate: null }).style, 'classic');
  assert.equal(resolveReelStyle(classic, { publishDate: '2026-12-02' }).style, 'classic', 'an older spec in a film month keeps rendering');
  const kept = resolveReelStyle({ ...film, style: 'film' }, { publishDate: '2027-01-05' });
  assert.equal(kept.style, 'film');
  assert.match(kept.warning, /keeps its look/);
  assert.throws(() => resolveReelStyle(film, { publishDate: '2027-01-05' }), /neither/);
  assert.equal(resolveReelStyle(film, { publishDate: '2027-03-01', byMonth: { '2027-03': 'film' } }).style, 'film');
});
