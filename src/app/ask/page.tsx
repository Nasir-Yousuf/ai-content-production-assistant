import type { Metadata } from "next";

import { AskView } from "@/features/ask/components/ask-view";
import { getIntegrationReadiness } from "@/lib/config/env";

export const metadata: Metadata = {
  title: "Ask AI",
};

export default function AskPage() {
  const readiness = getIntegrationReadiness();
  return (
    <AskView
      mongoConfigured={readiness.mongodb.configured}
      geminiConfigured={readiness.gemini.configured}
      generationModel={readiness.gemini.model}
    />
  );
}
