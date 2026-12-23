import {
  CheckCircle2,
  Database,
  Lock,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { SectionHeader } from "@/components/ui/section-header";
import type { IntegrationReadiness } from "@/lib/config/env";

interface SettingsViewProps {
  readiness: IntegrationReadiness;
}

export function SettingsView({ readiness }: SettingsViewProps) {
  const configuredCount =
    Number(readiness.gemini.configured) + Number(readiness.mongodb.configured);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Settings"
        badge={
          <Badge variant={configuredCount === 2 ? "success" : "warning"}>
            {configuredCount}/2 Services Configured
          </Badge>
        }
        description="Read-only server environment readiness for Phase 2 integrations. Secret values are validated strictly on the server and never exposed to the browser."
      />

      {/* Server-side integration cards */}
      <div className="space-y-4">
        <SectionHeader
          title="Environment Readiness"
          description="Copy .env.example to .env.local and add credentials when starting Phase 2."
        />

        <div className="grid gap-5 lg:grid-cols-2">
          {/* Google Gemini */}
          <Card>
            <CardHeader>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-surface-muted text-foreground-muted">
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <CardTitle>Google Gemini API</CardTitle>
                    <p className="text-xs text-foreground-subtle">
                      Official @google/genai SDK
                    </p>
                  </div>
                </div>
                <Badge
                  variant={readiness.gemini.configured ? "success" : "neutral"}
                >
                  {readiness.gemini.configured ? (
                    <>
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      Configured
                    </>
                  ) : (
                    <>
                      <XCircle className="h-3 w-3" aria-hidden="true" />
                      Not set
                    </>
                  )}
                </Badge>
              </div>
              <CardDescription className="mt-2">
                Server client and generation service live in{" "}
                <code className="font-mono text-xs text-foreground">
                  src/lib/ai/
                </code>
                . Embeddings and RAG vector search are planned for a later phase.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="divide-y divide-border text-xs">
                <div className="flex items-center justify-between gap-4 py-2 first:pt-0">
                  <dt className="text-foreground-muted">API key variable</dt>
                  <dd className="font-mono text-foreground">GEMINI_API_KEY</dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-2">
                  <dt className="text-foreground-muted">Generation model</dt>
                  <dd className="font-mono text-foreground">
                    {readiness.gemini.model}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-2 last:pb-0">
                  <dt className="text-foreground-muted">Embedding model</dt>
                  <dd className="font-mono text-foreground">
                    {readiness.gemini.embeddingModel}
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>

          {/* MongoDB Atlas */}
          <Card>
            <CardHeader>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-surface-muted text-foreground-muted">
                    <Database className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <CardTitle>MongoDB Atlas</CardTitle>
                    <p className="text-xs text-foreground-subtle">
                      Database & Vector Search
                    </p>
                  </div>
                </div>
                <Badge
                  variant={readiness.mongodb.configured ? "success" : "neutral"}
                >
                  {readiness.mongodb.configured ? (
                    <>
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      Configured
                    </>
                  ) : (
                    <>
                      <XCircle className="h-3 w-3" aria-hidden="true" />
                      Not set
                    </>
                  )}
                </Badge>
              </div>
              <CardDescription className="mt-2">
                Pooled connection helper is prepared in{" "}
                <code className="font-mono text-xs text-foreground">
                  src/lib/db/mongodb.ts
                </code>
                . No queries run automatically during Phase 1.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="divide-y divide-border text-xs">
                <div className="flex items-center justify-between gap-4 py-2 first:pt-0">
                  <dt className="text-foreground-muted">URI variable</dt>
                  <dd className="font-mono text-foreground">MONGODB_URI</dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-2">
                  <dt className="text-foreground-muted">Database name</dt>
                  <dd className="font-mono text-foreground">
                    {readiness.mongodb.databaseName}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 py-2 last:pb-0">
                  <dt className="text-foreground-muted">Vector index</dt>
                  <dd className="font-mono text-foreground">
                    {readiness.mongodb.vectorIndexName}
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Security & auth status */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <ShieldCheck
                className="h-4 w-4 text-accent"
                aria-hidden="true"
              />
              <CardTitle>Security Boundaries</CardTitle>
            </div>
            <CardDescription>
              How server-only isolation is enforced in this foundation.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2.5 text-xs leading-relaxed text-foreground-muted">
              <li>
                <span className="font-medium text-foreground">
                  Build-time guard:
                </span>{" "}
                <code className="font-mono">env.ts</code>,{" "}
                <code className="font-mono">gemini.ts</code>, and{" "}
                <code className="font-mono">mongodb.ts</code> import{" "}
                <code className="font-mono">server-only</code> so client bundles
                cannot pull in secrets or drivers.
              </li>
              <li>
                <span className="font-medium text-foreground">
                  Boolean readiness only:
                </span>{" "}
                Both this page and{" "}
                <code className="font-mono">/api/health</code> return only
                configuration flags, never raw keys or connection strings.
              </li>
              <li>
                <span className="font-medium text-foreground">
                  Application URL:
                </span>{" "}
                <code className="font-mono text-foreground">
                  {readiness.appUrl}
                </code>
              </li>
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-success" aria-hidden="true" />
              <CardTitle>Authentication &amp; Tenant Isolation</CardTitle>
            </div>
            <CardDescription>
              Active across all protected routes and API endpoints.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-xs leading-relaxed text-foreground-muted">
              Users register and sign in with <code className="font-mono">scrypt</code>-hashed
              passwords. Sessions are random 256-bit tokens stored SHA-256 hashed in
              MongoDB with TTL expiry and issued via <code className="font-mono">HttpOnly</code>{" "}
              <code className="font-mono">SameSite=Lax</code> cookies. Every CRUD,
              embedding, vector search, RAG, and tool call filters by verified{" "}
              <code className="font-mono">ownerId</code>.
            </p>
            <div className="mt-4">
              <Badge variant="success">Enabled</Badge>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
