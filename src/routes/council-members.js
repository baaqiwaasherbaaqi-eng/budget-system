// ============================================
// Routes: Council Members (اعضای شورای شهر)
// ============================================

import { toShamsi } from "../date.js";
import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handleCouncilMembers(request, env, ctx, url) {
  // GET: لیست اعضای شورا
  if (url.pathname === "/api/council-members" && request.method === "GET") {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const items = await env.DB.prepare(
        `SELECT * FROM council_members ORDER BY position_order, id`
      ).all();

      return jsonOk(items.results);
    } catch (error) {
      console.error("Council members GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // POST: افزودن/ویرایش عضو شورا
  if (url.pathname === "/api/council-members" && request.method === "POST") {
    try {
      const auth = await requireAuth(request, env, ["admin"]);
      if (!auth.ok) return auth.response;

      const body = await request.json();
      const {
        id,
        full_name,
        national_id,
        mobile,
        phone,
        position,
        position_order,
        start_date_shamsi,
        end_date_shamsi,
        address,
        email,
        notes,
        is_active,
      } = body;

      if (!full_name) {
        return jsonError("نام الزامی است", 400);
      }

      const nowShamsi = toShamsi(new Date());

      // municipality_info_id
      const mInfo = await env.DB.prepare(
        `SELECT id FROM municipality_info ORDER BY id DESC LIMIT 1`
      ).first();

      const municipalityId = mInfo ? mInfo.id : null;

      if (id) {
        await env.DB.prepare(
          `UPDATE council_members SET
            full_name = ?,
            national_id = ?,
            mobile = ?,
            phone = ?,
            position = ?,
            position_order = ?,
            start_date_shamsi = ?,
            end_date_shamsi = ?,
            address = ?,
            email = ?,
            notes = ?,
            is_active = ?,
            updated_at = CURRENT_TIMESTAMP,
            updated_at_shamsi = ?
          WHERE id = ?`
        )
          .bind(
            full_name,
            national_id || null,
            mobile || null,
            phone || null,
            position || null,
            position_order || 0,
            start_date_shamsi || null,
            end_date_shamsi || null,
            address || null,
            email || null,
            notes || null,
            is_active !== undefined ? (is_active ? 1 : 0) : 1,
            nowShamsi,
            id
          )
          .run();

        return jsonOk({ success: true, id: id });
      } else {
        const result = await env.DB.prepare(
          `INSERT INTO council_members 
           (municipality_info_id, full_name, national_id, mobile, phone,
            position, position_order, start_date_shamsi, end_date_shamsi,
            address, email, notes, is_active, created_at_shamsi, updated_at_shamsi)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            municipalityId,
            full_name,
            national_id || null,
            mobile || null,
            phone || null,
            position || null,
            position_order || 0,
            start_date_shamsi || null,
            end_date_shamsi || null,
            address || null,
            email || null,
            notes || null,
            is_active !== undefined ? (is_active ? 1 : 0) : 1,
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
      console.error("Council member POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  // DELETE: حذف عضو شورا
  if (
    url.pathname.match(/^\/api\/council-members\/\d+$/) &&
    request.method === "DELETE"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin"]);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/").pop();

      await env.DB.prepare("DELETE FROM council_members WHERE id = ?")
        .bind(id)
        .run();

      return jsonOk({ success: true });
    } catch (error) {
      console.error("Council member DELETE error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}