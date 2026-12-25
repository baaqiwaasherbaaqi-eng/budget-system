// ============================================
// Routes: Decrees (احکام کارگزینی)
// ============================================

import { toShamsi } from "../date.js";
import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handleDecrees(request, env, ctx, url) {
  // POST: امضای مدیر
  if (
    url.pathname.match(/^\/api\/decrees\/\d+\/sign-manager$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const decreeId = url.pathname.split("/")[3];

      await env.DB.prepare(
        `UPDATE decrees SET signed_by_manager = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`
      )
        .bind(decreeId)
        .run();

      return jsonOk({ success: true });
    } catch (error) {
      return jsonError(error.message, 500);
    }
  }

  // POST: امضای شهردار
  if (
    url.pathname.match(/^\/api\/decrees\/\d+\/sign-mayor$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin"]);
      if (!auth.ok) return auth.response;

      const decreeId = url.pathname.split("/")[3];

      await env.DB.prepare(
        `UPDATE decrees SET signed_by_mayor = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`
      )
        .bind(decreeId)
        .run();

      return jsonOk({ success: true });
    } catch (error) {
      return jsonError(error.message, 500);
    }
  }

  // GET: آیتم‌های حقوق بر اساس نوع حکم
  if (url.pathname === "/api/decree-items" && request.method === "GET") {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const decreeType = url.searchParams.get("decree_type");

      if (!decreeType) {
        return jsonError("decree_type الزامی است", 400);
      }

      const items = await env.DB.prepare(
        `SELECT * FROM decree_items WHERE decree_type = ? AND is_active = 1 ORDER BY sort_order`
      )
        .bind(decreeType)
        .all();

      return jsonOk(items.results);
    } catch (error) {
      console.error("Decree items error:", error);
      return jsonError(error.message, 500);
    }
  }

  // GET: لیست احکام یک کارمند
  if (
    url.pathname.match(/^\/api\/employees\/\d+\/decrees$/) &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const personId = url.pathname.split("/")[3];

      const decrees = await env.DB.prepare(
        `SELECT * FROM decrees WHERE employee_person_id = ? ORDER BY id DESC`
      )
        .bind(personId)
        .all();

      return jsonOk(decrees.results);
    } catch (error) {
      console.error("Decrees GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // GET: یک حکم خاص
  if (
    url.pathname.match(/^\/api\/decrees\/\d+$/) &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const decreeId = url.pathname.split("/").pop();

      const decree = await env.DB.prepare(
        `SELECT * FROM decrees WHERE id = ?`
      )
        .bind(decreeId)
        .first();

      if (!decree) {
        return jsonError("حکم یافت نشد", 404);
      }

      if (decree.items) {
        try {
          decree.items_parsed = JSON.parse(decree.items);
        } catch (e) {
          decree.items_parsed = [];
        }
      }

      return jsonOk(decree);
    } catch (error) {
      console.error("Decree GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // POST: افزودن/ویرایش حکم
  if (
    url.pathname.match(/^\/api\/employees\/\d+\/decrees$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const personId = url.pathname.split("/")[3];
      const body = await request.json();

      const {
        id,
        decree_type,
        decree_number,
        decree_date_shamsi,
        execution_date_shamsi,
        contract_start_shamsi,
        contract_end_shamsi,
        description,
        organization_unit,
        service_location,
        position_title,
        job_group,
        job_rank,
        job_class,
        employment_type,
        employment_duration,
        person_first_name,
        person_last_name,
        person_father_name,
        person_national_id,
        person_id_number,
        person_birth_date_shamsi,
        person_birth_place,
        person_education_level,
        person_education_field,
        person_marital_status,
        person_children_count,
        person_military_status,
        person_employment_date_shamsi,
        service_history_years,
        service_history_months,
        service_history_days,
        experience_years,
        experience_months,
        experience_days,
        items,
        total_amount,
        total_in_words,
        extra_data,
        notes,
      } = body;

      if (!decree_type) {
        return jsonError("نوع حکم الزامی است", 400);
      }

      const nowShamsi = toShamsi(new Date());
      const itemsJson = items ? JSON.stringify(items) : null;

      if (id) {
        // UPDATE
        const result = await env.DB.prepare(
          `UPDATE decrees SET
            decree_type = ?,
            decree_number = ?,
            decree_date_shamsi = ?,
            execution_date_shamsi = ?,
            contract_start_shamsi = ?,
            contract_end_shamsi = ?,
            description = ?,
            organization_unit = ?,
            service_location = ?,
            position_title = ?,
            job_group = ?,
            job_rank = ?,
            job_class = ?,
            employment_type = ?,
            employment_duration = ?,
            person_first_name = ?,
            person_last_name = ?,
            person_father_name = ?,
            person_national_id = ?,
            person_id_number = ?,
            person_birth_date_shamsi = ?,
            person_birth_place = ?,
            person_education_level = ?,
            person_education_field = ?,
            person_marital_status = ?,
            person_children_count = ?,
            person_military_status = ?,
            person_employment_date_shamsi = ?,
            service_history_years = ?,
            service_history_months = ?,
            service_history_days = ?,
            experience_years = ?,
            experience_months = ?,
            experience_days = ?,
            items = ?,
            total_amount = ?,
            total_in_words = ?,
            extra_data = ?,
            notes = ?,
            updated_at = CURRENT_TIMESTAMP,
            updated_at_shamsi = ?
          WHERE id = ? AND employee_person_id = ?`
        )
          .bind(
            decree_type,
            decree_number || null,
            decree_date_shamsi || null,
            execution_date_shamsi || null,
            contract_start_shamsi || null,
            contract_end_shamsi || null,
            description || null,
            organization_unit || null,
            service_location || null,
            position_title || null,
            job_group || null,
            job_rank || null,
            job_class || null,
            employment_type || null,
            employment_duration || null,
            person_first_name || null,
            person_last_name || null,
            person_father_name || null,
            person_national_id || null,
            person_id_number || null,
            person_birth_date_shamsi || null,
            person_birth_place || null,
            person_education_level || null,
            person_education_field || null,
            person_marital_status || null,
            person_children_count || 0,
            person_military_status || null,
            person_employment_date_shamsi || null,
            service_history_years || 0,
            service_history_months || 0,
            service_history_days || 0,
            experience_years || 0,
            experience_months || 0,
            experience_days || 0,
            itemsJson,
            total_amount || 0,
            total_in_words || null,
            extra_data ? JSON.stringify(extra_data) : null,
            notes || null,
            nowShamsi,
            id,
            personId
          )
          .run();

        // BUG FIX: چک تغییرات
        if (result.meta.changes === 0) {
          return jsonError("حکم یافت نشد یا متعلق به این شخص نیست", 404);
        }

        return jsonOk({ success: true, id: id });
      } else {
        // INSERT
        const result = await env.DB.prepare(
          `INSERT INTO decrees (
            employee_person_id, decree_type, decree_number, decree_date_shamsi,
            execution_date_shamsi, contract_start_shamsi, contract_end_shamsi,
            description, organization_unit, service_location, position_title,
            job_group, job_rank, job_class, employment_type, employment_duration,
            person_first_name, person_last_name, person_father_name, person_national_id,
            person_id_number, person_birth_date_shamsi, person_birth_place,
            person_education_level, person_education_field, person_marital_status,
            person_children_count, person_military_status, person_employment_date_shamsi,
            service_history_years, service_history_months, service_history_days,
            experience_years, experience_months, experience_days,
            items, total_amount, total_in_words, extra_data, notes,
            created_at_shamsi, updated_at_shamsi
          ) VALUES (
            ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
          )`
        )
          .bind(
            personId,
            decree_type,
            decree_number || null,
            decree_date_shamsi || null,
            execution_date_shamsi || null,
            contract_start_shamsi || null,
            contract_end_shamsi || null,
            description || null,
            organization_unit || null,
            service_location || null,
            position_title || null,
            job_group || null,
            job_rank || null,
            job_class || null,
            employment_type || null,
            employment_duration || null,
            person_first_name || null,
            person_last_name || null,
            person_father_name || null,
            person_national_id || null,
            person_id_number || null,
            person_birth_date_shamsi || null,
            person_birth_place || null,
            person_education_level || null,
            person_education_field || null,
            person_marital_status || null,
            person_children_count || 0,
            person_military_status || null,
            person_employment_date_shamsi || null,
            service_history_years || 0,
            service_history_months || 0,
            service_history_days || 0,
            experience_years || 0,
            experience_months || 0,
            experience_days || 0,
            itemsJson,
            total_amount || 0,
            total_in_words || null,
            extra_data ? JSON.stringify(extra_data) : null,
            notes || null,
            nowShamsi,
            nowShamsi
          )
          .run();

        return jsonOk({ success: true, id: result.meta.last_row_id }, 201);
      }
    } catch (error) {
      console.error("Decree POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  // DELETE: حذف حکم
  if (
    url.pathname.match(/^\/api\/decrees\/\d+$/) &&
    request.method === "DELETE"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const decreeId = url.pathname.split("/").pop();

      await env.DB.prepare("DELETE FROM decrees WHERE id = ?")
        .bind(decreeId)
        .run();

      return jsonOk({ success: true });
    } catch (error) {
      console.error("Decree DELETE error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}