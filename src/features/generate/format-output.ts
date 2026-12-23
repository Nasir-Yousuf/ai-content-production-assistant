import type {
  GenerationSuccessPayload,
  KeyQuotesOutput,
  SocialCaptionsOutput,
  SummaryOutput,
  VideoClipIdeasOutput,
  YouTubeDescriptionOutput,
  YouTubeTitlesOutput,
} from "@/lib/validation";

/**
 * Formats a validated generation payload into clean, copy-ready Markdown/plain text.
 */
export function formatGenerationForCopy(
  payload: GenerationSuccessPayload
): string {
  switch (payload.generationType) {
    case "summary": {
      const data = payload.data as SummaryOutput;
      const lines = [
        `# ${data.headline}`,
        "",
        data.shortSummary,
        "",
        "## Detailed Summary",
        data.detailedSummary,
        "",
        "## Key Takeaways",
        ...data.keyTakeaways.map((item) => `- ${item}`),
        "",
        "## Topics Covered",
        data.topicsCovered.join(", "),
      ];
      if (data.factsVsSuggestionsNote) {
        lines.push("", `Note: ${data.factsVsSuggestionsNote}`);
      }
      return lines.join("\n");
    }

    case "youtube_titles": {
      const data = payload.data as YouTubeTitlesOutput;
      return [
        "# YouTube Title Suggestions",
        "",
        ...data.titles.map(
          (item, idx) =>
            `${idx + 1}. ${item.title}\n   Angle: ${item.angle} — ${item.rationale}`
        ),
        "",
        `Note: ${data.creativeNote}`,
      ].join("\n");
    }

    case "youtube_description": {
      const data = payload.data as YouTubeDescriptionOutput;
      const lines = [data.description];
      if (data.chapters.length > 0) {
        lines.push(
          "",
          "Chapters:",
          ...data.chapters.map((c) => `${c.timestamp} ${c.title}`)
        );
      }
      lines.push(
        "",
        `Key Topics: ${data.keyTopics.join(", ")}`,
        `SEO Tags: ${data.seoTags.join(", ")}`
      );
      if (data.suggestedCta) {
        lines.push("", `Suggested CTA (Creative): ${data.suggestedCta}`);
      }
      if (data.chaptersNote) {
        lines.push("", `Chapters Note: ${data.chaptersNote}`);
      }
      return lines.join("\n");
    }

    case "social_captions": {
      const data = payload.data as SocialCaptionsOutput;
      return data.captions
        .map((item) => {
          const tags =
            item.hashtags.length > 0 ? `\n${item.hashtags.join(" ")}` : "";
          return `## ${item.platform.toUpperCase()}\n${item.caption}${tags}\n(Note: ${item.creativeNote})`;
        })
        .join("\n\n---\n\n");
    }

    case "key_quotes": {
      const data = payload.data as KeyQuotesOutput;
      return [
        "# Important Quotes (Verbatim)",
        "",
        ...data.quotes.map((item) => {
          const meta = [item.speaker, item.timestamp].filter(Boolean).join(" • ");
          const attribution = meta ? `\n— ${meta}` : "";
          const ctx = item.context ? `\nContext: ${item.context}` : "";
          return `"${item.quote}"${attribution}${ctx}`;
        }),
        "",
        `Verification Note: ${data.verificationNote}`,
      ].join("\n");
    }

    case "video_clip_ideas": {
      const data = payload.data as VideoClipIdeasOutput;
      return [
        "# Short-Form Video Clip Ideas",
        "",
        ...data.ideas.map((item, idx) => {
          const range =
            item.startTimestamp || item.endTimestamp
              ? `${item.startTimestamp ?? "?"} – ${item.endTimestamp ?? "?"}`
              : "No timestamps in transcript";
          const parts = [
            `## Clip ${idx + 1}${item.title ? `: ${item.title}` : ""}`,
            `Hook (Creative): ${item.hook}`,
            `Angle: ${item.angle}`,
            `Duration: ~${item.estimatedDurationSeconds}s | Timestamps: ${range}`,
          ];
          if (item.excerptAnchor) {
            parts.push(`Transcript Anchor: "${item.excerptAnchor}"`);
          }
          if (item.editingNote) {
            parts.push(`Editing Note (Creative): ${item.editingNote}`);
          }
          return parts.join("\n");
        }),
        "",
        `Note: ${data.creativeNote}`,
      ].join("\n");
    }
  }
}
