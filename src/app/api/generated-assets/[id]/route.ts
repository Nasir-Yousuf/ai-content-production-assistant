import { deleteGeneratedAsset } from "@/lib/db";
import { databaseErrorResponse, jsonOk } from "@/lib/http/api-helpers";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const result = await deleteGeneratedAsset(id);
    return jsonOk(result);
  } catch (error) {
    return databaseErrorResponse(error);
  }
}
