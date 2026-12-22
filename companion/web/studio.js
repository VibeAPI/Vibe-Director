'use strict';
const $ = (id) => document.getElementById(id),
  clock = $('clock');
const [key] = location.hash.slice(1).split(':');
if (key) sessionStorage.setItem('directorKey', key);
history.replaceState({}, '', '/');
const token = sessionStorage.getItem('directorKey');
const fields = ['title', 'date', 'who', 'words', 'action', 'sound'];
const labels = {
  title: '镜头名',
  date: '时地',
  who: '发言人',
  words: '台词',
  action: '景别与动作',
  sound: '声音设计',
};
const max = { title: 48, date: 36, who: 16, words: 90, action: 400, sound: 240, kind: 16 };
const num = (n) => String(n).padStart(2, '0');
const stamp = (t) => num(Math.floor(t / 60)) + ':' + num(Math.floor(t % 60));
const clone = (x) => JSON.parse(JSON.stringify(x));
let model,
  log,
  rev,
  base = {},
  patches = {},
  s,
  selection,
  nodes = [],
  undo = [],
  redo = [],
  timer,
  editingTimer,
  onlyChanges = false,
  comparing = false,
  saving = false,
  viewToken = 0,
  ready = false,
  previewToken = 0;
let nodeData = true;
const images = new Map(),
  renders = new Map();
const patch = (shot) => patches[shot.uid] || {};
const value = (shot, id) =>
  Object.hasOwn(patch(shot), id)
    ? patch(shot)[id]
    : (shot.nodes.find((n) => n.id === id)?.original ?? shot[id]);
