import { AlertCircle, Database } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

interface DbSetupBannerProps {
  message?: string;
}

export function DbSetupBanner({ message }: DbSetupBannerProps) {
  return (
    <Card className="border-warning-border bg-warning-muted/60">
      <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-warning"
            aria-hidden="true"
          />
          <div className="text-xs leading-relaxed text-foreground">
            <p className="font-semibold">
              MongoDB Atlas is not configured on this server
            </p>
            <p className="mt-0.5 text-foreground-muted">
              {message ??
                "Copy .env.example to .env.local, set MONGODB_URI (and optional MONGODB_DB_NAME), then restart the server. CastCraft never fakes database saves."}
            </p>
          </div>
        </div>
        <Badge variant="warning" className="w-fit shrink-0">
          <Database className="h-3 w-3" aria-hidden="true" />
          Setup Required
        </Badge>
      </CardContent>
    </Card>
  );
}
