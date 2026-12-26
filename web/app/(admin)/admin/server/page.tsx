import { Suspense } from "react";
import { ServerPage } from "@/features/admin-server/ServerPage";

export default function AdminServerPage() {
  return (
    <Suspense fallback={null}>
      <ServerPage />
    </Suspense>
  );
}
