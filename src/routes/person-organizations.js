// ============================================
// Routes: Person Organizations (اتصال شخص به سازمان)
// ============================================

import { toShamsi } from "../date.js";
import { getRoleFromPosition } from "../utils/role.js";
import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handlePersonOrganizations(request, env, ctx, url) {
  // GET: سازمان‌های یک شخص
  if (
    url.pathname.match(/^\/api\/persons\/\d+\/organizations$/) &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const personId = url.pathname.split("/")[3];

      const items = await env.DB.prepare(
        `SELECT po.*, bd.title as organization_title, bd.code as organization_code
         FROM person_organizations po
         LEFT JOIN base_data bd ON po.organization_id = bd.id
         WHERE po.person_id = ?
         ORDER BY po.is_primary DESC, po.id DESC`
      )
        .bind(personId)
        .all();

      return jsonOk(items.results);
    } catch (error) {
      console.error("Person orgs GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // POST: اتصال شخص به سازمان
  if (
    url.pathname.match(/^\/api\/persons\/\d+\/organizations$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const personId = url.pathname.split("/")[3];
      const body = await request.json();
      const {
        id,
        organization_id,
        position_id,
        role,
        is_primary,
        start_date_shamsi,
        end_date_shamsi,
        notes,
      } = body;

      if (!organization_id) {
        return jsonError("سازمان الزامی است", 400);
      }

      const nowShamsi = toShamsi(new Date());

      // اگه is_primary = true، بقیه رو false کن
      if (is_primary) {
        await env.DB.prepare(
          "UPDATE person_organizations SET is_primary = 0 WHERE person_id = ?"
        )
          .bind(personId)
          .run();
      }

      if (id) {
        await env.DB.prepare(
          `UPDATE person_organizations SET
            organization_id = ?,
            position_id = ?,
            role = ?,
            is_primary = ?,
            start_date_shamsi = ?,
            end_date_shamsi = ?,
            notes = ?
          WHERE id = ? AND person_id = ?`
        )
          .bind(
            organization_id,
            position_id || null,
            role || null,
            is_primary ? 1 : 0,
            start_date_shamsi || null,
            end_date_shamsi || null,
            notes || null,
            id,
            personId
          )
          .run();

        // آپدیت نقش کاربر
        if (is_primary && role) {
          await updateUserRole(env, personId, role);
        }

        return jsonOk({ success: true, id: id });
      } else {
        const result = await env.DB.prepare(
          `INSERT INTO person_organizations
           (person_id, organization_id, position_id, role, is_primary,
            start_date_shamsi, end_date_shamsi, notes, created_at_shamsi)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            personId,
            organization_id,
            position_id || null,
            role || null,
            is_primary ? 1 : 0,
            start_date_shamsi || null,
            end_date_shamsi || null,
            notes || null,
            nowShamsi
          )
          .run();

        const newPoId = result.meta.last_row_id;

        if (is_primary && role) {
          await updateUserRole(env, personId, role);
        }

        return jsonOk({ success: true, id: newPoId }, 201);
      }
    } catch (error) {
      console.error("Person org POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  // DELETE: حذف اتصال
  if (
    url.pathname.match(/^\/api\/person-organizations\/\d+$/) &&
    request.method === "DELETE"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/").pop();

      await env.DB.prepare(
        "DELETE FROM person_organizations WHERE id = ?"
      )
        .bind(id)
        .run();

      return jsonOk({ success: true });
    } catch (error) {
      console.error("Person org DELETE error:", error);
      return jsonError(error.message, 500);
    }
  }

  // PUT: اتصال شخص به پست خاص
  if (
    url.pathname === "/api/person-organizations/assign-position" &&
    request.method === "PUT"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const body = await request.json();
      const { person_id, organization_id, position_id, role } = body;

      if (!person_id || !organization_id || !position_id) {
        return jsonError("اطلاعات ناقص", 400);
      }

      // چک: پست قبلاً به کسی داده شده؟
      const existing = await env.DB.prepare(
        `SELECT id FROM person_organizations 
         WHERE organization_id = ? AND position_id = ? AND person_id != ?`
      )
        .bind(organization_id, position_id, person_id)
        .first();

      if (existing) {
        return jsonError("این پست قبلاً به شخص دیگری اختصاص یافته است", 400);
      }

      // چک: این شخص قبلاً به این سازمان+پست وصله؟
      const already = await env.DB.prepare(
        `SELECT id FROM person_organizations 
         WHERE person_id = ? AND organization_id = ? AND position_id = ?`
      )
        .bind(person_id, organization_id, position_id)
        .first();

      if (already) {
        await env.DB.prepare(
          "UPDATE person_organizations SET role = ? WHERE id = ?"
        )
          .bind(role || null, already.id)
          .run();

        return jsonOk({ success: true, id: already.id });
      }

      const nowShamsi = toShamsi(new Date());

      const result = await env.DB.prepare(
        `INSERT INTO person_organizations 
         (person_id, organization_id, position_id, role, is_primary, created_at_shamsi)
         VALUES (?, ?, ?, ?, 0, ?)`
      )
        .bind(
          person_id,
          organization_id,
          position_id,
          role || null,
          nowShamsi
        )
        .run();

      return jsonOk({ success: true, id: result.meta.last_row_id }, 201);
    } catch (error) {
      console.error("Assign position error:", error);
      return jsonError(error.message, 500);
    }
  }

  // PUT: حذف اتصال شخص از پست
  if (
    url.pathname.match(/^\/api\/person-organizations\/\d+\/unassign$/) &&
    request.method === "PUT"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const poId = url.pathname.split("/")[3];

      await env.DB.prepare(
        "UPDATE person_organizations SET position_id = NULL WHERE id = ?"
      )
        .bind(poId)
        .run();

      return jsonOk({ success: true });
    } catch (error) {
      console.error("Unassign error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}

// ============================================
// Helper: آپدیت نقش کاربر بر اساس پست
// ============================================
async function updateUserRole(env, personId, role) {
  try {
    const person = await env.DB.prepare(
      "SELECT user_id FROM persons WHERE id = ?"
    )
      .bind(personId)
      .first();

    if (person && person.user_id) {
      const newRole = getRoleFromPosition(role);
      await env.DB.prepare(
        "UPDATE users SET role = ?, organization = ? WHERE id = ?"
      )
        .bind(newRole, role, person.user_id)
        .run();
    }
  } catch (roleError) {
    console.error("Update role error:", roleError);
  }
}