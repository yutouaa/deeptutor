import { CapabilityAccessProvider } from "@/components/access/CapabilityAccessContext";
import CapabilityGate from "@/components/access/CapabilityGate";
import { StudentRouteGuard } from "@/features/student-shell/StudentRouteGuard";

/** Settings owns its navigation, independently of the conversation sidebar. */
export default function SettingsRouteLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <CapabilityAccessProvider>
      <StudentRouteGuard>
        <CapabilityGate>{children}</CapabilityGate>
      </StudentRouteGuard>
    </CapabilityAccessProvider>
  );
}
