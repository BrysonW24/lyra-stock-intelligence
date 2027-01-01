/**
 * Writes a plain .xlsx with Node alone, the same bytes every time: no dates of its own, no compression that differs from
 * one version of Node to the next. A calculated cell holds its formula and the number it must come to.
 */
const xml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function columnName(index) {
  let name = '';
  for (let left = index + 1; left > 0; left = Math.floor((left - 1) / 26)) name = String.fromCharCode(65 + ((left - 1) % 26)) + name;
  return name;
}
export const columnIndex = (name) => [...name].reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0) - 1;
const place = (ref) => {
  const [, column, row] = /^([A-Z]+)(\d+)$/.exec(ref);
  return { column: columnIndex(column), row: Number(row) };
};
/** Days since the spreadsheet's own day nought. */
export const serial = (date) => Date.parse(`${date}T00:00:00Z`) / 86_400_000 + 25_569;

export class Sheet {
  constructor(name, { widths, freeze, landscape = true }) {
    Object.assign(this, { name, widths, freeze, landscape, cells: new Map(), merges: [], heights: new Map(), links: [] });
  }
  put(ref, value, style = {}) {
    if (this.cells.has(ref)) throw new Error(`${this.name}!${ref} is written twice`);
    this.cells.set(ref, { value, style });
    return this.at(ref);
  }
  /** `value` is what src/lib/valuation/sums.ts gave; `formula` must come to the same (scripts/valuation/formulas.mjs checks it). */
  calc(ref, formula, value, style = {}) {
    if (this.cells.has(ref)) throw new Error(`${this.name}!${ref} is written twice`);
    this.cells.set(ref, { formula, value, style });
    return this.at(ref);
  }
  link(ref, url) {
    this.links.push({ ref, url });
  }
  /** Words across several columns, with room for every line. */
  words(row, from, to, text, style = {}) {
    this.put(`${from}${row}`, text, { wrap: true, top: true, ...style });
    if (from !== to) this.merges.push(`${from}${row}:${to}${row}`);
    const wide = this.widths.slice(columnIndex(from), columnIndex(to) + 1).reduce((total, width) => total + width, 0);
    const lines = Math.ceil((text.length * ((style.size ?? 10) / 10)) / (wide * 1.05));
    this.heights.set(row, Math.max(this.heights.get(row) ?? 0, lines * 13.5 * ((style.size ?? 10) / 10) + 3));
  }
  /** How another sheet points at one of these cells. */
  at(ref) {
    return `${/^\w+$/.test(this.name) ? this.name : `'${this.name}'`}!${ref}`;
  }
}

