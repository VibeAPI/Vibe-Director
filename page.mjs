import { parseSource, matches, projectFrom, chaptersOf } from './source.mjs';
import { access, feedbackUI } from './review.mjs';
const pad = (n) => String(n).padStart(2, '0');
function time(frame, fps) {
  const rate = Math.round(fps),
    sec = Math.floor(frame / rate);
  return [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60, frame % rate].map(pad).join(':');
}
function node(tag, cls, content) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (content != null) e.textContent = content;
  return e;
}
function button(label, action, cls) {
  const b = node('button', cls, label);
  b.type = 'button';
  b.onclick = action;
  return b;
}
function select(name, options) {
  const e = node('select');
  e.setAttribute('aria-label', name);
  for (const [label, value] of options) e.add(new Option(label, value));
  return e;
}
function download(name, content, type) {
  const a = node('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
export function mount(root, api) {
  const host = node('section', 'vd'),
    header = node('header'),
    brand = node('img'),
    title = node('strong', '', 'Vibe审片导演台');
  brand.src = api.assets.url('assets/icon.png');
  brand.alt = '';
  const file = node('input');
  file.type = 'file';
  file.accept = 'video/*';
  file.hidden = true;
  const name = node('span', 'vd-name', '未打开项目'),
    choose = button('打开视频', () =>
      project &&
      api.movie &&
      project.project === api.project?.project &&
      project.version === api.project.version &&
      !bound
        ? open(api.movie)
        : file.click(),
    );
  const json = button('JSON', () => exportNotes(true)),
    md = button('导出清单 ↓', () => exportNotes(false));
  const attach = node('input');
  attach.type = 'file';
  attach.accept = '.json,.py,.js,.jsx,.tsx,.ts';
  attach.hidden = true;
  const sourceButton = button('打开分镜包', () => attach.click(), 'vd-primary'),
    back = button(
      '回传意见',
      () => {
        if (body.value.trim()) return notify('请先保存草稿');
        video.pause();
        return flow.show();
      },
      'vd-primary',
    );
  const intensity = select('通知强度', [
    ['静默', 'silent'],
    ['轻提醒', 'light'],
    ['强提醒', 'strong'],
  ]);
  try {
    intensity.value = localStorage.getItem('vd:alerts') || 'light';
  } catch {
    intensity.value = 'light';
  }
  const banner = node('div', 'vd-banner');
  banner.hidden = true;
  banner.setAttribute('role', 'status');
  let timeout;
  function notify(text) {
    status.textContent = text;
    clearTimeout(timeout);
    banner.hidden = true;
    if (intensity.value === 'silent') return;
    banner.replaceChildren(
      node('span', '', text),
      button('知道了', () => (banner.hidden = true)),
    );
    banner.hidden = false;
    if (intensity.value === 'strong') {
      try {
        const audio = new AudioContext(),
          osc = audio.createOscillator(),
          gain = audio.createGain();
        gain.gain.value = 0.075;
        osc.connect(gain);
        gain.connect(audio.destination);
        osc.start();
        osc.stop(audio.currentTime + 0.16);
        osc.onended = () => audio.close();
      } catch {}
    } else timeout = setTimeout(() => (banner.hidden = true), 2800);
  }
  intensity.onchange = () => {
    try {
      localStorage.setItem('vd:alerts', intensity.value);
    } catch {}
    notify('通知强度：' + intensity.selectedOptions[0].text);
  };
  const locationLabel = node('div', 'vd-source');
  const standalone = button('仅审视频', () => {
    if (body.value.trim() || editing) return notify('请先保存草稿');
    flow.hide();
    video.pause();
    project = null;
    virtual = false;
    bound = false;
    ready = false;
    paths = [];
    notes = [];
    video.onloadedmetadata = video.onerror = null;
    video.removeAttribute('src');
    video.load();
    if (uri) URL.revokeObjectURL(uri);
    uri = '';
    loadId++;
    intro.hidden = false;
    name.textContent = '未打开项目';
    a = b = pinned = null;
    seq = 0;
    status.textContent = '';
    rebuild();
    render();
    file.click();
  });
  header.append(
    brand,
    title,
    name,
    sourceButton,
    choose,
    standalone,
    md,
    json,
    intensity,
    back,
    file,
    attach,
  );
  if (api.backend?.invoke) {
    const guide = node('section', 'vd-setup');
    guide.hidden = true;
    const help = node('div'),
      state = node('b'),
      setupBtn = button('AI 工作流', () => {
        guide.hidden = !guide.hidden;
      });
    const configure = button('安装并启用', () => configureAI('install'), 'vd-primary');
    const remove = button('移除配置', () => configureAI('remove'));
    async function configureAI(action) {
      configure.disabled = remove.disabled = true;
      try {
        const result = await api.backend.invoke('workflowSetup', { action });
        state.textContent = result.ready ? '视频工具已配置' : '视频制作与审片';
        help.textContent = result.ready
          ? '新开 Codex 会话即可使用。移除视频配置不影响编导 Skill 或审片意见。'
          : '确认后在当前用户目录安装视频制作 Skill，注册 vibe_director 的 6 项本地工具。需要 Node.js 22+ 与 Codex CLI。';
        configure.textContent = result.managed ? '更新视频工具' : '安装并启用';
        configure.hidden = result.ready;
        remove.hidden = !result.managed;
        if (action === 'status' && !result.ready) guide.hidden = false;
      } catch (e) {
        state.textContent = '视频配置未完成';
        help.textContent = e.message;
        remove.hidden = true;
      } finally {
        configure.disabled = remove.disabled = false;
      }
    }
    const videoRow = node('section', 'vd-setup-row');
    videoRow.append(state, help, configure, remove);
    const storyRow = node('section', 'vd-setup-row');
    const storyInfo = node('div');
    const storyStatus = node('span', 'vd-skill-status', '正在检查…');
    storyStatus.setAttribute('role', 'status');
    storyInfo.append('编排分镜、伏笔与双时间线。可独立安装，不启用视频工具。', storyStatus);
    const getZip = button('下载 ZIP ↓', () => changeStory('download'));
    const addStory = button('安装编导', () => changeStory('install'), 'vd-primary');
    const dropStory = button('移除编导', () => changeStory('remove'));
    addStory.hidden = dropStory.hidden = true;
    async function changeStory(action) {
      getZip.disabled = addStory.disabled = dropStory.disabled = true;
      try {
        const result = await api.backend.invoke('storySkill', { action });
        if (action === 'download') {
          const bytes = Uint8Array.from(atob(result.zip), (ch) => ch.charCodeAt(0));
          download('story-continuity.zip', bytes, 'application/zip');
          return;
        }
        const messages = {
          absent: '未安装 · 可只下载 ZIP',
          external: '已有本地目录 · 不覆盖、不接管',
          installed: '已安装 · 新会话可用 $story-continuity',
          changed: '本地文件有变动 · 已保留',
        };
        storyStatus.textContent = messages[result.state];
        addStory.hidden = result.state !== 'absent';
        dropStory.hidden = result.state !== 'installed';
      } catch (e) {
        storyStatus.textContent = e.message;
      } finally {
        getZip.disabled = addStory.disabled = dropStory.disabled = false;
      }
    }
    storyRow.append(node('b', '', '剧本编导 Skill'), storyInfo, getZip, addStory, dropStory);
    const closeGuide = button('收起', () => {
      guide.hidden = true;
      setupBtn.focus();
    });
    guide.append(videoRow, storyRow, closeGuide);
    changeStory('status');
    header.insertBefore(setupBtn, intensity);
    host.append(guide);
    configureAI('status');
    api.backend
      .invoke('studioStatus', {})
      .then((result) => {
        if (!result?.running) return;
        const launch = button('本机分镜台', async () => {
          try {
            const reply = await api.backend.invoke('openStudio', {});
            if (reply.running) return;
          } catch {}
          notify('请先启动本机分镜服务');
        });
        header.insertBefore(launch, choose);
      })
      .catch(() => {});
  }
  const main = node('div', 'vd-main'),
    left = node('section', 'vd-player'),
    stage = node('div', 'vd-stage'),
    video = node('video');
  video.playsInline = true;
  video.preload = 'metadata';
  video.hidden = true;
  const intro = node('div', 'vd-empty');
  intro.append(
    node('div', 'vd-emblem', '▷'),
    node('strong', '', '从分镜开始审片'),
    node('p', '', '拖入 .vibe.json，先审剧本与画面，再绑定成片。'),
    button('选择分镜包', () => attach.click(), 'vd-primary'),
    button('仅审视频', () => file.click()),
  );
  const still = node('div', 'vd-still');
  still.hidden = true;
  stage.append(video, intro, still);
  const controls = node('div', 'vd-row');
  const fps = select(
    '帧率',
    [24, 25, 30, 50, 60].map((f) => [`${f} fps`, f]),
  );
  fps.value = '30';
  const play = button('▶', toggle, 'vd-play'),
    prev = button('−1 帧', () => seek(frame() - 1)),
    next = button('+1 帧', () => seek(frame() + 1));
  const timer = node('output', 'vd-time', '00:00:00:00'),
    mute = button('原声', () => {
      video.muted = !video.muted;
      mute.textContent = video.muted ? '静音' : '原声';
    });
  const before = button('上一镜', () => jump(-1)),
    after = button('下一镜', () => jump(1));
  const view = button('看分镜', () => {
    const n = frame();
    video.pause();
    virtual = !virtual;
    cursor = n;
    if (!virtual) video.currentTime = (cursor + 0.5) / +fps.value;
    sync();
  });
  controls.append(before, prev, play, next, after, timer, view, fps, mute);
  const rail = node('div', 'vd-rail'),
    marks = node('div', 'vd-marks'),
    scrub = node('input');
  scrub.type = 'range';
  scrub.min = 0;
  scrub.max = 1;
  scrub.value = 0;
  scrub.setAttribute('aria-label', '定位视频');
  rail.append(marks, scrub);
  const range = node('div', 'vd-row');
  const inBtn = button('I  设起点', () => mark('in')),
    outBtn = button('O  设终点', () => mark('out')),
    clear = button('清除选区', () => {
      selectMode(paths.length ? 'shot' : 'frame');
    }),
    length = node('span', 'vd-sub');
  const replay = button('回放选区', () => {
    const point = bounds();
    seek(point.start);
    until = point.end;
    toggle();
  });
  range.append(inBtn, outBtn, clear, replay, length);
  const tip = node(
    'div',
    'vd-help',
    'Shift + ← →  逐镜　　← →  逐帧　　I / O  选片段　　⌘ / Ctrl + Enter  保存',
  );
  const strip = node('div', 'vd-strip'),
    chaptersBar = node('div', 'vd-chapters'),
    detail = node('details', 'vd-code'),
    summary = node('summary', '', '查看制作源码'),
    snippets = node('div');
  detail.append(summary, snippets);
  left.append(stage, controls, strip, rail, chaptersBar, range, locationLabel, detail, tip);
  const panel = node('aside'),
    panelHead = node('div', 'vd-row'),
    count = node('b'),
    filter = select('筛选意见', [
      ['全部', 'all'],
      ['待处理', 'open'],
      ['已解决', 'done'],
    ]);
  panelHead.append(count, filter);
  const form = node('div', 'vd-form'),
    anchor = node('div', 'vd-anchor'),
    body = node('textarea');
  body.maxLength = 3000;
  body.placeholder = '写下这一帧或这段画面的修改意见…';
  body.rows = 3;
  const save = button('保存意见', submit, 'vd-primary'),
    status = node('span', 'vd-sub'),
    actions = node('div', 'vd-row');
  const cancel = button('取消编辑', () => {
    body.value = '';
    editing = pinned = a = b = null;
    mode = paths.length ? 'shot' : 'frame';
    save.textContent = '保存意见';
    sync();
  });
  actions.append(status, cancel, save);
  const modes = node('div', 'vd-modes');
  const kinds = { frame: '单帧', shot: '本镜头', chapter: '本章', range: '自选段' };
  for (const [k, title] of Object.entries(kinds)) {
    const btn = button(title, () => selectMode(k));
    btn.dataset.kind = k;
    modes.append(btn);
  }
  const scope = node('b', 'vd-scope');
  form.append(modes, scope, anchor, body, actions);
  const list = node('div', 'vd-list');
  const tabs = node('div', 'vd-tabs'),
    boards = node('div', 'vd-boards');
  const discuss = button('审片意见', () => tab(false)),
    browse = button('分镜剧本', () => tab(true));
  tabs.append(discuss, browse);
  panel.append(tabs, panelHead, form, list, boards);
  function tab(browsing) {
    boards.hidden = !browsing;
    for (const e of [panelHead, form, list]) e.hidden = browsing;
    browse.setAttribute('aria-pressed', browsing);
    discuss.setAttribute('aria-pressed', !browsing);
    if (browsing) reveal();
  }
  main.append(left, panel);
  const flow = feedbackUI({
    api,
    host,
    button,
    node,
    select,
    notify,
    context: () => {
      const open = sortedEntries().filter((n) => !n.done);
      return {
        key,
        count: open.length,
        blocked: !!body.value.trim() || writing || !ready,
        text: JSON.stringify(
          {
            ...identity(),
            video: name.textContent,
            fps: Number(fps.value),
            endInclusive: true,
            notes: open.map(({ timecode, start, end, body, source, kind, shotIds }) => ({
              kind,
              shotIds,
              timecode,
              start,
              end,
              body,
              source,
            })),
          },
          null,
          2,
        ),
      };
    },
  });
  host.prepend(header, banner);
  host.append(main);
  if (!api.backend?.invoke) back.hidden = true;
  root.append(host);
  let paths = [],
    seq = 0,
    writing = false,
    conflict = false,
    loadId = 0;
  function sortedEntries() {
    return [...notes]
      .sort((x, y) => x.start - y.start)
      .map((n) => ({
        ...n,
        timecode: label(n),
        source: matches(paths, n),
        shotIds: paths
          .filter((s) => s.start <= n.end && s.end >= n.start)
          .map((s) => s.id)
          .filter(Boolean),
      }));
  }
  let project = null,
    virtual = false,
    cursor = 0,
    mode = 'frame',
    pinned = null,
    active = -1,
    chapters = [],
    bound = false,
    until = null;
  const identity = () =>
    project ? { project: project.project, version: project.version, frames: project.frames } : {};
  const at = (rows, f) => rows.find((s) => s.start <= f && f <= s.end);
  function jump(by) {
    const n = frame(),
      s =
        by > 0
          ? paths.find((x) => x.start > n)
          : paths.findLast((x) => x.start < (at(paths, n)?.start ?? n));
    if (s) seek(s.start);
  }
  function reveal() {
    const card = boards.children[active];
    if (card && !boards.hidden)
      boards.scrollTop = Math.max(0, card.offsetTop - boards.clientHeight * 0.25);
  }
  function picture(s) {
    const img = node('img');
    img.alt = '';
    img.loading = 'lazy';
    img.src = s.preview;
    return img;
  }
  function rebuild() {
    active = -1;
    detail.hidden = true;
    chapters = chaptersOf(paths);
    tab(false);
    tabs.hidden = strip.hidden = before.hidden = after.hidden = !paths.length;
    boards.replaceChildren();
    strip.replaceChildren();
    chaptersBar.replaceChildren();
    browse.textContent = `分镜剧本 · ${paths.length}`;
    for (const [i, s] of paths.entries()) {
      const row = button('', () => seek(s.start), 'vd-card');
      if (s.preview) row.append(picture(s));
      const text = node('div');
      text.append(
        node('small', '', tc(s.start) + '  ' + (s.chapter || '')),
        node('b', '', pad(i + 1) + '  ' + s.title),
        node('span', '', [s.speaker, s.dialogue || s.action].filter(Boolean).join('　')),
      );
      row.append(text);
      boards.append(row);
    }
    for (const ch of chapters) {
      const btn = button(ch.title, () => seek(ch.start));
      btn.title = label(ch);
      chaptersBar.append(btn);
    }
    const count = Math.min(14, paths.length);
    for (let i = 0; i < count; i++) {
      const sample =
        at(paths, Math.floor(((i + 0.5) * (last() + 1)) / count)) ||
        paths[Math.floor((i * paths.length) / count)];
      const tile = button('', () => seek(sample.start));
      tile.title = sample.title;
      tile.setAttribute('aria-label', sample.title);
      if (sample.preview) tile.append(picture(sample));
      else tile.textContent = sample.title;
      strip.append(tile);
    }
    mode = paths.length ? 'shot' : 'frame';
    pinned = null;
    until = null;
  }
  function highlight(s) {
    const i = paths.indexOf(s);
    if (i === active) return;
    boards.children[active]?.removeAttribute('aria-current');
    active = i;
    boards.children[i]?.setAttribute('aria-current', 'true');
    reveal();
    [...chaptersBar.children].forEach((btn, j) =>
      btn.setAttribute('aria-current', chapters[j] === at(chapters, frame())),
    );
    still.replaceChildren();
    snippets.replaceChildren();
    detail.hidden = !s?.sources;
    if (!s) return;
    if (s.preview) still.append(picture(s));
    const description = node('div', 'vd-script');
    description.append(
      node('small', '', `${s.chapter || ''}  /  第 ${i + 1} 镜 · 分镜预览`),
      node('strong', '', s.title),
      node('p', '', [s.speaker, s.dialogue].filter(Boolean).join('　')),
      node('div', '', s.action),
    );
    if (s.sound) description.append(node('small', '', '声音 · ' + s.sound));
    still.append(description);
    for (const r of s.sources || []) {
      snippets.append(node('div', '', `${r.file}:${r.line}`));
      if (r.excerpt) snippets.append(node('pre', '', r.excerpt));
    }
  }
  function selectMode(kind) {
    if (body.value.trim() || editing) return notify('请先保存或清空草稿，再更改批注范围');
    video.pause();
    mode = kind;
    pinned = null;
    a = b = null;
    if (kind === 'range') a = frame();
    sync();
  }
  let shared = null;
  async function loadProject(data, shot = 1) {
    const doc = projectFrom(data);
    const id = 'vibe-project:1:' + JSON.stringify([doc.project, doc.version]);
    const token = ++loadId;
    let saved;
    const signature = JSON.stringify([
      doc.fps,
      doc.frames,
      doc.paths.map((s) => [s.id, s.start, s.end, s.chapter]),
    ]);
    const context = { project: doc.project, version: doc.version, signature };
    const syncNotes = api.backend?.invoke
      ? (change) => api.backend.invoke('reviewNotes', { ...context, ...change })
      : api.accessNotes && doc.project === api.project?.project && doc.version === api.project?.version
        ? api.accessNotes
        : null;
    if (syncNotes) {
      saved = await syncNotes();
      if (!saved.seq && api.backend?.invoke) {
        const legacy = await access(id).catch(() => null);
        if (
          legacy?.notes?.length &&
          legacy.signature === signature &&
          token === loadId &&
          confirm('检测到旧版批注。将它们复制到本机共享审片记录，供 Vibe MCP 读取？')
        )
          saved = await syncNotes({ seq: 0, notes: legacy.notes });
      }
    } else saved = await access(id);
    if (token !== loadId || writing || body.value.trim() || editing) return;
    if (saved && saved.signature !== signature)
      throw Error('同版本镜号、章节或时间线已变化，请更新 version 后重开');
    video.pause();
    video.onloadedmetadata = video.onerror = null;
    video.removeAttribute('src');
    video.load();
    if (uri) URL.revokeObjectURL(uri);
    uri = '';
    bound = false;
    virtual = true;
    flow.hide();
    shared = syncNotes;
    project = { project: doc.project, version: doc.version, frames: doc.frames, signature };
    key = id;
    fps.value = String(doc.fps);
    paths = doc.paths;
    ready = true;
    notes = saved?.notes || [];
    seq = saved?.seq || 0;
    editing = a = b = null;
    conflict = false;
    filter.value = 'all';
    cursor = paths[shot - 1]?.start || 0;
    name.textContent = doc.title + ' · ' + doc.version;
    name.title = name.textContent;
    save.textContent = '保存意见';
    status.textContent = shared ? '分镜 · 本机共享' : '分镜模式';
    intro.hidden = true;
    scrub.max = last();
    rebuild();
    render();
  }
  async function readFile(f) {
    if (!f || writing || flow.isBusy()) return;
    if (body.value.trim() || editing) return notify('请先保存草稿');
    const current = loadId;
    try {
      if (f.size > 32000000) throw Error('分镜包请控制在 32 MB 以内');
      const raw = await f.text();
      if (current !== loadId || writing) return;
      if (/\.json$/i.test(f.name)) {
        const data = JSON.parse(raw);
        if (data?.format === 'vibe/1') return await loadProject(data);
      }
      if (!ready || project) throw Error('请打开 vibe/1 分镜包。旧版标记请先单独打开视频后关联。');
      const timeline = parseSource(raw, f.name, last() + 1);
      if (paths.length && notes.length && !confirm('更换关联会重新计算所有意见的源码位置，是否继续？'))
        return;
      paths = timeline;
      rebuild();
      persist();
    } catch (e) {
      notify(e instanceof SyntaxError ? 'JSON 格式不正确' : e.message);
    }
  }
  attach.onchange = () => {
    const f = attach.files[0];
    attach.value = '';
    readFile(f);
  };
  let uri = '',
    key = '',
    notes = [],
    a = null,
    b = null,
    raf = 0,
    ready = false,
    editing = null;
  const last = () =>
    project
      ? project.frames - 1
      : ready
        ? Math.max(0, Math.ceil(video.duration * Number(fps.value)) - 1)
        : 0;
  const frame = () =>
    virtual ? cursor : Math.min(last(), Math.floor(video.currentTime * Number(fps.value) + 1e-6) || 0);
  const tc = (n) => time(n, Number(fps.value));
  const label = (n) => tc(n.start) + (n.end !== n.start ? ' – ' + tc(n.end) : '');
  function bounds() {
    if (pinned) return pinned;
    const n = frame();
    const segment = mode === 'shot' ? at(paths, n) : mode === 'chapter' ? at(chapters, n) : null;
    if (segment) return { kind: mode, start: segment.start, end: segment.end };
    if (mode !== 'range') return { kind: 'frame', start: n, end: n };
    const start = a ?? n,
      end = b ?? n;
    return { kind: mode, start: Math.min(start, end), end: Math.max(start, end) };
  }
  function sync() {
    const f = frame();
    timer.textContent = tc(f);
    scrub.value = f;
    length.textContent = ready ? '总长 ' + tc(last() + 1) : '';
    const current = at(paths, f),
      point = bounds(),
      target = at(paths, point.start);
    strip.style.setProperty('--cursor', `${((f + 0.5) / Math.max(1, last() + 1)) * 100}%`);
    highlight(current);
    const chapter = at(chapters, point.start);
    scope.textContent = ready
      ? (pinned ? '已锁定 · ' : '') +
        (point.kind === 'chapter'
          ? chapter?.title || '本章'
          : target
            ? `第 ${paths.indexOf(target) + 1} 镜 · ${target.title}`
            : kinds[point.kind])
      : '';
    anchor.textContent = ready ? label(point) : '先打开分镜包或视频';
    for (const btn of modes.children) {
      const k = btn.dataset.kind;
      btn.setAttribute('aria-pressed', k === point.kind);
      btn.disabled = !ready || (k === 'shot' && !current) || (k === 'chapter' && !at(chapters, f));
    }
    video.hidden = !ready || virtual;
    still.hidden = !ready || !virtual;
    view.hidden = !project || !bound;
    view.textContent = virtual ? '看成片' : '看分镜';
    choose.textContent = project ? (bound ? '更换成片' : '绑定成片') : '打开视频';
    sourceButton.textContent = ready && !project ? '关联源码' : '打开分镜包';
    for (const e of [prev, next, inBtn, outBtn, scrub, body, save]) e.disabled = !ready;
    play.disabled = mute.disabled = !ready || virtual;
    before.disabled = !current || current === paths[0];
    after.disabled = !current || current === paths.at(-1);
    clear.disabled = a === null && b === null && !pinned;
    replay.disabled = !ready || virtual || point.start === point.end;
    fps.disabled = notes.length > 0 || editing !== null || !!paths.length || !ready;
    cancel.hidden = !editing;
    save.disabled = !ready || writing || conflict || !body.value.trim();
    sourceButton.disabled = writing || flow.isBusy();
    standalone.hidden = !project;
    standalone.disabled = choose.disabled = writing || flow.isBusy();
    back.disabled = writing || conflict || !notes.some((n) => !n.done) || !ready || flow.isBusy();
    const near = matches(paths, { start: f, end: f });
    locationLabel.textContent = paths.length
      ? near.slice(0, 3).join(' / ') || '当前帧未映射到镜头'
      : '关联分镜 JSON 或含 @vibe-shot 标记的 Python、JS、TS 源码。';
    md.disabled = json.disabled = !notes.length;
  }
  function seek(n) {
    if (!ready) return;
    video.pause();
    until = null;
    cursor = Math.max(0, Math.min(last(), n));
    if (!virtual) video.currentTime = (cursor + 0.5) / Number(fps.value);
    sync();
  }
  function mark(side) {
    if (!ready) return;
    video.pause();
    if (pinned) return notify('请先保存或清空草稿');
    mode = 'range';
    if (side === 'in') {
      a = frame();
      b = null;
    } else {
      if (a === null) a = frame();
      b = frame();
    }
    sync();
  }
  function toggle() {
    if (!ready || virtual) return;
    if (!video.paused) video.pause();
    else video.play().catch(() => (status.textContent = '视频播放失败'));
  }
  function update() {
    if (until !== null && frame() >= until) {
      seek(until);
      return;
    }
    sync();
    if (!video.paused) raf = requestAnimationFrame(update);
  }
  video.onplay = () => {
    play.textContent = 'Ⅱ';
    cancelAnimationFrame(raf);
    update();
  };
  video.onpause = () => {
    until = null;
    play.textContent = '▶';
    cancelAnimationFrame(raf);
    sync();
  };
  video.onclick = toggle;
  video.ontimeupdate = sync;
  scrub.oninput = () => seek(Number(scrub.value));
  async function persist() {
    writing = true;
    flow.hide();
    render();
    try {
      const saved =
        project && shared
          ? await shared({ notes, seq })
          : await access(key, {
              fps: Number(fps.value),
              notes,
              paths: project ? [] : paths,
              signature: project?.signature,
              seq,
            });
      seq = saved.seq;
      notify('已保存到本机');
    } catch (e) {
      conflict = true;
      notify('本地保存失败或版本已变，请先导出再重开');
    } finally {
      writing = false;
      render();
    }
  }
  function render() {
    sync();
    list.replaceChildren();
    marks.replaceChildren();
    count.textContent = `审片意见 · ${notes.length}`;
    for (const note of [...notes].sort((x, y) => x.start - y.start)) {
      const dot = button('', () => seek(note.start), 'vd-dot' + (note.done ? ' done' : ''));
      dot.title = label(note);
      dot.style.left = `${(note.start / Math.max(1, last())) * 100}%`;
      marks.append(dot);
      if (filter.value !== 'all' && (filter.value === 'done') !== note.done) continue;
      const card = node('article', note.done ? 'done' : '');
      const row = node('div', 'vd-row');
      const link = button(
        label(note),
        () => {
          if (body.value.trim() && editing !== note.id) return notify('请先保存或清空草稿');
          seek(note.start);
          mode = note.kind || (note.start === note.end ? 'frame' : 'range');
          pinned = null;
          a = mode === 'range' ? note.start : null;
          b = mode === 'range' ? note.end : null;
          sync();
        },
        'vd-link',
      );
      row.append(
        link,
        node('small', '', (kinds[note.kind] || '批注') + ' · ' + (note.done ? '已解决' : '待处理')),
      );
      const footer = node('div', 'vd-row');
      footer.append(
        button(note.done ? '重新打开' : '✓ 标为解决', () => {
          if (writing || conflict) return;
          note.done = !note.done;
          persist();
        }),
        button('编辑', () => {
          if (body.value.trim() && editing !== note.id) {
            status.textContent = '请先保存当前草稿';
            return;
          }
          link.click();
          body.value = note.body;
          editing = note.id;
          pinned = { kind: mode, start: note.start, end: note.end };
          save.textContent = '更新意见';
          body.focus();
          sync();
        }),
      );
      card.append(row, node('p', '', note.body));
      if (paths.length) card.append(node('div', 'vd-source', matches(paths, note).join(' / ')));
      card.append(footer);
      list.append(card);
    }
    if (!list.children.length)
      list.append(node('p', 'vd-sub', notes.length ? '暂无匹配意见' : '暂停画面，记下第一条意见。'));
  }
  function submit() {
    if (!ready || writing || conflict) return;
    const text = body.value.trim();
    if (!ready || !text) {
      body.focus();
      return;
    }
    video.pause();
    const old = notes.find((n) => n.id === editing);
    if (old) Object.assign(old, bounds(), { body: text });
    else notes.push({ ...bounds(), id: crypto.randomUUID(), body: text, done: false });
    editing = null;
    save.textContent = '保存意见';
    body.value = '';
    pinned = a = b = null;
    mode = paths.length ? 'shot' : 'frame';
    filter.value = 'all';
    persist();
  }
  function open(f) {
    if (!f || writing || flow.isBusy()) return;
    if (body.value.trim() || editing) {
      status.textContent = '请保存或清空草稿后换片';
      file.value = '';
      return;
    }
    video.pause();
    if (project) {
      const token = ++loadId;
      cursor = frame();
      virtual = true;
      bound = false;
      file.value = '';
      if (uri) URL.revokeObjectURL(uri);
      uri =
        f === api.movie && ['/film.mp4', 'film.mp4'].includes(api.movie?.url)
          ? api.movie.url
          : URL.createObjectURL(f);
      video.onerror = () => {
        if (token === loadId) {
          notify('无法播放此视频，已保留分镜与批注');
          sync();
        }
      };
      video.onloadedmetadata = () => {
        if (token !== loadId) return;
        if (
          !Number.isFinite(video.duration) ||
          Math.abs(video.duration * Number(fps.value) - project.frames) > 0.51
        ) {
          notify('成片时长与分镜不匹配，未绑定。请核对版本与帧率');
          sync();
          return;
        }
        bound = true;
        virtual = false;
        video.currentTime = (cursor + 0.5) / Number(fps.value);
        status.textContent = '已绑定 · ' + f.name;
        sync();
      };
      video.src = uri;
      sync();
      return;
    }
    ready = false;
    notes = [];
    editing = null;
    a = b = null;
    save.textContent = '保存意见';
    status.textContent = '';
    key = 'vibe-director:1:' + JSON.stringify([f.name, f.size, f.lastModified]);
    flow.hide();
    paths = [];
    rebuild();
    seq = 0;
    conflict = false;
    const current = ++loadId;
    intro.hidden = false;
    video.hidden = true;
    fps.value = '30';
    name.textContent = f.name;
    name.title = f.name;
    if (uri) URL.revokeObjectURL(uri);
    uri = URL.createObjectURL(f);
    file.value = '';
    video.onloadedmetadata = async () => {
      if (!Number.isFinite(video.duration) || video.duration <= 0) {
        status.textContent = '无法读取时长';
        return;
      }
      try {
        let data = await access(key);
        if (current !== loadId) return;
        if (!data) {
          const old = JSON.parse(localStorage.getItem(key));
          if (old && Array.isArray(old.notes) && [24, 25, 30, 50, 60].includes(old.fps))
            data = await access(key, { seq: 0, notes: old.notes, fps: old.fps, paths: [] });
        }
        if (current !== loadId) return;
        if (data) {
          seq = data.seq;
          notes = data.notes;
          paths = data.paths;
          fps.value = data.fps;
        }
      } catch {
        if (current !== loadId) return;
        conflict = true;
        notify('数据库不可用，请检查客户端存储权限');
      }
      ready = true;
      filter.value = 'all';
      scrub.max = last();
      intro.hidden = true;
      video.hidden = false;
      rebuild();
      render();
    };
    video.onerror = () => {
      ready = false;
      video.hidden = true;
      intro.hidden = false;
      status.textContent = '不支持此视频格式';
      sync();
    };
    video.src = uri;
    render();
  }
  function exportNotes(asJSON) {
    const entries = sortedEntries();
    const text = asJSON
      ? JSON.stringify(
          {
            ...identity(),
            file: name.textContent,
            fps: Number(fps.value),
            endInclusive: true,
            notes: entries,
          },
          null,
          2,
        )
      : `# ${name.textContent} · ${fps.value} fps\n\n` +
        entries
          .map(
            (n) =>
              `- [${n.done ? 'x' : ' '}] ${n.timecode}  ${n.source.join(' / ')}  ${n.body.replace(/\n/g, '\n  ')}`,
          )
          .join('\n');
    download(
      name.textContent + (asJSON ? '.json' : '.md'),
      text,
      asJSON ? 'application/json' : 'text/markdown',
    );
  }
  fps.onchange = () => {
    a = b = null;
    scrub.max = last();
    render();
  };
  filter.onchange = render;
  file.onchange = () => open(file.files[0]);
  stage.ondragover = (e) => e.preventDefault();
  stage.ondrop = (e) => {
    e.preventDefault();
    const f = e.dataTransfer.files[0];
    if (f && /\.(json|py|jsx?|tsx?)$/i.test(f.name)) readFile(f);
    else open(f);
  };
  body.onfocus = () => video.pause();
  body.oninput = () => {
    if (!editing) pinned = body.value.trim() ? bounds() : null;
    sync();
  };
  host.tabIndex = 0;
  host.onkeydown = (e) => {
    if (e.target === body) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        submit();
      }
      return;
    }
    if (
      e.isComposing ||
      !ready ||
      e.target.matches('input,select') ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey
    )
      return;
    if (e.target.matches('button') && e.key === ' ') return;
    const cmd = {
      ' ': toggle,
      ArrowLeft: () => (e.shiftKey ? jump(-1) : seek(frame() - 1)),
      ArrowRight: () => (e.shiftKey ? jump(1) : seek(frame() + 1)),
      c: () => {
        tab(false);
        body.focus();
      },
      i: () => mark('in'),
      o: () => mark('out'),
    }[e.key];
    if (cmd) {
      e.preventDefault();
      cmd();
    }
  };
  host.addEventListener('click', (e) => {
    if (!e.target.closest('input,textarea,select,button')) host.focus({ preventScroll: true });
  });
  detail.hidden = true;
  rebuild();
  render();
  if (api.project)
    loadProject(api.project, api.shot)
      .then(() => {
        if (api.autoBind && api.movie) open(api.movie);
      })
      .catch((e) => notify(e.message));
  return () => {
    clearTimeout(timeout);
    loadId++;
    cancelAnimationFrame(raf);
    video.pause();
    video.removeAttribute('src');
    video.load();
    if (uri) URL.revokeObjectURL(uri);
    host.remove();
  };
}
