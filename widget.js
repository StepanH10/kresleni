// Widget pro Scriptable: ukáže poslední kresbu, klepnutí otevře kreslení.
const API = '__API__';
const KEY = '__KEY__';
const TOKEN = '__TOKEN__';
const PAGE = '__PAGE__';

const fm = FileManager.local();
const cache = fm.joinPath(fm.documentsDirectory(), 'kresba.png');

let image = null;
try {
  const req = new Request(`${API}/rest/v1/rpc/get_drawing`);
  req.method = 'POST';
  req.headers = { apikey: KEY, 'Content-Type': 'application/json' };
  req.body = JSON.stringify({ p_token: TOKEN });
  // loadJSON na iOS odmítne samotný text, proto ruční parsování.
  const drawing = JSON.parse(await req.loadString());
  if (typeof drawing === 'string') {
    image = Image.fromData(Data.fromBase64String(drawing.split(',')[1]));
    fm.writeImage(cache, image);
  }
} catch (e) {
  console.error(e);
}
// Bez signálu zůstane vidět poslední stažená kresba.
if (!image && fm.fileExists(cache)) image = fm.readImage(cache);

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
