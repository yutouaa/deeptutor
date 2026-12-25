"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  beginWechatBinding,
  cancelWechatBinding,
  pollWechatBinding,
  sendWechatVerifyCode,
  WechatApiError,
  type WechatBeginResult,
  type WechatBindPoll,
  type WechatBot,
  type WechatRole,
} from "@/lib/wechat-api";

/** 两次问「扫了没有」之间至少隔多久；服务端自己会挂起等微信，这里只防一直立刻返回时刷屏。 */
export const POLL_GAP_MS = 1000;
/** 网络小毛病后多久再问。 */
export const RETRY_GAP_MS = 3000;
/** 连续几次问不通就放弃，让学生重新来。 */
export const MAX_POLL_FAILURES = 5;

export interface BindArgs {
  role: WechatRole;
  label?: string;
  replaceBotId?: string;
  guardianConfirmed?: boolean;
}

export type FlowStatus =
  | "waiting"
  | "scanned"
  | "need_verifycode"
  | "connected"
  | "expired"
  | "blocked"
  | "already_bound"
  | "failed";

export interface BindingFlow {
  session: WechatBeginResult;
  args: BindArgs;
  status: FlowStatus;
  /** `failed` 时的稳定短码。 */
  error: string;
  /** 已经填过验证码，又被要求再填：说明上一个不对。 */
  codeSubmitted: boolean;
}

export interface StartFailure {
  role: WechatRole;
  code: string;
}

/**
 * 驱动一次扫码绑定：要二维码、轮询扫码结果、需要时把微信里的验证码送上去。
 * 同一时间只有一次；再开一次会先取消上一次。
 *
 * `onConnected` 在绑定成功时调用（可返回 Promise，比如先刷新概览），
 * 它做完之后这次绑定的面板就收起。
 */
export function useBindingFlow(onConnected: (bot?: WechatBot) => Promise<void> | void) {
  const [flow, setFlow] = useState<BindingFlow | null>(null);
  // 正在要二维码的那一次；按钮靠它认出「点的是我」，不会几个一起转圈。
  const [startingArgs, setStartingArgs] = useState<BindArgs | null>(null);
  const [startFailure, setStartFailure] = useState<StartFailure | null>(null);
  const [codeProblem, setCodeProblem] = useState("");
  // 填完验证码后让轮询重新跑起来。
  const [resume, setResume] = useState(0);
  const sessionRef = useRef("");
  const connectedRef = useRef(onConnected);
  useEffect(() => {
    connectedRef.current = onConnected;
  }, [onConnected]);

  const sessionId = flow?.session.session_id ?? "";

  useEffect(() => {
    if (!sessionId) return;
    let alive = true;
    const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

    const settle = (patch: Partial<BindingFlow>) =>
      setFlow((current) =>
        current && current.session.session_id === sessionId ? { ...current, ...patch } : current,
      );
    // 服务器那边已经结束的会话不用再去取消。
    const over = () => {
      if (sessionRef.current === sessionId) sessionRef.current = "";
    };

    async function run() {
      let failures = 0;
      while (alive) {
        let result: WechatBindPoll;
        try {
          result = await pollWechatBinding(sessionId);
          failures = 0;
        } catch (error) {
          if (!alive) return;
          failures += 1;
          const refused =
            error instanceof WechatApiError &&
            error.status >= 400 &&
            error.status < 500 &&
            error.status !== 429;
          if (refused || failures >= MAX_POLL_FAILURES) {
            over();
            settle({
              status: "failed",
              error: error instanceof WechatApiError && refused ? error.code : "network",
            });
            return;
          }
          await sleep(RETRY_GAP_MS);
          continue;
        }
        if (!alive) return;

        switch (result.status) {
          case "waiting":
          case "scanned":
            settle({ status: result.status });
            await sleep(POLL_GAP_MS);
            continue;
          case "need_verifycode":
            // 等学生填微信里显示的验证码；填了会再起一轮轮询。
            settle({ status: "need_verifycode" });
            return;
          case "connected":
            settle({ status: "connected" });
            try {
              await connectedRef.current(result.bot);
            } catch {
              // 刷新概览失败不影响「已经绑上了」
            } finally {
              if (alive) {
                setFlow((current) =>
                  current && current.session.session_id === sessionId ? null : current,
                );
                sessionRef.current = "";
              }
            }
            return;
          case "failed":
            over();
            settle({ status: "failed", error: result.error ?? "" });
            return;
          case "gone":
            over();
            settle({ status: "expired" });
            return;
          default:
            over();
            settle({ status: result.status });
            return;
        }
      }
    }

    void run();
    return () => {
      alive = false;
    };
  }, [sessionId, resume]);

  const start = useCallback(async (args: BindArgs) => {
    setStartingArgs(args);
    setStartFailure(null);
    setCodeProblem("");
    const previous = sessionRef.current;
    if (previous) {
      sessionRef.current = "";
      void cancelWechatBinding(previous).catch(() => undefined);
    }
    try {
      const session = await beginWechatBinding(args);
      sessionRef.current = session.session_id;
      setFlow({ session, args, status: "waiting", error: "", codeSubmitted: false });
    } catch (error) {
      setFlow(null);
      setStartFailure({
        role: args.role,
        code: error instanceof WechatApiError ? error.code : "unknown",
      });
    } finally {
      setStartingArgs(null);
    }
  }, []);

  const submitCode = useCallback(
    async (code: string) => {
      if (!sessionId) return;
      setCodeProblem("");
      try {
        const answer = await sendWechatVerifyCode(sessionId, code);
        if (!answer.ok) {
          setFlow((current) => (current ? { ...current, status: "expired" } : current));
          return;
        }
        setFlow((current) =>
          current ? { ...current, status: "waiting", codeSubmitted: true } : current,
        );
        setResume((count) => count + 1);
      } catch (error) {
        setCodeProblem(error instanceof WechatApiError ? error.code : "unknown");
      }
    },
    [sessionId],
  );

  const cancel = useCallback(() => {
    const previous = sessionRef.current;
    sessionRef.current = "";
    setFlow(null);
    setCodeProblem("");
    if (previous) void cancelWechatBinding(previous).catch(() => undefined);
  }, []);

  const retry = useCallback(() => {
    if (flow) void start(flow.args);
  }, [flow, start]);

  return {
    flow,
    starting: startingArgs !== null,
    startingArgs,
    startFailure,
    codeProblem,
    start,
    submitCode,
    cancel,
    retry,
  };
}
