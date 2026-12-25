import test from "node:test";
import assert from "node:assert/strict";

import { holdStreamTail } from "@/lib/stream-tail";

const holds = (cases: Array<[string, string]>) => {
  for (const [text, shown] of cases) {
    assert.equal(holdStreamTail(text), shown, JSON.stringify(text));
  }
};

test("an unfinished formula waits until it closes", () => {
  holds([
    ["一共 $", "一共 "],
    ["一共 $30 \\times \\frac{3}", "一共 "],
    ["一共 $30 \\times \\frac{3}{5}$ 升", "一共 $30 \\times \\frac{3}{5}$ 升"],
    ["先算\n\n$$\\frac{3}$", "先算\n\n"],
    ["先算\n\n$$\\frac{3}{5}$$", "先算\n\n$$\\frac{3}{5}$$"],
    ["用 \\(x+1", "用 "],
    ["用 \\(x+1\\) 代", "用 \\(x+1\\) 代"],
    ["得\n\\[\nx = 2", "得\n"],
    ["结尾的反斜杠 \\", "结尾的反斜杠 "],
  ]);
});

test("a dollar sign that is not a formula never blocks the answer", () => {
  holds([
    ["It costs $30 for two", "It costs $30 for two"],
    ["要 $30 元，", "要 $30 元，"],
    ["一个 $ 符号后面还有字", "一个 $ 符号后面还有字"],
    ["代码 `$x` 里的", "代码 `$x` 里的"],
    ["开头 $a 没收尾\n\n下一段", "开头 $a 没收尾\n\n下一段"],
  ]);
  // 写完整的一对：收尾的 $ 不能当成下一个公式的开头，把后面的话压住。
  for (const start of ["小明买书花了 $30 元$", "正方形边长是 $5 cm$"]) {
    const text = `${start}，还剩多少钱呢？我们先把花掉的加起来`;
    for (let length = start.length + 1; length <= text.length; length += 1) {
      assert.equal(holdStreamTail(text.slice(0, length)), text.slice(0, length));
    }
  }
  holds([
    ["苹果 $30 元，$x+1", "苹果 $30 元，"],
    ["苹果 $30 元，梨 $20 元，", "苹果 $30 元，梨 $20 元，"],
  ]);
  const long = `单价 $a${"，再说一句".repeat(40)}`;
  assert.equal(holdStreamTail(long), long);
});

test("a table appears with its rule row, then row by row", () => {
  const head = "看表：\n\n| 份数 | 升数 |\n| --- | --- |";
  holds([
    ["看表：\n\n| 份数 | 升", "看表：\n\n"],
    ["看表：\n\n| 份数 | 升数 |", "看表：\n\n"],
    ["看表：\n\n| 份数 | 升数 |\n", "看表：\n\n"],
    ["看表：\n\n| 份数 | 升数 |\n| --", "看表：\n\n"],
    ["看表：\n\n| 份数 | 升数 |\n| --- |", "看表：\n\n"],
    [head, head],
    [`${head}\n`, `${head}\n`],
    [`${head}\n| 5 | 3`, `${head}\n`],
    [`${head}\n| 5 | 30 |`, `${head}\n| 5 | 30 |`],
    ["|x| 是绝对值\n所以", "|x| 是绝对值\n所以"],
  ]);
});

test("emphasis and inline code are closed for the reader", () => {
  holds([
    ["所以 **", "所以 "],
    ["所以 *", "所以 "],
    ["所以 **答案是", "所以 **答案是**"],
    ["所以 **答案是 18*", "所以 **答案是 18**"],
    ["所以 **答案是 18** 升", "所以 **答案是 18** 升"],
    ["**第一段** 完\n\n第二段 **重", "**第一段** 完\n\n第二段 **重**"],
    ["调用 `pri", "调用 `pri`"],
    ["**注意** `", "**注意** "],
    ["见 [课本](https://exa", "见 "],
    ["3 * 4 = 12", "3 * 4 = 12"],
  ]);
});

test("a line that is only a marker waits for its text", () => {
  holds([
    ["第一步\n-", "第一步\n"],
    ["第一步\n---", "第一步\n"],
    ["第一步\n- 通分", "第一步\n- 通分"],
    ["第一步\n- **", "第一步\n"],
    ["第一步\n2", "第一步\n"],
    ["第一步\n2.", "第一步\n"],
    ["第一步\n##", "第一步\n"],
    ["第一步\n> ", "第一步\n"],
    ["第一步\n", "第一步\n"],
  ]);
});

test("code blocks are shown as they come", () => {
  holds([
    ["```python\nprice = '$30'\n| a |", "```python\nprice = '$30'\n| a |"],
    ["```python\nx = 1\n``", "```python\nx = 1\n"],
    ["```python\nx = 1\n```\n然后 $x", "```python\nx = 1\n```\n然后 "],
  ]);
});

test("every prefix of an answer grows without showing a raw marker", () => {
  const answer = [
    "先看**单位“1”**：整箱油是 $30$ 升。",
    "",
    "- 用掉 $\\frac{3}{5}$，就是 $30 \\times \\frac{3}{5} = 18$ 升",
    "- 还剩 $12$ 升",
    "",
    "| 份数 | 升数 |",
    "| --- | --- |",
    "| 5 | 30 |",
    "| 3 | 18 |",
    "",
    "$$\\frac{18}{30} = 60\\%$$",
    "",
    "答：用掉 **18** 升。",
  ].join("\n");
  for (let length = 1; length < answer.length; length += 1) {
    const shown = holdStreamTail(answer.slice(0, length));
    const dollars = shown.split("$").length - 1;
    assert.equal(dollars % 2, 0, JSON.stringify(shown.slice(-40)));
    assert.equal((shown.split("**").length - 1) % 2, 0, JSON.stringify(shown.slice(-40)));
    assert.doesNotMatch(shown, /(^|\n)[-|*]+$/);
    assert.ok(!shown.includes("| 份数") || shown.includes("| --- | --- |"));
  }
  assert.equal(holdStreamTail(answer), answer);
});
