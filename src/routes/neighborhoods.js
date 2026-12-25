// ============================================
// Routes: Neighborhoods (محله‌ها)
// ============================================

import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handleNeighborhoods(request, env, ctx, url) {
  // GET: لیست همه محله‌ها
  if (url.pathname === "/api/neighborhoods" && request.method === "GET") {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const { results } = await env.DB.prepare(
        `SELECT * FROM neighborhoods ORDER BY sort_order ASC, title ASC`
      ).all();

      return jsonOk(results || []);
    } catch (error) {
      console.error("neighborhoods GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // GET: فقط محله‌های فعال
  if (url.pathname === "/api/neighborhoods/active" && request.method === "GET") {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const { results } = await env.DB.prepare(
        `SELECT id, title, code FROM neighborhoods 
         WHERE is_active = 1 
         ORDER BY sort_order ASC, title ASC`
      ).all();

      return jsonOk(results || []);
    } catch (error) {
      console.error("neighborhoods/active error:", error);
      return jsonError(error.message, 500);
    }
  }

  // PUT: مرتب‌سازی (باید قبل از :id بیاد)
  if (
    url.pathname === "/api/neighborhoods/reorder" &&
    request.method === "PUT"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const body = await request.json();
      const { items } = body;

      if (!Array.isArray(items)) {
        return jsonError("داده نامعتبر", 400);
      }

      const stmts = items.map((item) =>
        env.DB.prepare(
          `UPDATE neighborhoods SET sort_order = ? WHERE id = ?`
        ).bind(item.sort_order, item.id)
      );

      await env.DB.batch(stmts);

      return jsonOk({ success: true, message: "ترتیب ذخیره شد" });
    } catch (error) {
      console.error("neighborhoods reorder error:", error);
      return jsonError(error.message, 500);
    }
  }

  // POST: افزودن محله جدید
  if (url.pathname === "/api/neighborhoods" && request.method === "POST") {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const body = await request.json();
      const { title, code, description, sort_order } = body;

      if (!title || !title.trim()) {
        return jsonError("عنوان محله الزامی است", 400);
      }

      const exists = await env.DB.prepare(
        `SELECT id FROM neighborhoods WHERE title = ?`
      )
        .bind(title.trim())
        .first();

      if (exists) {
        return jsonError("این محله قبلاً ثبت شده است", 400);
      }

      const result = await env.DB.prepare(
        `INSERT INTO neighborhoods (title, code, description, sort_order, is_active)
         VALUES (?, ?, ?, ?, 1)`
      )
        .bind(
          title.trim(),
          code ? code.trim() : null,
          description ? description.trim() : null,
          sort_order || 0
        )
        .run();

      return jsonOk(
        {
          success: true,
          id: result.meta.last_row_id,
          message: "محله اضافه شد",
        },
        201
      );
    } catch (error) {
      console.error("neighborhoods POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  // PUT: ویرایش محله
  if (
    url.pathname.match(/^\/api\/neighborhoods\/\d+$/) &&
    request.method === "PUT"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const id = parseInt(url.pathname.split("/").pop());
      const body = await request.json();
      const { title, code, description, sort_order, is_active } = body;

      if (!title || !title.trim()) {
        return jsonError("عنوان محله الزامی است", 400);
      }

      const exists = await env.DB.prepare(
        `SELECT id FROM neighborhoods WHERE title = ? AND id != ?`
      )
        .bind(title.trim(), id)
        .first();

      if (exists) {
        return jsonError("این محله قبلاً ثبت شده است", 400);
      }

      await env.DB.prepare(
        `UPDATE neighborhoods 
         SET title = ?, code = ?, description = ?, sort_order = ?, 
             is_active = ?, updated_at = datetime('now')
         WHERE id = ?`
      )
        .bind(
          title.trim(),
          code ? code.trim() : null,
          description ? description.trim() : null,
          sort_order || 0,
          is_active === 0 ? 0 : 1,
          id
        )
        .run();

      return jsonOk({ success: true, message: "محله ویرایش شد" });
    } catch (error) {
      console.error("neighborhoods PUT error:", error);
      return jsonError(error.message, 500);
    }
  }

  // DELETE: حذف محله
  if (
    url.pathname.match(/^\/api\/neighborhoods\/\d+$/) &&
    request.method === "DELETE"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const id = parseInt(url.pathname.split("/").pop());

      const used = await env.DB.prepare(
        `SELECT COUNT(*) as cnt FROM budget_lines WHERE neighborhood = (
           SELECT title FROM neighborhoods WHERE id = ?
         )`
      )
        .bind(id)
        .first();

      if (used && used.cnt > 0) {
        return jsonError(
          `این محله در ${used.cnt} ردیف بودجه استفاده شده و قابل حذف نیست. می‌توانید آن را غیرفعال کنید.`,
          400
        );
      }

      await env.DB.prepare(`DELETE FROM neighborhoods WHERE id = ?`)
        .bind(id)
        .run();

      return jsonOk({ success: true, message: "محله حذف شد" });
    } catch (error) {
      console.error("neighborhoods DELETE error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}