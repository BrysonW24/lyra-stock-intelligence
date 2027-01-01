/**
 * Works out every formula in a workbook from its own cells, as a spreadsheet would, and says where one does not come to
 * the number src/lib/valuation/sums.ts gave. That is what keeps one set of sums: the workbook's formulas are there to be
 * followed and changed by a reader, and the build stops when any of them says something else.
 */
import { columnIndex, columnName } from './spreadsheet.mjs';

const TOKEN = /\s*(?:("(?:[^"]|"")*")|(\d+\.?\d*(?:[eE][+-]?\d+)?)|((?:'[^']+'|[A-Za-z_]\w*)!)?(\$?[A-Z]{1,2}\$?\d+(?::\$?[A-Z]{1,2}\$?\d+)?)(?![\w(])|([A-Z][A-Z.]*)(?=\()|(<=|>=|<>|[-+*/^&=<>(),%]))/y;

function tokens(formula) {
  const found = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < formula.trimEnd().length) {
    const at = TOKEN.lastIndex;
    const match = TOKEN.exec(formula);
    if (!match) throw new Error(`cannot read "${formula.slice(at, at + 20)}"`);
    const [, text, number, sheet, ref, name, sign] = match;
    found.push(text !== undefined ? { text: text.slice(1, -1).replace(/""/g, '"') } : number !== undefined ? { number: Number(number) } : ref !== undefined ? { ref: ref.replace(/\$/g, ''), sheet: sheet?.slice(0, -1).replace(/'/g, '') } : name !== undefined ? { name } : { sign });
  }
  return found;
}

const number = (value) => {
  if (value === undefined || value === '') return 0;
  if (typeof value !== 'number') throw new Error(`"${value}" is not a number`);
  return value;
};
const numbers = (values) => values.flat().filter((value) => typeof value === 'number');
const partWay = (values, part) => {
  const sorted = numbers(values).sort((a, b) => a - b);
  if (!sorted.length) throw new Error('no numbers to order');
  const at = (sorted.length - 1) * part, below = sorted[Math.floor(at)];
  return below + (sorted[Math.ceil(at)] - below) * (at - Math.floor(at));
};
const FUNCTIONS = {
  SUM: (...values) => numbers(values).reduce((total, value) => total + value, 0),
  COUNT: (...values) => numbers(values).length,
  MEDIAN: (...values) => partWay(values, 0.5),
  QUARTILE: (values, quarter) => partWay([values], quarter / 4),
  ISNUMBER: (value) => typeof value === 'number',
  AND: (...values) => values.every(Boolean),
  OR: (...values) => values.some(Boolean),
};

/** Read, then worked out only as far as needed: IF looks at one side. */
function read(formula) {
  const list = tokens(formula);
  let at = 0;
  const sign = (...signs) => (signs.includes(list[at]?.sign) ? list[at++].sign : undefined);
  const need = (wanted) => {
    if (!sign(wanted)) throw new Error(`"${wanted}" is missing`);
  };
  const chain = (next, signs, work) => () => {
    let left = next();
    for (let found; (found = sign(...signs)); ) {
      const before = left, right = next();
      left = (cell) => work[found](before(cell), right(cell));
    }
    return left;
  };
  const one = () => {
    const token = list[at++];
    if (!token) throw new Error('it stops early');
    if (token.text !== undefined) return () => token.text;
    if (token.number !== undefined) return () => token.number;
    if (token.ref) return (cell) => cell(token.sheet, token.ref);
    if (token.sign === '(') {
      const inside = compare();
      need(')');
      return inside;
    }
    if (token.sign === '-') {
      const value = one(); // a spreadsheet takes the minus before the power
      return (cell) => -number(value(cell));
    }
    if (!token.name) throw new Error(`"${token.sign}" is out of place`);
    need('(');
    const inputs = [];
    while (!sign(')')) {
      if (inputs.length) need(',');
      inputs.push(compare());
    }
    if (token.name === 'IF') return (cell) => (inputs[0](cell) ? inputs[1](cell) : inputs[2](cell));
    const work = FUNCTIONS[token.name];
    if (!work) throw new Error(`${token.name} is not one of the functions used here`);
    return (cell) => work(...inputs.map((input) => input(cell)));
  };
  const percent = () => {
    const value = one();
    return sign('%') ? (cell) => number(value(cell)) / 100 : value;
  };
  const power = chain(percent, ['^'], { '^': (a, b) => number(a) ** number(b) });
  const times = chain(power, ['*', '/'], { '*': (a, b) => number(a) * number(b), '/': (a, b) => (number(b) === 0 ? (() => { throw new Error('it divides by nothing'); })() : number(a) / number(b)) });
  const plus = chain(times, ['+', '-'], { '+': (a, b) => number(a) + number(b), '-': (a, b) => number(a) - number(b) });
  const joined = chain(plus, ['&'], { '&': (a, b) => `${a}${b}` });
  const compare = chain(joined, ['=', '<>', '<', '>', '<=', '>='], { '=': (a, b) => a === b, '<>': (a, b) => a !== b, '<': (a, b) => a < b, '>': (a, b) => a > b, '<=': (a, b) => a <= b, '>=': (a, b) => a >= b });
  const whole = compare();
  if (at < list.length) throw new Error('something is left over');
  return whole;
}

export function checkFormulas(sheets) {
  const books = new Map(sheets.map((sheet) => [sheet.name, sheet]));
  const known = new Map(), wrong = [];
  let count = 0;
  const work = (sheetName, ref) => {
    const sheet = books.get(sheetName);
    if (!sheet) throw new Error(`there is no sheet ${sheetName}`);
    if (ref.includes(':')) {
      const [, fromColumn, fromRow, toColumn, toRow] = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref);
      const found = [];
      for (let row = Number(fromRow); row <= Number(toRow); row++) for (let column = columnIndex(fromColumn); column <= columnIndex(toColumn); column++) found.push(work(sheetName, `${columnName(column)}${row}`));
      return found;
    }
    const cell = sheet.cells.get(ref), key = `${sheetName}!${ref}`;
    if (!cell) return undefined;
    if (cell.formula === undefined) return cell.value;
    if (known.has(key)) {
      if (known.get(key) === known) throw new Error(`${key} depends on itself`);
      return known.get(key);
    }
    known.set(key, known);
    const value = read(cell.formula)((name, to) => work(name ?? sheetName, to));
    known.set(key, value);
    return value;
  };
  for (const sheet of sheets) {
    for (const [ref, cell] of sheet.cells) {
      if (cell.formula === undefined) continue;
      count++;
      let value;
      try {
        value = work(sheet.name, ref);
      } catch (error) {
        wrong.push(`${sheet.name}!${ref} =${cell.formula}: ${error.message}`);
        continue;
      }
      const same = typeof value === 'number' && typeof cell.value === 'number' ? Math.abs(value - cell.value) <= 1e-9 * Math.max(1, Math.abs(cell.value)) : value === cell.value;
      if (!same) wrong.push(`${sheet.name}!${ref} =${cell.formula} comes to ${value}, the sums say ${cell.value}`);
    }
  }
  return { count, wrong };
}
