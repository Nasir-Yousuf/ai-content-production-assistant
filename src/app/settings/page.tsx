import type { Metadata } from "next";

import { SettingsView } from "@/features/settings/components/settings-view";
import { getIntegrationReadiness } from "@/lib/config/env";

export const metadata: Metadata = {
  title: "Settings",
};

export default function SettingsPage() {
  const readiness = getIntegrationReadiness();
  return <SettingsView readiness={readiness} />;
}
