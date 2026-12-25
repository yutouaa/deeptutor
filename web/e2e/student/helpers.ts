import { deflateSync } from "node:zlib";

import {
  expect,
  request,
  type APIRequestContext,
  type Page,
} from "@playwright/test";

import {
  ADMIN_PASSWORD,
  ADMIN_USERNAME,
  ASSIGNED_PASSWORD,
  BACKEND_URL,
  OWN_PASSWORD,
  RELAY_URL,
} from "./env";

export interface Student {
  username: string;
  userId: string;
  /** 当前有效的密码：建号时是管理员给的，改过之后是自己的。 */
  password: string;
}

let uniqueCounter = 0;

/** 每个用例一个独一无二的后缀，账号名和聊天内容都靠它互不干扰。 */
export function uniqueId(prefix: string): string {
  uniqueCounter += 1;
  return `${prefix}-${process.pid.toString(36)}${Date.now().toString(36)}${uniqueCounter}`;
}

/** 以管理员身份直接调后端。用完要 dispose。 */
export async function adminApi(): Promise<APIRequestContext> {
  const api = await request.newContext({ baseURL: BACKEND_URL });
  const login = await api.post("/api/auth/login", {
    data: { username: ADMIN_USERNAME, password: ADMIN_PASSWORD },
  });
  expect(login.status(), "管理员登录").toBe(200);
  return api;
}

/**
 * 新建一个学生账号并给他开通测试套餐。
 * `passwordChanged: true` 时替他做完「第一次登录改密码」，用例可以直接进聊天；
 * 默认保持管理员给的初始密码，用来测第一次登录的流程。
 */
export async function createStudent(
  options: { prefix?: string; passwordChanged?: boolean; grade?: number } = {},
): Promise<Student> {
  const username = uniqueId(options.prefix ?? "stu");
  const admin = await adminApi();
  try {
    const created = await admin.post("/api/auth/users", {
      data: {
        username,
        password: ASSIGNED_PASSWORD,
        preset: "student",
        ...(options.grade != null ? { grade: options.grade } : {}),
      },
    });
    expect(created.status(), `建学生账号 ${username}`).toBe(201);
    const { user_id: userId } = (await created.json()) as { user_id: string };

    const template = JSON.parse(process.env.E2E_PLAN_TEMPLATE ?? "{}") as {
      template_id?: string;
      version?: number;
    };
    expect(template.template_id, "全局准备阶段应该已经建好套餐模板").toBeTruthy();
    const activated = await admin.post("/api/plans/actions", {
      data: {
        operation_id: `e2e-activate-${userId}`,
        action: "activate",
        account_id: userId,
        template_id: template.template_id,
        version: template.version,
        period_id: null,
        expected_revision: null,
        source_note: "端到端测试自动开通",
      },
    });
    expect(activated.status(), `给 ${username} 开通套餐：${await activated.text()}`).toBe(200);

    const student: Student = { username, userId, password: ASSIGNED_PASSWORD };
    if (options.passwordChanged) {
      const own = await request.newContext({ baseURL: BACKEND_URL });
      const login = await own.post("/api/auth/login", {
        data: { username, password: ASSIGNED_PASSWORD },
      });
      expect(login.status()).toBe(200);
      const changed = await own.put("/api/auth/profile/password", {
        data: { current_password: ASSIGNED_PASSWORD, new_password: OWN_PASSWORD },
      });
      expect(changed.status(), "学生自己改密码").toBe(200);
      await own.dispose();
      student.password = OWN_PASSWORD;
    }
    return student;
  } finally {
    await admin.dispose();
  }
}

/** 通过前端同源接口登录：cookie 落进这个页面的浏览器环境，和真实登录一样。 */
export async function signInByApi(page: Page, student: Student): Promise<void> {
  const response = await page.request.post("/api/auth/login", {
    data: { username: student.username, password: student.password },
  });
  expect(response.status(), `登录 ${student.username}`).toBe(200);
}

/** 管理员登录：同样走前端同源接口。 */
export async function signInAdminByApi(page: Page): Promise<void> {
  const response = await page.request.post("/api/auth/login", {
    data: { username: ADMIN_USERNAME, password: ADMIN_PASSWORD },
  });
  expect(response.status(), "管理员登录").toBe(200);
}

/** 走登录页的表单登录（测登录页本身时用）。 */
export async function signInByForm(
  page: Page,
  username: string,
  password: string,
): Promise<void> {
  await page.goto("/login");
  await page.locator('input[type="text"]').fill(username);
  await page.locator('input[type="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
}

export interface RelayCall {
  texts: string[];
  images: number;
  stream: boolean;
  maxTokens: number | null;
  model: string;
  /** 整段发给模型的文字，系统提示和运行时资料都在里面（图片的 data: 地址已去掉）。 */
  contextText: string;
}

/** 模拟中转站收到的全部调用。多个用例共用一个站，所以要按自己的独特文字过滤。 */
export async function relayCalls(): Promise<RelayCall[]> {
  const api = await request.newContext();
  try {
    const response = await api.get(`${RELAY_URL}/calls`);
    return (await response.json()) as RelayCall[];
  } finally {
    await api.dispose();
  }
}

/** 含有 token 的那几次中转站调用（聊天、起标题各一次，所以可能不止一条）。 */
export async function relayCallsWith(token: string): Promise<RelayCall[]> {
  return (await relayCalls()).filter((call) => call.texts.some((text) => text.includes(token)));
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** 现场生成一张纯色 PNG（RGB），不在仓库里放二进制文件。 */
export function solidPng(size = 96, rgb: [number, number, number] = [200, 60, 60]): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // 位深
  header[9] = 2; // RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(size).fill(rgb).flat())]);
  const raw = Buffer.concat(Array(size).fill(row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/**
 * 用户页上对一个账号做一件事。用鼠标的电脑上每行是一排图标，手机、平板和窄窗口上收在「⋯」里。
 * `icon` 是图标按钮的名字（带用户名），`item` 是菜单里写的名字。
 */
export async function chooseRowAction(page: Page, username: string, icon: string, item: string): Promise<void> {
  const button = page.getByRole("button", { name: icon, exact: true });
  const more = page.getByRole("button", { name: `More actions for ${username}`, exact: true });
  await expect(button.or(more)).toBeVisible();
  if (await button.isVisible()) return button.click();
  await more.click();
  await page.getByRole("menu").getByRole("menuitem", { name: item, exact: true }).click();
}
