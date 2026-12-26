# 任务

- [x] 1. `services/student_memory/`：笔记（`store.py`）、材料（`material.py`）、一次模型调用（`distill.py`）、
  带进回合的文字（`prompt.py`）、后台循环（`service.py`，接在领导进程上）
- [x] 2. 带进问答、解题（`turns/executor.py` 填 `memory_context`）和出题（`agents/question/pipeline.py` 的探索、规划）
- [x] 3. 扣学生的点数：额度不宽裕先不整理、同一份材料最多扣一次、只用套餐里的模型；
  任务模型 `TaskKind.STUDENT_MEMORY`，管理员能在「设置 → 任务模型」里单独选
- [x] 4. 学生自己看、自己删：`GET` / `DELETE /api/auth/profile/learning-notes`、账号页卡片 `LearningNotesCard`、AI 须知加一条
- [x] 5. 测试：`tests/multi_user/test_student_memory.py`、执行器和出题各一条、`web/tests/student-learning-notes-card.spec.tsx`
- [ ] 6. 在真实模型上看一遍整理结果和讲题效果，按结果改 `distill.py` 和 `prompt.py` 的文案
