import { GRADE_GROUPS } from "@/features/student-shell/grades";
import type { UserRecord } from "@/lib/admin-api";

/** 一个学段和里面的学生。小学、初中、高中的名字就是年级下拉里那三组。 */
export interface StageGroup {
  id: "primary" | "junior" | "senior" | "none";
  /** 没选年级的一组没有名字，由界面写。 */
  title?: string;
  /** 官方给「收藏夹」配的颜色，深浅主题各有一份。 */
  color: string;
  users: UserRecord[];
}

const STAGES: readonly Omit<StageGroup, "users">[] = [
  { id: "primary", title: GRADE_GROUPS[0].label, color: "var(--folder-amber)" },
  { id: "junior", title: GRADE_GROUPS[1].label, color: "var(--folder-teal)" },
  { id: "senior", title: GRADE_GROUPS[2].label, color: "var(--folder-violet)" },
  { id: "none", color: "var(--folder-default)" },
];

function stageIdOf(grade: number | null | undefined): StageGroup["id"] {
  if (grade == null) return "none";
  return grade <= 6 ? "primary" : grade <= 9 ? "junior" : "senior";
}

/** 学生按学段分组，组里从低年级到高年级，同年级保持原来的先后；没有人的组不列。 */
export function groupByStage(students: readonly UserRecord[]): StageGroup[] {
  return STAGES.map((stage) => ({
    ...stage,
    users: students
      .filter((user) => stageIdOf(user.grade) === stage.id)
      .sort((a, b) => (a.grade ?? 0) - (b.grade ?? 0)),
  })).filter((group) => group.users.length > 0);
}

export interface StageColumn {
  /** 占几栏宽，里面的学生就并排几个。 */
  span: number;
  groups: StageGroup[];
}

export interface StageLayout {
  /** 名单放得下几栏；窗口宽窄变了，上一次的摆法就不算数。 */
  room: number;
  /** 一共分几栏。 */
  tracks: number;
  columns: StageColumn[];
}

/** 组名那一行折合几个学生的高度。 */
const HEAD = 0.9;
const heightOf = ({ span, groups }: StageColumn) =>
  groups.reduce((sum, group) => sum + HEAD + Math.ceil(group.users.length / span), 0);
const tallest = ({ columns }: StageLayout) => Math.max(...columns.map(heightOf));

/** 摆法的样子：几栏、每栏占几格、放哪几组，不管组里有谁。 */
export const layoutShape = ({ room, tracks, columns }: StageLayout) =>
  [room, tracks, ...columns.map(({ span, groups }) => `${span}:${groups.map((group) => group.id).join("+")}`)].join("|");

/** 照上一次的样子把现在的几组放进去；组变了（多一组、少一组）就放不进去。 */
function sameShape(previous: StageLayout, groups: StageGroup[]): StageLayout | null {
  const now = new Map(groups.map((group) => [group.id, group]));
  if (previous.columns.reduce((sum, column) => sum + column.groups.length, 0) !== groups.length) return null;
  const columns = previous.columns.map((column) => ({
    span: column.span,
    groups: column.groups.map((group) => now.get(group.id)).filter((group) => group !== undefined),
  }));
  return columns.every((column, index) => column.groups.length === previous.columns[index].groups.length)
    ? { ...previous, columns }
    : null;
}

/** 换一种摆法至少要矮这么多，才值得让几片都挪地方。 */
const WORTH_MOVING = 2.5;

/**
 * 几组人多少差得远，照顺序各占一栏会留下大洞。三种摆法里挑最矮的：每组一栏、多出来的接在最短的那栏
 * 下面；人最多的那组占宽的一边、其余叠在旁边；全部上下叠。
 *
 * `previous` 是现在屏幕上的摆法：管理员常常一个接一个地填年级，人数一变就换摆法，正点着的那一片会
 * 自己跳走，所以新的要明显更矮才换。
 */
export function arrangeStages(groups: StageGroup[], room: number, previous?: StageLayout): StageLayout {
  if (room === 1) return { room, tracks: 1, columns: [{ span: 1, groups }] };
  if (groups.length < 2) {
    // 只有一组（多半是搜出来的）：几个人就占几栏，四个人排成两行两个，后面不空出一片。
    const count = groups[0]?.users.length ?? 0;
    return { room, tracks: room, columns: [{ span: count === 4 ? 2 : Math.max(1, Math.min(room, count)), groups }] };
  }

  const side: StageColumn[] = Array.from({ length: Math.min(room, groups.length) }, () => ({ span: 1, groups: [] }));
  for (const group of groups) {
    side.reduce((low, column) => (heightOf(column) < heightOf(low) ? column : low)).groups.push(group);
  }
  const largest = groups.reduce((most, group) => (group.users.length > most.users.length ? group : most));
  const big: StageColumn = { span: room - 1, groups: [largest] };
  const rest: StageColumn = { span: 1, groups: groups.filter((group) => group !== largest) };
  // 排在最前面的组始终在左上角：换一种摆法，不会左右对调。
  const wide = largest === groups[0] ? [big, rest] : [rest, big];

  // 一组占几栏宽，不如一组一栏好认，要矮出一截才用；最后一行没排满，也算一点代价。
  const cost = (layout: StageLayout) => {
    if (layout.columns.length === 1) return tallest(layout) * 1.3;
    const broad = layout.columns.find((column) => column.span > 1);
    if (!broad) return tallest(layout);
    return tallest(layout) * 1.1 + 0.5 + (broad.groups[0].users.length % broad.span === 0 ? 0 : 0.5);
  };
  const best = [
    { room, tracks: side.length, columns: side },
    { room, tracks: room, columns: wide },
    { room, tracks: room, columns: [{ span: room, groups }] },
  ].reduce((low, layout) => (cost(layout) < cost(low) ? layout : low));

  const kept = previous?.room === room ? sameShape(previous, groups) : null;
  return kept && cost(kept) - cost(best) < WORTH_MOVING ? kept : best;
}
