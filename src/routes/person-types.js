// ============================================
// Routes: Person Types
// ============================================

import { toShamsi } from "../date.js";
import {
  TAB_ICONS,
  TAB_COLORS,
  BASE_PERSON_TYPES,
} from "../config/constants.js";
import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handlePersonTypes(request, env, ctx, url) {
  // GET: لیست انواع شخص
  if (url.pathname === "/api/person-types" && request.method === "GET") {
    try {
      const parentGroup = url.searchParams.get("parent_group");
      const activeOnly = url.searchParams.get("active_only") !== "0";

      let query = "SELECT * FROM person_types WHERE 1=1";
      const params = [];

      if (parentGroup) {
        query += " AND parent_group = ?";
        params.push(parentGroup);
      }
      if (activeOnly) {
        query += " AND is_active = 1";
      }
      query += " ORDER BY sort_order, id";

      const items = await env.DB.prepare(query).bind(...params).all();
      return jsonOk(items.results);
    } catch (error) {
      return jsonError(error.message, 500);
    }
  }

  // POST: افزودن نوع شخص
  if (url.pathname === "/api/person-types" && request.method === "POST") {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const body = await request.json();
      const { label_fa, tab_group, sort_order } = body;

      if (!label_fa || !label_fa.trim()) {
        return jsonError("عنوان فارسی الزامی است", 400);
      }

      const validTabs = ["employee", "citizen", "legal", "foreigner"];
      const finalTab =
        tab_group && validTabs.includes(tab_group) ? tab_group : "employee";

      const icon = TAB_ICONS[finalTab] || "👤";
      const color = TAB_COLORS[finalTab] || "#667eea";

      const nowShamsi = toShamsi(new Date());

      // ۱) INSERT با کد موقت
      const tempCode = `tmp_${Date.now()}_${Math.random()
        .toString(36)
        .substring(2, 6)}`;
      const result = await env.DB.prepare(
        `INSERT INTO person_types
         (code, label_fa, label_en, color, icon, tab_group, sort_order, is_active, created_at_shamsi, updated_at_shamsi)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      )
        .bind(
          tempCode,
          label_fa.trim(),
          label_fa.trim(),
          color,
          icon,
          finalTab,
          parseInt(sort_order) || 0,
          nowShamsi,
          nowShamsi
        )
        .run();

      // ۲) UPDATE کد با id واقعی
      const newId = result.meta.last_row_id;
      const finalCode = `type_${newId}`;
      await env.DB.prepare(`UPDATE person_types SET code = ? WHERE id = ?`)
        .bind(finalCode, newId)
        .run();

      return jsonOk({ success: true, id: newId, code: finalCode, icon, color }, 201);
    } catch (error) {
      console.error("person-types POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  // PUT: ویرایش نوع شخص
  if (
    url.pathname.match(/^\/api\/person-types\/\d+$/) &&
    request.method === "PUT"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/").pop();
      const body = await request.json();
      const { label_fa, label_en, color, icon, sort_order, is_active } = body;

      if (!label_fa) {
        return jsonError("عنوان الزامی است", 400);
      }

      const nowShamsi = toShamsi(new Date());
      await env.DB.prepare(
        `UPDATE person_types SET label_fa = ?, label_en = ?, color = ?, icon = ?, sort_order = ?, is_active = ?, updated_at_shamsi = ? WHERE id = ?`
      )
        .bind(
          label_fa,
          label_en || null,
          color || "#667eea",
          icon || "👤",
          parseInt(sort_order) || 0,
          is_active ? 1 : 0,
          nowShamsi,
          id
        )
        .run();

      return jsonOk({ success: true });
    } catch (error) {
      return jsonError(error.message, 500);
    }
  }

  // DELETE: حذف نوع شخص
  if (
    url.pathname.match(/^\/api\/person-types\/\d+$/) &&
    request.method === "DELETE"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/").pop();
      const pt = await env.DB.prepare(
        "SELECT code, label_fa FROM person_types WHERE id = ?"
      )
        .bind(id)
        .first();

      if (!pt) {
        return jsonError("نوع شخص یافت نشد", 404);
      }

      if (BASE_PERSON_TYPES.includes(pt.code)) {
        return jsonError(
          "۴ نوع پایه (کارمند، شهروند، حقوقی، اتباع) قابل حذف نیستند. می‌توانید غیرفعالشان کنید.",
          400
        );
      }

      const used = await env.DB.prepare(
        "SELECT COUNT(*) as count FROM persons WHERE person_type = ?"
      )
        .bind(pt.code)
        .first();

      if (used.count > 0) {
        return jsonError(
          `این نوع شخص در ${used.count} رکورد استفاده شده و قابل حذف نیست. ابتدا آن‌ها را ویرایش کنید یا نوع را غیرفعال کنید.`,
          400
        );
      }

      await env.DB.prepare("DELETE FROM person_types WHERE id = ?")
        .bind(id)
        .run();

      return jsonOk({ success: true });
    } catch (error) {
      console.error("person-types DELETE error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}