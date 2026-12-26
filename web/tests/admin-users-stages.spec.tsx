import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { arrangeStages, groupByStage, layoutShape, type StageLayout } from "@/features/admin-users/stages";
import { UsersList } from "@/features/admin-users/UsersList";
import type { UserRecord } from "@/lib/admin-api";

// 用户页把学生按学段分成几片：谁进哪一片、几片怎么摆、改了年级以后换到新的一片。

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, string>) => key.replace(/\{\{(\w+)\}\}/g, (_all, name) => options?.[name] ?? ""),
  }),
}));
vi.mock("@/features/multi-user/components/GrantEditor", () => ({ GrantEditor: () => null }));
vi.mock("@/features/multi-user/components/BookPermissionEditor", () => ({ BookPermissionEditor: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }) }));

function user(username: string, grade: number | null, extra: Partial<UserRecord> = {}): UserRecord {
  return { id: `id-${username}`, username, role: "user", created_at: "2026-12-01T00:00:00Z", preset: "student", grade, ...extra } as UserRecord;
}

/** 每个学段各几个学生，顺序是小学、初中、高中、没选年级。 */
function students(...counts: number[]) {
  return counts.flatMap((count, stage) =>
    Array.from({ length: count }, (_, index) => user(`s${stage}-${index}`, [1, 7, 10, null][stage])),
  );
}

const arrange = (counts: number[], room: number) => {
  const { tracks, columns } = arrangeStages(groupByStage(students(...counts)), room);
  return { tracks, columns: columns.map(({ span, groups }) => [span, groups.map((group) => group.id).join("+")]) };
};

describe("groupByStage", () => {
  it("sorts students into primary, junior high, senior high and no grade, lowest grade first", () => {
    const groups = groupByStage([
      user("g12", 12), user("g9", 9), user("none", null), user("g7b", 7), user("g6", 6), user("g10", 10), user("g7a", 7), user("g1", 1),
    ]);
    expect(groups.map((group) => [group.id, group.title, group.users.map((item) => item.username)])).toEqual([
      ["primary", "小学", ["g1", "g6"]],
      // 同年级保持原来的先后。
      ["junior", "初中", ["g7b", "g7a", "g9"]],
      ["senior", "高中", ["g10", "g12"]],
      ["none", undefined, ["none"]],
    ]);
  });

  it("leaves out a stage nobody is in, and treats an account without the field as no grade", () => {
    const old = user("old", null);
    delete (old as Partial<UserRecord>).grade;
    expect(groupByStage([user("g8", 8), old]).map((group) => group.id)).toEqual(["junior", "none"]);
  });
});