const dirty = () => JSON.stringify(base) !== JSON.stringify(patches);
const historical = () => rev !== log[0].id;
function toast(msg) {
  $('notice').textContent = msg;
  $('notice').hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => ($('notice').hidden = true), 3800);
}
function el(tag, text, cls) {
  const x = document.createElement(tag);
  if (text != null) x.textContent = text;
  if (cls) x.className = cls;
  return x;
}
async function api(action, args = {}, blob = false) {
  const res = await fetch('/studio-api', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...args }),
  });
  if (!res.ok) throw Error((await res.json()).error || '操作失败');
  return blob ? res.blob() : res.json();
}
function download(blob, name) {
  const a = el('a');
  a.download = name;
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 8000);
}
function connect(id, fn) {
  $(id).onclick = async () => {
    try {
      await fn();
    } catch (e) {
      toast(e.message);
    }
  };
}
function img(shot) {
  if (!images.has(shot.uid))
    images.set(
      shot.uid,
      api('image', { shot: shot.uid }, true)
        .then((x) => URL.createObjectURL(x))
        .catch((e) => {
          images.delete(shot.uid);
          throw e;
        }),
    );
  return images.get(shot.uid);
}
const observer = new IntersectionObserver(
  (entries) => {
    for (const e of entries)
      if (e.isIntersecting) {
        observer.unobserve(e.target);
        const sh = model.shots[+e.target.dataset.i];
        img(sh)
          .then((url) => {
            if (!e.target.src) e.target.src = url;
          })
          .catch((err) => toast(err.message));
      }
  },
  { root: $('list'), rootMargin: '200px' },
);
function list() {
  const q = $('find').value.trim().toLowerCase(),
    ch = +$('chapters').value;
  observer.disconnect();
  $('list').replaceChildren();
  for (const x of model.shots) {
    if (
      (ch && ch !== x.ch) ||
      (onlyChanges && !patches[x.uid]) ||
      (q && ![x.no, x.chapter, ...fields.map((k) => value(x, k))].join(' ').toLowerCase().includes(q))
    )
      continue;
    const button = el('button', null, 'shot');
    button.id = 'shot' + x.no;
    button.classList.toggle('active', x === s);
    button.onclick = () => go(x.no);
    const pic = el('img');
    pic.alt = '';
    pic.dataset.i = x.no - 1;
    const text = el('div');
    text.append(el('small'), el('b'), el('small'));
    button.append(pic, text);
    $('list').append(button);
    updateRow(x);
    observer.observe(pic);
  }
  if (!$('list').children.length) $('list').append(el('p', '没有匹配的镜头', 'sub'));
}
function updateRow(x) {
  const row = $('shot' + x.no);
  if (!row) return;
  const [numTime, title, line] = row.lastChild.children;
  numTime.textContent = `${num(x.no)}　${x.time}${patches[x.uid] ? '　●' : ''}`;
  numTime.classList.toggle('hot', !!patches[x.uid]);
  title.textContent = value(x, 'title') || '未命名';
  line.textContent = [value(x, 'who'), value(x, 'words')].filter(Boolean).join(' · ') || '无对白';
  const rendered = renders.get(x.uid);
  if (rendered?.key === renderKey(x)) row.firstChild.src = rendered.url;
  else if (!renderKey(x) && row.firstChild.src.startsWith('data:'))
    img(x).then((url) => (row.firstChild.src = url));
}
function renderKey(x) {
  const edits = patch(x);
  const m = {};
  for (const n of x.nodes) if (n.id in edits) m[n.id] = edits[n.id];
  return Object.keys(m).length ? JSON.stringify(m) : '';
}
function syncState() {
  const changed = Object.keys(patches).length;
  $('state').textContent = historical()
    ? '历史只读'
    : saving
      ? '保存中…'
      : dirty()
        ? `未保存 · ${changed} 镜`
        : `已保存 · ${changed} 镜改动`;
  $('save').textContent = historical() ? '恢复为新版' : '保存新版';
  $('save').disabled = saving || (!historical() && !dirty());
  $('version').disabled = saving;
  $('undo').disabled = !undo.length || saving;
  $('redo').disabled = !redo.length || saving;
  $('share').disabled = dirty() || saving;
  for (const id of fields) $(id).disabled = historical() || saving;
  $('property').disabled = historical() || saving || selected()?.kind === 'asset';
  $('remove').disabled = historical() || saving || selection === 'title';
  $('reset').disabled = historical() || saving || !Object.hasOwn(patch(s), selection);
  if (saving || historical()) $('property').readOnly = true;
  else $('property').readOnly = false;
}
function versions() {
  $('version').replaceChildren(
    ...log.map(
      (v) =>
        new Option(
          v.seq
            ? `修订 ${v.seq}  ·  ${new Date(v.created).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`
            : '初始稿',
          v.id,
        ),
    ),
  );
  $('version').value = rev;
}
function selected() {
  return nodes.find((n) => n.id === selection);
}
function renderTree(scroll = false) {
  const groups = [
    [
      '剧本与题字',
      nodes.filter((n) => ['words', 'who', 'date', 'kind', 'cueRole', 'cueText'].includes(n.id)),
    ],
    [
      '场景对象',
      nodes.filter((n) => !['words', 'who', 'date', 'kind', 'cueRole', 'cueText'].includes(n.id)).reverse(),
    ],
    [
      '制作说明',
      fields
        .filter((k) => !nodes.some((n) => n.id === k))
        .map((id) => ({ id, label: labels[id], kind: 'meta' })),
    ],
  ];
  $('tree').replaceChildren();
  $('nodeCount').textContent = nodes.length + ' 个画面对象';
  for (const [title, collection] of groups) {
    if (!collection.length) continue;
    $('tree').append(el('div', title, 'group'));
    for (const n of collection) {
      const v = value(s, n.id);
      const row = el('button', null, 'node');
      row.dataset.key = n.id;
      row.classList.toggle('active', n.id === selection);
      row.classList.toggle('removed', v === null);
      row.title = `${n.label} · ${v ?? n.original ?? s[n.id]}`;
      row.onclick = () => select(n.id);
      row.append(
        el('em', n.kind === 'asset' ? '▧' : n.kind === 'meta' ? '≡' : 'T'),
        el('small', n.label),
        el('span', v ?? n.original ?? s[n.id]),
      );
      if (n.id in patch(s) && v !== null) row.append(el('small', '●', 'hot'));
      $('tree').append(row);
    }
  }
  if (scroll) {
    const active = $('tree').querySelector('.active');
    if (active) {
      const area = $('tree').getBoundingClientRect(),
        r = active.getBoundingClientRect();
      if (r.top < area.top || r.bottom > area.bottom) $('tree').scrollTop += r.top - area.top - 54;
    }
  }
}
function drawBoxes() {
  const svg = $('hits');
  svg.replaceChildren();
  for (const n of nodes) {
    if (value(s, n.id) === null) continue;
    const [l, t, r, b] = n.box;
    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    for (const [k, v] of Object.entries({
      x: l,
      y: t,
      width: Math.max(2, r - l),
      height: Math.max(2, b - t),
      rx: 3,
      'data-id': n.id,
    }))
      rect.setAttribute(k, v);
    if (n.id === selection) rect.classList.add('sel');
    rect.onclick = () => select(n.id, true);
    const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
    title.textContent = n.label + ' · ' + value(s, n.id);
    rect.append(title);
    svg.append(rect);
  }
}
function inspect(keep = false) {
  const n = selected(),
    id = selection,
    v = value(s, id),
    gone = v === null;
  $('propName').textContent = (n?.label || labels[id]) + (gone ? ' · 已删除' : '');
  if (!keep) $('property').value = v ?? '';
  $('property').maxLength = max[id] || 64;
  $('property').placeholder = gone ? '已删除，点击恢复可找回' : '';
  $('remove').textContent = gone ? '恢复节点' : '删除节点';
  $('detail').textContent =
    n?.kind === 'asset'
      ? '本镜素材实例 · 删除不影响其他镜头'
      : n
        ? '本镜文字 · 修改后自动重画'
        : '制作说明 · 不改变画面';
  $('codeLabel').textContent = n
    ? `画格.py : ${n.line}  /  ${n.function}()`
    : `分镜源.txt : ${s.sourceLine}`;
  $('source').textContent = n?.source || `${id}: ${s[id]}`;
  if (nodeData) {
    $('codeLabel').textContent = n?.box ? '画布坐标 · 1280 × 720' : '分镜源字段';
    const fragment = el('mark', `  ${JSON.stringify(id)}: ${JSON.stringify(v)}${n?.box ? ',' : ''}`);
    $('source').replaceChildren(
      `{\n  "shot": "${s.uid}",`,
      fragment,
      (n?.box ? `  "bounds": [${n.box.join(', ')}]\n` : '') + '}',
    );
  }

  $('origin').textContent =
    `${s.uid}  /  ${id}` +
    (n && fields.includes(id) ? `  ·  分镜源.txt 第 ${s.sourceLine} 行` : '') +
    (id in patch(s) ? `\n原值：${n?.original ?? s[id]}` : '');
  for (const k of fields) $(k).classList.toggle('linked', k === id);
  syncState();
}
function select(id, fromCanvas = false) {
  clock.pause();
  $('inspector').scrollTop = 0;
  selection = id;
  renderTree(true);
  drawBoxes();
  inspect();
  if (fromCanvas && innerWidth <= 680) $('inspector').scrollIntoView({ block: 'nearest' });
}
function syncInputs(except) {
  for (const k of fields) if (k !== except) $(k).value = value(s, k) ?? '';
}
function apply(id, v, source) {
  if (historical() || saving) return;
  clock.pause();
  const n = s.nodes.find((x) => x.id === id),
    initial = n?.original ?? s[id];
  const prev = clone(patch(s)),
    prevValue = value(s, id);
  if (v === prevValue) return;
  const last = undo.at(-1),
    time = Date.now();
  if (
    last &&
    last.id === id &&
    last.uid === s.uid &&
    time - last.at < 800 &&
    source &&
    last.source === source
  )
    last.at = time;
  else {
    undo.push({ uid: s.uid, id, at: time, patch: prev, source });
    if (undo.length > 150) undo.shift();
  }
  redo = [];
  const next = { ...prev };
  if (v === initial) delete next[id];
  else next[id] = v;
  setPatch(next, id, source);
}
function setPatch(next, id, source) {
  if (Object.keys(next).length) patches[s.uid] = next;
  else delete patches[s.uid];
  selection = id;
  syncInputs(source);
  updateRow(s);
  renderTree();
  drawBoxes();
  inspect(source === 'property');
  schedule(source ? 320 : 0);
}
function step(from, to) {
  const item = from.pop();
  if (!item) return;
  clock.pause();
  const x = model.shots.find((x) => x.uid === item.uid);
  to.push({ uid: x.uid, id: item.id, patch: clone(patch(x)), at: 0 });
  if (s !== x) go(x.no);
  setPatch(item.patch, item.id);
}
function schedule(wait) {
  clearTimeout(editingTimer);
  const seq = ++previewToken;
  const x = s,
    key = renderKey(x);
  $('status').classList.remove('bad');
  $('status').textContent = key ? '重画本镜…' : '点画面中的文字或素材，定位右侧节点';
  editingTimer = setTimeout(async () => {
    try {
      let result = renders.get(x.uid);
      if (!key) result = { key, url: await img(x), nodes: x.nodes };
      else if (result?.key !== key) {
        const payload = await api('preview', { shot: x.uid, patch: patch(x) });
        result = { key, nodes: payload.nodes, url: 'data:image/jpeg;base64,' + payload.image };
      }
      if (seq !== previewToken || x !== s) return;
      if (key) renders.set(x.uid, result);
      else renders.delete(x.uid);
      $('frame').src = result.url;
      nodes = result.nodes;
      drawBoxes();
      updateRow(x);
      if (nodeData) inspect(true);
      if (key) $('status').textContent = '已更新本镜 · 不改原件';
    } catch (e) {
      if (seq === previewToken) {
        $('status').classList.add('bad');
        $('status').textContent = '未能重画 · 仍显示上次画面';
        toast(e.message);
      }
    }
  }, wait);
}
function go(no, seek = true) {
  if (!model || no < 1 || no > model.shots.length) return;
  if (seek) {
    clock.pause();
    if (ready) clock.currentTime = model.shots[no - 1].start / 30;
  }
  const previous = s;
  s = model.shots[no - 1];
  const x = s;
  const token = ++viewToken;
  if (previous) $('shot' + previous.no)?.classList.remove('active');
  $('inspector').scrollTop = 0;
  const row = $('shot' + no);
  if (row) {
    row.classList.add('active');
    const a = $('list').getBoundingClientRect(),
      b = row.getBoundingClientRect();
    if (b.bottom > a.bottom || b.top < a.top || b.left < a.left || b.right > a.right)
      row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  $('chapter').textContent = `${num(s.ch)} / ${s.chapter}`;
  $('num').textContent = `第 ${num(s.no)} 镜`;
  $('len').textContent = s.length + ' 秒';
  $('prev').disabled = no === 1;
  $('next').disabled = no === model.shots.length;
  selection = s.nodes.some((n) => n.id === 'words') ? 'words' : s.nodes.at(-1).id;
  nodes = x.nodes;
  if (seek) {
    $('scrub').value = x.start;
    $('time').textContent = x.time;
  }
  $('original').removeAttribute('src');
  $('frame').removeAttribute('src');
  img(x)
    .then((url) => {
      if (token === viewToken) {
        $('original').src = url;
        if (!$('frame').getAttribute('src')) $('frame').src = url;
      }
    })
    .catch((e) => toast(e.message));
  syncInputs();
  renderTree(true);
  inspect();
  drawBoxes();
  schedule(0);
  if (no < model.shots.length) img(model.shots[no]).catch(() => {});
}
function atFrame(f) {
  const frame = Math.max(0, Math.min(model.frames - 1, f));
  $('scrub').value = frame;
  $('time').textContent = stamp(frame / 30);
  const x = model.shots.find((x) => x.start <= frame && x.end >= frame);
  if (x && x !== s) go(x.no, false);
}
function tick() {
  if (clock.paused) return;
  atFrame(Math.floor(clock.currentTime * 30));
  requestAnimationFrame(tick);
}
async function play() {
  if (!ready) return toast('原片加载中，请稍后');
  if (!clock.paused) return clock.pause();
  if (clock.ended) clock.currentTime = 0;
  await clock.play();
}
clock.onplay = () => {
  $('play').textContent = 'Ⅱ';
  $('hits').classList.add('playing');
  tick();
};
clock.onpause = () => {
  $('play').textContent = '▶';
  $('hits').classList.remove('playing');
};
$('scrub').oninput = () => {
  clock.pause();
  const f = +$('scrub').value;
  if (ready) clock.currentTime = f / 30;
  atFrame(f);
};
for (const id of ['codeMode', 'jsonMode'])
  connect(id, () => {
    nodeData = id === 'jsonMode';
    $('codeMode').setAttribute('aria-pressed', !nodeData);
    $('jsonMode').setAttribute('aria-pressed', nodeData);
    inspect(true);
    if (nodeData) $('inspector').scrollTop = $('inspector').scrollHeight;
  });
connect('soundToggle', () => {
  clock.muted = !clock.muted;
  $('soundToggle').textContent = clock.muted ? '静音' : '原声';
});
connect('prev', () => go(s.no - 1));
connect('next', () => go(s.no + 1));
connect('play', play);
connect('compare', () => {
  comparing = !comparing;
  $('before').hidden = $('draftTag').hidden = !comparing;
  $('viewport').classList.toggle('compare', comparing);
  $('compare').setAttribute('aria-pressed', comparing);
  $('compare').textContent = comparing ? '返回单镜' : '◫　原稿对比';
});
connect('changed', () => {
  onlyChanges = !onlyChanges;
  $('changed').setAttribute('aria-pressed', onlyChanges);
  list();
});
$('find').oninput = list;
$('chapters').onchange = list;
for (const k of fields) {
  $(k).onfocus = () => select(k);
  $(k).oninput = () => apply(k, $(k).value === '' && k !== 'title' ? null : $(k).value, k);
}
$('property').oninput = () =>
  apply(
    selection,
    $('property').value === '' && selection !== 'title' ? null : $('property').value,
    'property',
  );
connect('remove', () => {
  if (selection === 'title') return;
  const v = value(s, selection);
  apply(selection, v === null ? (selected()?.original ?? s[selection]) : null);
});
connect('reset', () => apply(selection, selected()?.original ?? s[selection]));
connect('undo', () => step(undo, redo));
connect('redo', () => step(redo, undo));
connect('clip', async () => {
  const x = s;
  $('clip').disabled = true;
  clock.pause();
  $('clip').textContent = '正在生成…';
  try {
    const blob = await api('clip', { shot: x.uid, patch: patch(x) }, true);
    download(blob, `分镜-第${num(x.no)}镜.mp4`);
    toast('已生成单镜 MP4 · 保留原声');
  } finally {
    $('clip').disabled = false;
    $('clip').textContent = '导出单镜 ↓';
  }
});
connect('export', () => {
  const diff = model.shots
    .filter((x) => patches[x.uid])
    .map((x) => ({
      shotId: x.uid,
      no: x.no,
      sourceLine: x.sourceLine,
      changes: Object.entries(patch(x)).map(([id, after]) => {
        const n = x.nodes.find((z) => z.id === id);
        return { id, source: n?.source, line: n?.line, before: n?.original ?? x[id], after };
      }),
    }));
  download(
    new Blob([JSON.stringify({ base: model.base, revision: rev, unsaved: dirty(), diff }, null, 2)], {
      type: 'application/json',
    }),
    '分镜-分镜变更.json',
  );
});
connect('share', async () => {
  await navigator.clipboard.writeText(rev);
  toast('已复制已保存版本号，供可信 Agent 读取');
});
connect('save', async () => {
  clock.pause();
  if (historical() && !confirm('把这一版恢复为新的修订？现有历史仍保留。')) return;
  saving = true;
  syncState();
  try {
    log = await api('save', { changes: patches, parent: log[0].id });
    rev = log[0].id;
    base = clone(patches);
    undo = [];
    redo = [];
    versions();
    toast('已保存为修订 ' + log[0].seq + ' · 原稿未改动');
  } finally {
    saving = false;
    syncState();
  }
});
$('version').onchange = async () => {
  clock.pause();
  const id = $('version').value;
  if (dirty() && !confirm('切换版本将放弃未保存的改动，继续吗？')) {
    $('version').value = rev;
    return;
  }
  try {
    saving = true;
    syncState();
    const changes = await api('read', { revision: id });
    rev = id;
    patches = changes;
    base = clone(changes);
    undo = [];
    redo = [];
    renders.clear();
    list();
    go(s.no);
  } catch (e) {
    $('version').value = rev;
    toast(e.message);
  } finally {
    saving = false;
    syncState();
  }
};
window.addEventListener('beforeunload', (e) => {
  if (dirty()) {
    e.preventDefault();
    e.returnValue = '';
  }
});
document.addEventListener('keydown', (e) => {
  if (!s || saving || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    $(e.shiftKey ? 'redo' : 'undo').click();
  } else if ((e.metaKey || e.ctrlKey) && e.key === 's') {
    e.preventDefault();
    $('save').click();
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    if (value(s, selection) !== null) $('remove').click();
  } else if (e.code === 'Space' && e.target.tagName !== 'BUTTON') {
    e.preventDefault();
    $('play').click();
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    go(s.no + (e.key === 'ArrowLeft' ? -1 : 1));
  }
});
async function start() {
  const res = await api('init');
  model = res.model;
  $('totalTime').textContent = stamp(model.frames / 30);
  $('projectTitle').textContent = model.title;
  $('versionLabel').textContent = model.version;
  $('shotCount').textContent = model.shots.length;
  $('scrub').max = model.frames - 1;
  log = res.history;
  rev = log[0].id;
  patches = res.changes;
  base = clone(patches);
  $('loading').hidden = true;
  document.querySelector('main').hidden = false;
  model.chapters.forEach((c, i) => $('chapters').append(new Option(`${num(i + 1)}　${c.title}`, i + 1)));
  versions();
  list();
  go(1);
  clock.onloadedmetadata = () => {
    ready = true;
    clock.currentTime = +$('scrub').value / 30;
  };
  clock.onerror = () => toast('当前浏览器无法播放原片，请使用 Chrome 或 Safari');
  try {
    clock.src = URL.createObjectURL(await api('movie', {}, true));
  } catch (e) {
    toast(e.message);
  }
}
start().catch((e) => {
  $('loading').textContent = e.message + '。请双击「启动Vibe审片导演台.command」。';
});
