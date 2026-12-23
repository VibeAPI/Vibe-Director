// Data only. Never evaluate a user's video source.
export function parseSource(text, filename, frames) {
  if (typeof text !== 'string' || text.length > 4_000_000) throw Error('请提供不超过 4 MB 的源文件');
  const rows = [];
  function add(start, end, title, where) {
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      end < start ||
      end >= frames
    )
      throw Error(`帧范围与视频不匹配：${where}`);
    rows.push({
      start,
      end,
      title: String(title || '镜头')
        .replace(/[\r\n]/g, ' ')
        .slice(0, 100),
      where,
    });
  }
  if (/\.json$/i.test(filename)) {
    const data = JSON.parse(text),
      shots = Array.isArray(data) ? data : data.shots;
    if (!Array.isArray(shots)) throw Error('JSON 需要 shots 数组');
    shots.forEach((s, i) =>
      add(
        s.start,
        s.end ?? (shots[i + 1]?.start ?? frames) - 1,
        s.title || s.id,
        `${filename} · shots[${i}]`,
      ),
    );
  } else {
    // Explicit, one-line source annotations work across Python, JS/TS and JSX.
    text.split(/\r?\n/).forEach((line, i) => {
      const m = line.match(/^\s*(?:#|\/\/|\/\*|\{\/\*)\s*@vibe-shot\s+(\d+)\s*[-:]\s*(\d+)\s*(.*)$/);
      if (m) add(+m[1], +m[2], m[3].replace(/\s*\*\/\}?\s*$/, ''), `${filename}:${i + 1}`);
    });
  }
  if (!rows.length || rows.length > 10000)
    throw Error('需要 1–10000 个镜头。示例：// @vibe-shot 0-89 开场');
  return rows.sort((a, b) => a.start - b.start);
}
export function matches(rows, n) {
  return rows.filter((x) => x.start <= n.end && x.end >= n.start).map((x) => `${x.where} · ${x.title}`);
}

// Portable source-first review. The JSON is data, never executable source.
export function projectFrom(data) {
  const string = (v) => typeof v === 'string' && !!v.trim();
  if (data?.format !== 'vibe/1' || ![data.project, data.version, data.title].every(string))
    throw Error('请选择 vibe/1 分镜包，包含 project、version、title');
  if (![24, 25, 30, 50, 60].includes(data.fps) || !Number.isSafeInteger(data.frames) || data.frames < 1)
    throw Error('请检查分镜帧率和总帧数');
  if (!Array.isArray(data.shots) || !data.shots.length || data.shots.length > 10000)
    throw Error('需要 1–10000 个镜头');
  let cursor = 0;
  const ids = new Set();
  const paths = data.shots.map((s, i) => {
    const error = (why) => {
      throw Error(`第 ${i + 1} 镜：${why}`);
    };
    if (![s?.id, s?.chapter, s?.title, s?.action].every(string) || ids.has(s.id))
      error('请检查镜头 ID、章节、镜名与动作');
    ids.add(s.id);
    if (s.start !== cursor || !Number.isSafeInteger(s.end) || s.end < cursor || s.end >= data.frames)
      error(`帧区间应从 ${cursor} 开始，含尾帧，不能重叠或留空`);
    cursor = s.end + 1;
    if (
      !Array.isArray(s.sources) ||
      !s.sources.length ||
      s.sources.some(
        (r) =>
          !string(r?.file) ||
          /^(?:[\\/]|\w+:)|(?:^|[\\/])\.\.(?:[\\/]|$)/.test(r.file) ||
          !Number.isSafeInteger(r.line) ||
          r.line < 1 ||
          (r.excerpt != null && typeof r.excerpt !== 'string'),
      )
    )
      error('需要项目内源文件相对路径和正整数行号');
    if (
      s.preview != null &&
      (typeof s.preview !== 'string' ||
        !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(s.preview))
    )
      error('预览应为内嵌 JPEG、PNG 或 WebP');
    if (['dialogue', 'sound', 'speaker'].some((k) => s[k] != null && typeof s[k] !== 'string'))
      error('剧本字段需要是文字');
    return { ...s, where: s.sources.map((r) => `${r.file}:${r.line}`).join(' / ') };
  });
  if (cursor !== data.frames) throw Error('末镜尾帧与总帧数不符');
  return {
    project: data.project,
    version: data.version,
    title: data.title,
    frames: data.frames,
    fps: data.fps,
    paths,
  };
}

export function chaptersOf(paths) {
  const chapters = [];
  for (const s of paths) {
    if (!s.chapter) continue;
    const last = chapters.at(-1);
    if (last && last.title === s.chapter && last.end + 1 === s.start) last.end = s.end;
    else chapters.push({ title: s.chapter, start: s.start, end: s.end });
  }
  return chapters;
}
