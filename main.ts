// Fastest Nested JSON Flattener to Dotted CSV (make.fun bounty entry).
// Reads the single JSON file in /input, writes the CSV table to /output.
// Strategy: JSON.parse (V8's C++ parser beats a hand scanner), a path trie
// so each distinct dotted column name is built and hashed once, null-
// prototype dictionaries for column lookup, quoting decided once per cell,
// and output assembled in one parts array joined a single time. Sparse
// tables emit comma runs between present cells; dense tables fill a row
// array and join it.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

let inName = '';
let text;
try {
  inName = readdirSync('/input')[0] || '';
  text = readFileSync('/input/' + inName, 'utf8');
} catch {
  // No /input (e.g. the brief's sample check): read stdin, write stdout.
  inName = '';
  text = readFileSync(0, 'utf8');
}

const rows = JSON.parse(text);

const NEED_QUOTE = /[",\n\r]/;
function quote(s) {
  return NEED_QUOTE.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
}

// Column registry: name -> discovery index; names[discovery index] = name.
const colIndex = Object.create(null);
const colNames = [];
let totalCells = 0;

// Path trie node: { n: dotted name, c: children dict | null, i: column index }
const root = { n: '', c: Object.create(null), i: -1 };

function walk(obj, node, out) {
  const children = node.c;
  for (const key in obj) {
    let child = children[key];
    if (child === undefined) {
      child = {
        n: node.n === '' ? key : node.n + '.' + key,
        c: null,
        i: -1,
      };
      children[key] = child;
    }
    const v = obj[key];
    if (v !== null && typeof v === 'object') {
      if (Array.isArray(v)) {
        pushCell(child, quote(JSON.stringify(v)), out);
      } else {
        if (child.c === null) child.c = Object.create(null);
        walk(v, child, out);
      }
    } else if (typeof v === 'string') {
      pushCell(child, quote(v), out);
    } else if (v === null) {
      pushCell(child, '', out);
    } else {
      // number or boolean: String() matches JSON.stringify for both.
      pushCell(child, String(v), out);
    }
  }
}

function pushCell(node, cell, out) {
  let idx = node.i;
  if (idx < 0) {
    idx = colIndex[node.n];
    if (idx === undefined) {
      idx = colNames.length;
      colIndex[node.n] = idx;
      colNames.push(node.n);
    }
    node.i = idx;
  }
  out.push(idx, cell);
  totalCells++;
}

// Flatten every row into a flat [columnIndex, cell, ...] array.
const flatRows = new Array(rows.length);
for (let r = 0; r < rows.length; r++) {
  const out = [];
  walk(rows[r], root, out);
  flatRows[r] = out;
}

// Sort column names in JavaScript's default (UTF-16 code unit) order and
// build the discovery-index -> sorted-position permutation.
const sortedNames = colNames.slice().sort();
const nCols = sortedNames.length;
const perm = new Int32Array(nCols);
for (let p = 0; p < nCols; p++) perm[colIndex[sortedNames[p]]] = p;

const parts = [sortedNames.map(quote).join(',') + '\n'];

const dense = rows.length > 0 && nCols > 0 &&
  totalCells > rows.length * nCols * 0.3;

if (dense) {
  const cells = new Array(nCols);
  for (let r = 0; r < flatRows.length; r++) {
    const flat = flatRows[r];
    cells.fill('');
    for (let k = 0; k < flat.length; k += 2) cells[perm[flat[k]]] = flat[k + 1];
    parts.push(cells.join(','), '\n');
  }
} else {
  // Sparse: remap to sorted positions, insertion-sort the few present
  // cells, then emit comma runs for the empty stretches.
  for (let r = 0; r < flatRows.length; r++) {
    const flat = flatRows[r];
    const m = flat.length;
    if (m === 0) {
      // A row with no field is a line of empty cells: nCols - 1 commas.
      if (nCols > 1) parts.push(','.repeat(nCols - 1));
      parts.push('\n');
      continue;
    }
    for (let k = 0; k < m; k += 2) flat[k] = perm[flat[k]];
    for (let a = 2; a < m; a += 2) {
      const pos = flat[a];
      const cell = flat[a + 1];
      let b = a - 2;
      while (b >= 0 && flat[b] > pos) {
        flat[b + 2] = flat[b];
        flat[b + 3] = flat[b + 1];
        b -= 2;
      }
      flat[b + 2] = pos;
      flat[b + 3] = cell;
    }
    let prev = -1;
    for (let k = 0; k < m; k += 2) {
      const gap = flat[k] - prev - 1;
      if (prev >= 0 || gap > 0) parts.push(','.repeat(gap + (prev >= 0 ? 1 : 0)));
      parts.push(flat[k + 1]);
      prev = flat[k];
    }
    const tail = nCols - 1 - prev;
    if (tail > 0) parts.push(','.repeat(tail));
    parts.push('\n');
  }
}

const output = parts.join('');
if (inName) {
  const outName = inName.endsWith('.in') ? inName.slice(0, -3) + '.out' : inName + '.out';
  writeFileSync('/output/' + outName, output);
} else {
  writeFileSync(1, output);
}
