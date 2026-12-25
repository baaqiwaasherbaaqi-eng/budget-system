// ============================================
// Routes: Dependents (افراد تحت تکفل)
// ============================================

import { toShamsi } from "../date.js";
import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handleDependents(request, env, ctx, url) {
  // GET: افراد تحت تکفل یک کارمند
  if (
    url.pathname.match(/^\/api\/employees\/\d+\/dependents$/) &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const personId = url.pathname.split("/")[3];

      const deps = await env.DB.prepare(
        `SELECT * FROM dependents WHERE employee_person_id = ? ORDER BY id`
      )
        .bind(personId)
        .all();

      return jsonOk(deps.results);
    } catch (error) {
      console.error("Dependents GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // POST: افزودن/ویرایش فرد تحت تکفل
  if (
    url.pathname.match(/^\/api\/employees\/\d+\/dependents$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const personId = url.pathname.split("/")[3];
      const isManager = ["admin", "manager"].includes(auth.userData.role);

      // چک دسترسی: مدیر یا صاحب پرونده
      if (!isManager) {
        const person = await env.DB.prepare(
          "SELECT user_id FROM persons WHERE id = ?"
        )
          .bind(personId)
          .first();

        if (!person || person.user_id !== auth.userData.userId) {
          return jsonError(
            "شما فقط می‌توانید برای پرونده خودتان اضافه کنید",
            403
          );
        }
      }

      const body = await request.json();
      const {
        id,
        national_id,
        relation_type,
        first_name,
        last_name,
        full_name,
        father_name,
        id_number,
        birth_date_shamsi,
        gender,
        mobile,
        education_status,
        military_status,
        marital_status,
        marriage_date_shamsi,
        is_disabled,
        notes,
      } = body;

      const nowShamsi = toShamsi(new Date());
      const approvalStatus = isManager ? "approved" : "pending";

      // چک کد ملی تکراری
      if (national_id) {
        const existing = await env.DB.prepare(
          `SELECT id FROM dependents WHERE employee_person_id = ? AND national_id = ? AND id != ?`
        )
          .bind(personId, national_id, id || 0)
          .first();

        if (existing) {
          return jsonError("این کد ملی قبلاً برای این کارمند ثبت شده است", 400);
        }
      }

      if (id) {
        await env.DB.prepare(
          `UPDATE dependents SET
            national_id = ?, relation_type = ?,
            first_name = ?, last_name = ?, full_name = ?, father_name = ?,
            id_number = ?, birth_date_shamsi = ?, gender = ?, mobile = ?,
            education_status = ?, military_status = ?, marital_status = ?, marriage_date_shamsi = ?,
            is_disabled = ?, notes = ?,
            approval_status = CASE WHEN ? = 1 THEN approval_status ELSE 'pending' END,
            updated_at = CURRENT_TIMESTAMP, updated_at_shamsi = ?
          WHERE id = ? AND employee_person_id = ?`
        )
          .bind(
            national_id || null,
            relation_type,
            first_name || null,
            last_name || null,
            full_name,
            father_name || null,
            id_number || null,
            birth_date_shamsi || null,
            gender || null,
            mobile || null,
            education_status || null,
            military_status || null,
            marital_status || null,
            marriage_date_shamsi || null,
            is_disabled ? 1 : 0,
            notes || null,
            isManager ? 1 : 0,
            nowShamsi,
            id,
            personId
          )
          .run();

        return jsonOk({ success: true, id: id });
      } else {
        const result = await env.DB.prepare(
          `INSERT INTO dependents 
           (employee_person_id, national_id, relation_type, first_name, last_name, full_name,
            father_name, id_number, birth_date_shamsi, gender, mobile,
            education_status, military_status, marital_status, marriage_date_shamsi,
            is_disabled, notes, approval_status, created_by, created_at_shamsi, updated_at_shamsi)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            personId,
            national_id || null,
            relation_type,
            first_name || null,
            last_name || null,
            full_name,
            father_name || null,
            id_number || null,
            birth_date_shamsi || null,
            gender || null,
            mobile || null,
            education_status || null,
            military_status || null,
            marital_status || null,
            marriage_date_shamsi || null,
            is_disabled ? 1 : 0,
            notes || null,
            approvalStatus,
            auth.userData.userId,
            nowShamsi,
            nowShamsi
          )
          .run();

        return jsonOk(
          { success: true, id: result.meta.last_row_id },
          201
        );
      }
    } catch (error) {
      console.error("Dependent POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  // DELETE: حذف فرد تحت تکفل
  if (
    url.pathname.match(/^\/api\/dependents\/\d+$/) &&
    request.method === "DELETE"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const dependentId = url.pathname.split("/").pop();

      await env.DB.prepare("DELETE FROM dependents WHERE id = ?")
        .bind(dependentId)
        .run();

      return jsonOk({ success: true });
    } catch (error) {
      console.error("Dependent DELETE error:", error);
      return jsonError(error.message, 500);
    }
  }

  // PUT: تأیید یا رد فرد تحت تکفل
  if (
    url.pathname.match(/^\/api\/dependents\/\d+\/approve$/) &&
    request.method === "PUT"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const depId = url.pathname.split("/")[3];
      const body = await request.json();
      const { action, reason } = body;

      if (!["approve", "reject"].includes(action)) {
        return jsonError("action نامعتبر", 400);
      }

      const newStatus = action === "approve" ? "approved" : "rejected";

      const result = await env.DB.prepare(
        `UPDATE dependents 
         SET approval_status = ?, 
             approved_by = ?, 
             approved_at = CURRENT_TIMESTAMP, 
             rejection_reason = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
        .bind(
          newStatus,
          auth.userData.userId,
          action === "reject" ? reason || null : null,
          depId
        )
        .run();

      if (result.meta.changes === 0) {
        return jsonError("فرد تحت تکفل یافت نشد", 404);
      }

      return jsonOk({ success: true, status: newStatus });
    } catch (error) {
      console.error("Dependent approve error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}