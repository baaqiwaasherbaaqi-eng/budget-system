// ============================================
// Routes: Organizations (سازمان‌ها + فلوچارت + پست‌ها)
// ============================================

import { toShamsi } from "../date.js";
import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handleOrganizations(request, env, ctx, url) {
  // ============================================
  // GET: لیست سازمان‌ها (از base_data)
  // ============================================
  if (url.pathname === "/api/organizations" && request.method === "GET") {
    const fiscalYearId = url.searchParams.get("fiscal_year_id");

    let query =
      "SELECT * FROM base_data WHERE section = 'organization' AND is_active = 1";
    const params = [];

    if (fiscalYearId) {
      query += " AND (fiscal_year_id = ? OR fiscal_year_id IS NULL)";
      params.push(fiscalYearId);
    }

    query += " ORDER BY code";

    const items = await env.DB.prepare(query).bind(...params).all();
    return jsonOk(items.results);
  }

  // ============================================
  // POST: ساخت سازمان جدید
  // ============================================
  if (url.pathname === "/api/organizations" && request.method === "POST") {
    const {
      fiscal_year_id,
      name,
      type,
      manager_name,
      finance_manager_name,
      parent_id,
      is_cost_center,
    } = await request.json();

    if (!fiscal_year_id || !name || !type) {
      return jsonError("همه فیلدهای الزامی را پر کنید", 400);
    }

    try {
      const result = await env.DB.prepare(
        `INSERT INTO organizations 
        (fiscal_year_id, name, type, manager_name, finance_manager_name, parent_id, is_cost_center)
        VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          fiscal_year_id,
          name,
          type,
          manager_name || null,
          finance_manager_name || null,
          parent_id || null,
          is_cost_center ? 1 : 0
        )
        .run();

      // BUG FIX: بلوک مرده is_primary/role/personId حذف شد
      // (این بلوک از handler دیگه copy شده بود و هیچ‌وقت اجرا نمی‌شد)

      return jsonOk({ success: true, id: result.meta.last_row_id }, 201);
    } catch (error) {
      return jsonError("خطا در ثبت", 400);
    }
  }

  // ============================================
  // DELETE: حذف سازمان
  // ============================================
  if (
    url.pathname.startsWith("/api/organizations/") &&
    request.method === "DELETE"
  ) {
    const id = url.pathname.split("/").pop();

    await env.DB.prepare("DELETE FROM organizations WHERE id = ?")
      .bind(id)
      .run();

    return jsonOk({ success: true });
  }

  // ============================================
  // GET: فلوچارت سازمانی
  // ============================================
  if (
    url.pathname === "/api/organizations-chart" &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      // ۱. همه سازمان‌ها
      const orgs = await env.DB.prepare(
        `SELECT id, code, title, parent_id, level, level_name, sort_order
         FROM base_data 
         WHERE section = 'organization' AND is_active = 1
         ORDER BY code`
      ).all();

      // ۲. همه پست‌ها
      const positions = await env.DB.prepare(
        `SELECT * FROM org_positions WHERE is_active = 1 ORDER BY position_order, id`
      ).all();

      // ۳. همه اتصالات
      const assignments = await env.DB.prepare(
        `SELECT po.id as po_id, po.person_id, po.organization_id, po.position_id,
                po.role, po.is_primary,
                p.full_name, p.national_id, p.mobile, p.code as person_code,
                p.person_type,
                op.position_title as assigned_position_title
         FROM person_organizations po
         LEFT JOIN persons p ON po.person_id = p.id
         LEFT JOIN org_positions op ON op.id = po.position_id
         WHERE p.is_active = 1`
      ).all();

      // ۴. ساختار درختی
      const orgMap = {};
      const roots = [];

      orgs.results.forEach((org) => {
        orgMap[org.id] = {
          ...org,
          positions: [],
          persons: [],
          children: [],
        };
      });

      // BUG FIX: Map برای O(n) به جای O(n×m)
      const assignmentMap = new Map();
      assignments.results.forEach((a) => {
        if (a.organization_id && a.position_id) {
          assignmentMap.set(`${a.organization_id}:${a.position_id}`, a);
        }
      });

      // تخصیص پست‌ها به سازمان‌ها
      positions.results.forEach((pos) => {
        if (orgMap[pos.organization_id]) {
          const assigned = assignmentMap.get(
            `${pos.organization_id}:${pos.id}`
          );

          orgMap[pos.organization_id].positions.push({
            id: pos.id,
            position_code: pos.position_code,
            position_title: pos.position_title,
            position_level: pos.position_level,
            position_order: pos.position_order,
            is_primary: pos.is_primary,
            assigned_person: assigned
              ? {
                  person_id: assigned.person_id,
                  full_name: assigned.full_name,
                  national_id: assigned.national_id,
                  person_code: assigned.person_code,
                  mobile: assigned.mobile,
                }
              : null,
          });
        }
      });

      // تخصیص افراد به سازمان‌ها
      assignments.results.forEach((a) => {
        if (orgMap[a.organization_id] && a.person_id && a.full_name) {
          orgMap[a.organization_id].persons.push({
            id: a.person_id,
            full_name: a.full_name,
            national_id: a.national_id,
            person_code: a.person_code,
            person_type: a.person_type,
            mobile: a.mobile,
            role: a.role,
            position_id: a.position_id,
            position_title: a.assigned_position_title,
            is_primary: !!a.is_primary,
            has_position: !!a.position_id,
            po_id: a.po_id,
          });
        }
      });

      // ساخت درخت
      orgs.results.forEach((org) => {
        if (org.parent_id && orgMap[org.parent_id]) {
          orgMap[org.parent_id].children.push(orgMap[org.id]);
        } else {
          roots.push(orgMap[org.id]);
        }
      });

      return jsonOk(roots);
    } catch (error) {
      console.error("Org chart error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // GET: پست‌های یک سازمان
  // ============================================
  if (url.pathname === "/api/org-positions" && request.method === "GET") {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const orgId = url.searchParams.get("organization_id");

      let query = `SELECT op.*, bd.title as org_title, bd.code as org_code
                   FROM org_positions op
                   LEFT JOIN base_data bd ON op.organization_id = bd.id
                   WHERE op.is_active = 1`;
      const params = [];

      if (orgId) {
        query += " AND op.organization_id = ?";
        params.push(orgId);
      }

      query += " ORDER BY op.organization_id, op.position_order, op.id";

      const items = await env.DB.prepare(query).bind(...params).all();

      // برای هر پست، شخص متصل رو بگیر
      const enriched = [];
      for (const pos of items.results) {
        const assignment = await env.DB.prepare(
          `SELECT po.id as po_id, po.person_id, p.full_name, p.national_id
           FROM person_organizations po
           LEFT JOIN persons p ON po.person_id = p.id
           WHERE po.organization_id = ? AND po.position_id = ?
           LIMIT 1`
        )
          .bind(pos.organization_id, pos.id)
          .first();

        enriched.push({
          ...pos,
          assigned_person: assignment || null,
        });
      }

      return jsonOk(enriched);
    } catch (error) {
      console.error("Org positions GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // POST: افزودن/ویرایش پست
  // ============================================
  if (url.pathname === "/api/org-positions" && request.method === "POST") {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const body = await request.json();
      const {
        id,
        organization_id,
        position_code,
        position_title,
        position_level,
        position_order,
        is_primary,
        description,
        is_active,
      } = body;

      if (!organization_id || !position_title) {
        return jsonError("سازمان و عنوان پست الزامی است", 400);
      }

      const nowShamsi = toShamsi(new Date());

      if (id) {
        await env.DB.prepare(
          `UPDATE org_positions SET
            organization_id = ?,
            position_code = ?,
            position_title = ?,
            position_level = ?,
            position_order = ?,
            is_primary = ?,
            description = ?,
            is_active = ?,
            updated_at = CURRENT_TIMESTAMP,
            updated_at_shamsi = ?
          WHERE id = ?`
        )
          .bind(
            organization_id,
            position_code || null,
            position_title,
            position_level || 0,
            position_order || 0,
            is_primary ? 1 : 0,
            description || null,
            is_active !== undefined ? (is_active ? 1 : 0) : 1,
            nowShamsi,
            id
          )
          .run();

        return jsonOk({ success: true, id: id });
      } else {
        const result = await env.DB.prepare(
          `INSERT INTO org_positions 
           (organization_id, position_code, position_title, position_level,
            position_order, is_primary, description, is_active, created_at_shamsi)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            organization_id,
            position_code || null,
            position_title,
            position_level || 0,
            position_order || 0,
            is_primary ? 1 : 0,
            description || null,
            is_active !== undefined ? (is_active ? 1 : 0) : 1,
            nowShamsi
          )
          .run();

        return jsonOk({ success: true, id: result.meta.last_row_id }, 201);
      }
    } catch (error) {
      console.error("Org position POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ============================================
  // DELETE: حذف پست
  // ============================================
  if (
    url.pathname.match(/^\/api\/org-positions\/\d+$/) &&
    request.method === "DELETE"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/").pop();

      const assigned = await env.DB.prepare(
        "SELECT COUNT(*) as cnt FROM person_organizations WHERE position_id = ?"
      )
        .bind(id)
        .first();

      if (assigned.cnt > 0) {
        return jsonError(
          `این پست ${assigned.cnt} شخص متصل دارد. ابتدا اتصال‌ها را حذف کنید.`,
          400
        );
      }

      await env.DB.prepare("DELETE FROM org_positions WHERE id = ?")
        .bind(id)
        .run();

      return jsonOk({ success: true });
    } catch (error) {
      console.error("Org position DELETE error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}