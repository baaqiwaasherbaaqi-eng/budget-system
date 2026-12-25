// ============================================
// Attendance (حضور و غیاب)
// ============================================

import { toShamsi } from "../../date.js";
import { requireAuth, jsonOk, jsonError } from "../../utils/auth-guard.js";

export async function handleAttendance(request, env, ctx, url) {
  // GET: لیست حضور و غیاب
  if (url.pathname === "/api/attendance" && request.method === "GET") {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const employeeId = url.searchParams.get("employee_person_id");
      const year = url.searchParams.get("year");
      const month = url.searchParams.get("month");

      let query = `SELECT a.*, p.full_name, p.code as person_code, p.national_id
                   FROM attendance a
                   LEFT JOIN persons p ON a.employee_person_id = p.id
                   WHERE 1=1`;
      const params = [];

      if (employeeId) {
        query += " AND a.employee_person_id = ?";
        params.push(employeeId);
      }
      if (year) {
        query += " AND a.period_year = ?";
        params.push(year);
      }
      if (month) {
        query += " AND a.period_month = ?";
        params.push(month);
      }

      query +=
        " ORDER BY a.period_year DESC, a.period_month DESC, a.id DESC LIMIT 200";

      const items = await env.DB.prepare(query).bind(...params).all();
      return jsonOk(items.results);
    } catch (error) {
      console.error("Attendance GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // GET: یک رکورد
  if (
    url.pathname.match(/^\/api\/attendance\/\d+$/) &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/").pop();

      const item = await env.DB.prepare(
        `SELECT a.*, p.full_name, p.code as person_code, p.national_id
         FROM attendance a
         LEFT JOIN persons p ON a.employee_person_id = p.id
         WHERE a.id = ?`
      )
        .bind(id)
        .first();

      if (!item) {
        return jsonError("رکورد یافت نشد", 404);
      }

      return jsonOk(item);
    } catch (error) {
      console.error("Attendance GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // POST: افزودن/ویرایش
  if (url.pathname === "/api/attendance" && request.method === "POST") {
    try {
      const auth = await requireAuth(request, env, [
        "admin",
        "manager",
        "expert",
      ]);
      if (!auth.ok) return auth.response;

      const body = await request.json();
      const {
        id,
        employee_person_id,
        period_year,
        period_month,
        working_days,
        absence_days,
        leave_days,
        sick_leave_days,
        overtime_hours,
        holiday_hours,
        nightshift_hours,
        mission_days_with_stay,
        mission_days_without_stay,
        notes,
      } = body;

      if (!employee_person_id || !period_year || !period_month) {
        return jsonError("اطلاعات ناقص", 400);
      }

      const nowShamsi = toShamsi(new Date());

      if (id) {
        await env.DB.prepare(
          `UPDATE attendance SET
            working_days = ?,
            absence_days = ?,
            leave_days = ?,
            sick_leave_days = ?,
            overtime_hours = ?,
            holiday_hours = ?,
            nightshift_hours = ?,
            mission_days_with_stay = ?,
            mission_days_without_stay = ?,
            notes = ?,
            updated_at = CURRENT_TIMESTAMP,
            updated_at_shamsi = ?
          WHERE id = ?`
        )
          .bind(
            working_days || 0,
            absence_days || 0,
            leave_days || 0,
            sick_leave_days || 0,
            overtime_hours || 0,
            holiday_hours || 0,
            nightshift_hours || 0,
            mission_days_with_stay || 0,
            mission_days_without_stay || 0,
            notes || null,
            nowShamsi,
            id
          )
          .run();

        return jsonOk({ success: true, id: id });
      } else {
        const result = await env.DB.prepare(
          `INSERT INTO attendance 
           (employee_person_id, period_year, period_month,
            working_days, absence_days, leave_days, sick_leave_days,
            overtime_hours, holiday_hours, nightshift_hours,
            mission_days_with_stay, mission_days_without_stay,
            status, notes, created_at_shamsi, updated_at_shamsi)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)`
        )
          .bind(
            employee_person_id,
            period_year,
            period_month,
            working_days || 0,
            absence_days || 0,
            leave_days || 0,
            sick_leave_days || 0,
            overtime_hours || 0,
            holiday_hours || 0,
            nightshift_hours || 0,
            mission_days_with_stay || 0,
            mission_days_without_stay || 0,
            notes || null,
            nowShamsi,
            nowShamsi
          )
          .run();

        return jsonOk({ success: true, id: result.meta.last_row_id }, 201);
      }
    } catch (error) {
      console.error("Attendance POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  // PUT: تأیید
  if (
    url.pathname.match(/^\/api\/attendance\/\d+\/approve$/) &&
    request.method === "PUT"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/")[3];
      const body = await request.json();
      const { approve_type, approved } = body;

      if (!["manager", "mayor"].includes(approve_type)) {
        return jsonError("نوع تأیید نامعتبر", 400);
      }

      const nowShamsi = toShamsi(new Date());

      if (approve_type === "manager") {
        await env.DB.prepare(
          `UPDATE attendance SET
            manager_approved = ?,
            manager_approved_by = ?,
            manager_approved_at = CURRENT_TIMESTAMP,
            status = ?,
            updated_at_shamsi = ?
          WHERE id = ?`
        )
          .bind(
            approved ? 1 : 0,
            auth.userData.userId,
            approved ? "manager_approved" : "rejected",
            nowShamsi,
            id
          )
          .run();
      } else {
        await env.DB.prepare(
          `UPDATE attendance SET
            mayor_approved = ?,
            mayor_approved_by = ?,
            mayor_approved_at = CURRENT_TIMESTAMP,
            status = ?,
            updated_at_shamsi = ?
          WHERE id = ?`
        )
          .bind(
            approved ? 1 : 0,
            auth.userData.userId,
            approved ? "mayor_approved" : "rejected",
            nowShamsi,
            id
          )
          .run();
      }

      return jsonOk({ success: true });
    } catch (error) {
      console.error("Attendance approve error:", error);
      return jsonError(error.message, 500);
    }
  }

  // DELETE: حذف
  if (
    url.pathname.match(/^\/api\/attendance\/\d+$/) &&
    request.method === "DELETE"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/").pop();

      await env.DB.prepare("DELETE FROM attendance WHERE id = ?")
        .bind(id)
        .run();

      return jsonOk({ success: true });
    } catch (error) {
      console.error("Attendance DELETE error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}