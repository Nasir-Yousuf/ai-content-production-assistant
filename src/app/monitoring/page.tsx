import type { Metadata } from "next";

import { ProtectedPageGate } from "@/components/layout/protected-page-gate";
import { MonitoringView } from "@/features/monitoring/components/monitoring-view";

export const metadata: Metadata = {
  title: "Monitoring & Evals",
};

export default function MonitoringPage() {
  return (
    <ProtectedPageGate nextPath="/monitoring">
      <MonitoringView />
    </ProtectedPageGate>
  );
}
