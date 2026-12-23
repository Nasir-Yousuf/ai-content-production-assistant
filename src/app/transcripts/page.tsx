import type { Metadata } from "next";

import { ProtectedPageGate } from "@/components/layout/protected-page-gate";
import { TranscriptsView } from "@/features/transcripts/components/transcripts-view";
import { isMongoConfigured } from "@/lib/db/mongodb";

export const metadata: Metadata = {
  title: "Transcript Library",
};

export default function TranscriptsPage() {
  return (
    <ProtectedPageGate nextPath="/transcripts">
      <TranscriptsView mongoConfigured={isMongoConfigured()} />
    </ProtectedPageGate>
  );
}
