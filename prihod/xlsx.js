/* Writes a small Excel file without any library.
   sheets: [{ name, cols: [{ t: title, w: width, f: 'text'|'num'|'int'|'date' }], rows: [[...]] }] */
var Xlsx = (function () {
  'use strict';
  var enc = new TextEncoder(), TABLE = [];
  for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; TABLE[n] = c >>> 0; }
  function crc(b) { var c = 0xffffffff; for (var i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  function x(s) { return String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function col(i) { var s = ''; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; }
  function serial(d) { return Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5) + 25569; }
  var STYLE = { text: 0, num: 2, int: 3, date: 4, eur: 5 };
  function cell(r, i, v, f) {
    var at = col(i) + r;
    if (v && v.sum) return '<c r="' + at + '" s="6"><f>SUBTOTAL(9,' + col(i) + '2:' + col(i) + (r - 1) + ')</f><v>' + Math.round(v.sum * 100) / 100 + '</v></c>'; // follows the filter
    if (v === '' || v == null) return '';
    if (f === 'date' && /^\d{4}-\d\d-\d\d$/.test(v)) return '<c r="' + at + '" s="4"><v>' + serial(v) + '</v></c>';
    if (typeof v === 'number' && isFinite(v)) return '<c r="' + at + '" s="' + (STYLE[f] || 2) + '"><v>' + Math.round(v * 1e4) / 1e4 + '</v></c>';
    return '<c r="' + at + '" t="inlineStr"><is><t xml:space="preserve">' + x(v) + '</t></is></c>'; // always text, never a formula
  }
  function sheet(s) {
    var last = col(s.cols.length - 1) + (s.rows.length + 1);
    return '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' + s.cols.map(function (c, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + (c.w || 12) + '" customWidth="1"/>'; }).join('') + '</cols><sheetData><row r="1" ht="32" customHeight="1">' + s.cols.map(function (c, i) { return '<c r="' + col(i) + '1" s="1" t="inlineStr"><is><t>' + x(c.t) + '</t></is></c>'; }).join('') + '</row>' + s.rows.map(function (r, j) { return '<row r="' + (j + 2) + '">' + r.map(function (v, i) { return cell(j + 2, i, v, s.cols[i].f); }).join('') + '</row>'; }).join('') + '</sheetData><autoFilter ref="A1:' + last + '"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>';
  }
  function zip(files) {
    var out = [], dir = [], at = 0;
    function le(v, n) { var a = []; for (var i = 0; i < n; i++) a.push((v >>> (8 * i)) & 255); return a; }
    files.forEach(function (f) {
      var name = enc.encode(f[0]), b = enc.encode(f[1]), h = le(20, 2).concat(le(0x800, 2), le(0, 2), le(0, 2), le(33, 2), le(crc(b), 4), le(b.length, 4), le(b.length, 4), le(name.length, 2), le(0, 2));
      out.push(new Uint8Array(le(0x04034b50, 4).concat(h)), name, b);
      dir.push(new Uint8Array(le(0x02014b50, 4).concat(le(20, 2), h, le(0, 10), le(0, 0), le(at, 4))), name);
      at += 30 + name.length + b.length;
    });
    var size = dir.reduce(function (n, d) { return n + d.length; }, 0);
    return out.concat(dir, [new Uint8Array(le(0x06054b50, 4).concat(le(0, 4), le(files.length, 2), le(files.length, 2), le(size, 4), le(at, 4), le(0, 2)))]);
  }
  function parts(sheets) {
    var H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', M = 'http://schemas.openxmlformats.org/', ids = sheets.map(function (_, i) { return i + 1; });
    return zip([
      ['[Content_Types].xml', H + '<Types xmlns="' + M + 'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + ids.map(function (i) { return '<Override PartName="/xl/worksheets/sheet' + i + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join('') + '</Types>'],
      ['_rels/.rels', H + '<Relationships xmlns="' + M + 'package/2006/relationships"><Relationship Id="rId1" Type="' + M + 'officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', H + '<workbook xmlns="' + M + 'spreadsheetml/2006/main" xmlns:r="' + M + 'officeDocument/2006/relationships"><sheets>' + sheets.map(function (s, i) { return '<sheet name="' + x(s.name.replace(/[\[\]:*?\/\\]/g, ' ').slice(0, 31)) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets></workbook>'],
      ['xl/_rels/workbook.xml.rels', H + '<Relationships xmlns="' + M + 'package/2006/relationships">' + ids.map(function (i) { return '<Relationship Id="rId' + i + '" Type="' + M + 'officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + i + '.xml"/>'; }).join('') + '<Relationship Id="rId' + (ids.length + 1) + '" Type="' + M + 'officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
      ['xl/styles.xml', H + '<styleSheet xmlns="' + M + 'spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="d\\.\\ m\\.\\ yyyy"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF00463C"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="7"><xf xfId="0"/><xf xfId="0" fontId="1" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf xfId="0" numFmtId="2" applyNumberFormat="1"/><xf xfId="0" numFmtId="1" applyNumberFormat="1"/><xf xfId="0" numFmtId="164" applyNumberFormat="1"/><xf xfId="0" numFmtId="4" applyNumberFormat="1"/><xf xfId="0" numFmtId="4" fontId="2" applyNumberFormat="1" applyFont="1"/></cellXfs></styleSheet>']
    ].concat(sheets.map(function (s, i) { return ['xl/worksheets/sheet' + (i + 1) + '.xml', H + sheet(s)]; })));
  }
  return { parts: parts, blob: function (sheets) { return new Blob(parts(sheets), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }); } };
})();
if (typeof module !== 'undefined') module.exports = Xlsx;
