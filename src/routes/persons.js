// ============================================
// Routes: Persons (اشخاص)
// ============================================

import { toShamsi } from "../date.js";
import { generatePersonCode, buildTree } from "../base-data.js";
import { logAction } from "../middleware/logger.js";
import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handlePersons(request, env, ctx, url) {
  // ============================================
  // GET: لیست اشخاص
  // ============================================
  if (url.pathname === "/api/persons" && request.method === "GET") {
    const personType = url.searchParams.get("person_type");
    const parentId = url.searchParams.get("parent_id");
    const isActive = url.searchParams.get("is_active");

    let query = "SELECT * FROM persons WHERE 1=1";
    const params = [];

    if (personType) {
      query += " AND person_type = ?";
      params.push(personType);
    }
    if (parentId === "null") {
      query += " AND parent_id IS NULL";
    } else if (parentId) {
      query += " AND parent_id = ?";
      params.push(parentId);
    }
    if (isActive !== null && isActive !== undefined && isActive !== "") {
      query += " AND is_active = ?";
      params.push(isActive === "1" || isActive === "true" ? 1 : 0);
    }

    query += " ORDER BY sort_order, code";

    const items = await env.DB.prepare(query).bind(...params).all();
    return jsonOk(items.results);
  }

  // ============================================
  // GET: درخت اشخاص
  // ============================================
  if (url.pathname === "/api/persons/tree" && request.method === "GET") {
    const personType = url.searchParams.get("person_type");

    let query = "SELECT * FROM persons WHERE is_active = 1";
    const params = [];

    if (personType) {
      query += " AND person_type = ?";
      params.push(personType);
    }

    query += " ORDER BY sort_order, code";

    const items = await env.DB.prepare(query).bind(...params).all();
    const tree = buildTree(items.results);

    return jsonOk(tree);
  }

  // ============================================
  // GET: کد بعدی
  // ============================================
  if (url.pathname === "/api/persons/next-code" && request.method === "GET") {
    try {
      const personType = url.searchParams.get("person_type");
      const parentId = url.searchParams.get("parent_id");

      const nextCode = await generatePersonCode(env, {
        person_type: personType,
        parent_id: parentId ? parseInt(parentId) : null,
      });

      return jsonOk({ next_code: nextCode });
    } catch (error) {
      return jsonError(error.message, 400);
    }
  }

  // ============================================
  // GET: جستجوی شخص
  // ============================================
  if (url.pathname === "/api/persons/search" && request.method === "GET") {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      let query = (url.searchParams.get("q") || "").trim();
      const nationalIdParam = (url.searchParams.get("national_id") || "").trim();

      if (!query && nationalIdParam) {
        query = nationalIdParam;
      }

      if (!query) {
        return jsonError("عبارت جستجو الزامی است", 400);
      }

      // نرمال‌سازی
      query = query.replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));
      query = query.replace(/ي/g, "ی").replace(/ك/g, "ک");

      const isNumeric = /^\d+$/.test(query);
      let items = [];

      if (isNumeric) {
        if (query.length === 10) {
          const r = await env.DB.prepare(
            `SELECT id, national_id, code, full_name, first_name, last_name,
                    person_type, level, parent_id, is_active, mobile
             FROM persons
             WHERE national_id = ? AND level = 4`
          )
            .bind(query)
            .all();
          items = r.results;
        } else {
          const r = await env.DB.prepare(
            `SELECT id, national_id, code, full_name, first_name, last_name,
                    person_type, level, parent_id, is_active, mobile
             FROM persons
             WHERE national_id LIKE ? AND level = 4
             ORDER BY code
             LIMIT 30`
          )
            .bind(query + "%")
            .all();
          items = r.results;
        }
      } else {
        const like = "%" + query + "%";
        const r = await env.DB.prepare(
          `SELECT id, national_id, code, full_name, first_name, last_name,
                  person_type, level, parent_id, is_active, mobile
           FROM persons
           WHERE level = 4
             AND (full_name LIKE ? OR first_name LIKE ? OR last_name LIKE ?)
           ORDER BY code
           LIMIT 30`
        )
          .bind(like, like, like)
          .all();
        items = r.results;
      }

      if (!items || items.length === 0) {
        return jsonOk({ found: false, results: [] });
      }

      if (items.length === 1) {
        return jsonOk({ found: true, person: items[0], results: items });
      }

      return jsonOk({ found: true, results: items, count: items.length });
    } catch (error) {
      console.error("Search error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // POST: افزودن شخص
  // ============================================
  if (url.pathname === "/api/persons" && request.method === "POST") {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const body = await request.json();
      const {
        person_type,
        full_name,
        first_name,
        last_name,
        national_id,
        economic_code,
        registration_number,
        father_name,
        mother_name,
        id_number,
        birth_date_shamsi,
        birth_place,
        gender,
        nationality,
        phone,
        mobile,
        address,
        postal_code,
        email,
        bank_name,
        bank_account,
        iban,
        parent_id,
        level_name,
        notes,
        extra_data,
      } = body;

      if (!person_type || !full_name) {
        return jsonError("نوع شخص و نام کامل الزامی است", 400);
      }

      const validTypes = ["employee", "citizen", "legal", "foreigner"];
      if (!validTypes.includes(person_type)) {
        return jsonError("نوع شخص نامعتبر", 400);
      }

      const code = await generatePersonCode(env, {
        person_type,
        parent_id: parent_id || null,
      });

      let level = 1;
      if (parent_id) {
        const parent = await env.DB.prepare(
          "SELECT level FROM persons WHERE id = ?"
        )
          .bind(parent_id)
          .first();
        if (parent) level = parent.level + 1;
      }

      // چک اجباری بودن کد ملی و موبایل برای سطح ۴
      if (level === 4) {
        if (!national_id) {
          return jsonError("کد ملی برای اشخاص الزامی است", 400);
        }
        if (!mobile) {
          return jsonError("شماره موبایل برای اشخاص الزامی است", 400);
        }
      }

      const nowShamsi = toShamsi(new Date());

      const result = await env.DB.prepare(
        `INSERT INTO persons 
        (person_type, code, parent_id, level, level_name, full_name, 
         first_name, last_name, national_id, economic_code, registration_number, 
         father_name, mother_name, id_number, birth_date_shamsi, birth_place, gender, nationality,
         phone, mobile, address, postal_code, email,
         bank_name, bank_account, iban,
         notes, extra_data, created_at_shamsi, updated_at_shamsi)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          person_type,
          code,
          parent_id || null,
          level,
          level_name || null,
          full_name,
          first_name || null,
          last_name || null,
          national_id || null,
          economic_code || null,
          registration_number || null,
          father_name || null,
          mother_name || null,
          id_number || null,
          birth_date_shamsi || null,
          birth_place || null,
          gender || null,
          nationality || "ایرانی",
          phone || null,
          mobile || null,
          address || null,
          postal_code || null,
          email || null,
          bank_name || null,
          bank_account || null,
          iban || null,
          notes || null,
          extra_data ? JSON.stringify(extra_data) : null,
          nowShamsi,
          nowShamsi
        )
        .run();

      const newPersonId = result.meta.last_row_id;

      // ساخت خودکار کاربر برای سطح ۴
      if (level === 4 && national_id) {
        try {
          const existingUser = await env.DB.prepare(
            "SELECT id FROM users WHERE username = ?"
          )
            .bind(national_id)
            .first();

          let userId;
          if (existingUser) {
            userId = existingUser.id;
          } else {
            const userResult = await env.DB.prepare(
              `INSERT INTO users 
               (username, password_hash, full_name, role, organization, is_active, mobile)
               VALUES (?, 'OTP_ONLY', ?, 'viewer', NULL, 1, ?)`
            )
              .bind(national_id, full_name, mobile || null)
              .run();

            userId = userResult.meta.last_row_id;
          }

          await env.DB.prepare(
            "UPDATE persons SET user_id = ? WHERE id = ?"
          )
            .bind(userId, newPersonId)
            .run();
        } catch (userError) {
          console.error("Auto-create user error:", userError);
        }
      }

      return jsonOk({ success: true, id: newPersonId, code: code }, 201);
    } catch (error) {
      console.error("Person POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // PUT: ویرایش شخص
  // ============================================
  if (
    url.pathname.match(/^\/api\/persons\/\d+$/) &&
    request.method === "PUT"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/").pop();
      const body = await request.json();

      const {
        full_name,
        first_name,
        last_name,
        national_id,
        economic_code,
        registration_number,
        father_name,
        mother_name,
        id_number,
        birth_date_shamsi,
        birth_place,
        gender,
        nationality,
        phone,
        mobile,
        address,
        postal_code,
        email,
        bank_name,
        bank_account,
        iban,
        notes,
        extra_data,
        is_active,
        level_name,
      } = body;

      if (!full_name) {
        return jsonError("نام کامل الزامی است", 400);
      }

      const nowShamsi = toShamsi(new Date());

      const result = await env.DB.prepare(
        `UPDATE persons SET
          full_name = ?, first_name = ?, last_name = ?, national_id = ?, economic_code = ?, registration_number = ?,
          father_name = ?, mother_name = ?, id_number = ?, birth_date_shamsi = ?, birth_place = ?, gender = ?, nationality = ?,
          phone = ?, mobile = ?, address = ?, postal_code = ?, email = ?,
          bank_name = ?, bank_account = ?, iban = ?,
          notes = ?, extra_data = ?, is_active = ?, level_name = ?,
          updated_at = CURRENT_TIMESTAMP, updated_at_shamsi = ?
        WHERE id = ?`
      )
        .bind(
          full_name,
          first_name || null,
          last_name || null,
          national_id || null,
          economic_code || null,
          registration_number || null,
          father_name || null,
          mother_name || null,
          id_number || null,
          birth_date_shamsi || null,
          birth_place || null,
          gender || null,
          nationality || "ایرانی",
          phone || null,
          mobile || null,
          address || null,
          postal_code || null,
          email || null,
          bank_name || null,
          bank_account || null,
          iban || null,
          notes || null,
          extra_data ? JSON.stringify(extra_data) : null,
          is_active !== undefined ? (is_active ? 1 : 0) : 1,
          level_name || null,
          nowShamsi,
          id
        )
        .run();

      if (result.meta.changes === 0) {
        return jsonError("شخص یافت نشد", 404);
      }

      return jsonOk({ success: true });
    } catch (error) {
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // POST: حذف چندتایی اشخاص
  // ============================================
  if (url.pathname === "/api/persons/bulk-delete" && request.method === "POST") {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const body = await request.json();
      const { ids } = body;

      if (!Array.isArray(ids) || ids.length === 0) {
        return jsonError("لیست شناسه‌ها خالی است", 400);
      }

      let deletedCount = 0;
      const errors = [];
      const CHUNK_SIZE = 50;

      // ۱. چک فرزند
      const idsWithChildren = new Set();

      for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
        const chunk = ids.slice(i, i + CHUNK_SIZE);
        const placeholders = chunk.map(() => "?").join(",");

        const childRows = await env.DB.prepare(
          `SELECT DISTINCT parent_id FROM persons WHERE parent_id IN (${placeholders})`
        )
          .bind(...chunk)
          .all();

        for (const row of childRows.results) {
          idsWithChildren.add(row.parent_id);
        }
      }

      const deletableIds = ids.filter((id) => !idsWithChildren.has(id));

      for (const id of ids) {
        if (idsWithChildren.has(id)) {
          errors.push({
            id,
            reason: "دارای زیرمجموعه است. ابتدا زیرمجموعه‌ها را حذف کنید.",
          });
        }
      }

      // ۲. حذف
      for (let i = 0; i < deletableIds.length; i += CHUNK_SIZE) {
        const chunk = deletableIds.slice(i, i + CHUNK_SIZE);
        const placeholders = chunk.map(() => "?").join(",");

        // budget_lines را NULL کن
        await env.DB.prepare(
          `UPDATE budget_lines SET person_id = NULL WHERE person_id IN (${placeholders})`
        )
          .bind(...chunk)
          .run();

        // پاک‌سازی economic_links
        const collectAllPersonIds = async (rootIds) => {
          const allIds = new Set(rootIds);
          const queue = [...rootIds];
          while (queue.length > 0) {
            const current = queue.shift();
            const children = await env.DB.prepare(
              `SELECT id FROM persons WHERE parent_id = ?`
            )
              .bind(current)
              .all();
            for (const c of children.results || []) {
              if (!allIds.has(c.id)) {
                allIds.add(c.id);
                queue.push(c.id);
              }
            }
          }
          return Array.from(allIds);
        };

        const allIdsToClean = await collectAllPersonIds(ids);
        if (allIdsToClean.length > 0) {
          const ph = allIdsToClean.map(() => "?").join(",");
          await env.DB.prepare(
            `DELETE FROM economic_links WHERE link_type = 'person' AND target_id IN (${ph})`
          )
            .bind(...allIdsToClean)
            .run();
        }

        // حذف persons
        const result = await env.DB.prepare(
          `DELETE FROM persons WHERE id IN (${placeholders})`
        )
          .bind(...chunk)
          .run();

        deletedCount += result.meta.changes || 0;
      }

      ctx.waitUntil(
        logAction(
          env,
          request,
          auth.userData,
          "persons_bulk_delete",
          "persons",
          null,
          { requested: ids.length, deleted: deletedCount, errors }
        )
      );

      return jsonOk({
        success: true,
        requested: ids.length,
        deleted_count: deletedCount,
        errors: errors.length > 0 ? errors : undefined,
      });
    } catch (error) {
      console.error("bulk-delete error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}