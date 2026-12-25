// ============================================
// Payroll Settings
// ============================================

import { requireAuth, jsonOk, jsonError } from "../../utils/auth-guard.js";
import { toShamsi } from "../../date.js";
export async function handlePayrollSettings(request, env, ctx, url) {
  // GET: تنظیمات محاسبات
  if (url.pathname === "/api/payroll-settings" && request.method === "GET") {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const fiscalYearId = url.searchParams.get("fiscal_year_id");

      let query = "SELECT * FROM payroll_settings WHERE 1=1";
      const params = [];

      if (fiscalYearId) {
        query += " AND (fiscal_year_id = ? OR fiscal_year_id IS NULL)";
        params.push(fiscalYearId);
      } else {
        query += " AND fiscal_year_id IS NULL";
      }

      query += " ORDER BY category, sort_order";

      const items = await env.DB.prepare(query).bind(...params).all();

      const grouped = {};
      items.results.forEach((item) => {
        if (!grouped[item.category]) {
          grouped[item.category] = [];
        }
        grouped[item.category].push(item);
      });

      return jsonOk({
        items: items.results,
        grouped: grouped,
      });
    } catch (error) {
      console.error("Payroll settings GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // PUT: آپدیت تنظیمات
  if (url.pathname === "/api/payroll-settings" && request.method === "PUT") {
    try {
      const auth = await requireAuth(request, env, ["admin"]);
      if (!auth.ok) return auth.response;

      const body = await request.json();
      const { settings, fiscal_year_id } = body;

      if (!Array.isArray(settings)) {
        return jsonError("settings باید آرایه باشد", 400);
      }

      const nowShamsi = toShamsi(new Date());

      for (const s of settings) {
        if (!s.setting_key) continue;

        const existing = await env.DB.prepare(
          `SELECT id FROM payroll_settings WHERE setting_key = ? AND (fiscal_year_id = ? OR (fiscal_year_id IS NULL AND ? IS NULL))`
        )
          .bind(
            s.setting_key,
            fiscal_year_id || null,
            fiscal_year_id || null
          )
          .first();

        if (existing) {
          await env.DB.prepare(
            `UPDATE payroll_settings SET setting_value = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`
          )
            .bind(s.setting_value || null, existing.id)
            .run();
        } else {
          await env.DB.prepare(
            `INSERT INTO payroll_settings (fiscal_year_id, setting_key, setting_value, setting_type, description, category, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
            .bind(
              fiscal_year_id || null,
              s.setting_key,
              s.setting_value || null,
              s.setting_type || "number",
              s.description || null,
              s.category || "general",
              s.sort_order || 0
            )
            .run();
        }
      }

      return jsonOk({ success: true });
    } catch (error) {
      console.error("Payroll settings PUT error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}