describe("arrangeStages", () => {
  it("stacks everything on a phone", () => {
    expect(arrange([2, 9, 3, 1], 1)).toEqual({ tracks: 1, columns: [[1, "primary+junior+senior+none"]] });
  });

  it("gives each stage a column when they are about as big, and puts a fourth under the shortest", () => {
    expect(arrange([6, 7, 8, 0], 3)).toEqual({ tracks: 3, columns: [[1, "primary"], [1, "junior"], [1, "senior"]] });
    expect(arrange([1, 4, 2, 1], 3)).toEqual({ tracks: 3, columns: [[1, "primary+none"], [1, "junior"], [1, "senior"]] });
  });

  it("gives a stage much bigger than the others two columns", () => {
    expect(arrange([2, 17, 5, 2], 3)).toEqual({ tracks: 3, columns: [[1, "primary+senior+none"], [2, "junior"]] });
    expect(arrange([17, 2, 5, 0], 3)).toEqual({ tracks: 3, columns: [[2, "primary"], [1, "junior+senior"]] });
    // 只有两栏时，人最多的那一片自己占一栏。
    expect(arrange([3, 3, 20, 0], 2)).toEqual({ tracks: 2, columns: [[1, "primary+junior"], [1, "senior"]] });
  });

  it("does not leave two columns empty under a long list of students with no grade yet", () => {
    expect(arrange([3, 3, 3, 8], 3)).toEqual({ tracks: 3, columns: [[3, "primary+junior+senior+none"]] });
  });

  it("keeps the panels where they are while grades are filled in one after another", () => {
    // 刚批量导入 20 个学生，都没有年级；一个接一个地填。
    for (const room of [2, 3]) {
      const counts = [6, 6, 6, 6];
      let shown: StageLayout | undefined;
      const shapes: string[] = [];
      for (let step = 0; counts[3] > 0; step++) {
        shown = arrangeStages(groupByStage(students(...counts)), room, shown);
        shapes.push(layoutShape(shown));
        counts[3] -= 1;
        counts[step % 3] += 1;
      }
      expect(new Set(shapes).size).toBe(1);
      // 不看上一次的话会换来换去：这一条盯的是「记得上一次」。
      expect(shown!.columns.flatMap((column) => column.groups.flatMap((group) => group.users))).toHaveLength(24);
    }
  });

  it("does change the arrangement when that is clearly shorter, or when the window or the groups change", () => {
    const before = arrangeStages(groupByStage(students(6, 6, 6)), 3);
    expect(layoutShape(arrangeStages(groupByStage(students(6, 30, 6)), 3, before))).not.toBe(layoutShape(before));
    expect(arrangeStages(groupByStage(students(6, 6, 6)), 2, before).tracks).toBe(2);
    const fewer = arrangeStages(groupByStage(students(6, 6, 0)), 3, before);
    expect(fewer.columns.flatMap((column) => column.groups.map((group) => group.id))).toEqual(["primary", "junior"]);
  });

  it("uses the whole width when only one stage is left, as after a search", () => {
    expect(arrange([0, 9, 0, 0], 3)).toEqual({ tracks: 3, columns: [[3, "junior"]] });
    expect(arrange([0, 1, 0, 0], 3)).toEqual({ tracks: 3, columns: [[1, "junior"]] });
    expect(arrange([0, 4, 0, 0], 3)).toEqual({ tracks: 3, columns: [[2, "junior"]] });
  });

  it("lists every student exactly once, whatever the mix", () => {
    for (const room of [1, 2, 3]) {
      for (const counts of [[0, 0, 0, 0], [1, 0, 0, 1], [3, 40, 2, 9], [30, 30, 30, 30], [0, 0, 1, 12]]) {
        const all = students(...counts);
        const { tracks, columns } = arrangeStages(groupByStage(all), room);
        const shown = columns.flatMap((column) => column.groups.flatMap((group) => group.users));
        expect(new Set(shown.map((item) => item.username)).size).toBe(all.length);
        expect(shown).toHaveLength(all.length);
        expect(columns.reduce((sum, column) => sum + column.span, 0)).toBeLessThanOrEqual(tracks);
      }
    }
  });
});

const PEOPLE = [
  user("xiaoming", 8),
  user("lihua", null),
  user("wang", null, { preset: "standard" }),
  user("admin", null, { preset: "standard", role: "admin" }),
];
const nothing = () => undefined;

function List({ people = PEOPLE, expandedUserId = null, onToggleExpand = nothing }: {
  people?: UserRecord[];
  expandedUserId?: string | null;
  onToggleExpand?: (id: string) => void;
}) {
  const [users, setUsers] = useState(people);
  return (
    <UsersList
      allUsers={users}
      rows={users}
      currentUser="admin"
      selecting={false}
      selected={new Set()}
      enabling={[]}
      expandedUserId={expandedUserId}
      editorRound={0}
      lang="en"
      onToggleSelect={nothing}
      onToggleExpand={onToggleExpand}
      onParentLink={nothing}
      onResetPassword={nothing}
      onEnable={nothing}
      onDisable={nothing}
      onDelete={nothing}
      onSetGrade={(changed, grade) =>
        setUsers((before) => before.map((item) => (item.username === changed.username ? { ...item, grade } : item)))
      }
    />
  );
}

/** 每一片的名字和里面的人。 */
const panels = () =>
  Object.fromEntries(
    screen.getAllByRole("region").map((panel) => [
      within(panel).getByRole("heading").textContent,
      within(panel).getAllByRole("listitem").map((item) => item.dataset.glide),
    ]),
  );

/** 窗口多宽、是不是要少一点动画。 */
function screenOf(width: number, reducedMotion = false) {
  vi.stubGlobal("matchMedia", (query: string) => {
    const from = /min-width: (\d+)px/.exec(query);
    return {
      matches: from ? width >= Number(from[1]) : query.includes("reduced-motion") && reducedMotion,
      addEventListener: nothing,
      removeEventListener: nothing,
    };
  });
}

