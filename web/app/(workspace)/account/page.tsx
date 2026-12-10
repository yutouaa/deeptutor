import { Suspense } from "react";
import { AccountPanel } from "@/features/student-shell/AccountPanel";

export default function AccountPage() {
  return (
    <Suspense>
      <AccountPanel />
    </Suspense>
  );
}
