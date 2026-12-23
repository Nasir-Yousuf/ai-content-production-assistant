"use client";

import { Check, Clock, Copy, Quote, Scissors, Tag } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type {
  GenerationSuccessPayload,
  KeyQuotesOutput,
  SocialCaptionsOutput,
  SummaryOutput,
  VideoClipIdeasOutput,
  YouTubeDescriptionOutput,
  YouTubeTitlesOutput,
} from "@/lib/validation";

interface GenerationResultProps {
  payload: GenerationSuccessPayload;
  copiedKey: string | null;
  onCopyText: (key: string, text: string) => void;
}

function MiniCopyButton({
  copyKey,
  text,
  copiedKey,
  onCopyText,
  label = "Copy",
}: {
  copyKey: string;
  text: string;
  copiedKey: string | null;
  onCopyText: (key: string, text: string) => void;
  label?: string;
}) {
  const isCopied = copiedKey === copyKey;
  return (
    <button
      type="button"
      onClick={() => onCopyText(copyKey, text)}
      className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-[11px] font-medium text-foreground-muted transition-colors hover:bg-surface-muted hover:text-foreground"
      aria-label={label}
    >
      {isCopied ? (
        <>
          <Check className="h-3 w-3 text-success" aria-hidden="true" />
          Copied
        </>
      ) : (
        <>
          <Copy className="h-3 w-3" aria-hidden="true" />
          {label}
        </>
      )}
    </button>
  );
}

