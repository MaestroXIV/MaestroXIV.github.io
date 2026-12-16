// Cuts pages out of a PDF with qpdf (WebAssembly). Nothing leaves the browser.
importScripts('vendor/qpdf.js');

// qpdf is a command-line program: one instance fails after many runs, so each cut gets a new one.
let q, input, password = '';
const wasm = fetch('vendor/qpdf.wasm').then(async r => {
  if (!r.ok) throw new Error('qpdf.wasm: HTTP ' + r.status);
  return URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: 'application/wasm' }));
});
wasm.catch(() => {}); // reported when the first job awaits it

async function fresh() {
  const url = await wasm;
  q = await Module({ noInitialRun: true, locateFile: () => url });
  q.FS.writeFile('/in.pdf', input, { canOwn: true }); // shares the bytes, no copy
}

function run(...args) {
  const code = q.callMain(args);
  if (code !== 0 && code !== 3) throw new Error('qpdf exit code ' + code); // 3 = finished with warnings
}
const pw = () => password ? ['--password=' + password] : [];

function cut(pages) {
  run('/in.pdf', ...pw(), '--pages', '.', pages, '--', '/out.pdf');
  let path = '/out.pdf';
  try { if (pruneBookmarks()) path = '/pruned.pdf'; }
  catch (e) { console.warn('Bookmarks left as they were:', e); }
  return q.FS.readFile(path);
}

// qpdf keeps every bookmark, also those whose page is gone. Drop these.
function pruneBookmarks() {
  run('/out.pdf', ...pw(), '--json=2', '--json-key=outlines', '/a.json');
  const tree = JSON.parse(q.FS.readFile('/a.json', { encoding: 'utf8' })).outlines;
  if (!tree.length) return false;
  let dropped = 0;
  const keep = items => items.filter(it => {
    it.kids = keep(it.kids);
    const ok = it.kids.length || it.destpageposfrom1 || !it.dest;
    if (!ok) dropped++;
    return ok;
  });
  const kept = keep(tree);
  if (!dropped) return false;

  const id = ref => ref.replace(/ R$/, '').replace(' ', ',');
  const read = refs => {
    q.FS.writeFile('/args', refs.map(r => '--json-object=' + id(r)).join('\n'));
    run('/out.pdf', ...pw(), '--json=2', '--json-key=qpdf', '@/args', '/b.json');
    return JSON.parse(q.FS.readFile('/b.json', { encoding: 'utf8' })).qpdf;
  };
  const rootRef = read(['trailer'])[1].trailer.value['/Root'];
  const catalog = read([rootRef])[1]['obj:' + rootRef].value;
  const outlinesRef = catalog['/Outlines'];

  const all = [];
  (function walk(items) { for (const it of items) { all.push(it); walk(it.kids); } })(kept);
  const json = read([outlinesRef, rootRef, ...all.map(i => i.object)]);
  const objs = json[1], val = ref => objs['obj:' + ref].value;

  if (!kept.length) {
    delete val(rootRef)['/Outlines'];
    if (val(rootRef)['/PageMode'] === '/UseOutlines') delete val(rootRef)['/PageMode'];
  } else {
    // Returns how many entries show when this level is open
    const link = (parentRef, items, open) => {
      let shown = items.length;
      items.forEach((it, i) => {
        const v = val(it.object);
        v['/Parent'] = parentRef;
        delete v['/Prev']; delete v['/Next'];
        if (i) v['/Prev'] = items[i - 1].object;
        if (i < items.length - 1) v['/Next'] = items[i + 1].object;
        if (it.kids.length) {
          const n = link(it.object, it.kids, it.open);
          if (it.open) shown += n;
        } else { delete v['/First']; delete v['/Last']; delete v['/Count']; }
      });
      const p = val(parentRef);
      p['/First'] = items[0].object;
      p['/Last'] = items[items.length - 1].object;
      p['/Count'] = open ? shown : -shown;
      return shown;
    };
    link(outlinesRef, kept, true);
  }
  q.FS.writeFile('/c.json', JSON.stringify({ version: 2, parameters: { decodelevel: 'none' }, qpdf: json }));
  run('/out.pdf', ...pw(), '--update-from-json=/c.json', '/pruned.pdf');
  return true;
}

onmessage = async ({ data }) => {
  try {
    if (data.type === 'load') {
      password = data.password || '';
      input = new Uint8Array(data.buffer);
      await wasm;
      postMessage({ id: data.id });
    } else {
      await fresh();
      const bytes = cut(data.pages);
      postMessage({ id: data.id, bytes }, [bytes.buffer]);
    }
  } catch (e) {
    postMessage({ id: data.id, error: String(e && e.message || e) });
  }
};
