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
await db.exec('insert into pair (pair_id) values (2), (2)');
const [a, b, c, d] = (await db.query('select token from pair order by pair_id')).rows.map(r => r.token);
await db.exec('set role anon');
const send = (t, img) => db.query('select send_drawing($1, $2)', [t, img]);
const get = async t => (await db.query('select get_drawing($1) d', [t])).rows[0].d;
const history = async (t, before = null) => (await db.query('select * from get_history($1, $2)', [t, before])).rows;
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
await assert.rejects(db.query('select * from drawings'), /permission denied/);

// Historie: obě strany, od nejnovější, stránkování bez děr.
await assert.rejects(history(stranger), /unknown token/);
const second = png.replace('=', 'A');
await send(b, second);
assert.equal(await get(a), second);
assert.deepEqual((await history(a)).map(h => [h.mine, h.image]), [[false, second], [true, png]]);
for (let i = 0; i < 20; i++) await send(a, png);
const page1 = await history(b), page2 = await history(b, page1.at(-1).id);
assert.equal(page1.length, 20);
assert.deepEqual(page2.map(h => h.image), [second, png]);

// Druhý pár nevidí do prvního a naopak.
assert.equal(await get(c), null);
assert.deepEqual(await history(c), []);
const theirs = png.replace('=', 'B');
await send(c, theirs);
assert.equal(await get(d), theirs);
assert.equal(await get(c), null);
assert.equal(await get(a), second);
assert.equal(await get(b), png);
assert.deepEqual((await history(d)).map(h => [h.mine, h.image]), [[false, theirs]]);
assert.ok((await history(a)).every(h => h.image !== theirs));

// Widget v napodobenině Scriptable: online, offline s cache, první spuštění.
async function runWidget(load, files = {}, runsInWidget = true, denied = false) {
  const out = { files, notes: [] };
  class ListWidget {
    setPadding() {}
    addImage(i) { out.image = i; return { centerAlignImage() {}, applyFittingContentMode() {} }; }
    addText(t) { out.text = t; return { centerAlignText() {} }; }
    async presentSmall() { out.widget = this; }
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
      readString: p => files[p], writeString: (p, s) => { files[p] = s; } }) },
    Data: { fromBase64String: s => s }, Image: { fromData: d => d },
    Color: { white() {}, gray() {} }, config: { runsInWidget },
    Notification: class {
      setTriggerDate() {}
      async schedule() { if (denied) throw new Error('denied'); out.notes.push(this.body); }
    },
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
// Notifikace: jednou za novou kresbu, ne za stejnou ani offline.
const other = 'data:image/png;base64,AAAA';
const files = {};
const notes = async (...a) => (await runWidget(...a)).notes;
assert.deepEqual(await notes(async () => png, files), ['Máš novou kresbu']);
assert.deepEqual(await notes(async () => png, files), []);
assert.deepEqual(await notes(offline, files), []);
const manual = await runWidget(async () => other, files, false);
assert.deepEqual(manual.notes, ['Takhle ti přijde nová kresba']);
assert.equal(manual.image, 'AAAA');
assert.deepEqual(await notes(async () => other, files), ['Máš novou kresbu']);
assert.equal((await runWidget(async () => png, {}, true, true)).image, 'iVBORw0KGgo=');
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
      const { p_token, p_image, p_before } = JSON.parse(raw);
      if (req.url.endsWith('/send_drawing')) { await send(p_token, p_image); return res.writeHead(204).end(); }
      reply(200, 'application/json', JSON.stringify(req.url.endsWith('/get_history')
        ? await history(p_token, p_before) : await get(p_token)));
    } catch (e) { reply(400, 'application/json', JSON.stringify({ message: e.message })); }
  }).listen(port, '127.0.0.1', () => console.log(`A: ${origin}/#${a}\nB: ${origin}/#${b}`));
} else await db.close();
