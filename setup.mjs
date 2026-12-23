import { mkdir, readFile, lstat, unlink } from 'node:fs/promises';
import { join, dirname, delimiter } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { base, optional, hash, run, check, atomic } from './workflow.mjs';
const tool = 'vibe_director';
const skill = 'skills/vibe-video-delivery/';
const paths = [
  skill + 'SKILL.md',
  skill + 'agents/openai.yaml',
  ...[
    'director.mjs',
    'workflow.mjs',
    'source.mjs',
    'page.mjs',
    'review.mjs',
    'page.css',
    'assets/icon.png',
  ].map((s) => `vibe-director/runtime/${s}`),
];
const previousSkill = '96ceb5646c7e8fbf6334dab735449476cff3986ef9abe8e9d4d4832d5469d1ea';
const root = dirname(fileURLToPath(import.meta.url));
const source = (p) => join(root, p.replace('vibe-director/runtime/', ''));
const runner = async (bin, args) =>
  run(bin, args, {
    timeout: 12000,
    env: {
      ...process.env,
      PATH: [process.env.PATH, '/opt/homebrew/bin', '/usr/local/bin'].filter(Boolean).join(delimiter),
    },
  });
async function readMcp(exec) {
  try {
    return JSON.parse((await exec('codex', ['mcp', 'get', tool, '--json'])).stdout).transport;
  } catch (e) {
    if (e.stderr?.includes('No MCP server named')) return null;
    throw Error('未能读取 Codex CLI 配置，请检查 codex 命令');
  }
}
async function regular(path) {
  try {
    check((await lstat(path)).isFile(), '已有同名非普通文件');
    return await readFile(path);
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}
export async function setup(action = 'status', home = base(), exec = runner) {
  const runtime = join(home, 'vibe-director/runtime/director.mjs');
  const state = join(home, 'vibe-director/installed.json');
  const previous = JSON.parse(await optional(state)) || { files: {} };
  const mcp = await readMcp(exec);
  const ours = mcp?.args?.length === 1 && mcp.args[0] === runtime;
  const rows = [];
  for (const p of paths) {
    const dest = join(home, p),
      before = await regular(dest),
      after = await readFile(source(p));
    const changed = !before?.equals(after);
    const record = previous.files[p];
    if (
      action !== 'remove' &&
      changed &&
      before &&
      record?.hash !== hash(before) &&
      !(p === skill + 'SKILL.md' && hash(before) === previousSkill)
    )
      throw Error(`保留已修改的 ${p}，请先备份并移开同名文件`);
    rows.push({
      p,
      dest,
      changed,
      before,
      after,
      original: record ? record.original : before ? before.toString('base64') : null,
    });
  }
  check(!mcp || ours, '已有其他同名 MCP，请先核对 vibe_director');
  if (action === 'status')
    return {
      ready: !!ours && !rows.some((r) => r.changed) && previous.version === '0.7.0',
      managed: !!previous.version,
    };
  if (action === 'remove') {
    check(previous.version, '没有由 Vibe 安装的配置');
    if (ours && previous.registered) await exec('codex', ['mcp', 'remove', tool]);
    for (const r of rows) {
      const saved = previous.files[r.p];
      if (!saved || !r.before || hash(r.before) !== saved.hash) continue;
      if (saved.original === null) await unlink(r.dest);
      else await atomic(r.dest, Buffer.from(saved.original, 'base64'));
    }
    await unlink(state);
    return { ready: false, managed: false };
  }
  check(action === 'install', '不支持的操作');
  const node = (await exec('node', ['-p', 'process.execPath'])).stdout.trim();
  check(
    Number((await exec(node, ['-p', "process.versions.node.split('.')[0]"])).stdout) >= 22,
    '请安装 Node.js 22 或以上',
  );
  let added = false;
  const applied = [];
  try {
    for (const r of rows) {
      if (!r.changed) continue;
      await mkdir(dirname(r.dest), { recursive: true, mode: 0o700 });
      await atomic(r.dest, r.after);
      applied.push(r);
    }
    if (!ours) {
      await exec('codex', ['mcp', 'add', tool, '--', node, runtime]);
      added = true;
    }
    await atomic(
      state,
      JSON.stringify({
        version: '0.7.0',
        registered: added || !!previous.registered,
        files: Object.fromEntries(rows.map((r) => [r.p, { hash: hash(r.after), original: r.original }])),
      }),
    );
  } catch (err) {
    if (added) await exec('codex', ['mcp', 'remove', tool]);
    for (const r of applied.reverse())
      if (r.before) await atomic(r.dest, r.before);
      else await unlink(r.dest);
    throw err;
  }
  return { ready: true, managed: true };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(await setup(process.argv[2])));
