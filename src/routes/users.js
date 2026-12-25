// ============================================
// Routes: Users (مدیریت کاربران)
// ============================================

import { hashPassword } from "../auth.js";
import { checkPermission } from "../middleware/permission.js";
import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handleUsers(request, env, ctx, url) {
  // GET: لیست کاربران
  if (url.pathname === "/api/users" && request.method === "GET") {
    const auth = await requireAuth(request, env);
    if (!auth.ok) return auth.response;

    const hasAccess = await checkPermission(
      env,
      auth.userData.userId,
      "users.view"
    );
    if (!hasAccess) {
      return jsonError("دسترسی غیرمجاز", 403);
    }

    const users = await env.DB.prepare(
      "SELECT id, username, full_name, role, organization, is_active, created_at FROM users ORDER BY created_at DESC"
    ).all();

    return jsonOk(users.results);
  }

  // POST: ساخت کاربر جدید
  if (url.pathname === "/api/users" && request.method === "POST") {
    const auth = await requireAuth(request, env, ["admin"]);
    if (!auth.ok) return auth.response;

    const { username, password, full_name, role, organization } =
      await request.json();

    if (!username || !password || !full_name || !role) {
      return jsonError("همه فیلدهای الزامی را پر کنید", 400);
    }

    const password_hash = await hashPassword(password);

    try {
      const result = await env.DB.prepare(
        `INSERT INTO users (username, password_hash, full_name, role, organization)
         VALUES (?, ?, ?, ?, ?)`
      )
        .bind(
          username,
          password_hash,
          full_name,
          role,
          organization || null
        )
        .run();

      return jsonOk({ success: true, id: result.meta.last_row_id }, 201);
    } catch (error) {
      return jsonError("نام کاربری تکراری است", 400);
    }
  }

  // PUT: ویرایش کاربر
  if (
    url.pathname.startsWith("/api/users/") &&
    request.method === "PUT" &&
    !url.pathname.includes("/permissions")
  ) {
    const auth = await requireAuth(request, env, ["admin"]);
    if (!auth.ok) return auth.response;

    const id = url.pathname.split("/").pop();
    const { full_name, role, organization, is_active, password } =
      await request.json();

    if (password) {
      const password_hash = await hashPassword(password);
      await env.DB.prepare(
        `UPDATE users SET full_name = ?, role = ?, organization = ?, is_active = ?, password_hash = ?
         WHERE id = ?`
      )
        .bind(
          full_name,
          role,
          organization || null,
          is_active ? 1 : 0,
          password_hash,
          id
        )
        .run();
    } else {
      await env.DB.prepare(
        `UPDATE users SET full_name = ?, role = ?, organization = ?, is_active = ?
         WHERE id = ?`
      )
        .bind(full_name, role, organization || null, is_active ? 1 : 0, id)
        .run();
    }

    return jsonOk({ success: true });
  }

  // DELETE: حذف کاربر
  if (
    url.pathname.startsWith("/api/users/") &&
    request.method === "DELETE"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin"]);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/").pop();

      // جلوگیری از حذف خود
      if (parseInt(id) === auth.userData.userId) {
        return jsonError("نمی‌توانید خودتان را حذف کنید", 400);
      }

      // بررسی وابستگی‌ها — BUG FIX: exec_check حذف شد
      const dependencies = await env.DB.prepare(
        `SELECT 
          (SELECT COUNT(*) FROM budget_proposals WHERE proposed_by = ?) as budget_count,
          (SELECT COUNT(*) FROM approval_history WHERE action_by = ?) as approval_count,
          (SELECT COUNT(*) FROM budget_revisions WHERE created_by = ?) as revision_count,
          (SELECT COUNT(*) FROM audit_log WHERE user_id = ?) as audit_count`
      )
        .bind(id, id, id, id)
        .first();

      // اگه وابستگی داره، فقط غیرفعال کن
      if (
        dependencies.budget_count > 0 ||
        dependencies.approval_count > 0 ||
        dependencies.revision_count > 0 ||
        dependencies.audit_count > 0
      ) {
        await env.DB.prepare("UPDATE users SET is_active = 0 WHERE id = ?")
          .bind(id)
          .run();

        return jsonOk({
          success: true,
          message: "کاربر به دلیل داشتن سوابق، غیرفعال شد",
          deactivated: true,
        });
      }

      // اگه وابستگی نداره، حذف کن
      await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(id).run();

      return jsonOk({
        success: true,
        message: "کاربر حذف شد",
        deleted: true,
      });
    } catch (error) {
      console.error("Delete user error:", error.message);
      return jsonError(error.message, 500);
    }
  }

  return null;
}