function SummaryResult({ data }: { data: SummaryOutput }) {
  return (
    <div className="space-y-5">
      <div>
        <div className="mb-1.5 flex items-center gap-2">
          <Badge variant="success">Transcript-grounded</Badge>
        </div>
        <h4 className="text-lg font-semibold tracking-tight text-foreground">
          {data.headline}
        </h4>
        <p className="mt-2 text-sm leading-relaxed text-foreground-muted">
          {data.shortSummary}
        </p>
      </div>

      <div className="rounded-lg border border-border bg-surface-muted/40 p-4">
        <h5 className="text-xs font-semibold tracking-wider text-foreground-subtle uppercase">
          Detailed Summary
        </h5>
        <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-foreground">
          {data.detailedSummary}
        </p>
      </div>

      <div>
        <h5 className="text-xs font-semibold tracking-wider text-foreground-subtle uppercase">
          Key Takeaways
        </h5>
        <ul className="mt-2.5 space-y-2">
          {data.keyTakeaways.map((item, idx) => (
            <li
              key={`${idx}-${item.slice(0, 24)}`}
              className="flex items-start gap-2.5 text-sm leading-relaxed text-foreground"
            >
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>

      <div>
        <h5 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-foreground-subtle uppercase">
          <Tag className="h-3.5 w-3.5" aria-hidden="true" />
          Topics Covered
        </h5>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {data.topicsCovered.map((topic) => (
            <Badge key={topic} variant="neutral">
              {topic}
            </Badge>
          ))}
        </div>
      </div>

      {data.factsVsSuggestionsNote ? (
        <p className="border-t border-border pt-3 text-xs text-foreground-subtle">
          {data.factsVsSuggestionsNote}
        </p>
      ) : null}
    </div>
  );
}

function YouTubeTitlesResult({
  data,
  copiedKey,
  onCopyText,
}: {
  data: YouTubeTitlesOutput;
  copiedKey: string | null;
  onCopyText: (key: string, text: string) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Badge variant="accent">Creative suggestions</Badge>
        <span className="text-xs text-foreground-subtle">
          Anchored to real transcript topics
        </span>
      </div>

      <ul className="space-y-2.5">
        {data.titles.map((item, idx) => (
          <li
            key={`${idx}-${item.title}`}
            className="rounded-lg border border-border bg-surface-muted/30 p-3.5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">
                  {item.title}
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{item.angle}</Badge>
                  <span className="text-xs text-foreground-muted">
                    {item.rationale}
                  </span>
                </div>
              </div>
              <MiniCopyButton
                copyKey={`title-${idx}`}
                text={item.title}
                copiedKey={copiedKey}
                onCopyText={onCopyText}
              />
            </div>
          </li>
        ))}
      </ul>

      <p className="border-t border-border pt-3 text-xs text-foreground-subtle">
        {data.creativeNote}
      </p>
    </div>
  );
}

function YouTubeDescriptionResult({
  data,
  copiedKey,
  onCopyText,
}: {
  data: YouTubeDescriptionOutput;
  copiedKey: string | null;
  onCopyText: (key: string, text: string) => void;
}) {
  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-border bg-surface-muted/30 p-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Badge variant="success">Factual description</Badge>
          </div>
          <MiniCopyButton
            copyKey="yt-desc"
            text={data.description}
            copiedKey={copiedKey}
            onCopyText={onCopyText}
          />
        </div>
        <p className="whitespace-pre-line text-sm leading-relaxed text-foreground">
          {data.description}
        </p>
      </div>

      <div>
        <div className="flex items-center justify-between gap-2">
          <h5 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-foreground-subtle uppercase">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            Chapters (Verified Only)
          </h5>
          <Badge variant="outline">{data.chapters.length} found</Badge>
        </div>
        {data.chapters.length > 0 ? (
          <ul className="mt-2.5 divide-y divide-border rounded-lg border border-border">
            {data.chapters.map((chapter, idx) => (
              <li
                key={`${chapter.timestamp}-${idx}`}
                className="flex items-center gap-3 px-3.5 py-2 text-sm"
              >
                <code className="shrink-0 font-mono text-xs font-semibold text-accent">
                  {chapter.timestamp}
                </code>
                <span className="text-foreground">{chapter.title}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <p className="mt-2 text-xs text-foreground-subtle">
          {data.chaptersNote}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <h5 className="text-xs font-semibold tracking-wider text-foreground-subtle uppercase">
            Key Topics
          </h5>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {data.keyTopics.map((topic) => (
              <Badge key={topic} variant="neutral">
                {topic}
              </Badge>
            ))}
          </div>
        </div>
        <div>
          <h5 className="text-xs font-semibold tracking-wider text-foreground-subtle uppercase">
            SEO Tags
          </h5>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {data.seoTags.map((tag) => (
              <Badge key={tag} variant="outline">
                {tag}
              </Badge>
            ))}
          </div>
        </div>
      </div>

      {data.suggestedCta ? (
        <div className="rounded-lg border border-accent-border bg-accent-muted/30 p-3.5">
          <div className="mb-1 flex items-center gap-2">
            <Badge variant="accent">Creative suggestion</Badge>
            <span className="text-xs font-semibold text-foreground">
              Suggested CTA
            </span>
          </div>
          <p className="text-sm text-foreground">{data.suggestedCta}</p>
        </div>
      ) : null}
    </div>
  );
}

function SocialCaptionsResult({
  data,
  copiedKey,
  onCopyText,
}: {
  data: SocialCaptionsOutput;
  copiedKey: string | null;
  onCopyText: (key: string, text: string) => void;
}) {
  return (
    <div className="space-y-4">
      {data.captions.map((item) => {
        const fullText =
          item.hashtags.length > 0
            ? `${item.caption}\n\n${item.hashtags.join(" ")}`
            : item.caption;
        return (
          <div
            key={item.platform}
            className="rounded-lg border border-border bg-surface-muted/30 p-4"
          >
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Badge variant="accent" className="uppercase">
                  {item.platform}
                </Badge>
                <span className="text-[11px] text-foreground-subtle">
                  Creative copy from transcript facts
                </span>
              </div>
              <MiniCopyButton
                copyKey={`caption-${item.platform}`}
                text={fullText}
                copiedKey={copiedKey}
                onCopyText={onCopyText}
              />
            </div>
            <p className="whitespace-pre-line text-sm leading-relaxed text-foreground">
              {item.caption}
            </p>
            {item.hashtags.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {item.hashtags.map((tag) => (
                  <span
                    key={tag}
                    className="font-mono text-xs text-accent"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            ) : null}
            <p className="mt-3 border-t border-border pt-2 text-xs text-foreground-subtle">
              {item.creativeNote}
            </p>
          </div>
        );
      })}
    </div>
  );
}

function KeyQuotesResult({
  data,
  copiedKey,
  onCopyText,
}: {
  data: KeyQuotesOutput;
  copiedKey: string | null;
  onCopyText: (key: string, text: string) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Badge variant="success">Verbatim transcript quotes</Badge>
      </div>

      <ul className="space-y-3">
        {data.quotes.map((item, idx) => {
          const meta = [item.speaker, item.timestamp].filter(Boolean).join(" • ");
          const copyText = meta
            ? `"${item.quote}" — ${meta}`
            : `"${item.quote}"`;
          return (
            <li
              key={`${idx}-${item.quote.slice(0, 24)}`}
              className="rounded-lg border border-border border-l-4 border-l-accent bg-surface-muted/30 p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-2.5">
                  <Quote
                    className="mt-0.5 h-4 w-4 shrink-0 text-accent"
                    aria-hidden="true"
                  />
                  <blockquote className="text-sm font-medium leading-relaxed text-foreground">
                    “{item.quote}”
                  </blockquote>
                </div>
                <MiniCopyButton
                  copyKey={`quote-${idx}`}
                  text={copyText}
                  copiedKey={copiedKey}
                  onCopyText={onCopyText}
                />
              </div>

              {meta ? (
                <p className="mt-2 pl-6 text-xs font-medium text-foreground-muted">
                  — {meta}
                </p>
              ) : (
                <p className="mt-2 pl-6 text-xs text-foreground-subtle">
                  Speaker/timestamp not specified in transcript
                </p>
              )}

              {item.context ? (
                <p className="mt-1.5 pl-6 text-xs leading-relaxed text-foreground-subtle">
                  Context: {item.context}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>

      <p className="border-t border-border pt-3 text-xs text-foreground-subtle">
        {data.verificationNote}
      </p>
    </div>
  );
}

function VideoClipIdeasResult({
  data,
  copiedKey,
  onCopyText,
}: {
  data: VideoClipIdeasOutput;
  copiedKey: string | null;
  onCopyText: (key: string, text: string) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="accent">Creative hooks & edit notes</Badge>
        <Badge variant="success">Anchored to transcript excerpts</Badge>
      </div>

      <ul className="space-y-3">
        {data.ideas.map((item, idx) => {
          const hasTimestamps = Boolean(item.startTimestamp || item.endTimestamp);
          const clipRange = hasTimestamps
            ? `${item.startTimestamp ?? "?"} – ${item.endTimestamp ?? "?"}`
            : "No timestamps in transcript";
          const copyText = [
            item.title ? `Clip ${idx + 1}: ${item.title}` : `Clip ${idx + 1}`,
            `Hook: ${item.hook}`,
            `Angle: ${item.angle}`,
            `Duration: ~${item.estimatedDurationSeconds}s | ${clipRange}`,
            item.excerptAnchor ? `Anchor: "${item.excerptAnchor}"` : "",
            item.editingNote ? `Edit Note: ${item.editingNote}` : "",
          ]
            .filter(Boolean)
            .join("\n");

          return (
            <li
              key={`${idx}-${item.hook.slice(0, 20)}`}
              className="rounded-lg border border-border bg-surface-muted/30 p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent-muted text-accent">
                    <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">
                      {item.title ?? `Clip Idea ${idx + 1}`}
                    </p>
                    <p className="text-xs text-foreground-subtle">
                      ~{item.estimatedDurationSeconds}s • {clipRange}
                    </p>
                  </div>
                </div>
                <MiniCopyButton
                  copyKey={`clip-${idx}`}
                  text={copyText}
                  copiedKey={copiedKey}
                  onCopyText={onCopyText}
                />
              </div>

              <div className="mt-3 space-y-2 text-sm">
                <p className="text-foreground">
                  <span className="font-semibold">Hook:</span> {item.hook}
                </p>
                <p className="text-foreground-muted">
                  <span className="font-semibold text-foreground">Angle:</span>{" "}
                  {item.angle}
                </p>
                {item.excerptAnchor ? (
                  <p className="rounded-md border border-border bg-surface px-3 py-2 text-xs text-foreground-muted">
                    <span className="font-semibold text-foreground">
                      Transcript anchor:
                    </span>{" "}
                    “{item.excerptAnchor}”
                  </p>
                ) : null}
                {item.editingNote ? (
                  <p className="text-xs text-foreground-subtle">
                    <span className="font-semibold text-foreground-muted">
                      Editing note (creative):
                    </span>{" "}
                    {item.editingNote}
                  </p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      <p className="border-t border-border pt-3 text-xs text-foreground-subtle">
        {data.creativeNote}
      </p>
    </div>
  );
}

export function GenerationResult({
  payload,
  copiedKey,
  onCopyText,
}: GenerationResultProps) {
  switch (payload.generationType) {
    case "summary":
      return <SummaryResult data={payload.data as SummaryOutput} />;
    case "youtube_titles":
      return (
        <YouTubeTitlesResult
          data={payload.data as YouTubeTitlesOutput}
          copiedKey={copiedKey}
          onCopyText={onCopyText}
        />
      );
    case "youtube_description":
      return (
        <YouTubeDescriptionResult
          data={payload.data as YouTubeDescriptionOutput}
          copiedKey={copiedKey}
          onCopyText={onCopyText}
        />
      );
    case "social_captions":
      return (
        <SocialCaptionsResult
          data={payload.data as SocialCaptionsOutput}
          copiedKey={copiedKey}
          onCopyText={onCopyText}
        />
      );
    case "key_quotes":
      return (
        <KeyQuotesResult
          data={payload.data as KeyQuotesOutput}
          copiedKey={copiedKey}
          onCopyText={onCopyText}
        />
      );
    case "video_clip_ideas":
      return (
        <VideoClipIdeasResult
          data={payload.data as VideoClipIdeasOutput}
          copiedKey={copiedKey}
          onCopyText={onCopyText}
        />
      );
  }
}
