import type { Metadata } from "next";

import { ProtectedPageGate } from "@/components/layout/protected-page-gate";
import { AskView } from "@/features/ask/components/ask-view";
import { getIntegrationReadiness } from "@/lib/config/env";

export const metadata: Metadata = {
  title: "Ask AI",
};

export default function AskPage() {
  const readiness = getIntegrationReadiness();
  return (
    <ProtectedPageGate nextPath="/ask">
      <AskView
        mongoConfigured={readiness.mongodb.configured}
        geminiConfigured={readiness.gemini.configured}
        generationModel={readiness.gemini.model}
      />
    </ProtectedPageGate>
  );
}
