// ============================================
// Routes: Permissions (دسترسی‌ها)
// ============================================

import { logAction } from "../middleware/logger.js";
import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handlePermissions(request, env, ctx, url) {
  // GET: لیست کلیدهای دسترسی
  if (url.pathname === "/api/permissions/keys" && request.method === "GET") {
    const auth = await requireAuth(request, env);
    if (!auth.ok) return auth.response;

    const groups = [
      {
        title: "اطلاعات پایه",
        icon: "📂",
        keys: [
          { key: "base_info.view", label: "مشاهده اطلاعات پایه" },
          { key: "base_info.edit", label: "ویرایش اطلاعات پایه" },
        ],
      },
      {
        title: "بودجه",
        icon: "💰",
        keys: [
          { key: "budget.view", label: "مشاهده بودجه" },
          { key: "budget.add", label: "افزودن بودجه" },
          { key: "budget.submit", label: "ارسال بودجه" },
          { key: "budget.approve_manager", label: "تایید مدیر" },
          { key: "budget.approve_finance", label: "تایید مالی" },
          { key: "budget.approve_final", label: "تصویب نهایی" },
        ],
      },
      {
        title: "تخصیص و تامین اعتبار",
        icon: "💳",
        keys: [
          { key: "allocations.view", label: "مشاهده تخصیص" },
          { key: "allocations.add", label: "افزودن تخصیص" },
          { key: "executions.view", label: "مشاهده تامین اعتبار" },
          { key: "executions.add", label: "افزودن تامین اعتبار" },
        ],
      },
      {
        title: "گزارشات",
        icon: "📈",
        keys: [
          { key: "reports.view", label: "مشاهده گزارشات ساده" },
          { key: "reports.advanced", label: "مشاهده گزارشات پیشرفته" },
          { key: "reports.tafriq", label: "مشاهده تفریغ بودجه" },
          { key: "reports.export", label: "خروجی Excel" },
        ],
      },
      {
        title: "مدیریت کاربران",
        icon: "👤",
        keys: [
          { key: "users.view", label: "مشاهده کاربران" },
          { key: "users.add", label: "افزودن کاربر" },
          { key: "users.edit", label: "ویرایش کاربر" },
          { key: "users.delete", label: "حذف کاربر" },
          { key: "users.permissions", label: "مدیریت دسترسی‌ها" },
        ],
      },
      {
        title: "سیستم",
        icon: "⚙️",
        keys: [
          { key: "fiscal_years.view", label: "مشاهده سال مالی" },
          { key: "fiscal_years.manage", label: "مدیریت سال مالی" },
          { key: "audit_log.view", label: "مشاهده لاگ سیستم" },
          { key: "municipality_info.view", label: "مشاهده مشخصات شهرداری" },
          { key: "municipality_info.edit", label: "ویرایش مشخصات شهرداری" },
        ],
      },
{
  title: "املاک",
  icon: "🏠",
  keys: [
    { key: "real_estate.view", label: "مشاهده املاک" },
    { key: "real_estate.add", label: "افزودن ملک" },
    { key: "real_estate.edit", label: "ویرایش ملک" },
    { key: "real_estate.delete", label: "حذف ملک" },
    { key: "real_estate.export", label: "خروجی املاک" },
  ],
},

    ];

    return jsonOk(groups);
  }

  // GET: Permission های یک کاربر
  if (
    url.pathname.match(/^\/api\/users\/\d+\/permissions$/) &&
    request.method === "GET"
  ) {
    const auth = await requireAuth(request, env, ["admin", "manager"]);
    if (!auth.ok) return auth.response;

    const userId = url.pathname.split("/")[3];

    const user = await env.DB.prepare(
      "SELECT id, username, full_name, role FROM users WHERE id = ?"
    )
      .bind(userId)
      .first();

    if (!user) {
      return jsonError("کاربر یافت نشد", 404);
    }

    const rolePerms = await env.DB.prepare(
      "SELECT permission_key, granted FROM role_permissions WHERE role = ?"
    )
      .bind(user.role)
      .all();

    const userPerms = await env.DB.prepare(
      "SELECT permission_key, granted FROM user_permissions WHERE user_id = ?"
    )
      .bind(userId)
      .all();

    return jsonOk({
      user: user,
      role_permissions: rolePerms.results,
      user_permissions: userPerms.results,
    });
  }

  // POST: ذخیره Permission های یک کاربر
  if (
    url.pathname.match(/^\/api\/users\/\d+\/permissions$/) &&
    request.method === "POST"
  ) {
    const auth = await requireAuth(request, env, ["admin"]);
    if (!auth.ok) return auth.response;

    const userId = url.pathname.split("/")[3];
    const { permissions } = await request.json();

    const user = await env.DB.prepare("SELECT id FROM users WHERE id = ?")
      .bind(userId)
      .first();

    if (!user) {
      return jsonError("کاربر یافت نشد", 404);
    }

    await env.DB.prepare("DELETE FROM user_permissions WHERE user_id = ?")
      .bind(userId)
      .run();

    for (const perm of permissions) {
      if (perm.granted === null || perm.granted === undefined) {
        await env.DB.prepare(
          `DELETE FROM user_permissions WHERE user_id = ? AND permission_key = ?`
        )
          .bind(userId, perm.permission_key)
          .run();
      } else {
        await env.DB.prepare(
          `INSERT OR REPLACE INTO user_permissions (user_id, permission_key, granted, granted_by)
           VALUES (?, ?, ?, ?)`
        )
          .bind(
            userId,
            perm.permission_key,
            perm.granted ? 1 : 0,
            auth.userData.userId
          )
          .run();
      }
    }

    ctx.waitUntil(
      logAction(
        env,
        request,
        auth.userData,
        "permissions_changed",
        "user",
        parseInt(userId),
        { count: permissions.length }
      )
    );

    return jsonOk({ success: true });
  }

  // GET: چک کردن permission کاربر فعلی
  if (url.pathname === "/api/me/permissions" && request.method === "GET") {
    const auth = await requireAuth(request, env);
    if (!auth.ok) return auth.response;

    const user = await env.DB.prepare("SELECT role FROM users WHERE id = ?")
      .bind(auth.userData.userId)
      .first();

    if (!user) {
      return jsonError("کاربر یافت نشد", 404);
    }

    const rolePerms = await env.DB.prepare(
      "SELECT permission_key, granted FROM role_permissions WHERE role = ? AND granted = 1"
    )
      .bind(user.role)
      .all();

    const userPerms = await env.DB.prepare(
      "SELECT permission_key, granted FROM user_permissions WHERE user_id = ?"
    )
      .bind(auth.userData.userId)
      .all();

    const permissions = {};
    rolePerms.results.forEach((p) => (permissions[p.permission_key] = true));
    userPerms.results.forEach(
      (p) => (permissions[p.permission_key] = p.granted === 1)
    );

    return jsonOk({ permissions });
  }

  return null;
}