// Fast drop-in for makefun-diff 1.0.0 (make.fun's own line diff).
//
// Same answer, faster: lines are interned to integer ids once (one Map lookup
// per line, then every comparison in the search is an int comparison), and
// Myers's greedy search runs over typed arrays instead of allocating a path
// object per (depth, diagonal) the way the reference does. The search itself
// follows the reference rule exactly: common prefix, then common suffix,
// then the greedy search from the first lines, furthest into the old text on
// each diagonal, deletion winning a tie, no move past either text's end, no
// edge-diagonal pruning, every run of equal lines followed as far as it goes,
// first path to reach both ends wins. The V history is kept (one typed-array
// slice per depth, Uint16 when the texts fit) so the winning path is recovered
// by walking the same choices backwards.
//
// Lines: a text is cut after every "\n" (the only separator; "\r" is part of
// its line); a last line with no "\n" is a line too. Two lines are equal only
// when they are the same code units, newline or its absence included — the
// intern key of a final line without "\n" carries a sentinel "\n" suffix, so
// it can never collide with a newline-terminated line's key.

const KEEP = 0;
const DEL = 1;
const INS = 2;

/**
 * The runs of the edit script of a[a0..a1) into b[b0..b1): [[kind, count], ...]
 * in order. kinds: 0 keep, 1 delete, 2 insert.
 */
