import { expect, test } from "./fixtures";
import { adminApi, signInAdminByApi } from "./helpers";

// 管理员在套餐页用价格表单改价：不写 JSON，改一个数、校对差异、存成草稿。
// 只存草稿：就绪版本一变，其余用例拿来开通套餐的那份模板就要重新生成费率，会拖累并行的别的用例。

test.describe("管理员后台：价格表单", () => {
  test("在表单里改输出价，校对出差异，存成草稿，刷新后还在", async ({ page }, testInfo) => {
    // 两个尺寸的项目会并行跑，同时存价格版本会互相顶掉（修订号冲突）；存的这一遍只在桌面跑，手机看下一个用例。
    test.skip(testInfo.project.name !== "desktop", "存价格版本的用例只在桌面尺寸跑一遍");
    await signInAdminByApi(page);
    await page.goto("/admin/plans");
    await page.getByRole("button", { name: "Set CNY cost prices" }).click();
    const workspace = page.getByRole("region", { name: "CNY cost prices" });
    await expect(workspace).toBeVisible();

    // 套餐里已有的模型：价格、来源、依据都读进了表单；不用碰 JSON。
    const card = workspace.getByRole("region", { name: "Mock Flash" });
    await expect(card).toBeVisible();
    await expect(card.getByLabel("Input (not cached) · CNY per million tokens")).toHaveValue("2.000000");
    const output = card.getByLabel("Output · CNY per million tokens");
    await expect(output).toHaveValue("8.000000");
    await expect(workspace.getByLabel("JSON price document")).toHaveCount(0);

    // 来源页面是必填的：清空后点校对，会在这一栏提示，并且没有发请求。
    const source = card.getByLabel("Price source page");
    const original = await source.inputValue();
    await source.fill("");
    await workspace.getByRole("button", { name: "Validate and review price differences" }).click();
    await expect(card.getByText("Enter the web page the prices came from")).toBeVisible();
    await source.fill(original);

    // 改一个数，校对：服务端把它列在「changed」里，保存按钮出现。
    await output.fill("9.5");
    await workspace.getByRole("button", { name: "Validate and review price differences" }).click();
    await expect(workspace.getByText("Price document ready for review")).toBeVisible();
    await expect(workspace.getByText("Price changes").locator("..")).toContainText("mock / mock-flash");

    await workspace.getByRole("button", { name: "Save draft version" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
    await expect(workspace.getByText(/Price version saved · /)).toBeVisible();

    // 服务端存下的是规范化后的 9.500000，状态是草稿，没改的输入价仍是原来的。
    const api = await adminApi();
    const state = await (await api.get("/api/plans/pricing")).json();
    const latest = state.price_versions[0];
    expect(latest.status).toBe("draft");
    const categories = latest.document.entries[0].pricing.categories;
    expect(categories.output.price_cny).toBe("9.500000");
    expect(categories.input.price_cny).toBe("2.000000");

    // 刷新后重新打开：表单读的是最新保存的那一版。
    await page.reload();
    await page.getByRole("button", { name: "Set CNY cost prices" }).click();
    await expect(
      page.getByRole("region", { name: "Mock Flash" }).getByLabel("Output · CNY per million tokens"),
    ).toHaveValue("9.500000");
  });

  test("手机上表单不横向溢出，价格框和下拉框都够大", async ({ page }) => {
    await signInAdminByApi(page);
    await page.goto("/admin/plans");
    await page.getByRole("button", { name: "Set CNY cost prices" }).click();
    const card = page.getByRole("region", { name: "Mock Flash" });
    await expect(card).toBeVisible();
    const price = card.getByLabel("Output · CNY per million tokens");
    await expect(price).toBeVisible();
    const box = await price.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThan(80);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(40);
    const select = card.getByLabel("Reasoning");
    await expect(select).toBeVisible();
    expect((await select.boundingBox())?.width ?? 0).toBeGreaterThan(120);
    // 页面不能被表单撑出横向滚动条。
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
