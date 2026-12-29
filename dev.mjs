// node dev.mjs        = test databáze a widgetu
// node dev.mjs serve  = totéž + stránka na http://localhost:4173
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { PGlite } from '@electric-sql/pglite';

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8');
const db = new PGlite();
await db.exec('create role anon; create role authenticated;');
await db.exec(read('schema.sql'));
const [a, b] = (await db.query('select token from pair')).rows.map(r => r.token);
await db.exec('set role anon');
const send = (t, img) => db.query('select send_drawing($1, $2)', [t, img]);
const get = async t => (await db.query('select get_drawing($1) d', [t])).rows[0].d;
const png = 'data:image/png;base64,iVBORw0KGgo=';
const stranger = '00000000-0000-4000-8000-000000000000';

assert.equal(await get(b), null);
await send(a, png);
assert.equal(await get(b), png);
assert.equal(await get(a), null);
await assert.rejects(send(stranger, png), /unknown token/);
await assert.rejects(get(stranger), /unknown token/);
await assert.rejects(send(a, 'https://evil.example/x.png'), /invalid image/);
await assert.rejects(send(a, null), /invalid image/);
await assert.rejects(send(a, png + 'A'.repeat(1000001)), /invalid image/);
await assert.rejects(db.query('select * from pair'), /permission denied/);

// Widget v napodobenině Scriptable: online, offline s cache, první spuštění.
async function runWidget(load, files = {}) {
  const out = { files };
  class ListWidget {
    setPadding() {}
    addImage(i) { out.image = i; return { centerAlignImage() {}, applyFittingContentMode() {} }; }
    addText(t) { out.text = t; return { centerAlignText() {} }; }
  }
  const env = {
    ListWidget, // Jako iOS: loadJSON odmítne odpověď, která není objekt nebo pole.
    Request: class {
      async loadString() { return JSON.stringify(await load()); }
      async loadJSON() {
        const v = await load();
        if (v === null || typeof v !== 'object') throw new Error('not in the correct format');
        return v;
      }
    },
    FileManager: { local: () => ({
      joinPath: (x, y) => x + y, documentsDirectory: () => '/', fileExists: p => p in files,
      readImage: p => files[p], writeImage: (p, i) => { files[p] = i; } }) },
    Data: { fromBase64String: s => s }, Image: { fromData: d => d },
    Color: { white() {}, gray() {} }, config: { runsInWidget: true },
    Script: { setWidget: w => { out.widget = w; }, complete() {} }, console: { error() {} },
  };
  const Fn = Object.getPrototypeOf(async () => {}).constructor;
  await new Fn(...Object.keys(env), read('widget.js'))(...Object.values(env));
  assert.ok(out.widget);
  return out;
}
const online = await runWidget(async () => png);
assert.equal(online.image, 'iVBORw0KGgo=');
const offline = () => { throw new Error('offline'); };
assert.equal((await runWidget(offline, online.files)).image, 'iVBORw0KGgo=');
assert.equal((await runWidget(offline)).text, 'Zatím nic');
assert.equal((await runWidget(async () => null)).text, 'Zatím nic');
assert.equal((await runWidget(async () => ({ message: 'unknown token' }))).text, 'Zatím nic');
console.log('OK');

if (process.argv[2] === 'serve') {
  const port = 4173, origin = `http://localhost:${port}`;
  createServer(async (req, res) => {
    const reply = (code, type, body) => res.writeHead(code, { 'Content-Type': type }).end(body);
    if (req.url === '/') return reply(200, 'text/html', read('index.html')
      .replace(/const API = '.*'/, `const API = '${origin}'`));
    if (req.url === '/widget.js') return reply(200, 'text/javascript', read('widget.js'));
    let raw = '';
    for await (const chunk of req) raw += chunk;
    try {
      const { p_token, p_image } = JSON.parse(raw);
      if (req.url.endsWith('/send_drawing')) { await send(p_token, p_image); return res.writeHead(204).end(); }
      reply(200, 'application/json', JSON.stringify(await get(p_token)));
    } catch (e) { reply(400, 'application/json', JSON.stringify({ message: e.message })); }
  }).listen(port, '127.0.0.1', () => console.log(`A: ${origin}/#${a}\nB: ${origin}/#${b}`));
} else await db.close();
