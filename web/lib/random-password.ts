// 管理员给学生开账号、重置密码时用的随机初始密码。学生要在手机上照着消息敲一遍，
// 所以去掉容易看错的字符（i l o 0 1），只用小写字母和数字；这个密码第一次登录就要换掉，
// 登录又有失败次数限制，十位已经足够。

const LETTERS = "abcdefghjkmnpqrstuvwxyz";
const DIGITS = "23456789";
const ALPHABET = LETTERS + DIGITS;

/** One uniform pick from `size` choices, without the bias of `random % size`. */
function pick(size: number): number {
  const limit = 256 - (256 % size);
  const byte = new Uint8Array(1);
  do {
    crypto.getRandomValues(byte);
  } while (byte[0] >= limit);
  return byte[0] % size;
}

/** A random password of `length` characters (at least 8, the server's minimum) with letters and digits. */
export function generatePassword(length = 10): string {
  const size = Math.max(8, Math.floor(length));
  for (;;) {
    let password = "";
    for (let i = 0; i < size; i += 1) password += ALPHABET[pick(ALPHABET.length)];
    // Some people expect a digit and a letter in anything called a password.
    if (/[a-z]/.test(password) && /[0-9]/.test(password)) return password;
  }
}
