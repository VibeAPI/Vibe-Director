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
