// ============================================
// Routes: Employees (اطلاعات استخدامی)
// ============================================

import { toShamsi } from "../date.js";
import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handleEmployees(request, env, ctx, url) {
  // ============================================
  // GET: اطلاعات استخدامی یک شخص
  // ============================================
  if (
    url.pathname.match(/^\/api\/employees\/\d+$/) &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const personId = url.pathname.split("/").pop();

      const employee = await env.DB.prepare(
        `SELECT * FROM employees WHERE person_id = ?`
      )
        .bind(personId)
        .first();

      const person = await env.DB.prepare(
        `SELECT * FROM persons WHERE id = ?`
      )
        .bind(personId)
        .first();

      if (!person) {
        return jsonError("شخص یافت نشد", 404);
      }

      return jsonOk({
        person: person,
        employee: employee || null,
      });
    } catch (error) {
      console.error("Employee GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // POST/PUT: ذخیره اطلاعات استخدامی
  // ============================================
  if (
    url.pathname.match(/^\/api\/employees\/\d+$/) &&
    (request.method === "POST" || request.method === "PUT")
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const personId = url.pathname.split("/").pop();
      const body = await request.json();

      // ============================================
      // چک دسترسی: مدیر یا صاحب پرونده
      // ============================================
      const isManager = ["admin", "manager"].includes(auth.userData.role);

      let isOwnProfile = false;
      if (!isManager) {
        const person = await env.DB.prepare(
          "SELECT user_id FROM persons WHERE id = ?"
        )
          .bind(personId)
          .first();

        isOwnProfile = person && person.user_id === auth.userData.userId;
      }

      if (!isManager && !isOwnProfile) {
        return jsonError("دسترسی غیرمجاز", 403);
      }

      // ============================================
      // برای کاربر عادی: فقط experience_description
      // ============================================
      let finalData = body;

      if (!isManager && isOwnProfile) {
        const current = await env.DB.prepare(
          "SELECT * FROM employees WHERE person_id = ?"
        )
          .bind(personId)
          .first();

        finalData = {
          ...(current || {}),
          experience_description: body.experience_description || null,
        };
      }

      const {
        contract_type,
        contract_start_shamsi,
        contract_end_shamsi,
        hire_date_shamsi,
        decree_type,
        employment_type,
        position,
        department,
        unit_start_shamsi,
        personnel_code,
        years_of_service,
        insurance_history_months,
        insurance_number,
        education_level,
        education_field,
        education_university,
        education_year_shamsi,
        specialties,
        experience_years,
        experience_description,
        birthday_shamsi,
        other_occasion_shamsi,
        other_occasion_title,
        notes,
      } = finalData;

      const nowShamsi = toShamsi(new Date());

      // چک وجود رکورد
      const existing = await env.DB.prepare(
        "SELECT person_id FROM employees WHERE person_id = ?"
      )
        .bind(personId)
        .first();

      if (existing) {
        // UPDATE
        await env.DB.prepare(
          `UPDATE employees SET
            contract_type = ?,
            contract_start_shamsi = ?,
            contract_end_shamsi = ?,
            hire_date_shamsi = ?,
            decree_type = ?,
            employment_type = ?,
            position = ?,
            department = ?,
            unit_start_shamsi = ?,
            personnel_code = ?,
            years_of_service = ?,
            insurance_history_months = ?,
            insurance_number = ?,
            education_level = ?,
            education_field = ?,
            education_university = ?,
            education_year_shamsi = ?,
            specialties = ?,
            experience_years = ?,
            experience_description = ?,
            birthday_shamsi = ?,
            other_occasion_shamsi = ?,
            other_occasion_title = ?,
            notes = ?,
            updated_at = CURRENT_TIMESTAMP,
            updated_at_shamsi = ?
          WHERE person_id = ?`
        )
          .bind(
            contract_type || null,
            contract_start_shamsi || null,
            contract_end_shamsi || null,
            hire_date_shamsi || null,
            decree_type || null,
            employment_type || null,
            position || null,
            department || null,
            unit_start_shamsi || null,
            personnel_code || null,
            years_of_service || 0,
            insurance_history_months || 0,
            insurance_number || null,
            education_level || null,
            education_field || null,
            education_university || null,
            education_year_shamsi || null,
            specialties ? JSON.stringify(specialties) : null,
            experience_years || 0,
            experience_description || null,
            birthday_shamsi || null,
            other_occasion_shamsi || null,
            other_occasion_title || null,
            notes || null,
            nowShamsi,
            personId
          )
          .run();
      } else {
        // INSERT
        await env.DB.prepare(
          `INSERT INTO employees (
            person_id, contract_type, contract_start_shamsi, contract_end_shamsi,
            hire_date_shamsi, decree_type, employment_type, position, department,
            unit_start_shamsi, personnel_code,
            years_of_service, insurance_history_months, insurance_number,
            education_level, education_field, education_university, education_year_shamsi,
            specialties, experience_years, experience_description,
            birthday_shamsi, other_occasion_shamsi, other_occasion_title,
            notes, created_at_shamsi, updated_at_shamsi
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            personId,
            contract_type || null,
            contract_start_shamsi || null,
            contract_end_shamsi || null,
            hire_date_shamsi || null,
            decree_type || null,
            employment_type || null,
            position || null,
            department || null,
            unit_start_shamsi || null,
            personnel_code || null,
            years_of_service || 0,
            insurance_history_months || 0,
            insurance_number || null,
            education_level || null,
            education_field || null,
            education_university || null,
            education_year_shamsi || null,
            specialties ? JSON.stringify(specialties) : null,
            experience_years || 0,
            experience_description || null,
            birthday_shamsi || null,
            other_occasion_shamsi || null,
            other_occasion_title || null,
            notes || null,
            nowShamsi,
            nowShamsi
          )
          .run();
      }

      return jsonOk({ success: true });
    } catch (error) {
      console.error("Employee POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // GET: وظایف یک کارمند
  // ============================================
  if (
    url.pathname.match(/^\/api\/employees\/\d+\/tasks$/) &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const personId = url.pathname.split("/")[3];

      const tasks = await env.DB.prepare(
        `SELECT * FROM employee_tasks WHERE person_id = ? ORDER BY id`
      )
        .bind(personId)
        .all();

      return jsonOk(tasks.results);
    } catch (error) {
      console.error("Tasks GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // POST: ذخیره وظایف یک کارمند
  // ============================================
  if (
    url.pathname.match(/^\/api\/employees\/\d+\/tasks$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const personId = url.pathname.split("/")[3];
      const { tasks } = await request.json();

      if (!Array.isArray(tasks)) {
        return jsonError("tasks باید آرایه باشد", 400);
      }

      const totalPercentage = tasks.reduce(
        (sum, t) => sum + (t.percentage || 0),
        0
      );
      if (totalPercentage > 100) {
        return jsonError(
          `جمع درصدها (${totalPercentage}) نباید از ۱۰۰ بیشتر باشد`,
          400
        );
      }

      const nowShamsi = toShamsi(new Date());

      await env.DB.prepare("DELETE FROM employee_tasks WHERE person_id = ?")
        .bind(personId)
        .run();

      for (const t of tasks) {
        if (!t.task_id || !t.task_type) continue;

        await env.DB.prepare(
          `INSERT INTO employee_tasks 
           (person_id, task_type, task_id, task_title, percentage, notes, created_at_shamsi, updated_at_shamsi)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            personId,
            t.task_type,
            t.task_id,
            t.task_title || null,
            t.percentage || 0,
            t.notes || null,
            nowShamsi,
            nowShamsi
          )
          .run();
      }

      return jsonOk({ success: true, total: totalPercentage });
    } catch (error) {
      console.error("Tasks POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // GET: جستجوی کارکنان
  // ============================================
  if (
    url.pathname === "/api/employees/search" &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const query = url.searchParams.get("q") || "";
      const limit = parseInt(url.searchParams.get("limit") || "20");

      if (!query || query.length < 2) {
        return jsonError("حداقل ۲ کاراکتر وارد کنید", 400);
      }

      const searchPattern = `%${query}%`;

      const employees = await env.DB.prepare(
        `SELECT DISTINCT p.id, p.code, p.full_name, p.national_id, p.mobile,
                (SELECT COUNT(*) FROM decrees d 
                 WHERE d.employee_person_id = p.id) as decrees_count
         FROM persons p
         WHERE p.person_type = 'employee' 
           AND p.level = 4
           AND p.is_active = 1
           AND (
             p.national_id LIKE ? 
             OR p.full_name LIKE ?
             OR p.code LIKE ?
           )
         ORDER BY p.full_name
         LIMIT ?`
      )
        .bind(searchPattern, searchPattern, searchPattern, limit)
        .all();

      return jsonOk({
        results: employees.results,
        count: employees.results.length,
      });
    } catch (error) {
      console.error("Employees search error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // GET: لیست کارکنان (برای dropdown)
  // ============================================
  if (url.pathname === "/api/employees/list" && request.method === "GET") {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const employees = await env.DB.prepare(
        `SELECT DISTINCT p.id, p.code, p.full_name, p.national_id, p.mobile,
                (SELECT COUNT(*) FROM decrees d WHERE d.employee_person_id = p.id AND d.status IN ('signed', 'active', 'issued')) as decrees_count
         FROM persons p
         INNER JOIN decrees d ON d.employee_person_id = p.id
         WHERE p.person_type = 'employee' AND p.is_active = 1
         ORDER BY p.full_name`
      ).all();

      return jsonOk(employees.results);
    } catch (error) {
      console.error("Employees list error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}