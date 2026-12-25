// ============================================
// Base Data: Next Code
// ============================================

import { generateNextCode } from "../../base-data.js";
import { jsonOk, jsonError } from "../../utils/auth-guard.js";

export async function handleBaseDataNextCode(request, env, ctx, url) {
  if (
    url.pathname === "/api/base-data/next-code" &&
    request.method === "GET"
  ) {
    try {
      const section = url.searchParams.get("section");
      const type = url.searchParams.get("type");
      const parentId = url.searchParams.get("parent_id");
      const digitCount = parseInt(
        url.searchParams.get("digit_count") || "3"
      );
      const prefix = url.searchParams.get("prefix");

      if (!section) {
        return jsonError("section الزامی است", 400);
      }

      const nextCode = await generateNextCode(env, {
        section,
        type,
        parent_id: parentId ? parseInt(parentId) : null,
        digit_count: digitCount,
        prefix,
      });

      return jsonOk({ next_code: nextCode });
    } catch (error) {
      return jsonError(error.message, 400);
    }
  }

  return null;
}