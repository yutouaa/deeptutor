import type { StatusTone } from "@/shared/ui";
import type { AttemptStatus } from "./types";

/** 一次模型调用的状态怎么写、什么颜色：用量页和单个学生的数据页共用。 */
export const statusTone: Record<AttemptStatus, StatusTone> = {
  reserved: "info", dispatching: "info", pending_reconciliation: "warning", settled: "success", released: "neutral",
};
export const statusLabel: Record<AttemptStatus, string> = {
  reserved: "Running", dispatching: "Running", pending_reconciliation: "Pending reconciliation", settled: "Settled", released: "Released",
};
