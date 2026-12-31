import { scryptSync, timingSafeEqual, createHash, createHmac, randomBytes } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { read, write } from '../lib/store.js';
import seed from '../lib/seed.js';

const DAYS = 365, PATH = /^(tasks|days|topics|places|jobs|clients|goals|plan|meta)\/[\w.-]{1,60}$/;
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
const hash = (p, salt) => scryptSync(String(p).slice(0, 200), salt, 32).toString('hex');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length == y.length && timingSafeEqual(x, y); };
const auth = async () => { const f = await read('auth.json'); if (f) return { ...f.value, etag: f.etag }; const [salt, h] = (process.env.APP_PASSWORD || ':').split(':'); if (!salt || !h) throw Error('APP_PASSWORD missing'); return { salt, hash: h }; };
// The session key includes the password hash, so changing the password signs out every other device.
const sign = (exp, a) => createHmac('sha256', process.env.SESSION_SECRET + a.hash).update('v1.' + exp).digest('hex');
const cookie = (v, age) => ({ 'set-cookie': `s=${v}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}` });
const session = a => { const exp = Date.now() + DAYS * 864e5; return cookie(exp + '.' + sign(exp, a), DAYS * 86400); };
// On this computer (npm run dev) no sign-in is needed. LOCAL_DATA is never set on Vercel.
const signedIn = (req, a) => { if (process.env.LOCAL_DATA && !process.env.VERCEL) return true; const [exp, mac] = (/(?:^|; )s=([^;]+)/.exec(req.headers.get('cookie') || '')?.[1] || '').split('.'); return +exp > Date.now() && !!mac && same(mac, sign(exp, a)); };
const bad = k => k == '__proto__' || k == 'constructor' || k == 'prototype';
const merge = (a, b) => { const o = { ...a }; for (const k of Object.keys(b)) { if (bad(k)) continue; const v = b[k]; o[k] = v && typeof v == 'object' && !Array.isArray(v) ? merge(o[k] && typeof o[k] == 'object' ? o[k] : {}, v) : v; } return o; };
const tries = new Map();   // slows guessing on this server instance
const who = req => (req.headers.get('x-forwarded-for') || '').split(',')[0] || 'x';
const blocked = req => { const t = tries.get(who(req)); return t && t.n >= 8 && Date.now() - t.at < 9e5; };
const missed = async req => { const t = tries.get(who(req)); tries.set(who(req), { n: t && Date.now() - t.at < 9e5 ? t.n + 1 : 1, at: Date.now() }); await new Promise(r => setTimeout(r, 700)); };

async function data() {
  const f = await read('data.json'); if (f) return f;
  const value = JSON.parse(gunzipSync(Buffer.from(seed, 'base64')).toString());
  try { await write('data.json', value); } catch (e) { const g = await read('data.json'); if (!g) throw e; return g; }
  return await read('data.json');
}
// What visitors who are not signed in may see. Clients, job applications, weight, savings, notes and reviews stay private.
const DAY = ['s', 'done', 'steps', 'protein', 'sleep', 'water', 'sets', 'workout', 'focus'];
const forGuests = docs => {
  const out = {};
  for (const [path, v] of Object.entries(docs)) {
    const c = path.split('/')[0];
    if (c == 'clients' || c == 'jobs') continue;
    if (c == 'days') { out[path] = Object.fromEntries(DAY.filter(k => k in v).map(k => [k, v[k]])); continue; }
    const { note, notes, paid, goal, ctc, bud, ...rest } = v;
    out[path] = c == 'tasks' && note ? { ...rest, note } : rest;
  }
  return out;
};
async function save(ops) {
  for (let i = 0; ; i++) {
    const f = await data(), docs = f.value;
    for (const o of ops) { if (o.op == 'delete') delete docs[o.path]; else docs[o.path] = o.op == 'set' ? merge({}, o.data) : merge(docs[o.path] || {}, o.data); }
    try { return await write('data.json', docs, f.etag); } catch (e) { if (i >= 4) throw e; await new Promise(r => setTimeout(r, 150 * (i + 1) + Math.random() * 200)); }
  }
}
async function handle(req) {
  const a = new URL(req.url, 'http://x').searchParams.get('a');
  try {
    const au = await auth();
    if (req.method == 'GET') { if (a != 'data') return json({ error: 'not found' }, 404); const docs = (await data()).value; return json(signedIn(req, au) ? { docs } : { docs: forGuests(docs), guest: true }); }
    if (!(req.headers.get('content-type') || '').startsWith('application/json')) return json({ error: 'bad request' }, 415);
    const text = await req.text(); if (text.length > 1e6) return json({ error: 'too big' }, 413);
    let b; try { b = JSON.parse(text); } catch { return json({ error: 'bad request' }, 400); }
    if (a == 'login') { if (blocked(req)) return json({ error: 'wait' }, 429); if (!same(hash(b.password ?? '', au.salt), au.hash)) { await missed(req); return json({ error: 'wrong' }, 401); } tries.delete(who(req)); return json({ ok: 1 }, 200, session(au)); }
    // Private sign-in link: only a hash of its key is stored, in LINK_KEY. Remove or replace LINK_KEY to switch the link off.
    if (a == 'link') { if (blocked(req)) return json({ error: 'wait' }, 429); const want = process.env.LINK_KEY; if (!want || typeof b.key != 'string' || !same(createHash('sha256').update(b.key).digest('hex'), want)) { await missed(req); return json({ error: 'wrong' }, 401); } tries.delete(who(req)); return json({ ok: 1 }, 200, session(au)); }
    if (a == 'logout') return json({ ok: 1 }, 200, cookie('', 0));
    if (!signedIn(req, au)) return json({ error: 'sign in' }, 401);
    if (a == 'save') {
      if (!Array.isArray(b.ops) || !b.ops.length || b.ops.length > 500 || !b.ops.every(o => o && PATH.test(o.path) && ['set', 'merge', 'delete'].includes(o.op) && (o.op == 'delete' || (o.data && typeof o.data == 'object' && !Array.isArray(o.data))))) return json({ error: 'bad request' }, 400);
      await save(b.ops); return json({ ok: 1 });
    }
    if (a == 'password') {
      if (blocked(req)) return json({ error: 'wait' }, 429);
      if (!same(hash(b.old ?? '', au.salt), au.hash)) { await missed(req); return json({ error: 'wrong' }, 401); }
      if (typeof b.password != 'string' || b.password.length < 10) return json({ error: 'short' }, 400);
      const salt = randomBytes(16).toString('hex'), n = { salt, hash: hash(b.password, salt) };
      await write('auth.json', n, au.etag); return json({ ok: 1 }, 200, session(n));
    }
    return json({ error: 'not found' }, 404);
  } catch (e) { console.error(a, e?.name, e?.message); return json({ error: 'server' }, 500); }
}
export async function GET(req) { return handle(req); }
export async function POST(req) { return handle(req); }