describe("the list on the page", () => {
  const animate = vi.fn();
  beforeEach(() => {
    animate.mockReset();
    Element.prototype.animate = animate;
  });
  afterEach(() => {
    cleanup();
    delete (Element.prototype as Partial<Element>).animate;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("names each group, and keeps accounts that are not students in one of their own at the end", () => {
    render(<List />);
    expect(panels()).toEqual({ 初中: ["xiaoming"], "No grade yet": ["lihua"], "Other accounts": ["wang", "admin"] });
    expect(screen.getAllByRole("region").at(-1)).toHaveAccessibleName("Other accounts");
  });

  it.each([
    [390, "grid-cols-1", ""],
    [820, "grid-cols-2", ""],
    [1440, "grid-cols-3", "col-span-2"],
  ])("puts the panels side by side as the window allows (%i)", (width, tracks, span) => {
    screenOf(width);
    render(<List people={students(2, 17, 5)} />);
    const column = screen.getByRole("region", { name: "初中" }).parentElement!;
    expect(column.parentElement).toHaveClass(tracks);
    expect([...column.classList].filter((name) => name.startsWith("col-span")).join()).toBe(span);
  });

  it("moves a student to the new group when the grade changes, and keeps the keyboard on that field", () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    render(<List />);
    const field = screen.getByLabelText("Grade of lihua");
    act(() => field.focus());
    fireEvent.change(field, { target: { value: "9" } });
    expect(panels()).toEqual({ 初中: ["xiaoming", "lihua"], "Other accounts": ["wang", "admin"] });
    expect(screen.getByLabelText("Grade of lihua")).toHaveFocus();
    // 用键盘的人接着还要按，新地方要在屏幕上。
    expect(scroll.mock.contexts).toEqual([screen.getByLabelText("Grade of lihua").closest("li")]);
  });

  it("slides the card from where it was, less what its panel already moves", () => {
    // 位置照着页面算：每一片隔 100，片里每个人隔 10。
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const panel = this.closest("section");
      const row = this.closest("li");
      const top = 100 * screen.getAllByRole("region").indexOf(panel!) + (row ? 10 * (1 + [...row.parentElement!.children].indexOf(row)) : 0);
      return { left: 0, top } as DOMRect;
    });
    render(<List people={[user("xiaoming", 8), user("dabao", 11), user("lihua", null)]} />);
    // 初中 0、高中 100、没选年级 200；lihua 在 210。选了小学，多出一片排在最前面。
    fireEvent.change(screen.getByLabelText("Grade of lihua"), { target: { value: "3" } });
    const slides = Object.fromEntries(
      animate.mock.contexts.map((node, index) => [(node as HTMLElement).dataset.glide, animate.mock.calls[index][0]]),
    );
    // 小学那一片是新的，淡入；里面的人从 210 滑到 10。
    expect(slides["stage:primary"]).toEqual({ opacity: [0, 1] });
    expect(slides.lihua.transform).toEqual(["translate(0px, 200px)", "none"]);
    // 初中整片往下挪了 100，里面的人跟着走，不再各滑一次。
    expect(slides["stage:junior"].transform).toEqual(["translate(0px, -100px)", "none"]);
    expect(slides.xiaoming).toBeUndefined();
  });

  it("goes straight there when the reader asked for less motion", () => {
    screenOf(390, true);
    render(<List />);
    fireEvent.change(screen.getByLabelText("Grade of lihua"), { target: { value: "9" } });
    expect(panels()["初中"]).toEqual(["xiaoming", "lihua"]);
    expect(animate).not.toHaveBeenCalled();
  });

  it("says whose settings are open, marks that card, and closes them again", () => {
    const close = vi.fn();
    render(<List expandedUserId="id-wang" onToggleExpand={close} />);
    const settings = screen.getByRole("listitem", { name: "Manage assignments: wang" });
    expect(within(settings).getByText("Manage assignments: wang")).toBeVisible();
    expect(settings.previousElementSibling).toHaveAttribute("data-glide", "wang");
    expect(settings.previousElementSibling!.className).not.toBe(screen.getByText("admin").closest("li")!.className);
    fireEvent.click(within(settings).getByRole("button", { name: "Close" }));
    expect(close).toHaveBeenCalledWith("id-wang");
  });
});
