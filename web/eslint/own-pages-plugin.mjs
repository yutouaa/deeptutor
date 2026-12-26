/**
 * 本 fork 自己的界面要和官方同一个样子：这几条规则在 `npm run lint` 里把「又单独搞一套」挡下来。
 *
 * 看的是代码里每一段字符串（Tailwind 的类名都写在字符串里），不管它写在 `className`、`cn(...)` 还是
 * 常量里。该用什么在 `components/ui/page-kit.tsx` 的开头写着。确实有理由的例外，在那一行上面写
 * `// eslint-disable-next-line own-pages/<规则> -- 为什么`。
 */

const KIT = "用 components/ui/page-kit.tsx 里现成的。";

/** `sm:[@media(hover:hover)]:hover:bg-x` → `bg-x`：去掉前面的条件，只看最后那个类。 */
export function bareClass(token) {
  let depth = 0;
  let start = 0;
  for (let i = 0; i < token.length; i += 1) {
    const char = token[i];
    if (char === "[" || char === "(") depth += 1;
    else if (char === "]" || char === ")") depth -= 1;
    else if (char === ":" && depth === 0) start = i + 1;
  }
  return token.slice(start).replace(/^[!-]+/, "");
}

/** 逐段看字符串，对每个类名调一次 `check`；同一段里理由相同的合成一条，不刷屏。 */
function classRule(description, check, extra = () => ({})) {
  return {
    meta: { type: "problem", docs: { description }, schema: [], messages: { off: "{{why}}" } },
    create(context) {
      const visit = (node, text) => {
        const found = new Map();
        for (const token of text.split(/\s+/)) {
          if (!token) continue;
          const why = check(bareClass(token));
          if (why) found.set(why, [...(found.get(why) ?? []), token]);
        }
        for (const [why, tokens] of found) {
          context.report({ node, messageId: "off", data: { why: `\`${tokens.join(" ")}\`：${why}` } });
        }
      };
      return {
        Literal(node) {
          if (typeof node.value !== "string") return;
          if (/^(Import|Export)/.test(node.parent?.type ?? "")) return;
          // `t("Use an uppercase letter")` 是界面上的话，不是类名。
          if (node.parent?.type === "CallExpression" && node.parent.callee.name === "t") return;
          visit(node, node.value);
        },
        TemplateElement(node) {
          visit(node, node.value.raw);
        },
        ...extra(context),
      };
    },
  };
}

/** 官方设置页用的字号，加上角标和计数的 11、11.5。`text-base` 是手机输入框的 16px。 */
const SIZES = new Set(["11", "11.5", "12", "12.5", "13", "13.5", "14", "16", "20"]);
const NAMED_SIZES = new Set(["text-xs", "text-sm", "text-base"]);

const PAINT =
  "(?:bg|text|border(?:-[trblxy])?|ring|ring-offset|fill|stroke|from|via|to|accent|divide|outline|decoration|shadow|caret|placeholder)";
const PALETTE = new RegExp(
  `^${PAINT}-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\\d+|^${PAINT}-(?:white|black)(?:/|$)`,
);
const VARIABLE_OPACITY = new RegExp(`^${PAINT}-\\[(?:color:)?var\\(--[^)]*\\)\\]/`);
const RAW_COLOR = new RegExp(`^${PAINT}-\\[(?:#|rgb|hsl|oklch)`);
/** `text-sm/6` 后面那个是行高，不是透明度。 */
const OPACITY_STEP = new RegExp(`^(?!text-(?:xs|sm|base|lg|xl)/)${PAINT}-[a-z][a-z-]*/(\\d+)$`);

export default {
  rules: {
    "inherited-font": classRule(
      "字体一律继承，不自己指定。",
      (token) => {
        if (/^font-(?:serif|sans|mono)$/.test(token)) return "字体一律继承官方的，不自己指定。";
        if (token === "uppercase") return "官方页面的小标题不用全大写。";
        return null;
      },
      (context) => ({
        "Property[key.name='fontFamily']"(node) {
          context.report({ node, messageId: "off", data: { why: "字体一律继承官方的，不自己指定。" } });
        },
      }),
    ),

    "text-size": classRule("字号只用官方设置页那几档。", (raw) => {
      const token = raw.replace(/\/(?:[\d.]+|[a-z]+|\[[^\]]+\])$/, "");
      if (NAMED_SIZES.has(token)) return null;
      if (/^text-(?:lg|\d?xl)$/.test(token)) {
        return `页标题用 SettingsPageHeader（20px），区块标题用 SettingSection（13.5px）。${KIT}`;
      }
      const size = /^text-\[(?:length:)?([\d.]+)(px|rem|em)\]$/.exec(token);
      if (!size || (size[2] === "px" && SIZES.has(size[1]))) return null;
      return `字号只用 20 页标题、14 行标题和输入框、13.5 区块标题、13 说明、12.5 按钮和状态、12 附注、11 角标。${KIT}`;
    }),

    "theme-color": classRule("颜色用主题里的，不写死。", (token) => {
      if (PALETTE.test(token) || RAW_COLOR.test(token)) {
        return "写死的颜色不跟主题走：用 text-destructive、text-warning-foreground、bg-success 这类，提示用 InlineAlert，状态用 StatusChip。";
      }
      if (VARIABLE_OPACITY.test(token)) {
        return "这样写 Tailwind 不会生成样式：用 bg-muted/60 这种颜色名，或 color-mix(in_srgb,var(--x)_60%,transparent)。";
      }
      const step = OPACITY_STEP.exec(token);
      if (step && Number(step[1]) % 5 !== 0) return "透明度不是 5 的倍数，Tailwind 不会生成样式。";
      return null;
    }),

    "page-frame": classRule(
      "页头和卡片用官方那一种。",
      (token) => {
        const radius = /^rounded(?:-[trblse]{1,2})?-(?:(2xl|3xl)|\[([\d.]+)(px|rem)\])$/.exec(token);
        if (radius && (radius[1] || Number(radius[2]) * (radius[3] === "rem" ? 16 : 1) > 12)) {
          return `官方卡片是 SettingSection，里面再套一层是 subPanelClass；一人一张卡片的名单用 components/admin/AdminList.tsx。${KIT}`;
        }
        if (/^shadow(?:-(?:sm|md|lg|2xl|\[.+))?$|^\[box-shadow:/.test(token)) return `官方页面里的卡片没有阴影。${KIT}`;
        return null;
      },
      (context) => ({
        "JSXOpeningElement[name.name='h1']"(node) {
          const hidden = node.attributes.some(
            (attribute) => attribute.name?.name === "className" && attribute.value?.value === "sr-only",
          );
          if (!hidden) context.report({ node, messageId: "off", data: { why: `页头用 SettingsPageHeader。${KIT}` } });
        },
      }),
    ),

    "shell-width": classRule("后台页面有多宽由 AdminShell 一处定。", (token) =>
      /^max-w-(?:[3-7]xl|screen-.+|\[(?:[7-9]\d\d|\d{4,})px\]|\[(?:4[5-9]|[5-9]\d|\d{3,})rem\])$/.test(token)
        ? "后台页面有多宽由 AdminShell 一处定，页面自己不写，不然换一页内容就左右跳。"
        : null,
    ),
  },
};
