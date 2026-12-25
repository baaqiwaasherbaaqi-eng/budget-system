// ============================================
// Deductions (کسورات)
// ============================================

import { toShamsi } from "../../date.js";
import { requireAuth, jsonOk, jsonError } from "../../utils/auth-guard.js";

export async function handleDeductions(request, env, ctx, url) {
  // GET: لیست انواع کسورات
  if (url.pathname === "/api/deduction-types" && request.method === "GET") {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const items = await env.DB.prepare(
        "SELECT * FROM deduction_types WHERE is_active = 1 ORDER BY sort_order"
      ).all();

      return jsonOk(items.results);
    } catch (error) {
      console.error("Deduction types error:", error);
      return jsonError(error.message, 500);
    }
  }

  // GET: لیست کسورات یک کارمند
  if (
    url.pathname.match(/^\/api\/employees\/\d+\/deductions$/) &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const personId = url.pathname.split("/")[3];

      const ded = await env.DB.prepare(
        `SELECT ed.*, dt.title as type_title, dt.code as type_code, dt.category as type_category
         FROM employee_deductions ed
         LEFT JOIN deduction_types dt ON ed.deduction_type_id = dt.id
         WHERE ed.employee_person_id = ?
         ORDER BY ed.id DESC`
      )
        .bind(personId)
        .all();

      return jsonOk(ded.results);
    } catch (error) {
      console.error("Deductions GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // POST: افزودن/ویرایش کسور
  if (
    url.pathname.match(/^\/api\/employees\/\d+\/deductions$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const personId = url.pathname.split("/")[3];
      const body = await request.json();

      const {
        id,
        deduction_type_id,
        title,
        amount,
        start_date_shamsi,
        end_date_shamsi,
        remaining_count,
        notes,
      } = body;

      if (!title || !amount) {
        return jsonError("عنوان و مبلغ الزامی است", 400);
      }

      const nowShamsi = toShamsi(new Date());

      if (id) {
        await env.DB.prepare(
          `UPDATE employee_deductions SET
            deduction_type_id = ?,
            title = ?,
            amount = ?,
            start_date_shamsi = ?,
            end_date_shamsi = ?,
            remaining_count = ?,
            notes = ?,
            updated_at = CURRENT_TIMESTAMP,
            updated_at_shamsi = ?
          WHERE id = ? AND employee_person_id = ?`
        )
          .bind(
            deduction_type_id || null,
            title,
            amount,
            start_date_shamsi || null,
            end_date_shamsi || null,
            remaining_count || null,
            notes || null,
            nowShamsi,
            id,
            personId
          )
          .run();

        return jsonOk({ success: true, id: id });
      } else {
        const result = await env.DB.prepare(
          `INSERT INTO employee_deductions 
           (employee_person_id, deduction_type_id, title, amount,
            start_date_shamsi, end_date_shamsi, remaining_count,
            status, notes, created_at_shamsi, updated_at_shamsi)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`
        )
          .bind(
            personId,
            deduction_type_id || null,
            title,
            amount,
            start_date_shamsi || null,
            end_date_shamsi || null,
            remaining_count || null,
            notes || null,
            nowShamsi,
            nowShamsi
          )
          .run();

        return jsonOk({ success: true, id: result.meta.last_row_id }, 201);
      }
    } catch (error) {
      console.error("Deduction POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  // DELETE: حذف کسور
  if (
    url.pathname.match(/^\/api\/employee-deductions\/\d+$/) &&
    request.method === "DELETE"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/").pop();

      await env.DB.prepare("DELETE FROM employee_deductions WHERE id = ?")
        .bind(id)
        .run();

      return jsonOk({ success: true });
    } catch (error) {
      console.error("Deduction DELETE error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}