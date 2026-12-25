// ============================================
// Base Data: CRUD
// ============================================

import { toShamsi } from "../../date.js";
import { generateNextCode, logBaseDataAction } from "../../base-data.js";
import { requireAuth, jsonOk, jsonError } from "../../utils/auth-guard.js";

export async function handleBaseDataCrud(request, env, ctx, url) {
  // GET: لیست با فیلتر
  if (url.pathname === "/api/base-data" && request.method === "GET") {
    const section = url.searchParams.get("section");
    const type = url.searchParams.get("type");
    const fiscalYearId = url.searchParams.get("fiscal_year_id");
    const parentId = url.searchParams.get("parent_id");
    const isActive = url.searchParams.get("is_active");

    let query = "SELECT * FROM base_data WHERE 1=1";
    const params = [];

    if (section) {
      query += " AND section = ?";
      params.push(section);
    }
    if (type) {
      query += " AND type = ?";
      params.push(type);
    }
    if (fiscalYearId) {
      query += " AND (fiscal_year_id = ? OR fiscal_year_id IS NULL)";
      params.push(fiscalYearId);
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

    query += " ORDER BY section, type, code";

    const items = await env.DB.prepare(query).bind(...params).all();
    return jsonOk(items.results);
  }

  // POST: افزودن ردیف جدید
  if (url.pathname === "/api/base-data" && request.method === "POST") {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const body = await request.json();
      const {
        section,
        type,
        prefix,
        title,
        parent_id,
        digit_count,
        level_name,
        description,
        extra_data,
        sort_order,
        fiscal_year_id,
      } = body;

      if (!section || !title) {
        return jsonError("section و title الزامی است", 400);
      }

      const digitCount = digit_count || 3;

      const code = await generateNextCode(env, {
        section,
        type,
        parent_id: parent_id || null,
        digit_count: digitCount,
        prefix,
      });

      let level = 0;
      if (parent_id) {
        const parent = await env.DB.prepare(
          "SELECT level FROM base_data WHERE id = ?"
        )
          .bind(parent_id)
          .first();

        if (!parent) {
          return jsonError("والد یافت نشد", 404);
        }

        level = parent.level + 1;
      }

      const nowShamsi = toShamsi(new Date());

      const result = await env.DB.prepare(
        `INSERT INTO base_data 
        (fiscal_year_id, section, type, prefix, code, digit_count, level, level_name, title, parent_id, description, extra_data, sort_order, created_at_shamsi, updated_at_shamsi)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          fiscal_year_id || null,
          section,
          type || null,
          prefix || null,
          code,
          digitCount,
          level,
          level_name || null,
          title,
          parent_id || null,
          description || null,
          extra_data ? JSON.stringify(extra_data) : null,
          sort_order || 0,
          nowShamsi,
          nowShamsi
        )
        .run();

      ctx.waitUntil(
        logBaseDataAction(
          env,
          request,
          auth.userData,
          "base_data_created",
          result.meta.last_row_id,
          { section, type, code, title }
        )
      );

      return jsonOk(
        {
          success: true,
          id: result.meta.last_row_id,
          code: code,
          level: level,
        },
        201
      );
    } catch (error) {
      console.error("Base data POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  // PUT: ویرایش
  if (
    url.pathname.match(/^\/api\/base-data\/\d+$/) &&
    request.method === "PUT"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/").pop();
      const body = await request.json();

      const {
        title,
        description,
        extra_data,
        sort_order,
        is_active,
        level_name,
      } = body;

      if (!title) {
        return jsonError("title الزامی است", 400);
      }

      const nowShamsi = toShamsi(new Date());

      const currentRow = await env.DB.prepare(
        "SELECT sort_order FROM base_data WHERE id = ?"
      )
        .bind(id)
        .first();

      const finalSortOrder =
        sort_order !== undefined && sort_order !== null
          ? sort_order
          : currentRow?.sort_order || 0;

      const result = await env.DB.prepare(
        `UPDATE base_data SET
            title = ?,
            description = ?,
            extra_data = ?,
            sort_order = ?,
            is_active = ?,
            level_name = ?,
            updated_at = CURRENT_TIMESTAMP,
            updated_at_shamsi = ?
        WHERE id = ?`
      )
        .bind(
          title,
          description || null,
          extra_data ? JSON.stringify(extra_data) : null,
          finalSortOrder,
          is_active !== undefined ? (is_active ? 1 : 0) : 1,
          level_name || null,
          nowShamsi,
          id
        )
        .run();

      if (result.meta.changes === 0) {
        return jsonError("ردیف یافت نشد", 404);
      }

      ctx.waitUntil(
        logBaseDataAction(
          env,
          request,
          auth.userData,
          "base_data_updated",
          parseInt(id),
          { title }
        )
      );

      return jsonOk({ success: true });
    } catch (error) {
      console.error("Base data PUT error:", error);
      return jsonError(error.message, 500);
    }
  }

  // DELETE: حذف
  if (
    url.pathname.match(/^\/api\/base-data\/\d+$/) &&
    request.method === "DELETE"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/").pop();

      const children = await env.DB.prepare(
        "SELECT COUNT(*) as count FROM base_data WHERE parent_id = ?"
      )
        .bind(id)
        .first();

      if (children.count > 0) {
        return jsonError(
          `این ردیف ${children.count} زیرشاخه دارد. ابتدا زیرشاخه‌ها را حذف کنید.`,
          400
        );
      }

      const result = await env.DB.prepare(
        "DELETE FROM base_data WHERE id = ?"
      )
        .bind(id)
        .run();

      if (result.meta.changes === 0) {
        return jsonError("ردیف یافت نشد", 404);
      }

      ctx.waitUntil(
        logBaseDataAction(
          env,
          request,
          auth.userData,
          "base_data_deleted",
          parseInt(id),
          {}
        )
      );

      return jsonOk({ success: true });
    } catch (error) {
      console.error("Base data DELETE error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}