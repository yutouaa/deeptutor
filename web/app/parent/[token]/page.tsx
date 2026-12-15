"use client";

import { useParams } from "next/navigation";

import { ParentView } from "@/features/parent-view/ParentView";

export default function ParentPage() {
  const params = useParams<{ token: string }>();
  return <ParentView token={String(params.token ?? "")} />;
}
