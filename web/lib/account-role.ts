/** Public account roles: the only visible roles are administrator and student user. */
export type AccountRole = "admin" | "user";

const LABEL_KEYS: Record<AccountRole, "Admin" | "Student user"> = {
  admin: "Admin",
  user: "Student user",
};

export function accountRoleLabelKey(role: AccountRole): string {
  return LABEL_KEYS[role === "admin" ? "admin" : "user"];
}