function diffRuns(a, b, a0, a1, b0, b1) {
  const n = a1 - a0;
  const m = b1 - b0;
  if (n === 0) return m === 0 ? [] : [[INS, m]];
  if (m === 0) return [[DEL, n]];

  // One V slice per depth: slices[d] is a typed array of length 2d + 1, entry
  // k + d the furthest x reached on diagonal k at depth d (after its snake),
  // NONE where no path exists there. Keeping one array per depth (instead of
  // one flat array that grows) keeps the arrays the hot loop reads stable,
  // which is what lets the engine compile that loop tight. Only even entries
  // are ever read or written (k + d is even), so no fill is needed: the loop
  // below writes every entry it will ever read. The entries are Uint16
  // (half the traffic of Int32) whenever the texts are short enough that no
  // x can reach the 0xFFFF "no path" mark; otherwise Int32.
  const useU16 = n < 65535 && m < 65535;
  const Slice = useU16 ? Uint16Array : Int32Array;
  // The "no path" mark: -1 as Int32, 0xFFFF as Uint16 (no x can reach it,
  // since x <= n < 65535 whenever Uint16 is used).
  const NONE = useU16 ? 65535 : -1;
  const slices = [];

  // Depth 0: the snake from (0, 0).
  const s0 = new Slice(1);
  let x = 0;
  let y = 0;
  while (x < n && y < m && a[a0 + x] === b[b0 + y]) {
    x++;
    y++;
  }
  s0[0] = x;
  slices.push(s0);
  if (x === n && y === m) return [[KEEP, n]];

  let D = -1;
  let kFinal = 0;
  outer: for (let d = 1; ; d++) {
    const prev = slices[d - 1];
    const cur = new Slice(2 * d + 1);
    // Predecessors at depth d - 1: deletion from diagonal k - 1, insertion
    // from diagonal k + 1. A path's x is its old lines consumed. Each entry
    // of prev serves twice (as the insertion for k and the deletion for
    // k + 2), so it is carried forward in delPrev/insPrev instead of being
    // loaded twice. A candidate that cannot move (no path there, or past its
    // text's end) counts as -1 and loses; the furthest into the old text
    // wins, a tie going to the deletion, and a lone -1 means no path reaches
    // this diagonal.
    let delPrev = NONE; // k = -d takes only an insertion
    let insPrev = prev[0];
    for (let k = -d, idx = 0; k <= d; k += 2, idx += 2) {
      const delX = delPrev !== NONE && delPrev < n ? delPrev + 1 : -1;
      const insX = insPrev !== NONE && insPrev - k - 1 < m ? insPrev : -1;
      const nx0 = delX >= insX ? delX : insX;
      if (nx0 < 0) {
        cur[idx] = NONE;
      } else {
        let nx = nx0;
        let ny = nx - k;
        while (nx < n && ny < m && a[a0 + nx] === b[b0 + ny]) {
          nx++;
          ny++;
        }
        cur[idx] = nx;
        if (nx === n && ny === m) {
          D = d;
          kFinal = k;
          slices.push(cur);
          break outer;
        }
      }
      delPrev = insPrev;
      insPrev = k + 2 < d ? prev[idx + 2] : NONE;
    }
    slices.push(cur);
  }

  // Walk the winning path backwards through the same choices.
  const rev = [];
  const pushRev = (kind, count) => {
    if (count <= 0) return;
    const last = rev[rev.length - 1];
    if (last !== undefined && last[0] === kind) last[1] += count;
    else rev.push([kind, count]);
  };
  let cx = n;
  let cy = m;
  let ck = kFinal;
  for (let d = D; d >= 1; d--) {
    const prev = slices[d - 1];
    const delPrev = ck > -d ? prev[ck + d - 2] : NONE;
    const insPrev = ck < d ? prev[ck + d] : NONE;
    const canDel = delPrev !== NONE && delPrev < n;
    const canIns = insPrev !== NONE && insPrev - (ck + 1) < m;
    const isDel = canDel && (!canIns || delPrev + 1 >= insPrev);
    const xe = isDel ? delPrev + 1 : insPrev;
    const ye = xe - ck;
    pushRev(KEEP, cx - xe);
    pushRev(isDel ? DEL : INS, 1);
    if (isDel) {
      cx = xe - 1;
      cy = ye;
      ck = ck - 1;
    } else {
      cx = xe;
      cy = ye - 1;
      ck = ck + 1;
    }
  }
  pushRev(KEEP, cx); // the depth-0 snake, from (0, 0)
  rev.reverse();
  return rev;
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const oldText = input.old;
  const newText = input.new;

  // Tokenize both texts into integer line ids, sharing one intern table so
  // equal lines get equal ids in both texts.
  const intern = new Map();
  let nextId = 0;
  const tokenize = (text) => {
    const parts = text.split('\n');
    const last = parts.length - 1;
    const nLines = text === '' ? 0 : text.endsWith('\n') ? last : last + 1;
    const ids = new Int32Array(nLines);
    for (let i = 0; i < nLines; i++) {
      const key = i < last ? parts[i] : parts[i] + '\n';
      let id = intern.get(key);
      if (id === undefined) {
        id = nextId++;
        intern.set(key, id);
      }
      ids[i] = id;
    }
    return { ids, parts };
  };
  const oldTok = tokenize(oldText);
  const newTok = tokenize(newText);
  // The id arrays as Uint16 when the vocabulary fits (half the footprint,
  // better cache behaviour for the snake's scattered loads); Int32 otherwise.
  const a = nextId < 65536 ? Uint16Array.from(oldTok.ids) : oldTok.ids;
  const b = nextId < 65536 ? Uint16Array.from(newTok.ids) : newTok.ids;
  const n = a.length;
  const m = b.length;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  const runs = [];
  const push = (kind, count) => {
    if (count <= 0) return;
    const last = runs[runs.length - 1];
    if (last !== undefined && last[0] === kind) last[1] += count;
    else runs.push([kind, count]);
  };
  push(KEEP, prefix);
  for (const r of diffRuns(a, b, prefix, n - suffix, prefix, m - suffix)) push(r[0], r[1]);
  push(KEEP, suffix);

  // The change runs: each a stretch of deletions and insertions between two
  // kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    const kind = r[0];
    const count = r[1];
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DEL) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 6 kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 6) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  const partsO = oldTok.parts;
  const partsN = newTok.parts;
  const written = (op, parts, i) => {
    const s = parts[i];
    return i < parts.length - 1 ? op + s + '\n' : op + s + '\n%\n';
  };
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', partsO, at));
      for (let i = 0; i < c.dels; i++) out.push(written('-', partsO, c.o + i));
      for (let i = 0; i < c.ins; i++) out.push(written('+', partsN, c.p + i));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', partsO, at));
  }
  return out.join('');
}
