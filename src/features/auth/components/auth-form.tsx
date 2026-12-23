"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AlertCircle, AudioLines, Loader2, LogIn, UserPlus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

interface AuthFormProps {
  mode: "login" | "register";
}

function getSafeRedirectPath(): string {
  if (typeof window === "undefined") return "/";
  const next = new URLSearchParams(window.location.search).get("next");
  if (!next || !next.startsWith("/") || next.startsWith("//")) {
    return "/";
  }
  return next;
}

export function AuthForm({ mode }: AuthFormProps) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<string[]>([]);

  const isRegister = mode === "register";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setIssues([]);

    try {
      const endpoint = isRegister ? "/api/auth/register" : "/api/auth/login";
      const payload = isRegister
        ? { name: name.trim(), email: email.trim(), password }
        : { email: email.trim(), password };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);

      if (!res.ok) {
        setError(
          json?.error?.message ??
            (isRegister ? "Registration failed." : "Sign in failed.")
        );
        if (Array.isArray(json?.error?.issues)) {
          setIssues(json.error.issues);
        }
        return;
      }

      const target = getSafeRedirectPath();
      router.push(target);
      router.refresh();
    } catch {
      setError("Network error. Please check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[70vh] w-full max-w-md flex-col justify-center">
      <div className="mb-6 flex flex-col items-center text-center">
        <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-white">
          <AudioLines className="h-5 w-5" aria-hidden="true" />
        </span>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          {isRegister ? "Create your CastCraft account" : "Sign in to CastCraft"}
        </h1>
        <p className="mt-1 text-sm text-foreground-muted">
          {isRegister
            ? "Your podcasts, transcripts, and AI assets are scoped strictly to your account."
            : "Access your private podcast workspace, transcripts, and AI tools."}
        </p>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            {isRegister ? "Register" : "Account Login"}
          </CardTitle>
          <CardDescription>
            {isRegister
              ? "Password must be 10+ characters with at least one letter and one number."
              : "Sessions use secure HttpOnly SameSite cookies stored hashed in MongoDB."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {error ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-danger-border bg-danger-muted px-3 py-2.5 text-xs text-danger"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <div>
                  <p>{error}</p>
                  {issues.length > 0 ? (
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      {issues.map((issue) => (
                        <li key={issue}>{issue}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </div>
            ) : null}

            {isRegister ? (
              <div>
                <label
                  htmlFor="auth-name"
                  className="mb-1 block text-xs font-medium text-foreground"
                >
                  Full name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Maya Lin"
                  className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
                />
              </div>
            ) : null}

            <div>
              <label
                htmlFor="auth-email"
                className="mb-1 block text-xs font-medium text-foreground"
              >
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="mb-1 block text-xs font-medium text-foreground"
              >
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={isRegister ? 10 : 1}
                maxLength={128}
                autoComplete={isRegister ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isRegister ? "At least 10 characters" : "••••••••••"}
                className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
              />
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={submitting}
              className="w-full"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  {isRegister ? "Creating account..." : "Signing in..."}
                </>
              ) : isRegister ? (
                <>
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  Create Account
                </>
              ) : (
                <>
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  Sign In
                </>
              )}
            </Button>
          </form>

          <p className="mt-4 text-center text-xs text-foreground-muted">
            {isRegister ? (
              <>
                Already have an account?{" "}
                <Link href="/login" className="font-semibold text-accent hover:underline">
                  Sign in
                </Link>
              </>
            ) : (
              <>
                New to CastCraft?{" "}
                <Link href="/register" className="font-semibold text-accent hover:underline">
                  Create an account
                </Link>
              </>
            )}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
