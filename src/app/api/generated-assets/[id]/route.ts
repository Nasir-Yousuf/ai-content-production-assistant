import { AuthError, authErrorResponse, requireSession } from "@/lib/auth";
import { deleteGeneratedAsset } from "@/lib/db";
import { databaseErrorResponse, jsonOk } from "@/lib/http/api-helpers";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const session = await requireSession(request);
    const { id } = await context.params;
    const result = await deleteGeneratedAsset(id, undefined, session.id);
    return jsonOk(result);
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return databaseErrorResponse(error);
  }
}
