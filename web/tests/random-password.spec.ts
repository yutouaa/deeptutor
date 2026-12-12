import { afterEach, describe, expect, it, vi } from "vitest";

import { generatePassword } from "@/lib/random-password";

// 管理员发给学生的初始密码：学生在手机上照着敲，所以不能有看不清的字符；
// 也不能短于服务端的最低要求（8 位）。

afterEach(() => {
  vi.restoreAllMocks();
});

describe("generatePassword", () => {
  it("is ten characters by default and only uses easy-to-read characters", () => {
    for (let i = 0; i < 200; i += 1) {
      expect(generatePassword()).toMatch(/^[a-hj-km-np-z2-9]{10}$/);
    }
  });

  it("never contains the look-alike characters i, l, o, 0 and 1", () => {
    const sample = Array.from({ length: 300 }, () => generatePassword(16)).join("");
    expect(sample).not.toMatch(/[ilo01]/);
  });

  it("always mixes letters and digits", () => {
    for (let i = 0; i < 500; i += 1) {
      const password = generatePassword(8);
      expect(password).toMatch(/[a-z]/);
      expect(password).toMatch(/[0-9]/);
    }
  });

  it("never goes under the server's minimum of eight", () => {
    expect(generatePassword(3)).toHaveLength(8);
    expect(generatePassword(0)).toHaveLength(8);
    expect(generatePassword(12)).toHaveLength(12);
  });

  it("does not repeat, and every allowed character turns up", () => {
    const seen = new Set<string>();
    const characters = new Set<string>();
    for (let i = 0; i < 300; i += 1) {
      const password = generatePassword();
      seen.add(password);
      for (const character of password) characters.add(character);
    }
    expect(seen.size).toBe(300);
    expect(characters.size).toBe(31); // 23 letters and 8 digits
  });

  it("draws from the browser's secure random source, not Math.random", () => {
    const secure = vi.spyOn(crypto, "getRandomValues");
    const insecure = vi.spyOn(Math, "random");
    generatePassword();
    expect(secure).toHaveBeenCalled();
    expect(insecure).not.toHaveBeenCalled();
  });

  it("throws away random bytes that would favour some characters", () => {
    // 256 is not a multiple of 31, so bytes 248 and up must be drawn again, not wrapped around
    // (wrapping would make "a", "b" and the like slightly more likely than the rest).
    const bytes = [255, 250, 248, 0, 1, 2, 3, 4, 23, 24, 25, 26, 27];
    let next = 0;
    vi.spyOn(crypto, "getRandomValues").mockImplementation(((array: Uint8Array) => {
      array[0] = bytes[next];
      next += 1;
      return array;
    }) as typeof crypto.getRandomValues);
    // Indexes 0-4 are a to e and 23-27 are 2 to 6 in the alphabet.
    expect(generatePassword()).toBe("abcde23456");
    expect(next).toBe(bytes.length);
  });
});
