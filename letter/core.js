/* A4 -> US Letter core: places each source page into a target-size frame
   on an A4 sheet and draws cut lines where the frame meets paper.
   Works in the browser (window.LetterCore) and in Node (module.exports). */
(function (root) {
  const MM = 72 / 25.4; // points per mm

  const SHEETS = { A4: [210, 297] };
  const TARGETS = {
    letter: { name: 'US Letter', w: 215.9, h: 279.4 },
    legal: { name: 'US Legal', w: 215.9, h: 355.6 },
    half: { name: 'Half Letter', w: 139.7, h: 215.9 },
    tabloid: { name: 'Tabloid', w: 279.4, h: 431.8 },
  };

  /* Geometry of the frame on the sheet (all mm). */
  function layout(opts) {
    const [sw, sh] = SHEETS.A4;
    const tw = opts.targetW, th = opts.targetH;
    const m = opts.margin || 0;               // keep-away from paper edge
    let scale;
    if (opts.mode === 'actual') scale = 1;
    else scale = Math.min(1, (sw - 2 * m) / tw, (sh - 2 * m) / th);
    const fw = tw * scale, fh = th * scale;
    const x = (sw - fw) / 2;
    // 'top' puts the frame against the top paper edge -> only one cut needed
    const y = opts.align === 'top' ? sh - fh - m : (sh - fh) / 2;
    const eps = 0.3;
    return {
      sw, sh, tw, th, scale, fw, fh, x, y,
      cutLeft: x > eps, cutRight: x + fw < sw - eps,
      cutBottom: y > eps, cutTop: y + fh < sh - eps,
      cropsSides: x < -eps, cropsTopBottom: y < -eps,
    };
  }

  /* Place a w x h object, rotated R degrees clockwise (0/90/180/270), fitted
     and centred into box (bx,by,bw,bh). Returns drawPage/drawImage params. */
  function place(w, h, R, bx, by, bw, bh) {
    const rot = R % 180 !== 0;
    const dw = rot ? h : w, dh = rot ? w : h;
    const s = Math.min(bw / dw, bh / dh);
    const DW = dw * s, DH = dh * s;
    const X = bx + (bw - DW) / 2, Y = by + (bh - DH) / 2;
    let ax = X, ay = Y;
    if (R === 90) { ay = Y + DH; }
    else if (R === 180) { ax = X + DW; ay = Y + DH; }
    else if (R === 270) { ax = X + DW; }
    return { x: ax, y: ay, s, angle: -R }; // pdf-lib rotates counter-clockwise
  }

  async function imageToEmbeddable(out, file, bytes) {
    const t = (file.type || '').toLowerCase();
    if (t.includes('png')) return out.embedPng(bytes);
    if (t.includes('jpeg') || t.includes('jpg')) return out.embedJpg(bytes);
    // Other formats (webp, gif, bmp...) -> PNG via canvas (browser only)
    const blob = new Blob([bytes], { type: t });
    const bmp = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    c.getContext('2d').drawImage(bmp, 0, 0);
    const png = await new Promise(r => c.toBlob(r, 'image/png'));
    return out.embedPng(new Uint8Array(await png.arrayBuffer()));
  }

  /* sources: [{ name, type, bytes(Uint8Array) }]  opts: see layout() + marks, autoRotate, label */
  async function build(PDFLib, sources, opts) {
    const { PDFDocument, rgb, degrees, StandardFonts, LineCapStyle } = PDFLib;
    const L = layout(opts);
    const out = await PDFDocument.create();
    const font = await out.embedFont(StandardFonts.Helvetica);
    const P = v => v * MM;

    // Collect drawables: {kind:'page'|'img', obj, w, h, rot}
    const items = [];
    for (const src of sources) {
      const isPdf = (src.type || '').includes('pdf') || /\.pdf$/i.test(src.name);
      if (isPdf) {
        const doc = await PDFDocument.load(src.bytes, { ignoreEncryption: true });
        const pages = doc.getPages();
        const boxes = pages.map(p => {
          const c = p.getCropBox();
          return { left: c.x, bottom: c.y, right: c.x + c.width, top: c.y + c.height };
        });
        const emb = await out.embedPages(pages, boxes);
        pages.forEach((p, i) => {
          const c = p.getCropBox();
          items.push({ obj: emb[i], kind: 'page', w: c.width, h: c.height, rot: ((p.getRotation().angle % 360) + 360) % 360 });
        });
      } else {
        const img = await imageToEmbeddable(out, src, src.bytes);
        items.push({ obj: img, kind: 'img', w: img.width, h: img.height, rot: 0 });
      }
    }

    const grey = rgb(0.35, 0.35, 0.35);
    const pct = (L.scale * 100).toFixed(1).replace(/\.0$/, '');
    const label = `${opts.targetName} (${L.tw} x ${L.th} mm)` + (L.scale < 1 ? ` at ${pct}%` : ' at 100%');

    for (const it of items) {
      const page = out.addPage([P(L.sw), P(L.sh)]);
      // frame in points (inset by inner padding, if any)
      const pad = opts.innerPad || 0;
      const bx = P(L.x + pad * L.scale), by = P(L.y + pad * L.scale);
      const bw = P(L.fw - 2 * pad * L.scale), bh = P(L.fh - 2 * pad * L.scale);
      let R = it.rot;
      const dispLandscape = (R % 180 === 0 ? it.w > it.h : it.h > it.w);
      const frameLandscape = bw > bh;
      // undo a /Rotate of 90/270 if that fixes orientation, else turn counter-clockwise
      if (opts.autoRotate && dispLandscape !== frameLandscape) R = (R % 180 === 90) ? 0 : (R + 270) % 360;
      const pl = place(it.w, it.h, R, bx, by, bw, bh);
      const params = { x: pl.x, y: pl.y, rotate: degrees(pl.angle) };
      if (it.kind === 'page') page.drawPage(it.obj, { ...params, xScale: pl.s, yScale: pl.s });
      else page.drawImage(it.obj, { ...params, width: it.w * pl.s, height: it.h * pl.s });

      if (opts.marks === 'none') continue;
      const lw = 0.5;
      const dash = opts.marks === 'lines' ? [4, 3] : undefined;
      const fx0 = P(L.x), fy0 = P(L.y), fx1 = P(L.x + L.fw), fy1 = P(L.y + L.fh);
      const SW = P(L.sw), SH = P(L.sh);
      const line = (x1, y1, x2, y2) => page.drawLine({
        start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: lw, color: grey,
        dashArray: dash, lineCap: LineCapStyle ? LineCapStyle.Butt : undefined,
      });
      // 'lines' = dashed line across the whole sheet; 'ends' = solid ticks
      // only near the paper edges (nothing printed over the content)
      const hz = (Y) => {
        if (opts.marks === 'lines') return line(0, Y, SW, Y);
        const t = P(15); line(0, Y, t, Y); line(SW - t, Y, SW, Y);
      };
      const vt = (X) => {
        if (opts.marks === 'lines') return line(X, 0, X, SH);
        const t = P(15); line(X, 0, X, t); line(X, SH - t, X, SH);
      };
      if (L.cutTop) hz(fy1);
      if (L.cutBottom) hz(fy0);
      if (L.cutLeft) vt(fx0);
      if (L.cutRight) vt(fx1);

      // Label + 50 mm check ruler in the largest waste strip, if there is room
      if (opts.label !== false) {
        const strip = Math.max(L.cutTop ? L.sh - L.y - L.fh : 0, L.cutBottom ? L.y : 0);
        if (strip >= 7) {
          const top = (L.cutTop && (L.sh - L.y - L.fh) >= L.y) || !L.cutBottom;
          const midY = top ? (L.y + L.fh + L.sh) / 2 : L.y / 2;
          const size = 6.5;
          const txt = 'cut along the dashed lines  |  ' + label;
          const tx = P(12);
          page.drawText(opts.marks === 'ends' ? txt.replace('dashed lines', 'edge marks') : txt,
            { x: tx, y: P(midY) - size / 2 + 1, size, font, color: grey });
          // ruler: should measure 50 mm when printed at "Actual size"
          const rx1 = SW - P(12), rx0 = rx1 - P(50), ry = P(midY);
          page.drawLine({ start: { x: rx0, y: ry }, end: { x: rx1, y: ry }, thickness: 0.6, color: grey });
          page.drawLine({ start: { x: rx0, y: ry - 3 }, end: { x: rx0, y: ry + 3 }, thickness: 0.6, color: grey });
          page.drawLine({ start: { x: rx1, y: ry - 3 }, end: { x: rx1, y: ry + 3 }, thickness: 0.6, color: grey });
          const rt = 'this bar = 50 mm';
          page.drawText(rt, { x: rx0 - font.widthOfTextAtSize(rt, 5.5) - 4, y: ry - 2, size: 5.5, font, color: grey });
        }
      }
    }
    out.setTitle(label);
    out.setProducer('A4 -> US Letter (maestroxiv.github.io/letter)');
    return { bytes: await out.save(), pages: items.length, layout: L };
  }

  const api = { MM, SHEETS, TARGETS, layout, place, build };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LetterCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
