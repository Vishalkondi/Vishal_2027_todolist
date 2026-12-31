import { get, put } from '@vercel/blob';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const LOCAL = process.env.LOCAL_DATA;   // set only by "npm run dev": keeps data in a folder instead of Vercel
const file = name => join(LOCAL, name), tag = s => createHash('md5').update(s).digest('hex');

export async function read(name) {
  if (LOCAL) { if (!existsSync(file(name))) return null; const s = readFileSync(file(name), 'utf8'); return { value: JSON.parse(s), etag: tag(s) }; }
  const r = await get(name, { access: 'private', useCache: false });
  if (!r) return null;
  return { value: JSON.parse(await new Response(r.stream).text()), etag: r.blob.etag.replace(/^W\//, '') };
}
// etag: only write if nobody changed it since. No etag: only write if it does not exist yet.
export async function write(name, value, etag) {
  const text = JSON.stringify(value);
  if (LOCAL) {
    mkdirSync(LOCAL, { recursive: true }); const old = existsSync(file(name)) ? readFileSync(file(name), 'utf8') : null;
    if (etag ? old === null || tag(old) !== etag : old !== null) throw Error('changed by someone else');
    return writeFileSync(file(name), text);
  }
  return put(name, text, { access: 'private', contentType: 'application/json', cacheControlMaxAge: 60, ...(etag ? { allowOverwrite: true, ifMatch: etag } : { allowOverwrite: false }) });
}
