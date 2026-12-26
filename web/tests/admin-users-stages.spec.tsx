import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { arrangeStages, groupByStage } from "@/features/admin-users/stages";
import { UsersList } from "@/features/admin-users/UsersList";
import type { UserRecord } from "@/lib/admin-api";

// 用户页把学生按学段分成几片：谁进哪一片、几片怎么摆、改了年级以后换到新的一片。

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, string>) => key.replace(/\{\{(\w+)\}\}/g, (_all, name) => options?.[name] ?? ""),
  }),
}));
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

function List() {
  const [users, setUsers] = useState(PEOPLE);
  return (
    <UsersList
      allUsers={users}
      rows={users}
      currentUser="admin"
      selecting={false}
      selected={new Set()}
      enabling={[]}
      expandedUserId={null}
      editorRound={0}
      lang="en"
      onToggleSelect={nothing}
      onToggleExpand={nothing}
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
  });

  it("names each group, and keeps accounts that are not students in one of their own at the end", () => {
    render(<List />);
    expect(panels()).toEqual({ 初中: ["xiaoming"], "No grade yet": ["lihua"], "Other accounts": ["wang", "admin"] });
    expect(screen.getAllByRole("region").at(-1)).toHaveAccessibleName("Other accounts");
  });

  it("moves a student to the new group when the grade changes, and keeps the keyboard on that field", () => {
    render(<List />);
    const field = screen.getByLabelText("Grade of lihua");
    field.focus();
    fireEvent.change(field, { target: { value: "9" } });
    expect(panels()).toEqual({ 初中: ["xiaoming", "lihua"], "Other accounts": ["wang", "admin"] });
    expect(screen.getByLabelText("Grade of lihua")).toHaveFocus();
  });

  it("slides the cards there, unless the reader asked for less motion", () => {
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect");
    let top = 0;
    // 每量一次都换个地方，好让每张卡片都算「挪过」。
    rect.mockImplementation(() => ({ left: 0, top: (top += 10) }) as DOMRect);
    const { unmount } = render(<List />);
    fireEvent.change(screen.getByLabelText("Grade of lihua"), { target: { value: "9" } });
    expect(animate).toHaveBeenCalled();
    unmount();

    animate.mockReset();
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("reduced-motion"),
      addEventListener: nothing,
      removeEventListener: nothing,
      addListener: nothing,
      removeListener: nothing,
    }));
    render(<List />);
    fireEvent.change(screen.getByLabelText("Grade of lihua"), { target: { value: "9" } });
    expect(panels()["初中"]).toEqual(["xiaoming", "lihua"]);
    expect(animate).not.toHaveBeenCalled();
    rect.mockRestore();
  });
});
