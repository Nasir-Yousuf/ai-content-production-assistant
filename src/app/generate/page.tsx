import type { Metadata } from "next";

import { GenerateView } from "@/features/generate/components/generate-view";
import { getIntegrationReadiness } from "@/lib/config/env";

export const metadata: Metadata = {
  title: "Generate Content",
};

export default function GeneratePage() {
  const readiness = getIntegrationReadiness();
  return (
    <GenerateView
      geminiConfigured={readiness.gemini.configured}
      geminiModel={readiness.gemini.model}
      mongoConfigured={readiness.mongodb.configured}
    />
  );
}
