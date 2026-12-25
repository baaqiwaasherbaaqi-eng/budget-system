// ============================================
// Routes: Signatures (امضای دیجیتال - Mock SMS)
// ============================================

import { toShamsi } from "../date.js";
import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handleSignatures(request, env, ctx, url) {
  // POST: ارسال OTP (mock)
  if (
    url.pathname === "/api/signatures/send-otp" &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const body = await request.json();
      const { entity_type, entity_id, employee_person_id, mobile } = body;

      if (!entity_type || !entity_id || !employee_person_id || !mobile) {
        return jsonError("اطلاعات ناقص", 400);
      }

      // تولید OTP تصادفی ۶ رقمی
      const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
      const nowShamsi = toShamsi(new Date());

      // ثبت در جدول signatures
      const result = await env.DB.prepare(
        `INSERT INTO signatures 
         (entity_type, entity_id, employee_person_id, mobile, otp_code, otp_sent_at, status, created_at_shamsi)
         VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, 'sent', ?)`
      )
        .bind(
          entity_type,
          entity_id,
          employee_person_id,
          mobile,
          otpCode,
          nowShamsi
        )
        .run();

      // ثبت در لاگ SMS (mock)
      await env.DB.prepare(
        `INSERT INTO sms_log 
         (mobile, message, message_type, provider, status, entity_type, entity_id, employee_person_id, sent_at_shamsi)
         VALUES (?, ?, 'otp', 'mock', 'sent', ?, ?, ?, ?)`
      )
        .bind(
          mobile,
          `کد تایید امضای دیجیتال شما: ${otpCode}`,
          entity_type,
          entity_id,
          employee_person_id,
          nowShamsi
        )
        .run();

      console.log(`🔐 [MOCK SMS] OTP برای ${mobile}: ${otpCode}`);

      return jsonOk({
        success: true,
        signature_id: result.meta.last_row_id,
        mock_otp: otpCode,
        message: "کد تایید ارسال شد (mock)",
      });
    } catch (error) {
      console.error("Send OTP error:", error);
      return jsonError(error.message, 500);
    }
  }

  // POST: تأیید OTP و امضا
  if (url.pathname === "/api/signatures/verify" && request.method === "POST") {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const body = await request.json();
      const { signature_id, otp_code } = body;

      if (!signature_id || !otp_code) {
        return jsonError("اطلاعات ناقص", 400);
      }

      const signature = await env.DB.prepare(
        `SELECT * FROM signatures WHERE id = ? AND status = 'sent'`
      )
        .bind(signature_id)
        .first();

      if (!signature) {
        return jsonError("امضا یافت نشد یا منقضی شده", 404);
      }

      if (signature.otp_attempts >= 5) {
        await env.DB.prepare(
          `UPDATE signatures SET status = 'failed' WHERE id = ?`
        )
          .bind(signature_id)
          .run();

        return jsonError("تعداد تلاش بیش از حد مجاز", 400);
      }

      if (signature.otp_code !== otp_code) {
        await env.DB.prepare(
          `UPDATE signatures SET otp_attempts = otp_attempts + 1 WHERE id = ?`
        )
          .bind(signature_id)
          .run();

        return jsonError("کد تایید اشتباه است", 400);
      }

      // تأیید موفق
      await env.DB.prepare(
        `UPDATE signatures 
         SET status = 'verified', 
             otp_verified_at = CURRENT_TIMESTAMP,
             signed_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      )
        .bind(signature_id)
        .run();

      // آپدیت حکم/قرارداد
      if (signature.entity_type === "decree") {
        await env.DB.prepare(
          `UPDATE decrees 
           SET status = 'signed', 
               signed_at = CURRENT_TIMESTAMP,
               signed_by_employee = 1
           WHERE id = ?`
        )
          .bind(signature.entity_id)
          .run();
      }

      return jsonOk({
        success: true,
        message: "امضا با موفقیت ثبت شد",
      });
    } catch (error) {
      console.error("Verify OTP error:", error);
      return jsonError(error.message, 500);
    }
  }

  // GET: وضعیت امضاهای یک حکم
  if (
    url.pathname.match(/^\/api\/signatures\/\w+\/\d+$/) &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const parts = url.pathname.split("/");
      const entityType = parts[3];
      const entityId = parts[4];

      // whitelist entity_type
      if (!["decree", "contract"].includes(entityType)) {
        return jsonError("نوع موجودیت نامعتبر", 400);
      }

      const signatures = await env.DB.prepare(
        `SELECT id, entity_type, entity_id, mobile, status, otp_sent_at, otp_verified_at, signed_at
         FROM signatures 
         WHERE entity_type = ? AND entity_id = ?
         ORDER BY id DESC`
      )
        .bind(entityType, entityId)
        .all();

      return jsonOk(signatures.results);
    } catch (error) {
      console.error("Signatures GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}