"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { StudentDataPage } from "@/features/admin-data/StudentDataPage";

export default function AdminStudentDataPage() {
  const { accountId } = useParams<{ accountId: string }>();
  return (
    <Suspense fallback={null}>
      <StudentDataPage key={accountId} accountId={accountId} />
    </Suspense>
  );
}
