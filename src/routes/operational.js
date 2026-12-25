// ============================================
// Routes: Operational (طبقه‌بندی عملیاتی)
// ============================================

import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handleOperational(request, env, ctx, url) {
  // GET: لیست طبقه‌بندی عملیاتی
  if (url.pathname === "/api/operational-tree" && request.method === "GET") {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const items = await env.DB.prepare(
        `SELECT id, code, title, type, parent_id, level FROM base_data 
         WHERE section = 'operational' AND is_active = 1 
         ORDER BY code`
      ).all();

      return jsonOk(items.results);
    } catch (error) {
      console.error("Operational tree error:", error);
      return jsonError(error.message, 500);
    }
  }

  // GET: فرزندان یک گره
  if (
    url.pathname === "/api/operational-children" &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const parentId = url.searchParams.get("parent_id");

      let items;
      if (parentId === "null" || parentId === "" || parentId === null) {
        items = await env.DB.prepare(
          `SELECT id, code, title, type, level, parent_id 
           FROM base_data
           WHERE section = 'operational' 
             AND parent_id IS NULL 
             AND is_active = 1
           ORDER BY code`
        ).all();
      } else {
        items = await env.DB.prepare(
          `SELECT id, code, title, type, level, parent_id 
           FROM base_data
           WHERE section = 'operational' 
             AND parent_id = ? 
             AND is_active = 1
           ORDER BY code`
        )
          .bind(parentId)
          .all();
      }

      return jsonOk(items.results);
    } catch (error) {
      console.error("Operational children error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}