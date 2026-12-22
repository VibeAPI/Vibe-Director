// IndexedDB is scoped to the client. The file itself is never persisted.
let dbPromise;
function database() {
  if (!dbPromise)
    dbPromise = new Promise((resolve, reject) => {
      const r = indexedDB.open('vibe-director', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('reviews');
      r.onerror = () => reject(r.error);
      r.onsuccess = () => resolve(r.result);
      r.onblocked = () => reject(Error('数据库被其他窗口占用'));
    });
  return dbPromise;
}
export async function access(key, update) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('reviews', update ? 'readwrite' : 'readonly');
    const store = tx.objectStore('reviews');
    const request = store.get(key);
    let result;
    request.onsuccess = () => {
      result = request.result;
      if (update) {
        if ((result?.seq ?? 0) !== update.seq) {
          tx.abort();
          return;
        }
        result = { ...update, seq: update.seq + 1 };
        store.put(result, key);
      }
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(Error('本地记录已变化或无法写入，请先导出后再重开'));
  });
}
export async function mediaId(key) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, '0')).join('');
}
const states = {
  accepted: '宿主已接收',
  unknown: '结果待核实，请查看目标会话',
  sending: '发送中，暂勿重复提交',
  rejected: '未送达，请检查会话是否空闲',
};
export function feedbackUI({ api, host, button, node, select, notify, context }) {
  const box = node('div', 'vd-feedback');
  box.hidden = true;
  const heading = node('b', '', '回传审片意见'),
    target = select('目标会话', []),
    summary = node('p', 'vd-sub'),
    preview = node('pre'),
    outcome = node('p', 'vd-sub'),
    log = node('div', 'vd-history');
  const send = button('确认发送', deliver, 'vd-primary'),
    close = button('关闭', hide),
    row = node('div', 'vd-row');
  row.append(close, send);
  box.append(heading, target, summary, preview, outcome, row, log);
  host.append(box);
  let active = 0,
    ticket = null,
    frozen,
    busy = false;
  const invoke = (name, p = {}) => api.backend.invoke(name, p);
  function hide() {
    if (busy) return;
    active++;
    box.hidden = true;
    ticket = null;
    preview.textContent = '';
  }
  async function show() {
    if (!api.backend?.invoke) return notify('当前页面可导出清单；在 CodexHost 插件内可直接回传。');
    if (busy) return;
    const id = ++active;
    ticket = null;
    send.disabled = true;
    box.hidden = false;
    target.disabled = true;
    target.replaceChildren(new Option('请选择目标会话', ''));
    preview.textContent = '';
    log.replaceChildren();
    outcome.textContent = '正在读取会话…';
    frozen = context();
    summary.textContent = `仅发送 ${frozen.count} 条待处理意见，包含文件名、时间码及关联位置。确认后会启动新一轮，内容可能进入模型上下文。`;
    box.scrollIntoView({ block: 'nearest' });
    try {
      const media = await mediaId(frozen.key);
      const [options, history] = await Promise.all([invoke('threads'), invoke('receipts', { media })]);
      if (id !== active) return;
      for (const t of options) target.add(new Option(t.label, t.key));
      target.disabled = false;
      outcome.textContent = options.length ? '' : '没有可用会话';
      for (const item of history)
        log.append(
          node(
            'div',
            '',
            `${new Date(item.updated).toLocaleString()} · …${item.target} · ${states[item.state]}`,
          ),
        );
    } catch {
      if (id === active) outcome.textContent = '无法连接 CodexHost。可先导出清单。';
    }
  }
  target.onchange = async () => {
    const id = ++active;
    ticket = null;
    send.disabled = true;
    outcome.textContent = '';
    preview.textContent = '';
    if (!target.value) return;
    const to = target.value,
      data = frozen;
    try {
      const result = await invoke('prepare', {
        media: await mediaId(data.key),
        target: to,
        text: data.text,
      });
      if (id !== active) return;
      if (result.state !== 'preview') {
        outcome.textContent = states[result.state] + ' · ' + result.receipt;
        return;
      }
      ticket = result.ticket;
      preview.textContent = result.label + '\n\n' + result.message;
      send.disabled = false;
    } catch {
      if (id === active) outcome.textContent = '预览失败，请重新选择会话或分批回传。';
    }
  };
  async function deliver() {
    if (!ticket || busy) return;
    const now = context();
    if (now.key !== frozen.key || now.text !== frozen.text || now.blocked) {
      hide();
      return notify('意见已变化，请重新预览。');
    }
    busy = true;
    close.disabled = target.disabled = send.disabled = true;
    outcome.textContent = '发送中…';
    try {
      const r = await invoke('deliver', { ticket });
      outcome.textContent = states[r.state] + ' · ' + r.receipt;
      notify(states[r.state]);
    } catch {
      outcome.textContent = '发送结果待核实，请先检查目标会话';
      notify(outcome.textContent);
    } finally {
      busy = false;
      ticket = null;
      close.disabled = false;
    }
  }
  return { show, hide, isBusy: () => busy };
}
