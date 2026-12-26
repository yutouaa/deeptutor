"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";

import { ActionButton, inputClass, META_TEXT, SettingRow } from "@/components/ui/page-kit";
import {
  setWechatPublicUrl,
  WechatApiError,
  type WechatAdminView,
  type WechatPublicUrlState,
} from "@/lib/wechat-api";
import { wechatProblemText } from "./copy";

/** 输入框里的示例（不是界面文案，不用翻译）。 */
const EXAMPLE_ADDRESS = "https://study.example.com";

/**
 * 管理员填站点地址：家长在微信里同意之后，机器人发给家长的网页链接用它拼成完整地址。
 * 部署环境（`DEEPTUTOR_PUBLIC_URL`）也能给；这里填了就以这里为准。
 * 微信总开关开着却没有地址时，明说「家长收不到网页链接」，不让管理员等到家长来问才发现。
 */
export function SiteAddressRow({
  view,
  onSaved,
}: {
  view: Pick<WechatAdminView, "enabled" | "public_url" | "effective_public_url" | "public_url_source">;
  onSaved: (next: WechatPublicUrlState) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(view.public_url);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function save() {
    if (busy) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const next = await setWechatPublicUrl(draft.trim());
      setDraft(next.public_url);
      setSaved(true);
      onSaved(next);
    } catch (cause) {
      setError(wechatProblemText(t, cause instanceof WechatApiError ? cause.code : "unknown"));
    } finally {
      setBusy(false);
    }
  }

  const effective = view.effective_public_url;
  const unchanged = draft.trim() === view.public_url;

  return (
    <SettingRow
      title={t("Site address for parent links")}
      description={t(
        "After a parent agrees, the bot sends a web link to the study record. It needs the address parents can open on their phones, for example https://study.example.com. Leave it empty and the bot sends no link.",
      )}
      control={
        <div className="flex w-full flex-col gap-2 sm:w-80">
          <input
            type="url"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setSaved(false);
            }}
            placeholder={EXAMPLE_ADDRESS}
            aria-label={t("Site address for parent links")}
            data-testid="wechat-site-address"
            className={inputClass}
          />
          <div className="flex flex-wrap items-center gap-2">
            <ActionButton onClick={() => void save()} disabled={unchanged} loading={busy}>
              {t("Save")}
            </ActionButton>
            <ActionButton
              variant="ghost"
              onClick={() => {
                setDraft(window.location.origin);
                setSaved(false);
              }}
            >
              {t("Use this page's address")}
            </ActionButton>
            {saved ? (
              <span role="status" className={META_TEXT}>
                {t("Saved")}
              </span>
            ) : null}
          </div>
          {error ? (
            <p role="alert" className="text-[12.5px] leading-relaxed text-destructive">
              {error}
            </p>
          ) : null}
          {effective ? (
            <p data-testid="wechat-site-address-status" className={META_TEXT}>
              {view.public_url_source === "env"
                ? t("Parent links are built on {{url}}, taken from the server settings.", { url: effective })
                : t("Parent links are built on {{url}}.", { url: effective })}
            </p>
          ) : view.enabled ? (
            <p
              data-testid="wechat-site-address-status"
              className="text-[12.5px] leading-relaxed text-warning-foreground"
            >
              {t("No address yet. Parents who connect will not get the web link, only the bot's reports.")}
            </p>
          ) : (
            <p data-testid="wechat-site-address-status" className={META_TEXT}>
              {t("No address set.")}
            </p>
          )}
        </div>
      }
    />
  );
}
