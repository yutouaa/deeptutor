/**
 * 回答还在往外写时，末尾常常停在半个 Markdown 记号上：`$\frac{3}`、`| 份数 | 升`、
 * `**答`、行首孤零零的一个 `-`。照原样渲染，读者会先看到一截源码，下一刻再跳成
 * 公式、表格或列表，行高跟着变。这里只在流式输出期间把没写完的末尾先压住（或把
 * 加粗、行内代码先补上收尾），写完整了再一起出现。回答结束后一律显示全文。
 *
 * 每一种都有长度上限：真有落单的 `$`（比如价钱），最多晚一小段，不会一直不出字。
 */

const INLINE_MATH_LIMIT = 160;
const DISPLAY_MATH_LIMIT = 600;
const TABLE_ROW_LIMIT = 300;

const FENCE = /^\s{0,3}(`{3,}|~{3,})/;
const BLANK_LINE = /\n[ \t]*\n/;
/** `$30 for`、`$30 元`：价钱，不是公式。 */
const PRICE = /^\d[\d,.]*(?:\s*[㐀-鿿]|\s+[A-Za-z]{2,})/;
/** 紧跟在 `$` 后面的这些字说明它是新公式的开头，不是上一对的收尾。 */
const OPENS_MATH = /[\dA-Za-z\\({[]/;
const TABLE_RULE = /^\s*\|?(?:\s*:?-+:?\s*\|)*\s*:?-*:?\s*\|?\s*$/;
/** 行里只有列表、标题、引用、分隔线这类记号，正文还没来。 */
const MARKERS_ONLY = /^[\s>]*(?:[-+*]|\d{1,3}[.)]?|#{1,6}|[-=_*]+|\||`{1,2})?\s*$/;
const OPEN_LINK = /!?\[[^\]\n]*\]\([^)\n]*$/;

function lastLineStart(text: string): number {
  return text.lastIndexOf("\n") + 1;
}

/** 最后一个没收尾的代码围栏从哪里开始；没有就给出最后一个围栏结束的位置。 */
function scanFences(text: string): { open: boolean; from: number } {
  let open: string | null = null;
  let from = 0;
  let at = 0;
  for (const line of text.split("\n")) {
    const mark = FENCE.exec(line)?.[1];
    if (open) {
      if (mark && mark[0] === open[0] && mark.length >= open.length) {
        open = null;
        from = Math.min(text.length, at + line.length + 1);
      }
    } else if (mark) {
      open = mark;
      from = at;
    }
    at += line.length + 1;
  }
  return { open: open !== null, from };
}

