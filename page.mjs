import { parseSource, matches } from './source.mjs';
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
  const name = node('span', 'vd-name', '未选择视频'),
    choose = button('打开视频', () => file.click(), 'vd-primary');
  const json = button('JSON', () => exportNotes(true)),
    md = button('导出清单 ↓', () => exportNotes(false));
  const attach = node('input');
  attach.type = 'file';
  attach.accept = '.json,.py,.js,.jsx,.tsx,.ts';
  attach.hidden = true;
  const sourceButton = button('关联源码', () => attach.click()),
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
  header.append(brand, title, name, choose, sourceButton, md, json, intensity, back, file, attach);
  if (api.backend?.invoke) {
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
    node('strong', '', '选择一段视频开始审片'),
    node('p', '', '可拖入本地文件，视频仅在当前设备播放。'),
    button('选择视频', () => file.click(), 'vd-primary'),
  );
  stage.append(video, intro);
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
  controls.append(play, prev, next, timer, fps, mute);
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
      a = b = null;
      sync();
    }),
    length = node('span', 'vd-sub');
  range.append(inBtn, outBtn, clear, length);
  const tip = node(
    'div',
    'vd-help',
    '空格  播放 / 暂停　　← →  逐帧　　I / O  选片段　　⌘ / Ctrl + Enter  保存',
  );
  left.append(stage, controls, rail, range, locationLabel, tip);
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
  actions.append(status, save);
  form.append(anchor, body, actions);
  const list = node('div', 'vd-list');
  panel.append(panelHead, form, list);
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
            video: name.textContent,
            fps: Number(fps.value),
            endInclusive: true,
            notes: open.map(({ timecode, start, end, body, source }) => ({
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
      .map((n) => ({ ...n, timecode: label(n), source: matches(paths, n) }));
  }
  attach.onchange = async () => {
    const f = attach.files[0];
    attach.value = '';
    if (!f || !ready) return;
    const current = loadId;
    try {
      if (f.size > 4000000) throw Error('源码文件不能超过 4 MB');
      const raw = await f.text();
      if (current !== loadId || writing) return;
      const timeline = parseSource(raw, f.name, last() + 1);
      if (paths.length && notes.length && !confirm('更换关联会重新计算所有意见的源码位置，是否继续？'))
        return;
      paths = timeline;
      persist();
    } catch (e) {
      notify(e instanceof SyntaxError ? 'JSON 格式不正确' : e.message);
    }
  };
  let uri = '',
    key = '',
    notes = [],
    a = null,
    b = null,
    raf = 0,
    ready = false,
    editing = null;
  const last = () => (ready ? Math.max(0, Math.ceil(video.duration * Number(fps.value)) - 1) : 0);
  const frame = () => Math.min(last(), Math.round(video.currentTime * Number(fps.value)) || 0);
  const tc = (n) => time(n, Number(fps.value));
  const label = (n) => tc(n.start) + (n.end !== n.start ? ' – ' + tc(n.end) : '');
  function bounds() {
    const start = a ?? frame(),
      end = b ?? start;
    return { start: Math.min(start, end), end: Math.max(start, end) };
  }
  function sync() {
    const f = frame();
    timer.textContent = tc(f);
    scrub.value = f;
    length.textContent = ready ? '总长 ' + tc(last() + 1) : '';
    anchor.textContent = ready
      ? (a === null && b === null ? '当前帧  ' : '片段  ') + label(bounds())
      : '先打开本地视频';
    for (const e of [prev, play, next, inBtn, outBtn, scrub, mute, body, save]) e.disabled = !ready;
    clear.disabled = a === null && b === null;
    fps.disabled = notes.length > 0 || editing !== null || !!paths.length || !ready;
    save.disabled = !ready || writing || conflict;
    sourceButton.disabled = !ready || writing || conflict;
    choose.disabled = writing || flow.isBusy();
    back.disabled = writing || conflict || !notes.some((n) => !n.done) || !ready || flow.isBusy();
    const near = matches(paths, bounds());
    locationLabel.textContent = paths.length
      ? near.slice(0, 3).join(' / ') || '当前帧未映射到镜头'
      : '关联分镜 JSON 或含 @vibe-shot 标记的 Python、JS、TS 源码。';
    md.disabled = json.disabled = !notes.length;
  }
  function seek(n) {
    if (!ready) return;
    video.pause();
    video.currentTime = Math.max(0, Math.min(last(), n)) / Number(fps.value);
    sync();
  }
  function mark(side) {
    if (!ready) return;
    video.pause();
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
    if (!ready) return;
    if (!video.paused) video.pause();
    else video.play().catch(() => (status.textContent = '视频播放失败'));
  }
  function update() {
    sync();
    if (!video.paused) raf = requestAnimationFrame(update);
  }
  video.onplay = () => {
    play.textContent = 'Ⅱ';
    cancelAnimationFrame(raf);
    update();
  };
  video.onpause = () => {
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
      const saved = await access(key, { fps: Number(fps.value), notes, paths, seq });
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
          seek(note.start);
          a = note.start;
          b = note.end;
          sync();
        },
        'vd-link',
      );
      row.append(link, node('small', '', note.done ? '已解决' : '待处理'));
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
    a = b = null;
    filter.value = 'all';
    persist();
  }
  function open(f) {
    if (!f || writing || flow.isBusy()) return;
    if (body.value.trim()) {
      status.textContent = '请保存或清空草稿后换片';
      file.value = '';
      return;
    }
    video.pause();
    ready = false;
    notes = [];
    editing = null;
    a = b = null;
    save.textContent = '保存意见';
    status.textContent = '';
    key = 'vibe-director:1:' + JSON.stringify([f.name, f.size, f.lastModified]);
    flow.hide();
    paths = [];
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
          { file: name.textContent, fps: Number(fps.value), endInclusive: true, notes: entries },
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
    open(e.dataTransfer.files[0]);
  };
  body.onfocus = () => video.pause();
  host.tabIndex = 0;
  host.onkeydown = (e) => {
    if (e.target === body) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        submit();
      }
      return;
    }
    if (!ready || e.target.matches('input,select,button')) return;
    const cmd = {
      ' ': toggle,
      ArrowLeft: () => seek(frame() - 1),
      ArrowRight: () => seek(frame() + 1),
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
  render();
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
