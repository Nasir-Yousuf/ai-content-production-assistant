"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Circle,
  FileText,
  Layers,
  Mic,
  Settings,
  Sparkles,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { SectionHeader } from "@/components/ui/section-header";
import { StatCard } from "@/components/ui/stat-card";
import { CONTENT_FORMAT_SPECS } from "@/features/generate/constants";
import type { IntegrationReadiness } from "@/lib/config/env";

interface OverviewDashboardProps {
  readiness: IntegrationReadiness;
}

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Add podcast & episode",
    description: "Register show metadata and episode details in MongoDB Atlas.",
    href: "/podcasts",
    cta: "My Podcasts",
    phase: "Active",
  },
  {
    step: "02",
    title: "Ingest & store transcript",
    description:
      "Paste or upload .txt, .srt, .vtt, or .json files with timestamps preserved.",
    href: "/transcripts",
    cta: "Transcript Library",
    phase: "Active",
  },
  {
    step: "03",
    title: "Generate & save assets",
    description:
      "Create summaries, YouTube titles, descriptions, captions, quotes, and clip ideas.",
    href: "/generate",
    cta: "Generate Content",
    phase: "Active",
  },
] as const;

const PHASE_CHECKLIST = [
  { label: "Next.js App Router, TypeScript & Tailwind CSS", done: true },
  { label: "Responsive SaaS shell and core routes", done: true },
  { label: "Server-only @google/genai client & Zod validation", done: true },
  { label: "Structured Gemini generation, prompts & streaming API", done: true },
  { label: "MongoDB Atlas CRUD for podcasts, episodes, transcripts & assets", done: true },
  { label: "Gemini embeddings & Atlas Vector Search semantic search", done: true },
  { label: "Grounded RAG transcript Q&A chat with citations", done: true },
  { label: "Controlled Gemini function calling & secure tool execution", done: true },
  { label: "Evaluation suite, observability telemetry & /monitoring view", done: true },
  { label: "Authentication, session revocation & multi-tenant ownerId isolation", done: true },
] as const;

export function OverviewDashboard({ readiness }: OverviewDashboardProps) {
  const [stats, setStats] = useState({
    podcasts: 0,
    episodes: 0,
    transcripts: 0,
    generatedAssets: 0,
  });

  useEffect(() => {
    if (!readiness.mongodb.configured) return;
    fetch("/api/overview", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json?.data) setStats(json.data);
      })
      .catch(() => {
        // Keep zero counts on unreachable DB.
      });
  }, [readiness.mongodb.configured]);

  const configuredServices =
    Number(readiness.gemini.configured) + Number(readiness.mongodb.configured);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Overview"
        badge={<Badge variant="success">Phase 8 Hardened</Badge>}
        description="Transform podcast transcripts into summaries, YouTube packaging, social captions, quotes, clip ideas, and searchable episode knowledge."
        actions={
          <>
            <ButtonLink href="/generate" variant="primary" size="md">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              Generate Content
            </ButtonLink>
            <ButtonLink href="/settings" variant="outline" size="md">
              <Settings className="h-4 w-4" aria-hidden="true" />
              Environment
            </ButtonLink>
          </>
        }
      />

      {/* Honest KPI overview */}
      <section aria-label="Workspace metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Podcasts"
          value={String(stats.podcasts)}
          meta={
            readiness.mongodb.configured
              ? `${stats.episodes} episodes stored`
              : "Configure MONGODB_URI to persist"
          }
          icon={Mic}
        />
        <StatCard
          label="Transcripts"
          value={String(stats.transcripts)}
          meta={
            readiness.mongodb.configured
              ? "Stored in MongoDB Atlas"
              : "Configure MONGODB_URI to persist"
          }
          icon={FileText}
        />
        <StatCard
          label="Saved Assets"
          value={String(stats.generatedAssets)}
          meta={`${CONTENT_FORMAT_SPECS.length} output formats supported`}
          icon={Layers}
          tone="accent"
        />
        <StatCard
          label="Services Configured"
          value={`${configuredServices}/2`}
          meta="Gemini API & MongoDB Atlas"
          icon={Settings}
          tone={configuredServices === 2 ? "success" : "warning"}
        />
      </section>

      {/* Production pipeline */}
      <section className="space-y-4">
        <SectionHeader
          title="Production Pipeline"
          description="How transcripts will flow through CastCraft once Phase 2 services are connected."
        />
        <div className="grid gap-4 md:grid-cols-3">
          {WORKFLOW_STEPS.map((item) => (
            <Card key={item.step} className="flex flex-col">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-accent">
                    STEP {item.step}
                  </span>
                  <Badge variant="outline">{item.phase}</Badge>
                </div>
                <CardTitle className="mt-2">{item.title}</CardTitle>
                <CardDescription>{item.description}</CardDescription>
              </CardHeader>
              <CardContent className="mt-auto pt-3">
                <Link
                  href={item.href}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground transition-colors hover:text-accent"
                >
                  Open {item.cta}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {/* Architecture readiness & format summary */}
      <section className="grid gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Supported Content Outputs</CardTitle>
            <CardDescription>
              Structured deliverables defined for podcast creators, video
              editors, and content marketers.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {CONTENT_FORMAT_SPECS.map((format) => (
                <Link
                  key={format.id}
                  href="/generate"
                  className="group rounded-lg border border-border bg-surface-muted/40 p-3 transition-colors hover:border-border-strong hover:bg-surface-muted"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      {format.title}
                    </span>
                    <ArrowRight
                      className="h-3.5 w-3.5 text-foreground-subtle transition-colors group-hover:text-accent"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-foreground-muted line-clamp-2">
                    {format.targetUsers}
                  </p>
                </Link>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>Platform Status Checklist</CardTitle>
            <CardDescription>
              Current implementation status with no placeholder workflows.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2.5">
              {PHASE_CHECKLIST.map((item) => (
                <li
                  key={item.label}
                  className="flex items-start gap-2.5 text-xs leading-relaxed"
                >
                  {item.done ? (
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-success"
                      aria-hidden="true"
                    />
                  ) : (
                    <Circle
                      className="mt-0.5 h-4 w-4 shrink-0 text-border-strong"
                      aria-hidden="true"
                    />
                  )}
                  <span
                    className={
                      item.done
                        ? "text-foreground"
                        : "text-foreground-subtle"
                    }
                  >
                    {item.label}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
