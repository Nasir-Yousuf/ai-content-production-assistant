import type { Metadata } from "next";

import { ProtectedPageGate } from "@/components/layout/protected-page-gate";
import { GenerateView } from "@/features/generate/components/generate-view";
import { getIntegrationReadiness } from "@/lib/config/env";

export const metadata: Metadata = {
  title: "Generate Content",
};

export default function GeneratePage() {
  const readiness = getIntegrationReadiness();
  return (
    <ProtectedPageGate nextPath="/generate">
      <GenerateView
        geminiConfigured={readiness.gemini.configured}
        geminiModel={readiness.gemini.model}
        mongoConfigured={readiness.mongodb.configured}
      />
    </ProtectedPageGate>
  );
}
