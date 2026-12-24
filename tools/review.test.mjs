import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { bridge } from '../backend.mjs';
import { parseSource, matches } from '../source.mjs';

test('source locations across cuts, inclusive ranges, and errors', () => {
  const rows = parseSource('# @vibe-shot 0-29 intro\n# @vibe-shot 30-59 action', 'film.py', 60);
  assert.equal(matches(rows, { start: 29, end: 30 }).length, 2);
  assert.deepEqual(matches(rows, { start: 30, end: 30 }), ['film.py:2 · action']);
  assert.equal(parseSource('{"shots":[{"start":0},{"start":30}]}', 'shots.json', 60)[0].end, 29);
  assert.throws(() => parseSource('# @vibe-shot 1-90 bad', 'x.py', 60));
});
for (const state of ['accepted', 'unknown', 'rejected'])
  test(`receipt and duplicate protection: ${state}`, async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'director-test-'));
    let calls = 0;
    const run = async (args, input) => {
      if (args[1] === 'list')
        return {
          info: {
            threads: [
              { title: 'Cut', threadId: 'target-a' },
              { title: 'Cut', threadId: 'target-b' },
            ],
          },
        };
      assert.deepEqual(args, ['thread', 'send', 'target-b', '--message-file', '-', '--format', 'json']);
      assert.match(input, /Feedback/);
      calls++;
      if (state === 'accepted') return { ok: true, info: { threadId: 'target-b' } };
      return { ok: false, code: state === 'unknown' ? 'TIMEOUT' : 'THREAD_BUSY' };
    };
    let b = bridge(dir, run);
    t.after(() => {
      b.close();
      rmSync(dir, { recursive: true, force: true });
    });
    const media = 'a'.repeat(64),
      draft = { target: (await b.threads())[1].key, media, text: 'Feedback' };
    assert.throws(() => b.prepare({ ...draft, target: 'target-a' }));
    const a = b.prepare(draft),
      c = b.prepare(draft);
    assert.equal(calls, 0);
    const [r, other] = await Promise.all([b.deliver(a), b.deliver(c)]);
    assert.equal(r.state, state);
    assert.equal(other.state, 'sending');
    assert.equal(calls, 1);
    await assert.rejects(b.deliver(a));
    b.close();
    b = bridge(dir, run);
    assert.equal(b.receipts({ media })[0].state, state);
    assert.equal(
      b.prepare({ ...draft, target: (await b.threads())[1].key }).state,
      state === 'rejected' ? 'preview' : state,
    );
  });

import { projectFrom, chaptersOf } from '../source.mjs';
const segment = (i, chapter) => ({
  id: `s${i}`,
  chapter,
  title: `shot${i}`,
  action: 'walk',
  start: i * 30,
  end: i * 30 + 29,
  sources: [{ file: 'src/render.py', line: i + 1 }],
});
const board = {
  format: 'vibe/1',
  project: 'sample',
  version: 'v1',
  title: 'test',
  fps: 30,
  frames: 90,
  shots: [segment(0, 'A'), segment(1, 'A'), segment(2, 'B')],
};
test('source-only review: chapters and source refs use inclusive frames', () => {
  const { paths } = projectFrom(board);
  assert.deepEqual(chaptersOf(paths), [
    { title: 'A', start: 0, end: 59 },
    { title: 'B', start: 60, end: 89 },
  ]);
  assert.deepEqual(matches(paths, { start: 59, end: 60 }), [
    'src/render.py:2 · shot1',
    'src/render.py:3 · shot2',
  ]);
});
test('reject bad timelines and external previews before opening any media', () => {
  for (const change of [
    { id: 's1' },
    { start: 1 },
    { end: 30 },
    { sources: [] },
    { sources: [{ file: '../private', line: 1 }] },
    { preview: 'https://example.org/img.png' },
  ]) {
    const copy = structuredClone(board);
    Object.assign(copy.shots[0], change);
    assert.throws(() => projectFrom(copy));
  }
  assert.throws(() => projectFrom({ ...board, frames: 91 }));
});

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { setup } from '../setup.mjs';
import { invoke, reviewServer, tools } from '../director.mjs';
import { load, feedback, signature } from '../workflow.mjs';

