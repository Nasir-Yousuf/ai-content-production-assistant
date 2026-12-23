import type { Metadata } from "next";

import { TranscriptsView } from "@/features/transcripts/components/transcripts-view";
import { isMongoConfigured } from "@/lib/db/mongodb";

export const metadata: Metadata = {
  title: "Transcript Library",
};

export default function TranscriptsPage() {
  return <TranscriptsView mongoConfigured={isMongoConfigured()} />;
}