class Styles {
  fonts = ['<font><sz val="10"/><color rgb="FF1F2933"/><name val="Arial"/></font>'];
  fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
  formats = [];
  uses = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  index(list, item) {
    const found = list.indexOf(item);
    return found >= 0 ? found : list.push(item) - 1;
  }
  of({ color = '1F2933', bold, italic, underline, size = 10, fill, top: high, line, format, wrap, align, indent }) {
    const font = this.index(this.fonts, `<font>${bold ? '<b/>' : ''}${italic ? '<i/>' : ''}${underline ? '<u/>' : ''}<sz val="${size}"/><color rgb="FF${color}"/><name val="Arial"/></font>`);
    const back = fill ? this.index(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${fill}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const border = line ? this.index(this.borders, `<border><left/><right/><top${line === 'top' ? ' style="thin"><color rgb="FF7B8794"/></top>' : '/>'}<bottom${line === 'bottom' ? ' style="thin"><color rgb="FFCBD2D9"/></bottom>' : '/>'}<diagonal/></border>`) : 0;
    const number = format ? 164 + this.index(this.formats, format) : 0;
    const alignment = wrap || high || align || indent ? `<alignment${align || indent ? ` horizontal="${align ?? 'left'}"` : ''}${indent ? ` indent="${indent}"` : ''}${high ? ' vertical="top"' : ''}${wrap ? ' wrapText="1"' : ''}/>` : '';
    return this.index(this.uses, `<xf numFmtId="${number}" fontId="${font}" fillId="${back}" borderId="${border}" xfId="0"${number ? ' applyNumberFormat="1"' : ''} applyFont="1"${back ? ' applyFill="1"' : ''}${border ? ' applyBorder="1"' : ''}${alignment ? ' applyAlignment="1">' + alignment + '</xf>' : '/>'}`);
  }
  file() {
    const list = (name, items) => `<${name} count="${items.length}">${items.join('')}</${name}>`;
    return `${HEAD}<styleSheet xmlns="${MAIN}">${this.formats.length ? list('numFmts', this.formats.map((format, index) => `<numFmt numFmtId="${164 + index}" formatCode="${xml(format)}"/>`)) : ''}${list('fonts', this.fonts)}${list('fills', this.fills)}${list('borders', this.borders)}<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${list('cellXfs', this.uses)}<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }
}

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const LINKS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PARTS = 'http://schemas.openxmlformats.org/package/2006/relationships';

function sheetFile(sheet, styles, first) {
  const rows = new Map();
  for (const [ref, cell] of sheet.cells) {
    const { column, row } = place(ref);
    if (!rows.has(row)) rows.set(row, []);
    rows.get(row).push({ ref, column, ...cell });
  }
  const cellXml = ({ ref, value, formula, style }) => {
    const look = ` s="${styles.of(style)}"`;
    const sum = formula === undefined ? '' : `<f>${xml(formula)}</f>`;
    if (typeof value === 'number') return `<c r="${ref}"${look}>${sum}<v>${value}</v></c>`;
    if (sum) return `<c r="${ref}"${look} t="str">${sum}<v>${xml(value)}</v></c>`;
    return value === '' ? `<c r="${ref}"${look}/>` : `<c r="${ref}"${look} t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
  };
  const body = [...rows].sort(([a], [b]) => a - b).map(([row, cells]) => `<row r="${row}"${sheet.heights.has(row) ? ` ht="${sheet.heights.get(row).toFixed(1)}" customHeight="1"` : ''}>${cells.sort((a, b) => a.column - b.column).map(cellXml).join('')}</row>`).join('');
  const { column, row } = sheet.freeze ? place(sheet.freeze) : { column: 0, row: 1 };
  const pane = sheet.freeze ? `<pane${column ? ` xSplit="${column}"` : ''}${row > 1 ? ` ySplit="${row - 1}"` : ''} topLeftCell="${sheet.freeze}" activePane="${column && row > 1 ? 'bottomRight' : column ? 'topRight' : 'bottomLeft'}" state="frozen"/>` : '';
  return `${HEAD}<worksheet xmlns="${MAIN}" xmlns:r="${LINKS}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0"${first ? ' tabSelected="1"' : ''} workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="14"/><cols>${sheet.widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('')}</cols><sheetData>${body}</sheetData>${sheet.merges.length ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((ref) => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells>` : ''}${sheet.links.length ? `<hyperlinks>${sheet.links.map(({ ref }, index) => `<hyperlink ref="${ref}" r:id="rId${index + 1}"/>`).join('')}</hyperlinks>` : ''}<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${sheet.landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/></worksheet>`;
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let bit = 0; bit < 8; bit++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (bytes) => (bytes.reduce((crc, byte) => CRC[(crc ^ byte) & 255] ^ (crc >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;

/** A zip of stored files, all dated 1 January 1980, so the same workbook is the same bytes. */
function zip(files) {
  const parts = [], index = [];
  let offset = 0;
  for (const [name, text] of files) {
    const title = Buffer.from(name), data = Buffer.from(text);
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0);
    shared.writeUInt16LE(0x0800, 2);
    shared.writeUInt16LE(33, 8);
    shared.writeUInt32LE(crc32(data), 10);
    shared.writeUInt32LE(data.length, 14);
    shared.writeUInt32LE(data.length, 18);
    shared.writeUInt16LE(title.length, 22);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), shared, title, data);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    index.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), shared, tail, title);
    offset += 30 + title.length + data.length;
  }
  const list = Buffer.concat(index), end = Buffer.alloc(18);
  end.writeUInt16LE(files.length, 4);
  end.writeUInt16LE(files.length, 6);
  end.writeUInt32LE(list.length, 8);
  end.writeUInt32LE(offset, 12);
  return Buffer.concat([...parts, list, Buffer.from('PK\x05\x06', 'latin1'), end]);
}

export function workbookFile(sheets, title) {
  const styles = new Styles();
  const pages = sheets.map((sheet, index) => sheetFile(sheet, styles, index === 0));
  const kind = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  return zip([
    ['[Content_Types].xml', `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${kind}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${kind}.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="${kind}.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="${PARTS}"><Relationship Id="rId1" Type="${LINKS}/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`],
    ['docProps/core.xml', `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xml(title)}</dc:title><dc:creator>Lyra</dc:creator></cp:coreProperties>`],
    ['xl/workbook.xml', `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${LINKS}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheets.map((sheet, index) => `<sheet name="${xml(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="${PARTS}">${sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="${LINKS}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${LINKS}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', styles.file()],
    ...pages.map((page, index) => [`xl/worksheets/sheet${index + 1}.xml`, page]),
    ...sheets.flatMap((sheet, index) => (sheet.links.length ? [[`xl/worksheets/_rels/sheet${index + 1}.xml.rels`, `${HEAD}<Relationships xmlns="${PARTS}">${sheet.links.map(({ url }, link) => `<Relationship Id="rId${link + 1}" Type="${LINKS}/hyperlink" Target="${xml(url)}" TargetMode="External"/>`).join('')}</Relationships>`]] : [])),
  ]);
}
