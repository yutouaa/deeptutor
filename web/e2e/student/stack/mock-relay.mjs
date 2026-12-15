// 中转站的替身：一个不要密钥、不联网的 OpenAI 兼容对话接口。
//
// 学生版端到端测试把模型目录指向它，所以真后端、真计量器、真前端都在跑，只有模型本身是假的。
// 它模仿的几件事，以及为什么：
//   - 回答一小段一小段地流出来，用量放在最后一个数据块里，和带计量的中转站一样；
//   - 回答按 `max_tokens` 截断，报的 completion_tokens 绝不超过它。中转站报多了，计量器会把这个
//     绑定停用（raw_token_contract_exceeded），后面所有学生都发不出消息，这是设计好的保险；
//   - 问题里带「慢」字时先停 3 秒再回答，让用例有时间去按停止；
//   - 记下每一次调用：`GET /calls` 列出用户文字、图片数和整段发给模型的文字，`POST /reset` 清空。
//     用例靠它证明照片真的送到了模型。
//
// 运行：node mock-relay.mjs（端口取 MOCK_RELAY_PORT，默认 9100）
import http from "node:http";

const PORT = Number(process.env.MOCK_RELAY_PORT || 9100);
const SLOW_MARK = "慢";
const SLOW_DELAY_MS = 3000;
const CHUNK_DELAY_MS = 25;

/** @type {Array<{texts: string[], images: number, stream: boolean, maxTokens: number | null, model: string}>} */
let calls = [];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 粗估 token：两个字符一个，至少为 1。 */
const estimateTokens = (text) => Math.max(1, Math.ceil(text.length / 2));

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function send(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

/** 一次请求里用户消息的文字部分和图片数。 */
function summarise(messages) {
  const texts = [];
  let images = 0;
  for (const message of messages || []) {
    if (message.role !== "user") continue;
    if (typeof message.content === "string") {
      texts.push(message.content);
      continue;
    }
    for (const part of message.content || []) {
      if (part.type === "text") texts.push(part.text);
      if (part.type === "image_url") images += 1;
    }
  }
  return { texts, images };
}

/** 把 text 截到按上面的估法不超过 maxTokens。 */
function cutToBudget(text, maxTokens) {
  if (!maxTokens || estimateTokens(text) <= maxTokens) return text;
  return text.slice(0, Math.max(1, maxTokens * 2 - 1));
}

function answerFor(texts, images) {
  const last = texts[texts.length - 1] || "";
  const photo = images ? `（收到 ${images} 张图片）` : "";
  return `这是模拟老师的回答${photo}：你问的是「${last.slice(0, 60)}」。我们一步一步来，先把已知条件写下来。`;
}

async function chat(req, res) {
  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch {
    return send(res, 400, { error: { message: "invalid json" } });
  }
  const { texts, images } = summarise(body.messages);
  const maxTokens = body.max_tokens ?? body.max_completion_tokens ?? null;
  const stream = body.stream === true;
  // contextText：整段发给模型的文字（系统提示和运行时资料也在里面），查「年级有没有进提示」这类事用。
  const contextText = JSON.stringify(body.messages || []).replace(/data:[^"]+/g, "");
  calls.push({ texts, images, stream, maxTokens, model: String(body.model || ""), contextText });

  const promptTokens = estimateTokens(JSON.stringify(body.messages || []).replace(/data:[^"]+/g, ""));
  const full = cutToBudget(answerFor(texts, images), maxTokens);
  const completionTokens = Math.min(estimateTokens(full), maxTokens || Infinity);
  const usage = {
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    total_tokens: promptTokens + completionTokens,
  };
  const id = `chatcmpl-mock-${calls.length}`;
  const created = Math.floor(Date.now() / 1000);
  const model = String(body.model || "mock-flash");

  if (texts.some((text) => text.includes(SLOW_MARK))) await sleep(SLOW_DELAY_MS);

  if (!stream) {
    return send(res, 200, {
      id,
      object: "chat.completion",
      created,
      model,
      choices: [{ index: 0, message: { role: "assistant", content: full }, finish_reason: "stop" }],
      usage,
    });
  }

  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache",
    connection: "keep-alive",
  });
  const write = (delta, finish, withUsage) =>
    res.write(
      `data: ${JSON.stringify({
        id,
        object: "chat.completion.chunk",
        created,
        model,
        choices: [{ index: 0, delta, finish_reason: finish }],
        ...(withUsage ? { usage } : {}),
      })}\n\n`,
    );
  write({ role: "assistant", content: "" }, null, false);
  const pieces = full.match(/[\s\S]{1,6}/g) || [];
  let aborted = false;
  res.on("close", () => {
    aborted = true;
  });
  for (const piece of pieces) {
    if (aborted) return;
    write({ content: piece }, null, false);
    await sleep(CHUNK_DELAY_MS);
  }
  if (aborted) return;
  write({}, "stop", true);
  res.write("data: [DONE]\n\n");
  res.end();
}

const server = http.createServer(async (req, res) => {
  const path = (req.url || "").split("?")[0];
  try {
    if (req.method === "GET" && path === "/health") return send(res, 200, { ok: true });
    if (req.method === "GET" && path === "/calls") return send(res, 200, calls);
    if (req.method === "POST" && path === "/reset") {
      calls = [];
      return send(res, 200, { ok: true });
    }
    if (req.method === "GET" && /\/models$/.test(path)) {
      return send(res, 200, { object: "list", data: [{ id: "mock-flash", object: "model" }] });
    }
    if (req.method === "POST" && /\/chat\/completions$/.test(path)) return await chat(req, res);
    return send(res, 404, { error: { message: `no route ${req.method} ${path}` } });
  } catch (error) {
    if (!res.headersSent) send(res, 500, { error: { message: String(error) } });
    else res.end();
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`mock relay listening on http://127.0.0.1:${PORT}`);
});
