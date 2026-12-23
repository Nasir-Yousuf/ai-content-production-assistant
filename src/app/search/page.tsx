import type { Metadata } from "next";

import { SearchView } from "@/features/search/components/search-view";
import { getIntegrationReadiness } from "@/lib/config/env";

export const metadata: Metadata = {
  title: "Semantic Search",
};

export default function SearchPage() {
  const readiness = getIntegrationReadiness();
  return (
    <SearchView
      mongoConfigured={readiness.mongodb.configured}
      geminiConfigured={readiness.gemini.configured}
      embeddingModel={readiness.gemini.embeddingModel}
      embeddingDimensions={readiness.gemini.embeddingDimensions}
      vectorIndexName={readiness.mongodb.vectorIndexName}
    />
  );
}
