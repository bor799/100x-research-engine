'use strict';
// 知识杂志 main.js：工具调用（get_magazine / get_archive）+ 页面数据服务（BroadcastChannel）
// 杂志目录默认 ~/Desktop/知识杂志/杂志，可经插件设置（/kv magazineDir）覆盖，只读。
const channel = new BroadcastChannel('knowledge-magazine-v1');
const cache = { data: null, at: 0 };
const replies = new Map();
let magazineDir = null; // null = worker 默认目录

async function readKv() {
  try {
    const cfg = await (await fetch('/kv')).json();
    magazineDir = cfg.magazineDir || null;
  } catch (_) { magazineDir = null; }
}

async function nodeRequest(method, params = {}, callId) {
  const r = await cindy.node.request({
    method, params: { ...params, ...(magazineDir ? { dir: magazineDir } : {}) },
    timeoutMs: 20000, ...(callId ? { callId } : {}),
  });
  if (!r.ok) throw new Error(r.message || 'Node 请求失败');
  return r.result;
}

async function loadFresh(force) {
  if (!force && cache.data && Date.now() - cache.at < 60_000) return cache.data;
  const { data, mtime } = await nodeRequest('magazine.data');
  cache.data = { data, mtime };
  cache.at = Date.now();
  /* 面板冷启动缓存：主视图打开时插件后台可能尚未被拉起（BroadcastChannel 无人应答，
   * 面板只能干等超时）。把裁剪版数据写进 /kv，面板就能先渲染缓存、再等后台实时数据。
   * /kv 是整对象覆盖写，必须读-合-写，不能只写 magazineCache 一个键；写入失败不影响本次返回。 */
  (async () => {
    try {
      const payload = kvCachePayload(data, mtime);
      if (!payload) return;
      let kv = {};
      try { const raw = await (await fetch('/kv')).json(); if (raw && typeof raw === 'object' && !Array.isArray(raw)) kv = raw; } catch (_) {}
      await fetch('/kv', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...kv, magazineCache: payload }) });
    } catch (_) {}
  })();
  return cache.data;
}

/* 裁剪版面板缓存：magazine-data.json 全量约 147KB，超出 /kv 64KB 上限。
 * 保留四个页签的阅读必需字段：先压长文与来源 URL，最后才删整节（降载顺序见 kvCachePayload）。 */
function cacheForKv(data) {
  const cap = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n) + '…' : s; };
  const t = data.today || {}, w = data.week_view || {};
  return {
    build: data.build, material_date: data.material_date, week: data.week,
    verdict: cap(t.verdict, 700),
    picks: (t.picks || []).map(p => ({ title: p.title, why: cap(p.why, 300), kind: p.kind, status: p.status, sources: p.sources })), /* 不带 why_md：面板回退渲染 why 文本 */
    groups: (t.groups || []).map(g => ({ title: g.title, thread: cap(g.thread, 160),
      items: (g.items || []).map(it => ({ title: it.title, href: it.href, original: it.original, why: cap(it.why, 140), kind: it.kind, meta: it.meta, note: cap(it.note, 160) })) })),
    market_rows: t.market_rows || [],
    new_notes: (t.new_notes || []).slice(0, 12).map(a => ({ title: a.title, brief: cap(a.brief, 140), signal_tier: a.signal_tier, final_score: a.final_score, url: a.url, obsidian_url: a.obsidian_url })),
    cross_checks: (t.cross_checks || []).map(c => ({ claim: c.claim, status: c.status, verdict: c.verdict, primary_source: cap(c.primary_source, 220), sources: c.sources })),
    week_view: {
      what_grew: cap(w.what_grew, 900),
      topics: (w.topics || []).map(x => ({ slug: x.slug, title: x.title, thread: cap(x.thread, 220),
        developments: (x.developments || []).map(d => ({ date: d.date, event: cap(d.event, 240), sources: (d.sources || []).slice(0, 2) })),
        counterpoints: (x.counterpoints || []).slice(0, 12), to_verify: (x.to_verify || []).slice(0, 12), deep_read_ids: x.deep_read_ids })),
      deep_reads: (w.deep_reads || []).map(a => ({ article_id: a.article_id, title: a.title, brief: cap(a.brief, 140), url: a.url, obsidian_url: a.obsidian_url })),
      week_wires: (w.week_wires || []).map(x => ({ date: x.date, issue_no: x.issue_no, oneline_take: cap(x.oneline_take, 140) })),
    },
    coverage: data.coverage,
  };
}
function kvCachePayload(data, mtime) {
  const view = cacheForKv(data);
  const sizeOf = () => new TextEncoder().encode(JSON.stringify({ saved_at: new Date().toISOString(), mtime, data: view })).length;
  const pack = () => { const n = sizeOf(); return n <= 62000 ? { saved_at: new Date().toISOString(), mtime, data: view } : null; };
  for (let level = 0; ; level++) {
    if (sizeOf() <= 58000) return pack();
    if (level > 4) return null;
    if (level === 0) view.coverage = { ...(view.coverage || {}), notes: ((view.coverage || {}).notes || []).slice(0, 4) };
    else if (level === 1) view.week_view.deep_reads = view.week_view.deep_reads.map(a => ({ ...a, brief: '' }));
    else if (level === 2) view.new_notes = view.new_notes.map(a => ({ ...a, brief: '' }));
    else if (level === 3) { view.groups = view.groups.map(g => ({ ...g, items: (g.items || []).map(it => ({ ...it, note: '', why: String(it.why || '').slice(0, 100) })) })); view.week_view.topics = view.week_view.topics.map(x => ({ ...x, developments: (x.developments || []).map(d => ({ ...d, sources: [] })) })); }
    else { view.week_view.deep_reads = []; view.cross_checks = []; }
  }
}