/** 从 `from` 起第一个没收尾的公式的位置，没有就是 -1。 */
function openMathStart(text: string, from: number): number {
  let at = from;
  while (at < text.length) {
    const char = text[at];
    if (char === "`") {
      const run = /^`+/.exec(text.slice(at, at + 8))![0];
      const close = text.indexOf(run, at + run.length);
      at = close < 0 ? at + run.length : close + run.length;
      continue;
    }
    let mark = "";
    let close = "";
    if (char === "\\") {
      const next = text[at + 1];
      if (next === undefined) return at;
      if (next === "(" || next === "[") {
        mark = `\\${next}`;
        close = next === "(" ? "\\)" : "\\]";
      } else {
        at += 2;
        continue;
      }
    } else if (char === "$") {
      mark = close = text[at + 1] === "$" ? "$$" : "$";
    } else {
      at += 1;
      continue;
    }

    const body = at + mark.length;
    const inline = mark === "$" || mark === "\\(";
    let end = text.indexOf(close, body);
    while (end > 0 && mark === "$" && text[end - 1] === "\\") {
      end = text.indexOf(close, end + 1);
    }
    const inside = text.slice(body, end < 0 ? undefined : end);
    const price = mark === "$" && (/^\s/.test(inside) || PRICE.test(inside));
    if (price && end >= 0 && !/\s$/.test(inside)) {
      // `$30 元$，`、`$5 cm$，`：写完整的一对。跳过它的收尾，别把收尾当成下一个公式的开头。
      const next = text[end + 1];
      if (next !== undefined && !OPENS_MATH.test(next)) {
        at = end + 1;
        continue;
      }
    }
    if (price || (inline && BLANK_LINE.test(inside))) {
      at = body;
      continue;
    }
    if (end >= 0) {
      at = end + close.length;
      continue;
    }
    if (inside.length <= (inline ? INLINE_MATH_LIMIT : DISPLAY_MATH_LIMIT)) return at;
    at = body;
  }
  return -1;
}

function cellCount(row: string): number {
  return row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").length;
}

/** 表头要等到分隔行写完才是表格；之后每一行写完整了再出现。 */
function holdTable(text: string): string {
  // 刚换行、下一行还没来时，上一行仍算正在写的这张表。
  let start = lastLineStart(text.endsWith("\n") ? text.slice(0, -1) : text);
  if (!/^\s*\|/.test(text.slice(start))) return text;
  const current = start;
  while (start > 0) {
    const previous = text.lastIndexOf("\n", start - 2) + 1;
    if (!/^\s*\|/.test(text.slice(previous, start))) break;
    start = previous;
  }
  const rows = text.slice(start).split("\n");
  const last = rows[rows.length - 1];
  if (last.length > TABLE_ROW_LIMIT) return text;
  const columns = cellCount(rows[0]);
  const finished = (row: string) => /\|\s*$/.test(row) && cellCount(row) >= columns;
  if (rows.length === 1) return text.slice(0, start);
  if (rows.length === 2) {
    return TABLE_RULE.test(last) && !finished(last) ? text.slice(0, start) : text;
  }
  if (!TABLE_RULE.test(rows[1])) return text;
  return !last || finished(last) ? text : text.slice(0, current);
}

/** 给最后一段里还没收尾的加粗、行内代码补上收尾；后面还没有字就先不显示。 */
function closeInline(text: string): string {
  let from = lastLineStart(text);
  while (from > 0) {
    const previous = text.lastIndexOf("\n", from - 2) + 1;
    if (!text.slice(previous, from).trim()) break;
    from = previous;
  }
  let strong = -1;
  let at = from;
  while (at < text.length) {
    const char = text[at];
    if (char === "\\") {
      at += 2;
    } else if (char === "`") {
      const run = /^`+/.exec(text.slice(at, at + 8))![0];
      const close = text.indexOf(run, at + run.length);
      if (close < 0) {
        const body = text.slice(at + run.length);
        if (run.length > 2 || body.includes("\n")) return text;
        return body.trim() ? closeInline(text.slice(0, at)) + text.slice(at) + run : text.slice(0, at);
      }
      at = close + run.length;
    } else if (char === "*" && text[at + 1] === "*") {
      strong = strong < 0 ? at : -1;
      at += 2;
      while (text[at] === "*") at += 1;
    } else {
      at += 1;
    }
  }
  if (strong < 0) return /[^*\s]\*$|\s\*$/.test(text) ? text.slice(0, -1) : text;
  const body = text.slice(strong + 2).replace(/\*$/, "").trimEnd();
  return body ? `${text.slice(0, strong + 2)}${body}**` : text.slice(0, strong);
}

/** `text` 是正在流式输出的回答；返回现在就能显示的部分。 */
export function holdStreamTail(text: string): string {
  if (!text) return text;
  const fence = scanFences(text);
  if (fence.open) {
    // 代码块里只压住正在写的收尾围栏，别的原样显示。
    const line = lastLineStart(text);
    return line > fence.from && /^\s{0,3}[`~]{1,2}$/.test(text.slice(line))
      ? text.slice(0, line)
      : text;
  }

  let shown = text;
  const math = openMathStart(shown, fence.from);
  if (math >= 0) shown = shown.slice(0, math);
  const link = OPEN_LINK.exec(shown);
  if (link) shown = shown.slice(0, link.index);
  shown = holdTable(shown);
  shown = closeInline(shown);
  const line = lastLineStart(shown);
  return MARKERS_ONLY.test(shown.slice(line)) ? shown.slice(0, line) : shown;
}
