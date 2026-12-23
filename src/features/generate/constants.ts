import type { ContentTone, GenerationTaskType, SocialPlatform } from "@/lib/validation";

export interface ContentFormatSpec {
  id: GenerationTaskType;
  title: string;
  shortLabel: string;
  description: string;
  targetUsers: string;
  schemaName: string;
  basisLabel: "Mostly factual" | "Mixed: factual + creative" | "Verbatim factual";
}

export const CONTENT_FORMAT_SPECS: readonly ContentFormatSpec[] = [
  {
    id: "summary",
    title: "Podcast Summary",
    shortLabel: "Summary",
    description:
      "Concise and detailed episode recaps with key takeaways and topic tags grounded strictly in the transcript.",
    targetUsers: "Creators, Newsletter Editors",
    schemaName: "summaryOutputSchema",
    basisLabel: "Mostly factual",
  },
  {
    id: "youtube_titles",
    title: "YouTube Title Suggestions",
    shortLabel: "YT Titles",
    description:
      "Distinct title options with creative angle and rationale anchored in real episode topics.",
    targetUsers: "Video Editors, Channel Managers",
    schemaName: "youtubeTitlesOutputSchema",
    basisLabel: "Mixed: factual + creative",
  },
  {
    id: "youtube_description",
    title: "YouTube Description",
    shortLabel: "YT Description",
    description:
      "Ready-to-publish description with SEO tags, suggested CTA, and verified-only chapter timestamps.",
    targetUsers: "Video Editors, SEO Leads",
    schemaName: "youtubeDescriptionOutputSchema",
    basisLabel: "Mixed: factual + creative",
  },
  {
    id: "social_captions",
    title: "Social Media Captions",
    shortLabel: "Social Captions",
    description:
      "Platform-adapted promotional copy for LinkedIn, X, Instagram, and TikTok with hashtags.",
    targetUsers: "Content Marketers",
    schemaName: "socialCaptionsOutputSchema",
    basisLabel: "Mixed: factual + creative",
  },
  {
    id: "key_quotes",
    title: "Important Quotes",
    shortLabel: "Quotes",
    description:
      "Verbatim pull quotes extracted directly from the transcript without inventing wording or timestamps.",
    targetUsers: "Designers, Social Teams",
    schemaName: "keyQuotesOutputSchema",
    basisLabel: "Verbatim factual",
  },
  {
    id: "video_clip_ideas",
    title: "Short-Form Video Clip Ideas",
    shortLabel: "Clip Ideas",
    description:
      "Vertical clip briefs with creative hooks, transcript anchor phrases, duration estimates, and editing notes.",
    targetUsers: "Short-Form Video Editors",
    schemaName: "videoClipIdeasOutputSchema",
    basisLabel: "Mixed: factual + creative",
  },
] as const;

export const TONE_OPTIONS: readonly { value: ContentTone; label: string }[] = [
  { value: "professional", label: "Professional" },
  { value: "conversational", label: "Conversational" },
  { value: "concise", label: "Concise" },
  { value: "editorial", label: "Editorial" },
];

export const PLATFORM_OPTIONS: readonly { value: SocialPlatform; label: string }[] = [
  { value: "linkedin", label: "LinkedIn" },
  { value: "x", label: "X" },
  { value: "instagram", label: "Instagram" },
  { value: "tiktok", label: "TikTok" },
];

export const SAMPLE_TRANSCRIPT = `[00:00] Maya (Host): Welcome back to Signal & Craft. Today I'm talking with Daniel Park, who runs editing workflows for three B2B podcasts. Daniel, most teams record an hour of audio and then struggle to turn it into consistent written and video content. What usually breaks first?

[00:42] Daniel (Guest): What breaks first is treating repurposing as an afterthought. Teams finish editing the full episode, drop it into a folder, and ask a marketer to "find five clips" with zero context. By that point, everyone is tired and the episode has already shipped late.

[01:25] Maya (Host): So how do you change that inside a small production team?

[01:31] Daniel (Guest): We do a single structured transcript pass right after the rough cut. First, we pull a clean summary and three core takeaways so the whole team agrees on what the episode actually argued. That one step saves us hours because every title, caption, and clip hook flows from the same verified source instead of someone skimming memory.

[02:18] Daniel (Guest): The second rule is strict quote discipline. Never clean up a quote so heavily that it sounds like something the guest wouldn't actually say. Audiences notice when a quote feels synthetic, and guests hate being misquoted. Keep the wording exact, and only cut verbal stumbles if it doesn't alter meaning.

[03:05] Maya (Host): And for short-form video editors, what makes a clip worth cutting?

[03:12] Daniel (Guest): Look for self-contained tension—a clear claim paired with a specific example, ideally in forty-five to seventy seconds. You don't need explosive drama. You need a viewer who has never heard of your show to understand the setup in the first three seconds and feel rewarded by the takeaway at the end.`;
