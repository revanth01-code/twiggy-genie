import { z } from "zod";
import { CommerceError } from "../common/errors.js";

export function mapMcpError(error: unknown) {
  if (error instanceof CommerceError) {
    return {
      isError: true,
      content: [{
        type: "text" as const,
        text: JSON.stringify(error.toResponse())
      }],
      structuredContent: {
        success: false,
        error: error.toResponse().error
      }
    };
  }
  if (error instanceof z.ZodError) {
    return {
      isError: true,
      content: [{
        type: "text" as const,
        text: JSON.stringify({
          error: { code: "VALIDATION_ERROR", message: "Invalid MCP tool arguments", issues: error.issues }
        })
      }],
      structuredContent: {
        success: false,
        error: { code: "VALIDATION_ERROR", message: "Invalid MCP tool arguments" }
      }
    };
  }
  if (error instanceof Object && "code" in error) {
    const code = (error as { code?: string }).code;
    if (code === "P2034") {
      return {
        isError: true,
        content: [{ type: "text" as const, text: JSON.stringify({
          error: { code: "VALIDATION_ERROR", message: "The order operation conflicted with a concurrent update; retry after viewing current cart or order state" }
        }) }],
        structuredContent: {
          success: false,
          error: { code: "VALIDATION_ERROR", message: "The order operation conflicted with a concurrent update" }
        }
      };
    }
    if (code === "P2028") {
      return {
        isError: true,
        content: [{ type: "text" as const, text: JSON.stringify({
          error: { code: "VALIDATION_ERROR", message: "The database operation timed out; retry only after verifying current cart or order state" }
        }) }],
        structuredContent: {
          success: false,
          error: { code: "VALIDATION_ERROR", message: "The database operation timed out" }
        }
      };
    }
  }
  return {
    isError: true,
    content: [{
      type: "text" as const,
      text: JSON.stringify({
        error: { code: "INTERNAL_ERROR", message: "The MCP operation could not be completed" }
      })
    }],
    structuredContent: {
      success: false,
      error: { code: "INTERNAL_ERROR", message: "The MCP operation could not be completed" }
    }
  };
}

export function mcpSuccess(structuredContent: Record<string, unknown>) {
  return {
    content: [{
      type: "text" as const,
      text: JSON.stringify(structuredContent)
    }],
    structuredContent
  };
}
