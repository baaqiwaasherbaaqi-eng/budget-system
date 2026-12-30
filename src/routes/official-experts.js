// ============================================
// Routes: Official Experts (کارشناسان رسمی دادگستری)
// ============================================

import { toShamsi } from "../date.js";
import { logAction } from "../middleware/logger.js";
import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handleOfficialExperts(request, env, ctx, url) {
  // GET: لیست کارشناسان
  if (url.pathname === "/api/official-experts" && request.method === "GET") {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const items = await env.DB.prepare(
        "SELECT * FROM official_experts ORDER BY id DESC"
      ).all();

      return jsonOk(items.results);
    } catch (error) {
      console.error("official-experts GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // GET: یک کارشناس
  if (
    url.pathname.match(/^\/api\/official-experts\/\d+$/) &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/").pop();

      const item = await env.DB.prepare(
        "SELECT * FROM official_experts WHERE id = ?"
      )
        .bind(id)
        .first();

      if (!item) return jsonError("کارشناس یافت نشد", 404);

      return jsonOk(item);
    } catch (error) {
      console.error("official-experts GET one error:", error);
      return jsonError(error.message, 500);
    }
  }

  // POST: افزودن کارشناس
  if (url.pathname === "/api/official-experts" && request.method === "POST") {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const body = await request.json();

      if (!body.full_name) {
        return jsonError("نام و نام خانوادگی الزامی است", 400);
      }

      const nowShamsi = toShamsi(new Date());

      const result = await env.DB.prepare(
        `INSERT INTO official_experts 
         (full_name, national_id, mobile, phone, address, specialty, license_number, is_active, notes, created_at_shamsi, updated_at_shamsi)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          body.full_name,
          body.national_id || null,
          body.mobile || null,
          body.phone || null,
          body.address || null,
          body.specialty || null,
          body.license_number || null,
          body.is_active !== false ? 1 : 0,
          body.notes || null,
          nowShamsi,
          nowShamsi
        )
        .run();

      ctx.waitUntil(
        logAction(
          env,
          request,
          auth.userData,
          "official_expert_created",
          "official_experts",
          result.meta.last_row_id,
          { full_name: body.full_name }
        )
      );

      return jsonOk({ success: true, id: result.meta.last_row_id }, 201);
    } catch (error) {
      console.error("official-experts POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  // PUT: ویرایش کارشناس
  if (
    url.pathname.match(/^\/api\/official-experts\/\d+$/) &&
    request.method === "PUT"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/").pop();
      const body = await request.json();

      const nowShamsi = toShamsi(new Date());

      const fields = [];
      const values = [];

      const updatable = [
        "full_name", "national_id", "mobile", "phone", "address",
        "specialty", "license_number", "is_active", "notes",
      ];

      for (const key of updatable) {
        if (body[key] !== undefined) {
          fields.push(`${key} = ?`);
          values.push(key === "is_active" ? (body[key] ? 1 : 0) : body[key]);
        }
      }

      if (fields.length === 0) {
        return jsonError("داده‌ای برای به‌روزرسانی نیست", 400);
      }

      fields.push("updated_at_shamsi = ?");
      values.push(nowShamsi);
      values.push(id);

      await env.DB.prepare(
        `UPDATE official_experts SET ${fields.join(", ")} WHERE id = ?`
      )
        .bind(...values)
        .run();

      return jsonOk({ success: true });
    } catch (error) {
      console.error("official-experts PUT error:", error);
      return jsonError(error.message, 500);
    }
  }

  // DELETE: حذف کارشناس
  if (
    url.pathname.match(/^\/api\/official-experts\/\d+$/) &&
    request.method === "DELETE"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/").pop();

      // چک: کارشناس توی پرونده‌ها استفاده شده؟
      const used = await env.DB.prepare(
        "SELECT COUNT(*) as count FROM acquisition_cases WHERE expert_id = ?"
      )
        .bind(id)
        .first();

      if (used.count > 0) {
        return jsonError(
          `این کارشناس در ${used.count} پرونده استفاده شده و قابل حذف نیست. می‌توانید غیرفعالش کنید.`,
          400
        );
      }

      await env.DB.prepare("DELETE FROM official_experts WHERE id = ?")
        .bind(id)
        .run();

      return jsonOk({ success: true });
    } catch (error) {
      console.error("official-experts DELETE error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}