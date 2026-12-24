// Optional, offline skill. Never adopt or overwrite a pre-existing skill directory.
import { lstat, mkdir, readFile, rmdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';
import { base, check, hash } from './workflow.mjs';

const name = 'story-continuity';
const bundle = fileURLToPath(new URL(`./skills/${name}`, import.meta.url));
const files = ['SKILL.md', 'agents/openai.yaml', 'references/setup-payoff.md',
  'references/braided-time.md', 'references/shot-evidence.md'];
const receipt = '.vibe-director.json';

async function stat(path) {
  try {
    return await lstat(path);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    return null;
  }
}

async function status(dir) {
  const folder = await stat(dir);
  if (!folder) return 'absent';
  if (!folder.isDirectory()) return 'external';
  const marker = join(dir, receipt);
  if (!(await stat(marker))?.isFile()) return 'external';
  for (const sub of ['agents', 'references']) {
    if (!(await stat(join(dir, sub)))?.isDirectory()) return 'changed';
  }
  const hashes = {};
  for (const file of files) {
    const path = join(dir, file);
    if (!(await stat(path))?.isFile()) return 'changed';
    hashes[file] = hash(await readFile(path));
  }
  return (await readFile(marker, 'utf8')) === JSON.stringify(hashes) ? 'installed' : 'changed';
}

async function clean(dir, created) {
  for (const file of created.reverse()) await unlink(join(dir, file));
  for (const sub of ['agents', 'references', '']) {
    try {
      await rmdir(join(dir, sub)); // Never delete extra user files.
    } catch (e) {
      if (!['ENOTEMPTY', 'ENOENT', 'EEXIST'].includes(e.code)) throw e;
    }
  }
}

// CodexHost accepts the individual skill files, not nested archives. For these five
// small, fixed ASCII paths, write a deterministic ZIP (stored, no extra fields).
async function downloadZip() {
  const entries = [], directory = [];
  let offset = 0;
  for (const file of files) {
    const data = await readFile(join(bundle, file));
    const path = Buffer.from(`${name}/${file}`);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(((2026 - 1980) << 9) | 33, 12); // 2026-01-01
    header.writeUInt32LE(crc32(data), 14);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(path.length, 26);
    entries.push(header, path, data);
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50);
    record.writeUInt16LE(0x0314, 4); // Unix, ZIP 2.0
    header.copy(record, 6, 4);
    record.writeUInt16LE(0o100644, 40);
    record.writeUInt32LE(offset, 42);
    directory.push(record, path);
    offset += header.length + path.length + data.length;
  }
  const index = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...entries, index, end]).toString('base64');
}

export async function storySkill(action, home = base()) {
  if (action === 'download') return { zip: await downloadZip() };
  const dir = join(home, 'skills', name);
  const state = await status(dir);
  if (action === 'status') return { state };
  if (action === 'remove') {
    check(state === 'installed', '编导目录不属于插件或已修改，已保留本地文件');
    await clean(dir, [...files, receipt]);
    return { state: await status(dir) };
  }
  check(action === 'install', '不支持的编导操作');
  if (state === 'installed') return { state };
  check(state === 'absent', '已有同名目录，请先备份并移开，或只下载 ZIP');
  const data = await Promise.all(files.map((file) => readFile(join(bundle, file))));
  const hashes = Object.fromEntries(files.map((file, i) => [file, hash(data[i])]));
  await mkdir(dirname(dir), { recursive: true, mode: 0o700 });
  await mkdir(dir, { mode: 0o700 });
  const created = [];
  try {
    for (const sub of ['agents', 'references']) await mkdir(join(dir, sub), { mode: 0o700 });
    for (const file of [...files.slice(1), receipt, files[0]]) {
      const content = file === receipt ? JSON.stringify(hashes) : data[files.indexOf(file)];
      await writeFile(join(dir, file), content, { flag: 'wx', mode: 0o600 });
      created.push(file);
    }
  } catch (e) {
    await clean(dir, created);
    throw e;
  }
  return { state: 'installed' };
}
