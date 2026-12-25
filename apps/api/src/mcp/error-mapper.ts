import { z } from "zod";
import { CommerceError } from "../common/errors.js";

function failure(error: Record<string, unknown>) {
  return { ...mcpSuccess({ success: false, error }), isError: true };
}

export function mapMcpError(error: unknown) {
  if (error instanceof CommerceError) return failure(error.toResponse().error);
  if (error instanceof z.ZodError)
    return failure({
      code: "VALIDATION_ERROR",
      message: "Invalid MCP tool arguments",
      fields: error.issues.map((i) => i.path.join(".")),
    });
  if (
    error instanceof Object &&
    "code" in error &&
    (error.code === "P2034" || error.code === "P2028")
  )
    return failure({
      code: "VALIDATION_ERROR",
      message:
        "Database operation conflicted or timed out. Verify the current cart and orders before continuing.",
    });
  return failure({
    code: "INTERNAL_ERROR",
    message: "The MCP operation could not be completed",
  });
}

export function mcpSuccess(structuredContent: Record<string, unknown>) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(structuredContent),
      },
    ],
    structuredContent,
  };
}
