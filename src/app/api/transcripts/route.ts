import { AuthError, authErrorResponse, requireSession } from "@/lib/auth";
import { DatabaseError, listTranscripts, upsertTranscript } from "@/lib/db";
import {
  databaseErrorResponse,
  jsonOk,
  readBoundedJson,
  validateWithZod,
} from "@/lib/http/api-helpers";
import {
  TranscriptFileValidationError,
  validateUploadedTranscriptFile,
} from "@/lib/transcripts/parse";
import {
  createTranscriptSchema,
  TRANSCRIPT_MAX_FILE_BYTES,
} from "@/lib/validation";

export async function GET(request: Request) {
  try {
    const session = await requireSession(request);
    const { searchParams } = new URL(request.url);
    const episodeId = searchParams.get("episodeId") || undefined;
    const podcastId = searchParams.get("podcastId") || undefined;
    const transcripts = await listTranscripts({
      episodeId,
      podcastId,
      ownerId: session.id,
    });
    return jsonOk(transcripts);
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return databaseErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = await requireSession(request);
    const contentType = (request.headers.get("content-type") ?? "").toLowerCase();

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const episodeId = String(formData.get("episodeId") ?? "").trim();
      const language = String(formData.get("language") ?? "en").trim() || "en";
      const fileEntry = formData.get("file");

      if (!(fileEntry instanceof File)) {
        throw new DatabaseError({
          code: "INVALID_INPUT",
          status: 400,
          message: "Please attach a transcript file (.txt, .srt, .vtt, or .json).",
        });
      }

      if (fileEntry.size > TRANSCRIPT_MAX_FILE_BYTES) {
        throw new DatabaseError({
          code: "PAYLOAD_TOO_LARGE",
          status: 413,
          message: "Uploaded file exceeds the 2 MB maximum size.",
        });
      }

      let validatedFile;
      try {
        validatedFile = await validateUploadedTranscriptFile(fileEntry);
      } catch (err) {
        if (err instanceof TranscriptFileValidationError) {
          throw new DatabaseError({
            code: "INVALID_INPUT",
            status: 400,
            message: err.message,
          });
        }
        throw err;
      }

      const input = validateWithZod(createTranscriptSchema, {
        episodeId,
        sourceFormat: validatedFile.sourceFormat,
        originalFilename: validatedFile.originalFilename,
        rawText: validatedFile.rawText,
        language,
      });

      const { transcript, created } = await upsertTranscript(
        input,
        undefined,
        session.id
      );
      return jsonOk(transcript, created ? 201 : 200);
    }

    const raw = await readBoundedJson(request, TRANSCRIPT_MAX_FILE_BYTES);
    const input = validateWithZod(createTranscriptSchema, raw);
    const { transcript, created } = await upsertTranscript(
      input,
      undefined,
      session.id
    );
    return jsonOk(transcript, created ? 201 : 200);
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return databaseErrorResponse(error);
  }
}
