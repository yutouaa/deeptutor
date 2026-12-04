import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  LANGUAGE_STORAGE_KEY,
  RESPONSE_LANGUAGE_STORAGE_KEY,
} from "@/context/app-shell-storage";
import { adoptStudentLanguage } from "@/features/student-shell/language";

const api = vi.hoisted(() => ({ apiFetch: vi.fn() }));

vi.mock("@/shared/api/client", () => ({
  apiFetch: api.apiFetch,
  apiUrl: (path: string) => path,
}));

function reply(body: unknown, ok = true) {
  return { ok, json: async () => body } as unknown as Response;
}

describe("adoptStudentLanguage", () => {
  beforeEach(() => {
    window.localStorage.clear();
    api.apiFetch.mockReset();
  });
  afterEach(() => window.localStorage.clear());

  it("replaces whatever this browser showed before with the account's languages", async () => {
    // The login page saved the deployment default before anyone signed in.
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, "en");
    window.localStorage.setItem(RESPONSE_LANGUAGE_STORAGE_KEY, "en");
    api.apiFetch.mockResolvedValue(reply({ language: "zh", response_language: "zh" }));

    await adoptStudentLanguage();

    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe("zh");
    expect(window.localStorage.getItem(RESPONSE_LANGUAGE_STORAGE_KEY)).toBe("zh");
  });

  it("lets the model answer in the interface language when the server names no reply language", async () => {
    api.apiFetch.mockResolvedValue(reply({ language: "zh-tw" }));

    await adoptStudentLanguage();

    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe("zh-tw");
    expect(window.localStorage.getItem(RESPONSE_LANGUAGE_STORAGE_KEY)).toBe("zh-tw");
  });

  it("falls back to Chinese when the server cannot be asked", async () => {
    api.apiFetch.mockRejectedValue(new Error("offline"));

    await adoptStudentLanguage();

    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe("zh");
    expect(window.localStorage.getItem(RESPONSE_LANGUAGE_STORAGE_KEY)).toBe("zh");
  });

  it("falls back to Chinese when the server answers with an error or an unknown language", async () => {
    api.apiFetch.mockResolvedValueOnce(reply({}, false));
    await adoptStudentLanguage();
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe("zh");

    window.localStorage.clear();
    api.apiFetch.mockResolvedValueOnce(reply({ language: "klingon", response_language: "zh" }));
    await adoptStudentLanguage();
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe("zh");
    expect(window.localStorage.getItem(RESPONSE_LANGUAGE_STORAGE_KEY)).toBe("zh");
  });
});
