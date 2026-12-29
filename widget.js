// Widget pro Scriptable: ukáže poslední kresbu, klepnutí otevře kreslení.
const API = '__API__';
const KEY = '__KEY__';
const TOKEN = '__TOKEN__';
const PAGE = '__PAGE__';

const fm = FileManager.local();
const cache = fm.joinPath(fm.documentsDirectory(), 'kresba.txt');

async function notify(body) {
  const n = new Notification();
  n.title = 'Kreslení';
  n.body = body;
  n.openURL = PAGE;
  // Náskok, aby se widget stihl překreslit dřív, než notifikace přijde.
  n.setTriggerDate(new Date(Date.now() + 10 * 1000));
  await n.schedule();
}

// Bez signálu zůstane vidět poslední stažená kresba.
let drawing = fm.fileExists(cache) ? fm.readString(cache) : null;
try {
  const req = new Request(`${API}/rest/v1/rpc/get_drawing`);
  req.method = 'POST';
  req.headers = { apikey: KEY, 'Content-Type': 'application/json' };
  req.body = JSON.stringify({ p_token: TOKEN });
  // loadJSON na iOS odmítne samotný text, proto ruční parsování.
  const fresh = JSON.parse(await req.loadString());
  if (typeof fresh === 'string' && fresh !== drawing) {
    drawing = fresh;
    // Ukládá jen widget, aby ruční spuštění nespolklo jeho notifikaci.
    if (config.runsInWidget) {
      fm.writeString(cache, fresh);
      await notify('Máš novou kresbu');
    }
  }
  // Ruční spuštění vyvolá dotaz na povolení, z widgetu se iOS nezeptá.
  if (!config.runsInWidget) await notify('Takhle ti přijde nová kresba');
} catch (e) {
  console.error(e);
}
const image = drawing && Image.fromData(Data.fromBase64String(drawing.split(',')[1]));

const w = new ListWidget();
w.backgroundColor = Color.white();
w.setPadding(0, 0, 0, 0);
w.url = PAGE;
w.refreshAfterDate = new Date(Date.now() + 5 * 60 * 1000);
if (image) {
  const pic = w.addImage(image);
  pic.centerAlignImage();
  pic.applyFittingContentMode();
} else {
  const text = w.addText('Zatím nic');
  text.textColor = Color.gray();
  text.centerAlignText();
}

if (config.runsInWidget) Script.setWidget(w);
else await w.presentSmall();
Script.complete();
