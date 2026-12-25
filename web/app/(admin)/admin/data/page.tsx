import { Suspense } from "react";
import { DataOverviewPage } from "@/features/admin-data/DataOverviewPage";

export default function AdminDataPage() {
  return (
    <Suspense fallback={null}>
      <DataOverviewPage />
    </Suspense>
  );
}