test('one-click setup is repeatable and removal only touches managed files', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'vibe-setup-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  let transport = null;
  const cli = async (bin, args) => {
    if (bin === 'node') return { stdout: process.execPath };
    if (bin === process.execPath) return { stdout: '24' };
    assert.equal(bin, 'codex');
    assert.equal(args[2], 'vibe_director');
    if (args[1] === 'get') return { stdout: JSON.stringify({ transport }) };
    if (args[1] === 'add') transport = { command: args[4], args: [args[5]] };
    else if (args[1] === 'remove') transport = null;
  };
  assert.equal((await setup('status', home, cli)).ready, false);
  await setup('install', home, cli);
  await setup('install', home, cli);
  assert.equal((await setup('status', home, cli)).ready, true);
  assert.equal((await import(transport.args[0])).tools.length, 6);
  await setup('remove', home, cli);
  assert.equal(transport, null);
  const skill = join(home, 'skills/vibe-video-delivery/SKILL.md');
  assert.equal(existsSync(skill), false);
  writeFileSync(skill, 'local changes');
  await assert.rejects(setup('install', home, cli));
  assert.equal(readFileSync(skill, 'utf8'), 'local changes');
});
test('build a source project, serve only its review assets and reject stale notes', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'vibe-board-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, 'demo.vibe.json'),
    timeline = join(root, 'timeline.json');
  const source = structuredClone(board);
  source.shots.forEach((s) => (s.sources[0].file = 'scene.txt'));
  writeFileSync(join(root, 'scene.txt'), 'start\nnext\nend');
  writeFileSync(timeline, JSON.stringify(source));
  await invoke('vibe_create_project', { root, timeline, output: file });
  assert.equal((await invoke('vibe_get_shot', { file, shot: 2 })).sources[0].excerpt, 'next');
  assert.equal((await invoke('vibe_validate_project', { file })).frames, 90);
  await assert.rejects(invoke('vibe_get_shot', { file, shot: 4 }));
  const pkg = await load(file);
  const { server, url } = await reviewServer(pkg, 2, null, root);
  t.after(() => server.close());
  assert.equal((await fetch(url + 'project.json')).status, 200);
  assert.equal((await fetch(url + 'scene.txt')).status, 404);
  assert.equal((await fetch(url + 'film.mp4')).status, 404);
  const send = () =>
    fetch(url + 'notes', {
      method: 'POST',
      headers: { Origin: new URL(url).origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ seq: 0, notes: [{ body: 'timing', start: 28, end: 33 }] }),
    });
  assert.equal((await send()).status, 200);
  assert.equal((await send()).status, 409);
  const input = { project: board.project, version: board.version, signature: signature(pkg.doc) };
  assert.equal((await feedback(input, root)).notes[0].body, 'timing');
  await assert.rejects(feedback({ ...input, signature: 'changed' }, root));
  assert.deepEqual((await feedback({ ...input, version: 'other' }, root)).notes, []);
});

import { storySkill } from '../story.mjs';
import { mkdirSync, symlinkSync } from 'node:fs';

test('story skill is opt-in, independent of video setup, and keeps unrelated files', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'story-skill-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const run = (action) => storySkill(action, home);
  const dir = join(home, 'skills/story-continuity');
  assert.deepEqual(await run('status'), { state: 'absent' });
  await assert.rejects(run('other'));
  assert.equal(existsSync(dir), false);
  assert.equal((await run('install')).state, 'installed');
  assert.equal((await run('install')).state, 'installed');
  for (const file of ['SKILL.md', 'agents/openai.yaml', 'references/setup-payoff.md',
    'references/braided-time.md', 'references/shot-evidence.md']) {
    assert.deepEqual(readFileSync(join(dir, file)), readFileSync(new URL('../skills/story-continuity/' + file, import.meta.url)));
  }
  assert.equal(existsSync(join(home, 'vibe-director')), false);
  await run('remove');
  assert.equal(existsSync(dir), false);
  await run('install');
  writeFileSync(join(dir, 'references/mine.md'), 'user file');
  assert.equal((await run('remove')).state, 'external');
  assert.equal(readFileSync(join(dir, 'references/mine.md'), 'utf8'), 'user file');
});

test('never overwrite or remove existing, edited or linked story skills', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'story-custom-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const dir = join(home, 'skills/story-continuity');
  const run = (action) => storySkill(action, home);
  for (const state of ['external', 'linked', 'changed']) {
    if (state === 'changed') await run('install');
    else if (state === 'linked') symlinkSync(home, dir, 'dir');
    else mkdirSync(dir, { recursive: true });
    const path = join(dir, 'SKILL.md');
    writeFileSync(path, 'author copy');
    assert.equal((await run('status')).state, state === 'changed' ? 'changed' : 'external');
    await assert.rejects(run('install'));
    await assert.rejects(run('remove'));
    assert.equal(readFileSync(path, 'utf8'), 'author copy');
    rmSync(dir, { recursive: true, force: true });
  }
});
