// ============================================
// Routes: Auth (Login + OTP + Test)
// ============================================

import { verifyPassword, generateToken } from "../auth.js";
import { toShamsi } from "../date.js";
import { logAction } from "../middleware/logger.js";
import { checkRateLimit } from "../middleware/rate-limit.js";
import { corsHeaders } from "../middleware/cors.js";
import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handleAuth(request, env, ctx, url) {
  // ========== تست ==========
  if (url.pathname === "/api/hello") {
    return jsonOk({ message: "سلام! سامانه بودجه شهرداری آماده است" });
  }

  if (url.pathname === "/api/test-db") {
    const result = await env.DB.prepare("SELECT 1 as test").first();
    return jsonOk({ message: "دیتابیس کار میکنه", result });
  }

  // ========== POST: درخواست کد لاگین (OTP) ==========
  if (url.pathname === "/api/login/request-otp" && request.method === "POST") {
    try {
      const body = await request.json();
      const nationalId = body.national_id;

      if (!nationalId) {
        return jsonError("کد ملی الزامی است", 400);
      }

      // چک کاربر
      const user = await env.DB.prepare(
        `SELECT u.id, u.username, u.full_name, u.role, u.organization, 
                u.is_active, u.mobile,
                p.mobile as person_mobile
         FROM users u
         LEFT JOIN persons p ON p.user_id = u.id
         WHERE u.username = ?`
      )
        .bind(nationalId)
        .first();

      if (!user) {
        return jsonError(
          "کاربری با این کد ملی یافت نشد. لطفاً با مدیر سیستم تماس بگیرید.",
          404
        );
      }

      if (!user.is_active) {
        return jsonError("حساب کاربری غیرفعال است", 403);
      }

      const mobile = user.mobile || user.person_mobile;

      if (!mobile) {
        return jsonError(
          "شماره موبایل شما ثبت نشده است. لطفاً با مدیر سیستم تماس بگیرید.",
          400
        );
      }

      // تولید کد ۶ رقمی
      const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
      const nowShamsi = toShamsi(new Date());

      // حذف OTP های قبلی pending
      await env.DB.prepare(
        "UPDATE login_otp SET status = 'expired' WHERE user_id = ? AND status = 'pending'"
      )
        .bind(user.id)
        .run();

      // ثبت OTP جدید
      const result = await env.DB.prepare(
        `INSERT INTO login_otp 
         (user_id, username, mobile, otp_code, otp_expires_at, ip_address, status, created_at_shamsi)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`
      )
        .bind(
          user.id,
          user.username,
          mobile,
          otpCode,
          expiresAt,
          request.headers.get("CF-Connecting-IP") || null,
          nowShamsi
        )
        .run();

      // Mock SMS
      console.log(`📱 [MOCK SMS] کد لاگین به ${mobile}:`);
      console.log(`   کد: ${otpCode}`);

      return jsonOk({
        success: true,
        otp_id: result.meta.last_row_id,
        mobile_masked:
          mobile.substring(0, 4) + "***" + mobile.substring(mobile.length - 3),
        message: "کد تایید به موبایل شما ارسال شد",
        mock_otp: otpCode, // ⚠️ فقط در حالت mock
        full_name: user.full_name,
      });
    } catch (error) {
      console.error("Request OTP error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ========== POST: تأیید OTP و ورود ==========
  if (url.pathname === "/api/login/verify-otp" && request.method === "POST") {
    try {
      const body = await request.json();
      const { otp_id, otp_code } = body;

      if (!otp_id || !otp_code) {
        return jsonError("کد و شناسه الزامی است", 400);
      }

      const otp = await env.DB.prepare(`SELECT * FROM login_otp WHERE id = ?`)
        .bind(otp_id)
        .first();

      if (!otp) {
        return jsonError("کد نامعتبر", 404);
      }

      if (otp.status !== "pending") {
        return jsonError("این کد قبلاً استفاده یا منقضی شده", 400);
      }

      // چک انقضا
      if (new Date(otp.otp_expires_at) < new Date()) {
        await env.DB.prepare(
          "UPDATE login_otp SET status = 'expired' WHERE id = ?"
        )
          .bind(otp_id)
          .run();
        return jsonError("کد منقضی شده است. دوباره تلاش کنید", 400);
      }

      // چک تعداد تلاش
      if (otp.attempts >= 5) {
        await env.DB.prepare(
          "UPDATE login_otp SET status = 'failed' WHERE id = ?"
        )
          .bind(otp_id)
          .run();
        return jsonError("تعداد تلاش بیش از حد مجاز", 400);
      }

      // چک کد
      if (otp.otp_code !== otp_code) {
        await env.DB.prepare(
          "UPDATE login_otp SET attempts = attempts + 1 WHERE id = ?"
        )
          .bind(otp_id)
          .run();
        return jsonError("کد اشتباه است", 400);
      }

      // موفق → getUser
      const user = await env.DB.prepare(
        "SELECT * FROM users WHERE id = ? AND is_active = 1"
      )
        .bind(otp.user_id)
        .first();

      if (!user) {
        return jsonError("کاربر یافت نشد یا غیرفعال است", 404);
      }

      // آپدیت OTP
      await env.DB.prepare(
        "UPDATE login_otp SET status = 'verified', verified_at = CURRENT_TIMESTAMP WHERE id = ?"
      )
        .bind(otp_id)
        .run();

      // توکن
      const token = await generateToken(
        user.id,
        user.username,
        user.role,
        env.JWT_SECRET
      );

      // لاگ
      ctx.waitUntil(
        logAction(
          env,
          request,
          { userId: user.id, username: user.username },
          "login",
          "user",
          user.id,
          { method: "otp" }
        )
      );

      return jsonOk({
        token,
        user: {
          id: user.id,
          username: user.username,
          full_name: user.full_name,
          role: user.role,
          organization: user.organization,
        },
      });
    } catch (error) {
      console.error("Verify OTP error:", error);
      return jsonError(error.message, 500);
    }
  }

  // ========== POST: ورود با رمز ==========
  if (url.pathname === "/api/login" && request.method === "POST") {
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const allowed = await checkRateLimit(env, ip, "login_attempt", 10, 60);

    if (!allowed) {
      return jsonError(
        "تعداد درخواست‌های شما بیش از حد مجاز است. لطفاً یک دقیقه صبر کنید.",
        429
      );
    }

    const { username, password } = await request.json();

    const user = await env.DB.prepare(
      "SELECT * FROM users WHERE username = ? AND is_active = 1"
    )
      .bind(username)
      .first();

    if (!user || !(await verifyPassword(password, user.password_hash))) {
      ctx.waitUntil(
        logAction(env, request, null, "login_failed", "user", null, {
          username: username,
          reason: !user ? "user_not_found" : "wrong_password",
        })
      );
      return jsonError("نام کاربری یا رمز عبور اشتباه است", 401);
    }

    const token = await generateToken(
      user.id,
      user.username,
      user.role,
      env.JWT_SECRET
    );

    ctx.waitUntil(
      logAction(
        env,
        request,
        { userId: user.id, username: user.username },
        "login",
        "user",
        user.id,
        { success: true }
      )
    );

    return jsonOk({
      token,
      user: {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        role: user.role,
        organization: user.organization,
      },
    });
  }

  return null; // ادامه به route بعدی
}