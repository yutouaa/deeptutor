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
  /** 一共分几栏。 */
  tracks: number;
  columns: StageColumn[];
}

/** 组名那一行折合几个学生的高度。 */
const HEAD = 0.9;
const heightOf = ({ span, groups }: StageColumn) =>
  groups.reduce((sum, group) => sum + HEAD + Math.ceil(group.users.length / span), 0);

/**
 * 几组人多少差得远，照顺序各占一栏会留下大洞。三种摆法里挑最矮的：每组一栏、多出来的接在最短的那栏
 * 下面；人最多的那组占宽的一边、其余叠在旁边；全部上下叠。后两种要明显更矮才用，免得多一个学生就换
 * 一次摆法。
 */
export function arrangeStages(groups: StageGroup[], room: number): StageLayout {
  if (room === 1) return { tracks: 1, columns: [{ span: 1, groups }] };
  if (groups.length < 2) {
    // 只有一组（多半是搜出来的）：几个人就占几栏，四个人排成两行两个，后面不空出一片。
    const count = groups[0]?.users.length ?? 0;
    return { tracks: room, columns: [{ span: count === 4 ? 2 : Math.max(1, Math.min(room, count)), groups }] };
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
  const stacked: StageColumn[] = [{ span: room, groups }];

  const tall = (columns: StageColumn[]) => Math.max(...columns.map(heightOf));
  // 最后一行没排满，也算一点代价。
  const ragged = largest.users.length % big.span === 0 ? 0 : 0.5;
  const options: [StageLayout, number][] = [
    [{ tracks: side.length, columns: side }, tall(side)],
    [{ tracks: room, columns: wide }, tall(wide) * 1.2 + 1 + ragged],
    [{ tracks: room, columns: stacked }, tall(stacked) * 1.5],
  ];
  return options.reduce((best, option) => (option[1] < best[1] ? option : best))[0];
}
