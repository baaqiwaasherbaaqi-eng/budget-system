// ============================================
// Payroll Items (آیتم‌های حقوق)
// ============================================

import { requireAuth, jsonOk, jsonError } from "../../utils/auth-guard.js";

export async function handlePayrollItems(request, env, ctx, url) {
  // GET: لیست آیتم‌های حقوق
  if (url.pathname === "/api/payroll-items" && request.method === "GET") {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const items = await env.DB.prepare(
        "SELECT * FROM payroll_items WHERE is_active = 1 ORDER BY sort_order"
      ).all();

      return jsonOk(items.results);
    } catch (error) {
      console.error("Payroll items GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // PUT: آپدیت آیتم حقوقی
  if (
    url.pathname.match(/^\/api\/payroll-items\/\d+$/) &&
    request.method === "PUT"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin"]);
      if (!auth.ok) return auth.response;

      const itemId = url.pathname.split("/").pop();
      const body = await request.json();

      const {
        title,
        category,
        calc_type,
        default_formula,
        is_insurance_subject,
        is_tax_subject,
        is_overtime_subject,
        is_holiday_subject,
        is_nightshift_subject,
        is_mission_subject,
        is_family_allowance_subject,
        is_child_allowance_subject,
        is_active,
        sort_order,
        notes,
      } = body;

      await env.DB.prepare(
        `UPDATE payroll_items SET
          title = ?,
          category = ?,
          calc_type = ?,
          default_formula = ?,
          is_insurance_subject = ?,
          is_tax_subject = ?,
          is_overtime_subject = ?,
          is_holiday_subject = ?,
          is_nightshift_subject = ?,
          is_mission_subject = ?,
          is_family_allowance_subject = ?,
          is_child_allowance_subject = ?,
          is_active = ?,
          sort_order = ?,
          notes = ?,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?`
      )
        .bind(
          title,
          category || null,
          calc_type || "fixed",
          default_formula || null,
          is_insurance_subject ? 1 : 0,
          is_tax_subject ? 1 : 0,
          is_overtime_subject ? 1 : 0,
          is_holiday_subject ? 1 : 0,
          is_nightshift_subject ? 1 : 0,
          is_mission_subject ? 1 : 0,
          is_family_allowance_subject ? 1 : 0,
          is_child_allowance_subject ? 1 : 0,
          is_active !== undefined ? (is_active ? 1 : 0) : 1,
          sort_order || 0,
          notes || null,
          itemId
        )
        .run();

      return jsonOk({ success: true });
    } catch (error) {
      console.error("Payroll item PUT error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}