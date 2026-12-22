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
