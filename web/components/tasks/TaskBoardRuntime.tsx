'use client'

import { useEffect, type ReactNode } from 'react'
import { useShellFeatures } from '@/features/student-shell/features'
import { startTaskBoardSync } from '@/lib/task-board-store'

export default function TaskBoardRuntime({ children }: { children: ReactNode }) {
  // 学生壳没有任务看板，服务端也拒绝这组接口：不同步，否则 SSE 失败后会每 3 秒轮询一个 403。
  const { taskBoard } = useShellFeatures()
  useEffect(() => (taskBoard ? startTaskBoardSync() : undefined), [taskBoard])
  return children
}
