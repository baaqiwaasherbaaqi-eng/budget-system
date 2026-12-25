// ============================================
// Routes: Person Users (ساخت کاربر برای شخص)
// ============================================

import { hashPassword } from "../auth.js";
import { toShamsi } from "../date.js";
import { generateRandomPassword } from "../utils/password.js";
import { getRoleFromPosition } from "../utils/role.js";
import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handlePersonUsers(request, env, ctx, url) {
  // POST: ساخت کاربر برای شخص
  if (
    url.pathname.match(/^\/api\/persons\/\d+\/create-user$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const personId = url.pathname.split("/")[3];

      const person = await env.DB.prepare(
        "SELECT id, full_name, national_id, mobile FROM persons WHERE id = ?"
      )
        .bind(personId)
        .first();

      if (!person) {
        return jsonError("شخص یافت نشد", 404);
      }

      if (!person.national_id) {
        return jsonError("کد ملی ثبت نشده", 400);
      }

      if (!person.mobile) {
        return jsonError("شماره موبایل ثبت نشده", 400);
      }

      // چک: کاربر قبلاً ساخته شده؟
      const existingUser = await env.DB.prepare(
        "SELECT id FROM users WHERE username = ?"
      )
        .bind(person.national_id)
        .first();

      if (existingUser) {
        return jsonError("این کاربر قبلاً ساخته شده", 400);
      }

      // پست سازمانی اصلی + نام سازمان (BUG FIX: organization از base_data)
      const primaryOrg = await env.DB.prepare(
        `SELECT po.organization_id, po.role, bd.title as org_title
         FROM person_organizations po
         LEFT JOIN base_data bd ON po.organization_id = bd.id
         WHERE po.person_id = ? AND po.is_primary = 1 LIMIT 1`
      )
        .bind(personId)
        .first();

      const position = primaryOrg ? primaryOrg.role : null;
      const organizationName = primaryOrg ? primaryOrg.org_title : null;
      const role = getRoleFromPosition(position);

      // پسورد تصادفی
      const tempPassword = generateRandomPassword(8);
      const passwordHash = await hashPassword(tempPassword);
      const nowShamsi = toShamsi(new Date());

      const result = await env.DB.prepare(
        `INSERT INTO users (username, password_hash, full_name, role, organization, is_active)
         VALUES (?, ?, ?, ?, ?, 1)`
      )
        .bind(
          person.national_id,
          passwordHash,
          person.full_name,
          role,
          organizationName
        )
        .run();

      const userId = result.meta.last_row_id;

      // آپدیت person.user_id
      await env.DB.prepare("UPDATE persons SET user_id = ? WHERE id = ?")
        .bind(userId, personId)
        .run();

      // ثبت در log (mock SMS)
      await env.DB.prepare(
        `INSERT INTO user_creation_log
         (person_id, national_id, username, temp_password, mobile, status, created_at_shamsi)
         VALUES (?, ?, ?, ?, ?, 'created', ?)`
      )
        .bind(
          personId,
          person.national_id,
          person.national_id,
          tempPassword,
          person.mobile,
          nowShamsi
        )
        .run();

      console.log(`📱 [MOCK SMS] به ${person.mobile}:`);
      console.log(`   نام کاربری: ${person.national_id}`);
      console.log(`   رمز عبور: ${tempPassword}`);
      console.log(`   نقش: ${role}`);

      return jsonOk(
        {
          success: true,
          user_id: userId,
          username: person.national_id,
          temp_password: tempPassword,
          role: role,
          position: position,
          organization: organizationName,
          mobile: person.mobile,
          message: "کاربر ساخته شد و رمز (mock) به موبایل ارسال شد",
        },
        201
      );
    } catch (error) {
      console.error("Create user error:", error);
      return jsonError(error.message, 500);
    }
  }

  // GET: آیا این شخص کاربر داره؟
  if (
    url.pathname.match(/^\/api\/persons\/\d+\/user-status$/) &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const personId = url.pathname.split("/")[3];

      const person = await env.DB.prepare(
        `SELECT p.id, p.national_id, p.user_id,
                u.username, u.role, u.is_active
         FROM persons p
         LEFT JOIN users u ON p.user_id = u.id
         WHERE p.id = ?`
      )
        .bind(personId)
        .first();

      if (!person) {
        return jsonError("شخص یافت نشد", 404);
      }

      const lastLog = await env.DB.prepare(
        `SELECT * FROM user_creation_log 
         WHERE person_id = ? 
         ORDER BY id DESC LIMIT 1`
      )
        .bind(personId)
        .first();

      return jsonOk({
        has_user: !!person.user_id,
        user_id: person.user_id,
        username: person.username,
        role: person.role,
        is_active: person.is_active,
        last_creation: lastLog,
      });
    } catch (error) {
      console.error("User status error:", error);
      return jsonError(error.message, 500);
    }
  }

  // POST: ساخت کاربر برای یه شخص خاص (fix)
  if (
    url.pathname.match(/^\/api\/persons\/\d+\/fix-user$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin"]);
      if (!auth.ok) return auth.response;

      const personId = url.pathname.split("/")[3];

      const person = await env.DB.prepare(
        "SELECT id, full_name, national_id, mobile FROM persons WHERE id = ?"
      )
        .bind(personId)
        .first();

      if (!person) {
        return jsonError("شخص یافت نشد", 404);
      }

      if (!person.national_id) {
        return jsonError("کد ملی ثبت نشده", 400);
      }

      const existing = await env.DB.prepare(
        "SELECT id FROM users WHERE username = ?"
      )
        .bind(person.national_id)
        .first();

      let userId;
      if (existing) {
        userId = existing.id;
      } else {
        const result = await env.DB.prepare(
          `INSERT INTO users 
           (username, password_hash, full_name, role, organization, is_active, mobile)
           VALUES (?, 'OTP_ONLY', ?, 'viewer', NULL, 1, ?)`
        )
          .bind(person.national_id, person.full_name, person.mobile || null)
          .run();

        userId = result.meta.last_row_id;
      }

      await env.DB.prepare("UPDATE persons SET user_id = ? WHERE id = ?")
        .bind(userId, personId)
        .run();

      return jsonOk({
        success: true,
        user_id: userId,
        username: person.national_id,
        message: "کاربر با موفقیت ساخته/لینک شد",
      });
    } catch (error) {
      return jsonError(error.message, 500);
    }
  }

  return null;
}