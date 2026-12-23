// Shared by the host backend and the stdio tools. No network dependency.
import { createHash, randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, join, resolve, relative, isAbsolute, extname } from 'node:path';
import { mkdir, readFile, writeFile, rename, unlink, stat, realpath, open } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { projectFrom } from './source.mjs';
export const run = promisify(execFile);
export const base = () => resolve(process.env.CODEX_HOME || join(homedir(), '.codex'));
export const hash = (s) => createHash('sha256').update(s).digest('hex');
export const signature = (d) =>
  JSON.stringify([d.fps, d.frames, d.paths.map((s) => [s.id, s.start, s.end, s.chapter])]);
export function check(condition, message) {
  if (!condition) throw Error(message);
}
export async function optional(file) {
  try {
    return await readFile(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}
export async function atomic(file, body) {
  const tmp = file + '.' + randomUUID();
  await writeFile(tmp, body, { flag: 'wx', mode: 0o600 });
  try {
    await rename(tmp, file);
  } catch (e) {
    await unlink(tmp);
    throw e;
  }
}
export async function feedback(
  { project, version, signature: timeline, notes, seq },
  folder = join(base(), 'vibe-director', 'reviews'),
) {
  check(
    [project, version, timeline].every((s) => typeof s === 'string' && s.length > 0),
    '需要项目、版本与时间线',
  );
  const key = hash(JSON.stringify([project, version])),
    file = join(folder, key + '.json');
  let lock;
  if (notes !== undefined) {
    check(
      Array.isArray(notes) &&
        Buffer.byteLength(JSON.stringify(notes)) < 2000000 &&
        notes.every(
          (n) =>
            typeof n?.body === 'string' &&
            Number.isSafeInteger(n.start) &&
            n.start >= 0 &&
            Number.isSafeInteger(n.end) &&
            n.end >= n.start,
        ),
      '批注格式或大小不正确',
    );
    await mkdir(folder, { recursive: true, mode: 0o700 });
    lock = await open(file + '.lock', 'wx', 0o600);
  }
  try {
    const data = JSON.parse(await optional(file)) || {
      project,
      version,
      signature: timeline,
      notes: [],
      seq: 0,
    };
    check(data.signature === timeline, '镜头时间线与已有批注不符，请更换版本号');
    if (lock) {
      check(seq === data.seq, '批注已在另一页面更新，请重新打开');
      data.notes = notes;
      data.seq++;
      await atomic(file, JSON.stringify(data));
    }
    return data;
  } finally {
    if (lock) {
      await lock.close();
      await unlink(file + '.lock');
    }
  }
}
export async function load(file) {
  check(
    typeof file === 'string' && file.endsWith('.vibe.json') && isAbsolute(file),
    '需要 .vibe.json 的绝对路径',
  );
  const info = await stat(file);
  check(info.isFile() && info.size <= 32000000, '分镜包最大为 32 MB');
  const raw = await readFile(file, 'utf8');
  return { raw, doc: projectFrom(JSON.parse(raw)) };
}
export async function create({ root, timeline, output }) {
  check(
    [root, timeline, output].every((f) => typeof f === 'string' && isAbsolute(f)) &&
      output.endsWith('.vibe.json'),
    '请指定项目根目录、时间线和 .vibe.json 输出的绝对路径',
  );
  const dir = await realpath(root);
  async function inside(file) {
    const path = await realpath(resolve(dir, file));
    const rel = relative(dir, path);
    check(!rel.startsWith('..') && !isAbsolute(rel), '源文件必须位于本项目内');
    return path;
  }
  const input = await inside(timeline);
  check((await stat(input)).size <= 32000000, '时间线超过 32 MB');
  const doc = JSON.parse(await readFile(input, 'utf8'));
  let imageBytes = 0;
  projectFrom(doc);
  const cache = new Map();
  for (const shot of doc.shots) {
    for (const ref of shot.sources) {
      const src = await inside(ref.file);
      check(
        !relative(dir, src)
          .split(/[\\/]/)
          .some((p) => p.startsWith('.')) &&
          /\.(?:py|[cm]?[jt]sx?|json|txt|md|csv|srt|vtt|html|svg|css|yaml|yml|rs|swift|cpp|c|lua|psv|xml)$/i.test(
            src,
          ),
        '仅支持项目内明确列出的剧本或制作源文件',
      );
      if (!cache.has(src)) {
        check((await stat(src)).size <= 32000000, '源文件过大');
        cache.set(src, (await readFile(src, 'utf8')).split(/\r?\n/));
      }
      const line = cache.get(src)[ref.line - 1];
      check(line !== undefined, `${ref.file}:${ref.line} 行号不存在`);
      ref.excerpt = line.slice(0, 600);
    }
    if (shot.previewFile) {
      const path = await inside(shot.previewFile);
      imageBytes += (await stat(path)).size;
      check(imageBytes <= 24000000, '预览图总计超过 24 MB');
      const b = await readFile(path);
      const format =
        b[0] === 255 && b[1] === 216 && b[2] === 255
          ? 'jpeg'
          : b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
            ? 'png'
            : b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP'
              ? 'webp'
              : null;
      check(format, '只支持 JPEG/PNG/WebP');
      shot.preview = `data:image/${format};base64,${b.toString('base64')}`;
      delete shot.previewFile;
    }
  }
  projectFrom(doc);
  const data = JSON.stringify(doc);
  check(Buffer.byteLength(data) <= 32000000, '分镜包超过 32 MB');
  await inside(dirname(output));
  try {
    await writeFile(output, data, { flag: 'wx', mode: 0o600 });
  } catch (e) {
    if (e.code !== 'EEXIST' || (await readFile(output, 'utf8')) !== data) throw e;
  }
  return { file: output, shots: doc.shots.length, frames: doc.frames };
}
export async function probe(video, doc) {
  check(
    typeof video === 'string' &&
      isAbsolute(video) &&
      extname(video).toLowerCase() === '.mp4' &&
      (await stat(video)).isFile(),
    '请提供本地 MP4 的绝对路径',
  );
  const { stdout } = await run(
    'ffprobe',
    [
      '-v',
      'error',
      '-protocol_whitelist',
      'file',
      '-f',
      'mov',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=nb_frames,duration,avg_frame_rate,r_frame_rate',
      '-of',
      'json',
      video,
    ],
    { timeout: 15000 },
  );
  const s = JSON.parse(stdout).streams[0];
  const rate = (str) => {
    const [a, b] = str.split('/');
    return +a / +b;
  };
  check(
    s &&
      rate(s.avg_frame_rate) === doc.fps &&
      rate(s.r_frame_rate) === doc.fps &&
      Number(s.nb_frames) === doc.frames &&
      Math.abs(Number(s.duration) * doc.fps - doc.frames) < 0.51,
    '成片与分镜包的帧率、帧数或时长不符',
  );
  return { frames: doc.frames, fps: doc.fps, duration: Number(s.duration) };
}
