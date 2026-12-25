// ============================================
// Routes: Audit Log + Municipality Info
// ============================================

import { logAction } from "../middleware/logger.js";
import { checkPermission } from "../middleware/permission.js";
import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handleAuditLog(request, env, ctx, url) {
  // GET: لیست لاگ‌ها
  if (url.pathname === "/api/audit-log" && request.method === "GET") {
    const auth = await requireAuth(request, env, ["admin", "manager"]);
    if (!auth.ok) return auth.response;

    const action = url.searchParams.get("action");

    let query = "SELECT * FROM audit_log";
    const params = [];

    if (action) {
      query += " WHERE action = ?";
      params.push(action);
    }

    query += " ORDER BY created_at DESC LIMIT 500";

    const logs = await env.DB.prepare(query).bind(...params).all();
    return jsonOk(logs.results);
  }

  // GET: مشخصات شهرداری
  if (
    url.pathname === "/api/municipality-info" &&
    request.method === "GET"
  ) {
    const info = await env.DB.prepare(
      "SELECT * FROM municipality_info ORDER BY id DESC LIMIT 1"
    ).first();
    return jsonOk(info || {});
  }

  // POST: ذخیره مشخصات شهرداری
  if (
    url.pathname === "/api/municipality-info" &&
    request.method === "POST"
  ) {
    const auth = await requireAuth(request, env);
    if (!auth.ok) return auth.response;

    const hasAccess = await checkPermission(
      env,
      auth.userData.userId,
      "municipality_info.edit"
    );
    if (!hasAccess) {
      return jsonError("دسترسی غیرمجاز", 403);
    }

    const body = await request.json();
    const {
      province,
      county,
      city,
      title,
      grade,
      address,
      postal_code,
      economic_code,
      national_id,
      mayor_name,
      mayor_details,
      finance_signers,
      treasury_signers,
      allocation_signers,
      execution_signers,
    } = body;

    if (!title) {
      return jsonError("عنوان شهرداری الزامی است", 400);
    }

    const existing = await env.DB.prepare(
      "SELECT id FROM municipality_info LIMIT 1"
    ).first();

    if (existing) {
      await env.DB.prepare(
        `UPDATE municipality_info SET
          province = ?, county = ?, city = ?,
          title = ?, grade = ?, address = ?, postal_code = ?, 
          economic_code = ?, national_id = ?,
          mayor_name = ?, mayor_details = ?,
          finance_signers = ?, treasury_signers = ?, 
          allocation_signers = ?, execution_signers = ?,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?`
      )
        .bind(
          province || null,
          county || null,
          city || null,
          title,
          grade || null,
          address || null,
          postal_code || null,
          economic_code || null,
          national_id || null,
          mayor_name || null,
          mayor_details || null,
          finance_signers || null,
          treasury_signers || null,
          allocation_signers || null,
          execution_signers || null,
          existing.id
        )
        .run();

      ctx.waitUntil(
        logAction(
          env,
          request,
          auth.userData,
          "municipality_info_updated",
          "municipality_info",
          existing.id,
          { title }
        )
      );

      return jsonOk({
        success: true,
        id: existing.id,
        action: "updated",
      });
    } else {
      const result = await env.DB.prepare(
        `INSERT INTO municipality_info (
          province, county, city,
          title, grade, address, postal_code, economic_code, national_id,
          mayor_name, mayor_details,
          finance_signers, treasury_signers, allocation_signers, execution_signers
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          province || null,
          county || null,
          city || null,
          title,
          grade || null,
          address || null,
          postal_code || null,
          economic_code || null,
          national_id || null,
          mayor_name || null,
          mayor_details || null,
          finance_signers || null,
          treasury_signers || null,
          allocation_signers || null,
          execution_signers || null
        )
        .run();

      ctx.waitUntil(
        logAction(
          env,
          request,
          auth.userData,
          "municipality_info_created",
          "municipality_info",
          result.meta.last_row_id,
          { title }
        )
      );

      return jsonOk(
        {
          success: true,
          id: result.meta.last_row_id,
          action: "created",
        },
        201
      );
    }
  }

  return null;
}