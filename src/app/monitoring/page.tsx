import type { Metadata } from "next";

import { MonitoringView } from "@/features/monitoring/components/monitoring-view";

export const metadata: Metadata = {
  title: "Monitoring & Evals",
};

export default function MonitoringPage() {
  return <MonitoringView />;
}
