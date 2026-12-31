/* Keeps the dashboard's data: shows changes at once, saves them in small batches, retries when offline. */
(() => {
  const $ = i => document.getElementById(i), KEY = 'v27-queue', subs = [];
  let guest = false, told = 0, docs = null, queue = [], timer = 0, busy = false, last = 0, wake = null;
  try { queue = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch {}
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(queue)); } catch {} };
  const merge = (a, b) => { const o = { ...a }; for (const k in b) o[k] = b[k] && typeof b[k] == 'object' && !Array.isArray(b[k]) ? merge(o[k] && typeof o[k] == 'object' ? o[k] : {}, b[k]) : b[k]; return o; };
  const apply = o => { if (o.op == 'delete') delete docs[o.path]; else docs[o.path] = o.op == 'set' ? o.data : merge(docs[o.path] || {}, o.data); };
  const snap = c => ({ metadata: { fromCache: false }, docs: Object.keys(docs).filter(p => p.startsWith(c + '/')).map(p => ({ id: p.slice(c.length + 1), exists: true, metadata: { fromCache: false, hasPendingWrites: false }, data: () => docs[p] })) });
  const fire = c => { if (docs) subs.forEach(s => (!c || s.c == c) && s.f(snap(s.c))); };
  const say = m => { $('sync').textContent = m; $('sync').hidden = !m; };
  const call = (a, body, opt) => fetch('/api/app?a=' + a, { method: body ? 'POST' : 'GET', headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body), cache: 'no-store', ...opt });
  const byPassword = location.hash == '#password';   // spare way in: open the site with /#password at the end
  const gate = () => { $('gate').hidden = false; $('gw').hidden = !byPassword; $('gm').hidden = byPassword; if (byPassword) $('gp').focus(); };

  async function load() {
    let r; try { r = await call('data'); } catch { say('No connection. Trying again.'); setTimeout(load, 5000); return; }
    if (r.status == 401) return gate();
    if (!r.ok) { say('Your saved data could not open. Trying again.'); setTimeout(load, 8000); return; }
    const d = await r.json(); docs = d.docs; guest = !!d.guest; last = Date.now(); say('');
    document.querySelectorAll('[data-w=pw],[data-w=out]').forEach(b => b.hidden = guest); if ($('who')) $('who').textContent = guest ? 'You are viewing this plan. Only its owner can change it.' : 'You are signed in. Visitors can view, but not change, your plan.';
    if (guest) { fire(); if (byPassword) gate(); return; }
    queue.forEach(apply); fire(); if (queue.length) flush();
  }
  async function flush(leaving) {
    clearTimeout(timer); if (guest || busy || !queue.length || !docs) return;
    busy = true; const n = queue.length;
    try {
      const r = await call('save', { ops: queue.slice(0, n) }, { keepalive: !!leaving });
      if (r.status == 401) { busy = false; return gate(); }
      if (!r.ok) throw 0;
      queue = queue.slice(n); keep(); last = Date.now(); say('');
      busy = false; if (queue.length) timer = setTimeout(flush, 4000);
    } catch { busy = false; say('Not saved online yet. It is safe on this device and will retry.'); timer = setTimeout(flush, 10000); }
  }
  const push = o => { if (guest) { say('View only. Open your private link on this device to make changes.'); clearTimeout(told); told = setTimeout(() => say(''), 5000); setTimeout(() => fire(o.path.split('/')[0])); return Promise.resolve(); } queue.push(o); keep(); apply(o); const c = o.path.split('/')[0]; setTimeout(() => fire(c)); clearTimeout(timer); timer = setTimeout(flush, 4000); return Promise.resolve(); };
  addEventListener('visibilitychange', () => { if (document.hidden) flush(true); else if (docs && (guest || !queue.length) && Date.now() - last > 60000) load(); });
  addEventListener('pagehide', () => flush(true)); addEventListener('online', () => flush());

  window.claude = { use: async n => n != 'db' ? null : {
    doc: path => ({ set: data => push({ op: 'set', path, data }), update: data => push({ op: 'merge', path, data }), delete: () => push({ op: 'delete', path }) }),
    collection: c => ({ onSnapshot: f => { subs.push({ c, f }); if (docs) setTimeout(() => f(snap(c))); } }) } };

  $('gf').addEventListener('submit', async e => {
    e.preventDefault(); $('ge').textContent = '';
    try {
      const r = await call('login', { password: $('gp').value });
      if (r.ok) { $('gp').value = ''; $('gate').hidden = true; load(); }
      else $('ge').textContent = r.status == 401 ? 'That password is not right.' : r.status == 429 ? 'Too many tries. Wait 15 minutes.' : 'Could not sign in. Try again.';
    } catch { $('ge').textContent = 'No connection. Try again.'; }
  });
  $('pf').addEventListener('submit', async e => {
    e.preventDefault(); const r = await call('password', { old: $('po').value, password: $('pn').value }).catch(() => null);
    $('pe').textContent = r?.ok ? 'Password changed. Other devices need to sign in again.' : r?.status == 401 ? 'The current password is not right.' : 'Could not change it. Try again.'; if (r?.ok) e.target.reset();
  });
  document.addEventListener('click', async e => {
    const w = e.target.closest('[data-w]')?.dataset.w;
    if (w == 'pw') { $('pe').textContent = ''; $('pwd').showModal(); }
    if (w == 'close') $('pwd').close();
    if (w == 'out') { await flush(); if (queue.length) return say('Some changes are not saved online yet. Try signing out again in a moment.'); await call('logout', {}); localStorage.clear(); location.reload(); }
  });
  // Private sign-in link: /#key=... The part after # is never sent in the address, and it is removed from the bar at once.
  async function start() {
    const key = /^#key=([\w-]{20,})$/.exec(location.hash)?.[1];
    if (key) {
      history.replaceState(null, '', location.pathname);
      const r = await call('link', { key }).catch(() => null);
      if (r?.ok) $('gate').hidden = true; else if (r) $('ge').textContent = r.status == 429 ? 'Too many tries. Wait 15 minutes.' : 'That link does not work any more.';
    }
    load();
  }
  // When the site has been updated, an open page reloads itself the next time you come back to it.
  const version = () => Promise.all(['/', '/app.js', '/store.js'].map(u => fetch(u, { method: 'HEAD', cache: 'no-store' }).then(r => r.ok ? (r.headers.get('etag') || '').replace('W/', '') : ''))).then(v => v.every(Boolean) ? v.join() : '').catch(() => '');
  let mine = ''; version().then(v => mine = v);
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) return; const v = await version();
    if (!mine) mine = v; else if (v && v != mine && !queue.length && !busy && !document.querySelector('dialog[open]') && !document.activeElement?.matches('input,textarea,select')) location.reload();
  });
  addEventListener('hashchange', () => { if (location.hash.startsWith('#key=')) start(); });
  start();
})();
