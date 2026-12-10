import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearShellProfileHint,
  getShellProfile,
  rememberShellProfile,
  resetShellProfileForTests,
  shellProfileForStatus,
  subscribeShellProfile,
} from "@/lib/shell-profile";
import { DEFAULT_SHELL_FEATURES, STUDENT_SHELL_FEATURES, shellFeaturesFor } from "@/features/student-shell/features";

beforeEach(() => {
  window.localStorage.clear();
  resetShellProfileForTests();
});
afterEach(() => {
  window.localStorage.clear();
  resetShellProfileForTests();
});

describe("shellProfileForStatus", () => {
  it("gives the student shell to a signed-in student account only", () => {
    expect(shellProfileForStatus({ authenticated: true, role: "user", preset: "student" })).toBe("student");
    expect(shellProfileForStatus({ authenticated: true, role: "user", preset: "learner" })).toBe("default");
    expect(shellProfileForStatus({ authenticated: true, role: "user", preset: null })).toBe("default");
  });

  it("never gives it to an administrator, whatever the preset says", () => {
    expect(shellProfileForStatus({ authenticated: true, role: "admin", preset: "student" })).toBe("default");
    expect(shellProfileForStatus({ authenticated: true, is_admin: true, preset: "student" })).toBe("default");
  });

  it("gives it to nobody who is signed out or unknown", () => {
    expect(shellProfileForStatus({ authenticated: false, preset: "student" })).toBe("default");
    expect(shellProfileForStatus(null)).toBe("default");
    expect(shellProfileForStatus(undefined)).toBe("default");
  });
});

describe("the remembered shell", () => {
  it("starts as the default shell", () => {
    expect(getShellProfile()).toBe("default");
  });

  it("follows the server's answer and remembers it for the next first paint", () => {
    rememberShellProfile({ authenticated: true, role: "user", preset: "student" });
    expect(getShellProfile()).toBe("student");
    expect(window.localStorage.getItem("deeptutor.shell-profile")).toBe("student");
    // A fresh page load has no in-memory answer yet: the hint stands in.
    resetShellProfileForTests();
    window.localStorage.setItem("deeptutor.shell-profile", "student");
    expect(getShellProfile()).toBe("student");
  });

  it("keeps the last shell when the backend cannot be reached", () => {
    rememberShellProfile({ authenticated: true, role: "user", preset: "student" });
    rememberShellProfile(null);
    expect(getShellProfile()).toBe("student");
  });

  it("is corrected the moment the status says otherwise", () => {
    window.localStorage.setItem("deeptutor.shell-profile", "student");
    expect(getShellProfile()).toBe("student");
    rememberShellProfile({ authenticated: true, role: "admin" });
    expect(getShellProfile()).toBe("default");
  });

  it("ignores a hint it does not recognise", () => {
    window.localStorage.setItem("deeptutor.shell-profile", "superuser");
    expect(getShellProfile()).toBe("default");
  });

  it("drops only the hint at a sign-in boundary, so the shell on screen does not flash", () => {
    rememberShellProfile({ authenticated: true, role: "user", preset: "student" });
    clearShellProfileHint();
    expect(window.localStorage.getItem("deeptutor.shell-profile")).toBeNull();
    expect(getShellProfile()).toBe("student");
  });

  it("tells subscribers when the shell changes, and only then", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeShellProfile(listener);
    rememberShellProfile({ authenticated: true, role: "user", preset: "student" });
    expect(listener).toHaveBeenCalledTimes(1);
    rememberShellProfile({ authenticated: true, role: "user", preset: "student" });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    rememberShellProfile({ authenticated: true, role: "admin" });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("follows a sign-in made in another tab", () => {
    rememberShellProfile({ authenticated: true, role: "user", preset: "student" });
    const listener = vi.fn();
    const unsubscribe = subscribeShellProfile(listener);
    window.localStorage.setItem("deeptutor.shell-profile", "default");
    window.dispatchEvent(new StorageEvent("storage", { key: "deeptutor.shell-profile", newValue: "default" }));
    expect(listener).toHaveBeenCalled();
    expect(getShellProfile()).toBe("default");
    unsubscribe();
  });
});

describe("shell features", () => {
  it("leaves the default shell fully switched on", () => {
    expect(shellFeaturesFor("default")).toBe(DEFAULT_SHELL_FEATURES);
    const { student, starterGroups, ...rest } = DEFAULT_SHELL_FEATURES;
    expect(student).toBe(false);
    expect(starterGroups).toEqual(["explain", "solve", "practice", "plan", "research"]);
    expect(Object.values(rest).every(Boolean)).toBe(true);
  });

  it("turns the student shell down to a plain tutoring chat", () => {
    const features = shellFeaturesFor("student");
    expect(features).toBe(STUDENT_SHELL_FEATURES);
    expect(features.student).toBe(true);
    expect(features.starterGroups).toEqual(["explain", "solve", "practice"]);
    const { student, starterGroups, ...rest } = features;
    void student;
    void starterGroups;
    // Nothing that spends points on its own, shows costs or leaves the chat.
    expect(Object.values(rest).some(Boolean)).toBe(false);
  });
});
