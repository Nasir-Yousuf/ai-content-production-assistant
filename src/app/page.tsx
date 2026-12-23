import type { Metadata } from "next";

import { OverviewDashboard } from "@/features/overview/components/overview-dashboard";
import { getIntegrationReadiness } from "@/lib/config/env";

export const metadata: Metadata = {
  title: "Overview",
};

export default function OverviewPage() {
  const readiness = getIntegrationReadiness();
  return <OverviewDashboard readiness={readiness} />;
}
