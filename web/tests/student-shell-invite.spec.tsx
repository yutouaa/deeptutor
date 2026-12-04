import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudentInviteCard } from "@/features/student-shell/InviteCard";
import {
  studentInviteMessage,
  studentInviteTranslator,
  studentPlanPath,
  studentSignInUrl,
} from "@/features/student-shell/invite";

// The card's own words stay in the administrator's language ("en" here). The
// message for the student is asked for in "zh" and comes back marked, so these
// specs can tell the two apart.
const { fill, i18n, ensureLanguage } = vi.hoisted(() => {
  const fill = (key: string, options?: Record<string, string>) =>
    options ? key.replace(/\{\{(\w+)\}\}/g, (_match, name) => options[name] ?? "") : key;
  return {
    fill,
    ensureLanguage: vi.fn(),
    i18n: {
      language: "en",
      t: fill,
      getFixedT: (language: string) => (key: string, options?: Record<string, string>) =>
        `[${language}] ${fill(key, options)}`,
    },
  };
});

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: fill, i18n }),
}));
vi.mock("@/i18n/init", () => ({ ensureLanguage }));

const t = fill;

function stubClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
}

function shownMessage() {
  return screen.getByLabelText("Message for the student") as HTMLTextAreaElement;
}

beforeEach(() => {
  ensureLanguage.mockReset();
  ensureLanguage.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(navigator, "clipboard");
});

describe("invite message", () => {
  it("builds the sign-in address from the site origin, with or without a trailing slash", () => {
    expect(studentSignInUrl("https://study.example.com")).toBe("https://study.example.com/login");
    expect(studentSignInUrl("https://study.example.com/")).toBe("https://study.example.com/login");
  });

  it("opens the plan screen on the new student", () => {
    expect(studentPlanPath("u_1")).toBe("/admin/plans?account=u_1");
    expect(studentPlanPath("a b&c")).toBe("/admin/plans?account=a%20b%26c");
  });

  it("names the address, the username and the first password, one per line", () => {
    const lines = studentInviteMessage(
      { url: "https://study.example.com/login", username: "mia", password: "s3cret-pass" },
      t as never,
    ).split("\n");
    expect(lines).toContain("Sign in at: https://study.example.com/login");
    expect(lines).toContain("Username: mia");
    expect(lines).toContain("Initial password: s3cret-pass");
    expect(lines.length).toBeGreaterThanOrEqual(5);
  });
});

describe("studentInviteTranslator", () => {
  it("loads the student's language first and translates in it, not in the screen's language", async () => {
    const translate = await studentInviteTranslator(i18n as never);

    expect(ensureLanguage).toHaveBeenCalledWith("zh");
    expect(translate("Username: {{username}}", { username: "mia" })).toBe("[zh] Username: mia");
  });

  it("falls back to the screen's language when the student's language cannot be loaded", async () => {
    ensureLanguage.mockRejectedValueOnce(new Error("chunk failed"));

    const translate = await studentInviteTranslator(i18n as never);

    expect(translate("Username: {{username}}", { username: "mia" })).toBe("Username: mia");
  });
});

describe("StudentInviteCard", () => {
  const props = { userId: "u_1", username: "mia", password: "s3cret-pass" };

  it("shows the message in the student's language and links to the plan screen for this student", async () => {
    render(<StudentInviteCard {...props} onDone={() => undefined} />);

    await waitFor(() => expect(shownMessage().value).not.toBe(""));
    expect(shownMessage().value).toContain("[zh] Username: mia");
    expect(shownMessage().value).toContain("[zh] Initial password: s3cret-pass");
    expect(shownMessage().value).toContain(`${window.location.origin}/login`);
    expect(screen.getByRole("link", { name: "Set up a plan" })).toHaveAttribute(
      "href",
      "/admin/plans?account=u_1",
    );
  });

  it("keeps its own chrome in the administrator's language", async () => {
    render(<StudentInviteCard {...props} onDone={() => undefined} />);

    await waitFor(() => expect(shownMessage().value).not.toBe(""));
    expect(screen.getByText("Account created")).toBeInTheDocument();
    expect(screen.getByText("The student cannot ask anything until a plan is set up.")).toBeInTheDocument();
  });

  it("offers nothing to copy until the student's language is ready", async () => {
    ensureLanguage.mockReturnValueOnce(new Promise(() => undefined));
    render(<StudentInviteCard {...props} onDone={() => undefined} />);

    expect(shownMessage().value).toBe("");
    expect(screen.getByRole("button", { name: "Copy" })).toBeDisabled();
  });

  it("still gives a message in the screen's language when the student's cannot load", async () => {
    ensureLanguage.mockRejectedValueOnce(new Error("chunk failed"));
    render(<StudentInviteCard {...props} onDone={() => undefined} />);

    await waitFor(() => expect(shownMessage().value).toContain("Username: mia"));
    expect(shownMessage().value).not.toContain("[zh]");
  });

  it("copies the whole message and says so", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);
    render(<StudentInviteCard {...props} onDone={() => undefined} />);
    await waitFor(() => expect(shownMessage().value).not.toBe(""));
    const shown = shownMessage().value;

    fireEvent.click(screen.getByRole("button", { name: "Copy" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument());
    expect(writeText).toHaveBeenCalledWith(shown);
  });

  it("asks to copy by hand when the browser refuses", async () => {
    stubClipboard(vi.fn().mockRejectedValue(new Error("denied")));
    render(<StudentInviteCard {...props} onDone={() => undefined} />);
    await waitFor(() => expect(shownMessage().value).not.toBe(""));

    fireEvent.click(screen.getByRole("button", { name: "Copy" }));

    expect(
      await screen.findByText("Could not copy automatically. Select the text and copy it."),
    ).toBeInTheDocument();
  });

  it("closes through Done", async () => {
    const onDone = vi.fn();
    render(<StudentInviteCard {...props} onDone={onDone} />);
    await waitFor(() => expect(shownMessage().value).not.toBe(""));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