function compact(d) {
  const t = d.today || {}, w = d.week_view || {};
  return {
    build: d.build, material_date: d.material_date, week: d.week,
    verdict: t.verdict,
    picks: (t.picks || []).map(p => ({ title: p.title, why: p.why, why_md: p.why_md, kind: p.kind,
                                       status: p.status, sources: p.sources })),
    topics: (w.topics || []).map(x => ({ slug: x.slug, title: x.title, thread: x.thread })),
    what_grew: w.what_grew,
    coverage: d.coverage,
    cross_checks: (t.cross_checks || []).map(c => ({ claim: c.claim, status: c.status,
                                                     primary_source: c.primary_source })),
  };
}

channel.onmessage = async ({ data: m }) => {
  if (m?.type === 'settings-changed') {
    cache.data = null;
    /* 目录被改：旧缓存不再代表当前目录，同步清掉，避免面板冷启动显示错目录的旧内容 */
    (async () => {
      try {
        const raw = await (await fetch('/kv')).json();
        if (raw && typeof raw === 'object' && !Array.isArray(raw) && raw.magazineCache) {
          const { magazineCache, ...rest } = raw;
          await fetch('/kv', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(rest) });
        }
      } catch (_) {}
    })();
    return;
  }
  if (m?.type !== 'mag-request' || typeof m.id !== 'string' || !['data', 'files', 'refresh'].includes(m.action)) return;
  if (replies.has(m.id)) { const c = replies.get(m.id); if (c) channel.postMessage(c); return; }
  replies.set(m.id, null);
  let answer;
  try {
    if (m.action === 'files') {
      answer = { type: 'mag-response', id: m.id, ok: true, result: await nodeRequest('magazine.files') };
    } else {
      answer = { type: 'mag-response', id: m.id, ok: true, result: await loadFresh(m.action === 'refresh') };
    }
  } catch (e) {
    answer = { type: 'mag-response', id: m.id, ok: false, error: '读取杂志失败：' + e.message };
  }
  replies.set(m.id, answer);
  if (replies.size > 60) replies.delete(replies.keys().next().value);
  channel.postMessage(answer);
};

cindy.onHostMessage(async (msg) => {
  if (msg.type !== 'tool-call') return;
  try {
    await readKv();
    if (msg.tool === 'get_magazine') {
      const { data } = await loadFresh(false);
      await cindy.send({ type: 'tool-result', callId: msg.callId, ok: true, result: compact(data) });
    } else if (msg.tool === 'get_archive') {
      const files = await nodeRequest('magazine.files', {}, msg.callId);
      await cindy.send({ type: 'tool-result', callId: msg.callId, ok: true, result: files });
    } else {
      throw new Error('未知工具');
    }
  } catch (e) {
    await cindy.send({ type: 'tool-result', callId: msg.callId, ok: false,
                       message: '知识杂志读取失败：' + e.message + '。可先出刊一期或在插件设置里核对目录。' });
  }
});

readKv();
