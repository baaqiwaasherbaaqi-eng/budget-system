import {
  hashPassword,
  verifyPassword,
  generateToken,
  verifyToken,
} from "./auth";

import { toShamsi } from "./date.js";
import { generateNextCode, buildTree, logBaseDataAction } from "./base-data.js";
import { generatePersonCode } from "./base-data.js";

import * as XLSX from "xlsx";


// همه ترکیب‌های ممکن کد ۵ رقمی اکسل به کد ۱۱ رقمی DB
function findParentServiceCandidates(excelServiceCode) {
  const padded = excelServiceCode.padStart(5, "0");
  const candidates = [];

  for (let missionLen = 1; missionLen <= 3; missionLen++) {
    for (let programLen = 1; programLen <= 3; programLen++) {
      const serviceLen = 5 - missionLen - programLen;
      if (serviceLen < 1) continue;

      const mission = padded.substring(0, missionLen).padStart(3, "0");
      const program = padded.substring(missionLen, missionLen + programLen).padStart(3, "0");
      const service = padded.substring(missionLen + programLen).padStart(5, "0");

      candidates.push(mission + program + service);
    }
  }

  return candidates;
}

// تبدیل اعداد فارسی به انگلیسی
function toEnglishNumbers(str) {
  if (!str) return str;
  return str.toString().replace(/[۰-۹]/g, function (d) {
    return "۰۱۲۳۴۵۶۷۸۹".indexOf(d);
  });
}

function excelServiceCodeToDbCode(excelCode) {
  const padded = excelCode.padStart(5, "0");
  const mission = padded.substring(0, 1).padStart(3, "0");
  const program = padded.substring(1, 3).padStart(3, "0");
  const service = padded.substring(3, 5).padStart(5, "0");
  return mission + program + service;
}

// ثبت لاگ
async function logAction(
  env,
  request,
  userData,
  action,
  entityType,
  entityId,
  details,
) {
  try {
    const ip =
      request.headers.get("CF-Connecting-IP") ||
      request.headers.get("X-Forwarded-For") ||
      "unknown";
    const userAgent = request.headers.get("User-Agent") || "unknown";

    await env.DB.prepare(
      `
      INSERT INTO audit_log (user_id, username, action, entity_type, entity_id, details, ip_address, user_agent)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
    )
      .bind(
        userData ? userData.userId : null,
        userData ? userData.username : null,
        action,
        entityType || null,
        entityId || null,
        details ? JSON.stringify(details) : null,
        ip,
        userAgent,
      )
      .run();
  } catch (error) {
    console.error("Audit log error:", error);
  }
}

// Rate Limiting ساده
async function checkRateLimit(
  env,
  ip,
  action,
  maxRequests = 10,
  windowSeconds = 60,
) {
  try {
    const windowStart = new Date(
      Date.now() - windowSeconds * 1000,
    ).toISOString();

    const result = await env.DB.prepare(
      `
      SELECT COUNT(*) as count FROM audit_log
      WHERE ip_address = ? AND action = ? AND created_at > ?
    `,
    )
      .bind(ip, action, windowStart)
      .first();

    return (result.count || 0) < maxRequests;
  } catch {
    return true; // در صورت خطا، اجازه بده
  }
}

// چک Permission
async function checkPermission(env, userId, permissionKey) {
  try {
    // گرفتن نقش کاربر
    const user = await env.DB.prepare("SELECT role FROM users WHERE id = ?")
      .bind(userId)
      .first();

    if (!user) return false;

    // admin همیشه دسترسی داره
    if (user.role === "admin") return true;

    // چک user_permissions (override)
    const userPerm = await env.DB.prepare(
      "SELECT granted FROM user_permissions WHERE user_id = ? AND permission_key = ?",
    )
      .bind(userId, permissionKey)
      .first();

    if (userPerm) {
      return userPerm.granted === 1;
    }

    // چک role_permissions
    const rolePerm = await env.DB.prepare(
      "SELECT granted FROM role_permissions WHERE role = ? AND permission_key = ?",
    )
      .bind(user.role, permissionKey)
      .first();

    if (rolePerm) {
      return rolePerm.granted === 1;
    }

    return false;
  } catch (error) {
    console.error("checkPermission error:", error);
    return false;
  }
}

// ============================================
// تعیین نقش کاربر بر اساس پست سازمانی
// ============================================
function getRoleFromPosition(position) {
  if (!position) return "viewer";

  const pos = position.trim();

  // نقش‌های manager
  const managerKeywords = ["شهردار", "معاون", "مدیر", "رئیس", "سرپرست"];
  for (const kw of managerKeywords) {
    if (pos.includes(kw)) return "manager";
  }

  // نقش‌های expert
  const expertKeywords = ["کارشناس", "مسئول", "کارشناس ارشد", "مشاور"];
  for (const kw of expertKeywords) {
    if (pos.includes(kw)) return "expert";
  }

  // سایر → viewer
  return "viewer";
}

// ============================================
// تولید پسورد تصادفی
// ============================================
function generateRandomPassword(length = 8) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  let pass = "";
  for (let i = 0; i < length; i++) {
    pass += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return pass;
}



// ============================================
// ثابت‌های انواع شخص (person_types)
// ============================================
const TAB_ICONS = {
  employee:  "👷",
  citizen:   "👤",
  legal:     "🏢",
  foreigner: "🌍",
};

const TAB_COLORS = {
  employee:  "#667eea",
  citizen:   "#28a745",
  legal:     "#6f42c1",
  foreigner: "#fd7e14",
};

const TAB_LABELS = {
  employee:  "کارکنان",
  citizen:   "شهروندان",
  legal:     "اشخاص حقوقی",
  foreigner: "خارج شهروندان",
};

const BASE_PERSON_TYPES = ["employee", "citizen", "legal", "foreigner"];


      // helper
      async function upsertBudgetLine(env, data) {
        const existing = await env.DB.prepare(
          `SELECT id, description_edited FROM budget_lines WHERE unique_hash = ?`
        )
          .bind(data.unique_hash)
          .first();

        if (existing) {
          if (!existing.description_edited) {
            await env.DB.prepare(
              `UPDATE budget_lines SET 
                description = ?, 
                organization_id = COALESCE(organization_id, ?),
                operational_id = COALESCE(operational_id, ?),
                is_active = 1,
                updated_at_shamsi = ?
               WHERE id = ?`
            )
              .bind(
                data.description,
                data.organization_id,
                data.operational_id || null,
                data.nowShamsi,
                existing.id
              )
              .run();
            return "updated";
          }
          // اگه description ویرایش شده، فقط is_active رو برگردون
          if (existing.description_edited) {
            await env.DB.prepare(
              `UPDATE budget_lines SET is_active = 1 WHERE id = ?`
            )
              .bind(existing.id)
              .run();
            return "updated";
          }
          return null;
        }

        await env.DB.prepare(
          `INSERT INTO budget_lines
           (fiscal_year_id, unique_hash, link_type, link_target_id, task_id,
            decree_item_code, organization_id, person_id, goods_id, operational_id,
            description, description_edited, is_auto_generated,
            priority, quantity, unit_price_current, inflation_rate,
            unit_price_adjusted, total_amount, status, is_active,
            created_by, created_at_shamsi, updated_at_shamsi)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1,
                   1, 1, 0, 0, 0, 0, 'draft', 1, ?, ?, ?)`
        )
          .bind(
            data.fiscal_year_id,
            data.unique_hash,
            data.link_type,
            data.link_target_id,
            data.task_id || null,
            data.decree_item_code || null,
            data.organization_id || null,
            data.person_id || null,
            data.goods_id || null,
            data.operational_id || null,
            data.description,
            data.created_by,
            data.nowShamsi,
            data.nowShamsi
          )
          .run();
        return "created";
      }

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    console.log("REQ:", request.method, url.pathname);
    const headers = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Content-Type": "application/json; charset=utf-8",
    };

    // هدایت خودکار مسیر ریشه به صفحه لاگین
    if (url.pathname === "/" || url.pathname === "") {
      return Response.redirect(url.origin + "/login", 302);
    }

    // CORS preflight
    if (request.method === "OPTIONS") {
      return new Response(null, { headers });
    }

    try {
      // ============================================
      // POST: درخواست کد لاگین (OTP)
      // ============================================
      if (
        url.pathname === "/api/login/request-otp" &&
        request.method === "POST"
      ) {
        try {
          const body = await request.json();
          const nationalId = body.national_id;

          if (!nationalId) {
            return new Response(
              JSON.stringify({ error: "کد ملی الزامی است" }),
              {
                status: 400,
                headers,
              },
            );
          }

          // چک کاربر
          const user = await env.DB.prepare(
            `SELECT u.id, u.username, u.full_name, u.role, u.organization, 
                    u.is_active, u.mobile,
                    p.mobile as person_mobile
             FROM users u
             LEFT JOIN persons p ON p.user_id = u.id
             WHERE u.username = ?`,
          )
            .bind(nationalId)
            .first();

          if (!user) {
            return new Response(
              JSON.stringify({
                error:
                  "کاربری با این کد ملی یافت نشد. لطفاً با مدیر سیستم تماس بگیرید.",
              }),
              {
                status: 404,
                headers,
              },
            );
          }

          if (!user.is_active) {
            return new Response(
              JSON.stringify({ error: "حساب کاربری غیرفعال است" }),
              {
                status: 403,
                headers,
              },
            );
          }

          // شماره موبایل
          const mobile = user.mobile || user.person_mobile;

          if (!mobile) {
            return new Response(
              JSON.stringify({
                error:
                  "شماره موبایل شما ثبت نشده است. لطفاً با مدیر سیستم تماس بگیرید.",
              }),
              {
                status: 400,
                headers,
              },
            );
          }

          // تولید کد ۶ رقمی
          const otpCode = Math.floor(
            100000 + Math.random() * 900000,
          ).toString();

          // تاریخ انقضا: ۵ دقیقه بعد
          const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

          const nowShamsi = toShamsi(new Date());

          // حذف OTP های قبلی pending
          await env.DB.prepare(
            "UPDATE login_otp SET status = 'expired' WHERE user_id = ? AND status = 'pending'",
          )
            .bind(user.id)
            .run();

          // ثبت OTP جدید
          const result = await env.DB.prepare(
            `INSERT INTO login_otp 
             (user_id, username, mobile, otp_code, otp_expires_at, ip_address, status, created_at_shamsi)
             VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
          )
            .bind(
              user.id,
              user.username,
              mobile,
              otpCode,
              expiresAt,
              request.headers.get("CF-Connecting-IP") || null,
              nowShamsi,
            )
            .run();

          // ============================================
          // Mock SMS
          // ============================================
          console.log(`📱 [MOCK SMS] کد لاگین به ${mobile}:`);
          console.log(`   کد: ${otpCode}`);

          return new Response(
            JSON.stringify({
              success: true,
              otp_id: result.meta.last_row_id,
              mobile_masked:
                mobile.substring(0, 4) +
                "***" +
                mobile.substring(mobile.length - 3),
              message: "کد تایید به موبایل شما ارسال شد",
              // ⚠️ فقط در حالت mock
              mock_otp: otpCode,
              full_name: user.full_name,
            }),
            {
              status: 200,
              headers,
            },
          );
        } catch (error) {
          console.error("Request OTP error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ============================================
      // POST: تأیید OTP و ورود
      // ============================================
      if (
        url.pathname === "/api/login/verify-otp" &&
        request.method === "POST"
      ) {
        try {
          const body = await request.json();
          const { otp_id, otp_code } = body;

          if (!otp_id || !otp_code) {
            return new Response(
              JSON.stringify({ error: "کد و شناسه الزامی است" }),
              {
                status: 400,
                headers,
              },
            );
          }

          const otp = await env.DB.prepare(
            `SELECT * FROM login_otp WHERE id = ?`,
          )
            .bind(otp_id)
            .first();

          if (!otp) {
            return new Response(JSON.stringify({ error: "کد نامعتبر" }), {
              status: 404,
              headers,
            });
          }

          if (otp.status !== "pending") {
            return new Response(
              JSON.stringify({ error: "این کد قبلاً استفاده یا منقضی شده" }),
              {
                status: 400,
                headers,
              },
            );
          }

          // چک انقضا
          if (new Date(otp.otp_expires_at) < new Date()) {
            await env.DB.prepare(
              "UPDATE login_otp SET status = 'expired' WHERE id = ?",
            )
              .bind(otp_id)
              .run();

            return new Response(
              JSON.stringify({ error: "کد منقضی شده است. دوباره تلاش کنید" }),
              {
                status: 400,
                headers,
              },
            );
          }

          // چک تعداد تلاش
          if (otp.attempts >= 5) {
            await env.DB.prepare(
              "UPDATE login_otp SET status = 'failed' WHERE id = ?",
            )
              .bind(otp_id)
              .run();

            return new Response(
              JSON.stringify({ error: "تعداد تلاش بیش از حد مجاز" }),
              {
                status: 400,
                headers,
              },
            );
          }

          // چک کد
          if (otp.otp_code !== otp_code) {
            await env.DB.prepare(
              "UPDATE login_otp SET attempts = attempts + 1 WHERE id = ?",
            )
              .bind(otp_id)
              .run();

            return new Response(JSON.stringify({ error: "کد اشتباه است" }), {
              status: 400,
              headers,
            });
          }

          // موفق → getUser
          const user = await env.DB.prepare(
            "SELECT * FROM users WHERE id = ? AND is_active = 1",
          )
            .bind(otp.user_id)
            .first();

          if (!user) {
            return new Response(
              JSON.stringify({ error: "کاربر یافت نشد یا غیرفعال است" }),
              {
                status: 404,
                headers,
              },
            );
          }

          // آپدیت OTP
          await env.DB.prepare(
            "UPDATE login_otp SET status = 'verified', verified_at = CURRENT_TIMESTAMP WHERE id = ?",
          )
            .bind(otp_id)
            .run();

          // توکن
          const token = await generateToken(
            user.id,
            user.username,
            user.role,
            env.JWT_SECRET,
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
              { method: "otp" },
            ),
          );

          return new Response(
            JSON.stringify({
              token,
              user: {
                id: user.id,
                username: user.username,
                full_name: user.full_name,
                role: user.role,
                organization: user.organization,
              },
            }),
            {
              status: 200,
              headers,
            },
          );
        } catch (error) {
          console.error("Verify OTP error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ========== ورود ==========

      if (url.pathname === "/api/login" && request.method === "POST") {
        // بررسی Rate Limit
        const ip = request.headers.get("CF-Connecting-IP") || "unknown";
        const allowed = await checkRateLimit(env, ip, "login_attempt", 10, 60);

        if (!allowed) {
          return new Response(
            JSON.stringify({
              error:
                "تعداد درخواست‌های شما بیش از حد مجاز است. لطفاً یک دقیقه صبر کنید.",
            }),
            { status: 429, headers },
          );
        }

        const { username, password } = await request.json();

        const user = await env.DB.prepare(
          "SELECT * FROM users WHERE username = ? AND is_active = 1",
        )
          .bind(username)
          .first();

        if (!user || !(await verifyPassword(password, user.password_hash))) {
          // ثبت لاگ ورود ناموفق
          ctx.waitUntil(
            logAction(env, request, null, "login_failed", "user", null, {
              username: username,
              reason: !user ? "user_not_found" : "wrong_password",
            }),
          );

          return new Response(
            JSON.stringify({
              error: "نام کاربری یا رمز عبور اشتباه است",
            }),
            { status: 401, headers },
          );
        }

        const token = await generateToken(
          user.id,
          user.username,
          user.role,
          env.JWT_SECRET,
        );

        // ثبت لاگ ورود موفق
        ctx.waitUntil(
          logAction(
            env,
            request,
            { userId: user.id, username: user.username },
            "login",
            "user",
            user.id,
            { success: true },
          ),
        );

        return new Response(
          JSON.stringify({
            token,
            user: {
              id: user.id,
              username: user.username,
              full_name: user.full_name,
              role: user.role,
              organization: user.organization,
            },
          }),
          { status: 200, headers },
        );
      }

      // ========== تست ==========
      if (url.pathname === "/api/hello") {
        return new Response(
          JSON.stringify({
            message: "سلام! سامانه بودجه شهرداری آماده است",
          }),
          { status: 200, headers },
        );
      }

      if (url.pathname === "/api/test-db") {
        const result = await env.DB.prepare("SELECT 1 as test").first();
        return new Response(
          JSON.stringify({
            message: "دیتابیس کار میکنه",
            result: result,
          }),
          { status: 200, headers },
        );
      }

      // ========== مدیریت سال مالی ==========

      // دریافت لیست سال‌های مالی
      if (url.pathname === "/api/fiscal-years" && request.method === "GET") {
        const years = await env.DB.prepare(
          "SELECT * FROM fiscal_years ORDER BY year DESC",
        ).all();

        return new Response(JSON.stringify(years.results), {
          status: 200,
          headers,
        });
      }

      // ساخت سال مالی جدید
      if (url.pathname === "/api/fiscal-years" && request.method === "POST") {
        const body = await request.json();
        const year = parseInt(toEnglishNumbers(body.year.toString()));
        const start_date = toEnglishNumbers(body.start_date);
        const end_date = toEnglishNumbers(body.end_date);

        // اعتبارسنجی
        if (!year || !start_date || !end_date) {
          return new Response(
            JSON.stringify({ error: "همه فیلدها الزامی است" }),
            {
              status: 400,
              headers,
            },
          );
        }

        try {
          const result = await env.DB.prepare(
            "INSERT INTO fiscal_years (year, start_date, end_date) VALUES (?, ?, ?)",
          )
            .bind(year, start_date, end_date)
            .run();

          return new Response(
            JSON.stringify({
              success: true,
              id: result.meta.last_row_id,
            }),
            { status: 201, headers },
          );
        } catch (error) {
          return new Response(
            JSON.stringify({ error: "این سال قبلاً ثبت شده" }),
            {
              status: 400,
              headers,
            },
          );
        }
      }

      // فعال کردن سال مالی
      if (
        url.pathname === "/api/fiscal-years/activate" &&
        request.method === "PUT"
      ) {
        const body = await request.json();
        const year = parseInt(toEnglishNumbers(body.year.toString()));

        console.log("Activating year:", year);

        await env.DB.prepare("UPDATE fiscal_years SET is_active = 0").run();

        await env.DB.prepare(
          "UPDATE fiscal_years SET is_active = 1, status = ? WHERE year = ?",
        )
          .bind("active", year)
          .run();

        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers,
        });
      }

      // حذف سال مالی
      if (
        url.pathname.startsWith("/api/fiscal-years/") &&
        request.method === "DELETE"
      ) {
        const rawYear = decodeURIComponent(url.pathname.split("/").pop());
        const year = parseInt(toEnglishNumbers(rawYear));

        await env.DB.prepare("DELETE FROM fiscal_years WHERE year = ?")
          .bind(year)
          .run();

        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers,
        });
      }

      // ویرایش سال مالی
      if (
        url.pathname.startsWith("/api/fiscal-years/edit/") &&
        request.method === "PUT"
      ) {
        try {
          const rawYear = decodeURIComponent(url.pathname.split("/").pop());
          const year = parseInt(toEnglishNumbers(rawYear));
          const { start_date, end_date } = await request.json();

          console.log("=== EDIT YEAR ===");
          console.log("Year:", year, "Start:", start_date, "End:", end_date);

          if (!start_date || !end_date) {
            return new Response(
              JSON.stringify({ error: "تاریخ‌ها الزامی است" }),
              {
                status: 400,
                headers,
              },
            );
          }

          const result = await env.DB.prepare(
            "UPDATE fiscal_years SET start_date = ?, end_date = ? WHERE year = ?",
          )
            .bind(start_date, end_date, year)
            .run();

          console.log("Update result:", JSON.stringify(result));

          return new Response(
            JSON.stringify({
              success: true,
              changes: result.meta.changes,
            }),
            { status: 200, headers },
          );
        } catch (error) {
          console.error("Edit year error:", error.message);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ========== اشخاص (Persons) ==========

      // GET: لیست اشخاص
      if (url.pathname === "/api/persons" && request.method === "GET") {
        const personType = url.searchParams.get("person_type");
        const parentId = url.searchParams.get("parent_id");
        const isActive = url.searchParams.get("is_active");

        let query = "SELECT * FROM persons WHERE 1=1";
        const params = [];

        if (personType) {
          query += " AND person_type = ?";
          params.push(personType);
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

               query += " ORDER BY sort_order, code";

        const items = await env.DB.prepare(query)
          .bind(...params)
          .all();

        return new Response(JSON.stringify(items.results), {
          status: 200,
          headers,
        });
      }

      // GET: درخت اشخاص
      if (url.pathname === "/api/persons/tree" && request.method === "GET") {
        const personType = url.searchParams.get("person_type");

        let query = "SELECT * FROM persons WHERE is_active = 1";
        const params = [];

        if (personType) {
          query += " AND person_type = ?";
          params.push(personType);
        }

                query += " ORDER BY sort_order, code";

        const items = await env.DB.prepare(query)
          .bind(...params)
          .all();
        const tree = buildTree(items.results);

        return new Response(JSON.stringify(tree), {
          status: 200,
          headers,
        });
      }

      // GET: کد بعدی
      if (
        url.pathname === "/api/persons/next-code" &&
        request.method === "GET"
      ) {
        try {
          const personType = url.searchParams.get("person_type");
          const parentId = url.searchParams.get("parent_id");

          const nextCode = await generatePersonCode(env, {
            person_type: personType,
            parent_id: parentId ? parseInt(parentId) : null,
          });

          return new Response(JSON.stringify({ next_code: nextCode }), {
            status: 200,
            headers,
          });
        } catch (error) {
          return new Response(JSON.stringify({ error: error.message }), {
            status: 400,
            headers,
          });
        }
      }

      // POST: افزودن شخص
      if (url.pathname === "/api/persons" && request.method === "POST") {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            const newPersonId = result.meta.last_row_id;

            // ============================================
            // ساخت خودکار کاربر (فقط برای سطح ۴ - اشخاص واقعی)
            // ============================================
            if (level === 4 && national_id) {
              try {
                // چک: کاربر قبلاً هست؟
                const existingUser = await env.DB.prepare(
                  "SELECT id FROM users WHERE username = ?",
                )
                  .bind(national_id)
                  .first();

                if (!existingUser) {
                  // پیش‌فرض viewer
                  const role = person_type === "employee" ? "viewer" : "viewer";

                  const userResult = await env.DB.prepare(
                    `INSERT INTO users 
                   (username, password_hash, full_name, role, organization, is_active, mobile)
                   VALUES (?, ?, ?, ?, ?, 1, ?)`,
                  )
                    .bind(
                      national_id,
                      "OTP_ONLY", // پسورد نداره، فقط OTP
                      full_name,
                      role,
                      null,
                      mobile || null,
                    )
                    .run();

                  const userId = userResult.meta.last_row_id;

                  // آپدیت person.user_id
                  await env.DB.prepare(
                    "UPDATE persons SET user_id = ? WHERE id = ?",
                  )
                    .bind(userId, newPersonId)
                    .run();

                  console.log(
                    `✅ کاربر خودکار ساخته شد: ${national_id} (${role})`,
                  );
                }
              } catch (userError) {
                console.error("Auto-create user error:", userError);
                // ادامه بده، خطای کاربر نباید مانع ساخت شخص بشه
              }
            }

            return new Response(
              JSON.stringify({
                success: true,
                id: newPersonId,
                code: code,
              }),
              { status: 201, headers },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const body = await request.json();
          const {
            person_type,
            full_name,
            first_name,
            last_name,
            national_id,
            economic_code,
            registration_number,
            father_name,
            mother_name,
            id_number,
            birth_date_shamsi,
            birth_place,
            gender,
            nationality,
            phone,
            mobile,
            address,
            postal_code,
            email,
            bank_name,
            bank_account,
            iban,
            parent_id,
            level_name,
            notes,
            extra_data,
          } = body;

          if (!person_type || !full_name) {
            return new Response(
              JSON.stringify({ error: "نوع شخص و نام کامل الزامی است" }),
              { status: 400, headers },
            );
          }

          // ⚠️ برای اشخاص واقعی (سطح ۴)، کد ملی و موبایل اجباری
          // (سطح ۴ = شخص نهایی، نه گروه)
          // این چک در انتهای API بعد از محاسبه level انجام می‌شه

          const validTypes = ["employee", "citizen", "legal", "foreigner"];
          if (!validTypes.includes(person_type)) {
            return new Response(JSON.stringify({ error: "نوع شخص نامعتبر" }), {
              status: 400,
              headers,
            });
          }

          const code = await generatePersonCode(env, {
            person_type,
            parent_id: parent_id || null,
          });

          let level = 1;
          if (parent_id) {
            const parent = await env.DB.prepare(
              "SELECT level FROM persons WHERE id = ?",
            )
              .bind(parent_id)
              .first();
            if (parent) level = parent.level + 1;
          }

          // چک اجباری بودن کد ملی و موبایل برای سطح ۴
          if (level === 4) {
            if (!national_id) {
              return new Response(
                JSON.stringify({ error: "کد ملی برای اشخاص الزامی است" }),
                { status: 400, headers },
              );
            }
            if (!mobile) {
              return new Response(
                JSON.stringify({ error: "شماره موبایل برای اشخاص الزامی است" }),
                { status: 400, headers },
              );
            }
          }

          const nowShamsi = toShamsi(new Date());

          const result = await env.DB.prepare(
            `INSERT INTO persons 
            (person_type, code, parent_id, level, level_name, full_name, 
             first_name, last_name, national_id, economic_code, registration_number, 
             father_name, mother_name, id_number, birth_date_shamsi, birth_place, gender, nationality,
             phone, mobile, address, postal_code, email,
             bank_name, bank_account, iban,
             notes, extra_data, created_at_shamsi, updated_at_shamsi)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
            .bind(
              person_type,
              code,
              parent_id || null,
              level,
              level_name || null,
              full_name,
              first_name || null,
              last_name || null,
              national_id || null,
              economic_code || null,
              registration_number || null,
              father_name || null,
              mother_name || null,
              id_number || null,
              birth_date_shamsi || null,
              birth_place || null,
              gender || null,
              nationality || "ایرانی",
              phone || null,
              mobile || null,
              address || null,
              postal_code || null,
              email || null,
              bank_name || null,
              bank_account || null,
              iban || null,
              notes || null,
              extra_data ? JSON.stringify(extra_data) : null,
              nowShamsi,
              nowShamsi,
            )
            .run();

          const newPersonId = result.meta.last_row_id;

          // ساخت خودکار کاربر (فقط اشخاص واقعی سطح ۴)
          if (level === 4 && national_id) {
            try {
              const existingUser = await env.DB.prepare(
                "SELECT id FROM users WHERE username = ?",
              )
                .bind(national_id)
                .first();

              let userId;
              if (existingUser) {
                userId = existingUser.id;
              } else {
                const userResult = await env.DB.prepare(
                  `INSERT INTO users 
                   (username, password_hash, full_name, role, organization, is_active, mobile)
                   VALUES (?, 'OTP_ONLY', ?, 'viewer', NULL, 1, ?)`,
                )
                  .bind(national_id, full_name, mobile || null)
                  .run();

                userId = userResult.meta.last_row_id;
              }

              await env.DB.prepare(
                "UPDATE persons SET user_id = ? WHERE id = ?",
              )
                .bind(userId, newPersonId)
                .run();
            } catch (userError) {
              console.error("Auto-create user error:", userError);
            }
          }

          return new Response(
            JSON.stringify({
              success: true,
              id: newPersonId,
              code: code,
            }),
            { status: 201, headers },
          );
        } catch (error) {
          console.error("Person POST error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // PUT: ویرایش شخص
      if (
        url.pathname.match(/^\/api\/persons\/\d+$/) &&
        request.method === "PUT"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const id = url.pathname.split("/").pop();
          const body = await request.json();

          const {
            full_name,
            first_name,
            last_name,
            national_id,
            economic_code,
            registration_number,
            father_name,
            mother_name,
            id_number,
            birth_date_shamsi,
            birth_place,
            gender,
            nationality,
            phone,
            mobile,
            address,
            postal_code,
            email,
            bank_name,
            bank_account,
            iban,
            notes,
            extra_data,
            is_active,
            level_name,
          } = body;

          if (!full_name) {
            return new Response(
              JSON.stringify({ error: "نام کامل الزامی است" }),
              {
                status: 400,
                headers,
              },
            );
          }

          const nowShamsi = toShamsi(new Date());

          const result = await env.DB.prepare(
            `UPDATE persons SET
              full_name = ?, first_name = ?, last_name = ?, national_id = ?, economic_code = ?, registration_number = ?,
              father_name = ?, mother_name = ?, id_number = ?, birth_date_shamsi = ?, birth_place = ?, gender = ?, nationality = ?,
              phone = ?, mobile = ?, address = ?, postal_code = ?, email = ?,
              bank_name = ?, bank_account = ?, iban = ?,
              notes = ?, extra_data = ?, is_active = ?, level_name = ?,
              updated_at = CURRENT_TIMESTAMP, updated_at_shamsi = ?
            WHERE id = ?`,
          )
            .bind(
              full_name,
              first_name || null,
              last_name || null,
              national_id || null,
              economic_code || null,
              registration_number || null,
              father_name || null,
              mother_name || null,
              id_number || null,
              birth_date_shamsi || null,
              birth_place || null,
              gender || null,
              nationality || "ایرانی",
              phone || null,
              mobile || null,
              address || null,
              postal_code || null,
              email || null,
              bank_name || null,
              bank_account || null,
              iban || null,
              notes || null,
              extra_data ? JSON.stringify(extra_data) : null,
              is_active !== undefined ? (is_active ? 1 : 0) : 1,
              level_name || null,
              nowShamsi,
              id,
            )
            .run();

          if (result.meta.changes === 0) {
            return new Response(JSON.stringify({ error: "شخص یافت نشد" }), {
              status: 404,
              headers,
            });
          }

          return new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers,
          });
        } catch (error) {
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }




// ============================================
// DELETE: حذف base_data (با حذف آبشاری زیرمجموعه‌ها)
// ============================================
// ============================================
// DELETE: حذف base_data (با حذف آبشاری زیرمجموعه‌ها)
// ============================================
if (
  url.pathname.match(/^\/api\/base-data\/\d+$/) &&
  request.method === "DELETE"
) {
  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: "احراز هویت لازم است" }),
        { status: 401, headers }
      );
    }

    const token = authHeader.replace("Bearer ", "");
    const userData = await verifyToken(token, env.JWT_SECRET);

    if (!userData || !["admin", "manager"].includes(userData.role)) {
      return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
        status: 403,
        headers,
      });
    }

    const id = url.pathname.split("/").pop();

    // ✅ گرفتن همه زیرمجموعه‌ها (recursive CTE)
    const descendants = await env.DB.prepare(
      `WITH RECURSIVE subtree(id) AS (
        SELECT id FROM base_data WHERE id = ?
        UNION ALL
        SELECT b.id FROM base_data b
        INNER JOIN subtree s ON b.parent_id = s.id
      )
      SELECT id FROM subtree`
    )
      .bind(id)
      .all();

    const allIds = descendants.results.map((r) => r.id);

    if (allIds.length === 0) {
      return new Response(JSON.stringify({ error: "ردیف یافت نشد" }), {
        status: 404,
        headers,
      });
    }

    // ============================================
    // ✅ جدید: پاک‌سازی ارتباطات اقتصادی
    // (قبل از حذف base_data)
    // ============================================
    const record = await env.DB.prepare(
      `SELECT section, type FROM base_data WHERE id = ?`
    ).bind(id).first();

    if (record) {
      // ✅ نقشه‌برداری (section, type) → link_type در economic_links
      let linkType = null;
      if (record.section === 'goods' && record.type === 'goods') {
        linkType = 'goods';
      } else if (record.section === 'organization' && record.type === 'general') {
        linkType = 'organization';
      } else if (record.section === 'decree_type' && record.type === 'decree') {
        linkType = 'decree_type';
      }
    
      if (linkType && allIds.length > 0) {
        const CLEAN_CHUNK = 500;
        for (let i = 0; i < allIds.length; i += CLEAN_CHUNK) {
          const chunk = allIds.slice(i, i + CLEAN_CHUNK);
          const ph = chunk.map(() => '?').join(',');
          await env.DB.prepare(
            `DELETE FROM economic_links WHERE link_type = ? AND target_id IN (${ph})`
          ).bind(linkType, ...chunk).run();
        }
      }
    }
    // ============================================
    // پایان بخش جدید
    // ============================================

    // ✅ حذف آبشاری (chunk شده)
    const CHUNK_SIZE = 50;
    for (let i = 0; i < allIds.length; i += CHUNK_SIZE) {
      const chunk = allIds.slice(i, i + CHUNK_SIZE);
      await env.DB.prepare(
        `DELETE FROM base_data WHERE id IN (${chunk.map(() => "?").join(",")})`
      )
        .bind(...chunk)
        .run();
    }

    // لاگ
    ctx.waitUntil(
      logAction(
        env,
        request,
        { userId: userData.userId, username: userData.username },
        "base_data_cascade_delete",
        "base_data",
        id,
        { deleted_count: allIds.length, deleted_ids: allIds }
      )
    );

    return new Response(
      JSON.stringify({
        success: true,
        deleted_count: allIds.length,
      }),
      { headers }
    );
  } catch (error) {
    console.error("base-data delete error:", error);
    return new Response(
      JSON.stringify({ error: "خطا در حذف: " + error.message }),
      { status: 500, headers }
    );
  }
}


// ============================================
// دانلود فایل اکسل نمونه اشخاص
// ============================================
if (url.pathname === "/api/persons/import-template" && request.method === "GET") {
  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), { status: 401, headers });
    }
    const token = authHeader.replace("Bearer ", "");
    const userData = await verifyToken(token, env.JWT_SECRET);
    if (!userData || !["admin", "manager"].includes(userData.role)) {
      return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), { status: 403, headers });
    }

    // ✅ داینامیک کردن نوع شخص در فایل نمونه
    const personTypesForTemplate = await env.DB.prepare(
      "SELECT code, label_fa FROM person_types WHERE is_active = 1 ORDER BY sort_order"
    ).all();

    const typeLabels = personTypesForTemplate.results.map(t => t.label_fa).join(" / ");
    const typeCodes = personTypesForTemplate.results.map(t => t.code).join(" / ");

    // ===== شیت ۱: داده‌ها =====
    const dataSheet = [
      [
        "full_name", "national_id", "mobile", "person_type",
        "first_name", "last_name", "father_name", "mother_name",
        "id_number", "birth_date_shamsi", "birth_place", "gender",
        "nationality", "phone", "address", "postal_code", "email",
        "bank_name", "bank_account", "iban", "economic_code",
        "registration_number", "level_name", "notes",
      ],
      [
        "علی رضایی", "0012345678", "09121234567", "کارمند",
        "علی", "رضایی", "حسن", "فاطمه",
        "1234", "1370/05/12", "تهران", "مرد",
        "ایرانی", "02112345678", "تهران، خیابان ولیعصر", "1234567890",
        "ali@example.com", "ملت", "1234567890",
        "IR123456789012345678901234", "4112345678", "", "کارمند",
        "ردیف نمونه — این ردیف را حذف کنید",
      ],
    ];

    const ws1 = XLSX.utils.aoa_to_sheet(dataSheet);
    ws1["!cols"] = [
      { wch: 20 }, { wch: 14 }, { wch: 14 }, { wch: 12 },
      { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 12 },
      { wch: 10 }, { wch: 16 }, { wch: 14 }, { wch: 8 },
      { wch: 10 }, { wch: 14 }, { wch: 30 }, { wch: 12 },
      { wch: 22 }, { wch: 12 }, { wch: 16 }, { wch: 28 },
      { wch: 14 }, { wch: 16 }, { wch: 12 }, { wch: 30 },
    ];




    // ===== شیت ۲: راهنما =====
    const helpSheet = [
      ["📖 راهنمای تکمیل فایل ایمپورت اشخاص", "", "", ""],
      ["", "", "", ""],
      ["ستون", "اجباری؟", "فرمت / مقادیر مجاز", "توضیح"],
      ["full_name", "✅ بله", "متن", "نام کامل شخص"],
      ["national_id", "✅ بله", "۱۰ رقم عددی", "کد ملی — باید یکتا باشد"],
      ["mobile", "✅ بله", "۰۹xxxxxxxxx (۱۱ رقم)", "شماره موبایل — با 09 شروع شود"],
      ["person_type", "✅ بله", typeLabels, `نوع شخص (انگلیسی هم قبول: ${typeCodes})`],
      ["first_name", "❌ خیر", "متن", "نام"],
      ["last_name", "❌ خیر", "متن", "نام خانوادگی"],
      ["father_name", "❌ خیر", "متن", "نام پدر"],
      ["mother_name", "❌ خیر", "متن", "نام مادر"],
      ["id_number", "❌ خیر", "متن", "شماره شناسنامه"],
      ["birth_date_shamsi", "❌ خیر", "YYYY/MM/DD (مثال: 1370/05/12)", "تاریخ تولد شمسی"],
      ["birth_place", "❌ خیر", "متن", "محل تولد"],
      ["gender", "❌ خیر", "مرد / زن", "جنسیت (male/female هم قبول)"],
      ["nationality", "❌ خیر", "متن (پیش‌فرض: ایرانی)", "ملیت"],
      ["phone", "❌ خیر", "متن", "تلفن ثابت"],
      ["address", "❌ خیر", "متن", "آدرس کامل"],
      ["postal_code", "❌ خیر", "۱۰ رقم عددی", "کد پستی"],
      ["email", "❌ خیر", "example@domain.com", "ایمیل"],
      ["bank_name", "❌ خیر", "متن", "نام بانک"],
      ["bank_account", "❌ خیر", "متن", "شماره حساب"],
      ["iban", "❌ خیر", "IR + ۲۴ رقم", "شماره شبا (مثال: IR123456789012345678901234)"],
      ["economic_code", "❌ خیر", "متن", "کد اقتصادی (برای اشخاص حقوقی)"],
      ["registration_number", "❌ خیر", "متن", "شماره ثبت (برای اشخاص حقوقی)"],
      ["level_name", "❌ خیر", "متن", "عنوان سطح (مثال: کارمند)"],
      ["notes", "❌ خیر", "متن", "یادداشت"],
      ["", "", "", ""],
      ["⚠️ نکات مهم:", "", "", ""],
      ["۱", "", "ردیف نمونه (ردیف دوم) را حذف کنید یا با اطلاعات واقعی جایگزین کنید.", ""],
      ["۲", "", "همه ردیف‌ها زیر شاخه سطح ۳ انتخاب‌شده در سامانه قرار می‌گیرند.", ""],
      ["۳", "", "برای هر شخص، به صورت خودکار یک کاربر با نقش viewer ساخته می‌شود.", ""],
      ["۴", "", "کد ملی تکراری (در فایل یا دیتابیس) باعث رد شدن ردیف می‌شود.", ""],
      ["۵", "", "کاربر می‌تواند از مقادیر انگلیسی هم استفاده کند (employee, male, ...).", ""],
      ["⚠️ نکته مهم درباره صفرهای اول", "", "ستون‌های national_id, mobile, postal_code, iban, bank_account را در اکسل به فرمت Text تغییر دهید تا صفرهای اول حفظ شوند.", ""],
    ];

    const ws2 = XLSX.utils.aoa_to_sheet(helpSheet);
    ws2["!cols"] = [
      { wch: 22 }, { wch: 10 }, { wch: 45 }, { wch: 35 },
    ];

    // استایل هدر (ضخیم)
    ws2["A3"].s = { font: { bold: true }, fill: { fgColor: { rgb: "FFE5E7EB" } } };
    ws2["B3"].s = { font: { bold: true }, fill: { fgColor: { rgb: "FFE5E7EB" } } };
    ws2["C3"].s = { font: { bold: true }, fill: { fgColor: { rgb: "FFE5E7EB" } } };
    ws2["D3"].s = { font: { bold: true }, fill: { fgColor: { rgb: "FFE5E7EB" } } };

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws1, "اشخاص");
    XLSX.utils.book_append_sheet(wb, ws2, "راهنما");

    const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" });

    return new Response(buf, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="persons-import-template.xlsx"',
        "Access-Control-Allow-Origin": "*",
      },
    });
  } catch (error) {
    console.error("Template error:", error);
    return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
  }
}

// ============================================
// ایمپورت اشخاص از اکسل
// ============================================
if (url.pathname === "/api/persons/import-excel" && request.method === "POST") {
  try {
    // ----- احراز هویت -----
    const authHeader = request.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), { status: 401, headers });
    }
    const token = authHeader.replace("Bearer ", "");
    const userData = await verifyToken(token, env.JWT_SECRET);
    if (!userData || !["admin", "manager"].includes(userData.role)) {
      return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), { status: 403, headers });
    }

    const body = await request.json();
    const { parent_id, rows } = body;

    // ----- اعتبارسنجی parent -----
    if (!parent_id) {
      return new Response(JSON.stringify({ error: "شاخه مقصد انتخاب نشده است" }), { status: 400, headers });
    }
    if (!Array.isArray(rows) || rows.length === 0) {
      return new Response(JSON.stringify({ error: "فایل خالی است یا ردیفی ندارد" }), { status: 400, headers });
    }

    const parent = await env.DB.prepare(
      "SELECT id, level, code, full_name, person_type FROM persons WHERE id = ? AND is_active = 1"
    ).bind(parent_id).first();

    if (!parent) {
      return new Response(JSON.stringify({ error: "شاخه مقصد یافت نشد" }), { status: 400, headers });
    }
    if (parent.level !== 3) {
      return new Response(JSON.stringify({
        error: `شاخه انتخاب‌شده باید در سطح ۳ باشد (سطح فعلی: ${parent.level})`
      }), { status: 400, headers });
    }

    // ----- نگاشت نوع شخص -----
   // ----- نگاشت نوع شخص (داینامیک از دیتابیس) -----
const personTypesRaw = await env.DB.prepare(
  "SELECT id, code, label_fa, tab_group FROM person_types WHERE is_active = 1"
).all();

// ✅ map: label/code → { id, code, label_fa, tab_group }
const PERSON_TYPE_MAP = {};
for (const pt of personTypesRaw.results) {
  const entry = {
    id: pt.id,
    code: pt.code,
    label_fa: pt.label_fa,
    tab_group: pt.tab_group, // employee / citizen / legal / foreigner
  };
  PERSON_TYPE_MAP[pt.code] = entry;
  PERSON_TYPE_MAP[pt.label_fa] = entry;
  PERSON_TYPE_MAP[pt.label_fa.trim()] = entry;
}

    const GENDER_MAP = {
  "مرد": "male", "male": "male", "M": "male", "m": "male",
  "زن": "female", "female": "female", "F": "female", "f": "female",
};

    // ----- ابزار اعتبارسنجی -----
    const isValidShamsiDate = (s) => {
      if (!/^\d{4}\/\d{2}\/\d{2}$/.test(s)) return false;
      const [y, m, d] = s.split("/").map(Number);
      if (y < 1300 || y > 1500) return false;
      if (m < 1 || m > 12) return false;
      if (d < 1 || d > 31) return false;
      return true;
    };
    const clean = (v) => (v === null || v === undefined ? "" : String(v).trim());

    // ----- چک کدهای ملی موجود در دیتابیس -----
    const incomingNationalIds = rows
      .map(r => clean(r.national_id))
      .filter(id => id.length > 0);

    const existingNationalIds = new Set();
    if (incomingNationalIds.length > 0) {
      // در گروه‌های ۵۰تایی چک کن (محدودیت D1)
      for (let i = 0; i < incomingNationalIds.length; i += 50) {
        const chunk = incomingNationalIds.slice(i, i + 50);
        const placeholders = chunk.map(() => "?").join(",");
        const found = await env.DB.prepare(
          `SELECT national_id FROM persons WHERE national_id IN (${placeholders})`
        ).bind(...chunk).all();
        for (const f of found.results) existingNationalIds.add(f.national_id);
      }
    }

    // ----- پردازش ردیف‌ها -----
    const errors = [];
    const validRows = [];
    const seenInFile = new Set();
    const nowShamsi = toShamsi(new Date());

        // ✅ شمارنده داخلی برای سطح ۴ — هم‌راستا با generatePersonCode
    // الگو: [7 رقم والد][3 رقم شماره] = 10 رقم
    const basePrefix = parent.code.substring(0, 7); // 7 رقم اول والد

    // بیشترین شماره موجود (3 رقم آخر) رو پیدا کن
    const existingChildren = await env.DB.prepare(
      "SELECT code FROM persons WHERE parent_id = ?"
    ).bind(parent_id).all();

    let maxSuffix = 0;
    for (const row of existingChildren.results) {
      const c = row.code;
      // کدهای سطح ۴ = 10 رقم — 3 رقم آخر رو بگیر
      if (c.length === 10) {
        const suffix = parseInt(c.substring(7, 10), 10);
        if (!isNaN(suffix) && suffix > maxSuffix) maxSuffix = suffix;
      }
    }
    let nextSeq = maxSuffix + 1;
    const seqWidth = 3; // ← حتماً 3 رقم (نه 4)

    for (let idx = 0; idx < rows.length; idx++) {
      const r = rows[idx];
      const rowNum = idx + 2; // +2 چون هدر ردیف ۱ است
      const fullName = clean(r.full_name);
      const displayName = fullName || `ردیف ${rowNum}`;

      const fail = (reason) => {
        errors.push({ row: rowNum, name: displayName, reason });
      };

      // ۱. نام کامل
      if (!fullName) { fail("نام کامل خالی است"); continue; }

      // ۲. کد ملی
      let nationalId = clean(r.national_id);
      if (!nationalId) { fail("کد ملی خالی است"); continue; }

      // حذف کاراکترهای غیر عددی
      nationalId = nationalId.replace(/[^\d]/g, "");

      if (!nationalId) { fail("کد ملی باید فقط عدد باشد"); continue; }

      // اگه کمتر از ۱۰ رقم بود → صفرهای اول اضافه کن
      if (nationalId.length < 10) {
        nationalId = nationalId.padStart(10, "0");
        console.log(`⚠️ ردیف ${rowNum}: کد ملی با صفر تکمیل شد → ${nationalId}`);
      }

      if (nationalId.length !== 10) {
        fail(`کد ملی باید ۱۰ رقم باشد (مقدار: ${nationalId}). اگر صفرهای اول در اکسل حذف شده‌اند، ستون را به Text تبدیل کنید.`);
        continue;
      }
      if (existingNationalIds.has(nationalId)) {
        fail(`کد ملی تکراری است (${nationalId})`);
        continue;
      }
      if (seenInFile.has(nationalId)) {
        fail(`کد ملی تکراری در فایل اکسل (${nationalId})`);
        continue;
      }

      // ۳. موبایل
      let mobile = clean(r.mobile);
      if (!mobile) { fail("شماره موبایل خالی است"); continue; }

      // حذف کاراکترهای غیر عددی
      mobile = mobile.replace(/[^\d]/g, "");

      // اگه ۱۰ رقم بود و با 9 شروع می‌شد → صفر اول اضافه کن
      if (mobile.length === 10 && mobile.startsWith("9")) {
        mobile = "0" + mobile;
        console.log(`⚠️ ردیف ${rowNum}: موبایل با صفر تکمیل شد → ${mobile}`);
      }

      if (!/^09\d{9}$/.test(mobile)) {
        fail(`فرمت موبایل نامعتبر است. باید ۱۱ رقم و با 09 شروع شود (مقدار: ${mobile})`);
        continue;
      }

// ۴. نوع شخص
const rawType = clean(r.person_type);
const ptEntry = PERSON_TYPE_MAP[rawType];
if (!ptEntry) {
  const allowedTypesList = Object.keys(PERSON_TYPE_MAP)
    .filter(k => PERSON_TYPE_MAP[k] && k !== PERSON_TYPE_MAP[k].code)
    .join(" / ");
  fail(`نوع شخص نامعتبر (${rawType || "خالی"}). مقادیر مجاز: ${allowedTypesList}`);
  continue;
}

// ✅ ستون person_type در persons همیشه tab_group است (employee/citizen/legal/foreigner)
const personType = ptEntry.tab_group;

// اطلاعات دقیق نوع سفارشی برای حفظ در extra_data
const personTypeMeta = {
  person_type_id: ptEntry.id,
  person_type_code: ptEntry.code,        // "type_6"
  person_type_label: ptEntry.label_fa,   // "کارگر شرکتی"
};

      // ۵. تاریخ تولد
      const birthDate = clean(r.birth_date_shamsi);
      if (birthDate && !isValidShamsiDate(birthDate)) {
        fail(`تاریخ تولد نامعتبر (${birthDate}). فرمت: YYYY/MM/DD`);
        continue;
      }

      // ۶. جنسیت
      const rawGender = clean(r.gender);
      let gender = null;
      if (rawGender) {
        gender = GENDER_MAP[rawGender];
        if (!gender) { fail(`جنسیت نامعتبر (${rawGender}). مقادیر مجاز: مرد / زن`); continue; }
      }

      // ۷. ایمیل
      const email = clean(r.email);
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        fail(`فرمت ایمیل نامعتبر است (${email})`);
        continue;
      }

      // ۸. کد پستی
      const postalCode = clean(r.postal_code);
      if (postalCode && !/^\d{10}$/.test(postalCode)) {
        fail(`کد پستی باید ۱۰ رقم باشد (${postalCode})`);
        continue;
      }

      // ۹. شبا
      const iban = clean(r.iban);
      if (iban && !/^IR\d{24}$/i.test(iban)) {
        fail(`شماره شبا نامعتبر است. باید IR + ۲۴ رقم باشد (${iban})`);
        continue;
      }

      // ✅ ردیف معتبر — کد 10 رقمی خالص (بدون خط تیره)
      seenInFile.add(nationalId);

      if (nextSeq > 999) {
        fail("حداکثر ۹۹۹ شخص برای هر دسته مجاز است");
        continue;
      }

      const code = basePrefix + String(nextSeq).padStart(seqWidth, "0");
      nextSeq++;

      validRows.push({
        code,
        full_name: fullName,
        national_id: nationalId,
        mobile,
        person_type: personType,                    // ← tab_group
        extra_data: JSON.stringify(personTypeMeta), // ← حفظ نوع دقیق
        first_name: clean(r.first_name) || null,
        last_name: clean(r.last_name) || null,
        father_name: clean(r.father_name) || null,
        mother_name: clean(r.mother_name) || null,
        id_number: clean(r.id_number) || null,
        birth_date_shamsi: birthDate || null,
        birth_place: clean(r.birth_place) || null,
        gender: gender,
        nationality: clean(r.nationality) || "ایرانی",
        phone: clean(r.phone) || null,
        address: clean(r.address) || null,
        postal_code: postalCode || null,
        email: email || null,
        bank_name: clean(r.bank_name) || null,
        bank_account: clean(r.bank_account) || null,
        iban: iban || null,
        economic_code: clean(r.economic_code) || null,
        registration_number: clean(r.registration_number) || null,
        level_name: clean(r.level_name) || null,
        notes: clean(r.notes) || null,
        row_num: rowNum,
      });
    }

    // ----- درج گروهی با batch (هر ۲۰ ردیف) -----
    let imported = 0;
    for (let i = 0; i < validRows.length; i += 20) {
      const chunk = validRows.slice(i, i + 20);
      const stmts = [];

      for (const v of chunk) {
        // درج شخص
        stmts.push(
          env.DB.prepare(
            `INSERT INTO persons
             (person_type, code, parent_id, level, level_name, full_name,
              first_name, last_name, national_id, economic_code, registration_number,
              father_name, mother_name, id_number, birth_date_shamsi, birth_place, gender, nationality,
              phone, mobile, address, postal_code, email,
              bank_name, bank_account, iban, notes, extra_data,
              created_at_shamsi, updated_at_shamsi)
             VALUES (?, ?, ?, 4, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            v.person_type, v.code, parent_id, v.level_name,
            v.full_name, v.first_name, v.last_name, v.national_id,
            v.economic_code, v.registration_number,
            v.father_name, v.mother_name, v.id_number,
            v.birth_date_shamsi, v.birth_place, v.gender, v.nationality,
            v.phone, v.mobile, v.address, v.postal_code, v.email,
            v.bank_name, v.bank_account, v.iban, v.notes, v.extra_data,
            nowShamsi, nowShamsi
          )
        );
        // درج کاربر (دست نزن)
        stmts.push(
          env.DB.prepare(
            `INSERT INTO users
             (username, password_hash, full_name, role, organization, is_active, mobile)
             VALUES (?, 'OTP_ONLY', ?, 'viewer', NULL, 1, ?)
             ON CONFLICT(username) DO NOTHING`
          ).bind(v.national_id, v.full_name, v.mobile)
        );
      }

      try {
        const results = await env.DB.batch(stmts);
        // هر دو (person + user) برای هر ردیف اجرا شد
        for (let j = 0; j < chunk.length; j++) {
          const personRes = results[j * 2];
          if (personRes && personRes.success) {
            // آپدیت user_id روی person
            const personId = personRes.meta.last_row_id;
            await env.DB.prepare(
              "UPDATE persons SET user_id = (SELECT id FROM users WHERE username = ?) WHERE id = ?"
            ).bind(chunk[j].national_id, personId).run();
            imported++;
          } else {
            errors.push({ row: chunk[j].row_num, name: chunk[j].full_name, reason: "خطای پایگاه داده" });
          }
        }
      } catch (batchErr) {
        console.error("Batch insert error:", batchErr);
        for (const v of chunk) {
          errors.push({ row: v.row_num, name: v.full_name, reason: "خطای پایگاه داده: " + batchErr.message });
        }
      }
    }

    // ----- لاگ -----
    ctx.waitUntil(logAction(env, request, userData, "persons_import", "persons", parent_id, {
      imported, failed: errors.length, total: rows.length
    }));

    // ----- نتیجه -----
    return new Response(JSON.stringify({
      success: true,
      total: rows.length,
      imported,
      failed: errors.length,
      errors,
    }), { status: 200, headers });

  } catch (error) {
    console.error("Import error:", error);
    return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
  }
}



// ============================================
// GET: لیست انواع شخص
// ============================================
if (url.pathname === "/api/person-types" && request.method === "GET") {
  try {
    const parentGroup = url.searchParams.get("parent_group");
    const activeOnly = url.searchParams.get("active_only") !== "0";

    let query = "SELECT * FROM person_types WHERE 1=1";
    const params = [];

    if (parentGroup) {
      query += " AND parent_group = ?";
      params.push(parentGroup);
    }
    if (activeOnly) {
      query += " AND is_active = 1";
    }
    query += " ORDER BY sort_order, id";

    const items = await env.DB.prepare(query).bind(...params).all();
    return new Response(JSON.stringify(items.results), { status: 200, headers });
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
  }
}

// ============================================
// POST: افزودن نوع شخص (کد/آیکون/رنگ خودکار)
// ============================================
if (url.pathname === "/api/person-types" && request.method === "POST") {
  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), { status: 401, headers });
    }
    const userData = await verifyToken(authHeader.replace("Bearer ", ""), env.JWT_SECRET);
    if (!userData || !["admin", "manager"].includes(userData.role)) {
      return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), { status: 403, headers });
    }

    const body = await request.json();
    const { label_fa, tab_group, sort_order } = body;

    // ✅ فقط label_fa اجباریه (کد خودکار ساخته می‌شه)
    if (!label_fa || !label_fa.trim()) {
      return new Response(JSON.stringify({ error: "عنوان فارسی الزامی است" }), { status: 400, headers });
    }

    const validTabs = ["employee", "citizen", "legal", "foreigner"];
    const finalTab = tab_group && validTabs.includes(tab_group) ? tab_group : "employee";

    // ✅ آیکون و رنگ خودکار بر اساس tab_group
    const icon = TAB_ICONS[finalTab] || "👤";
    const color = TAB_COLORS[finalTab] || "#667eea";

    const nowShamsi = toShamsi(new Date());

    // ۱) INSERT با کد موقت
    const tempCode = `tmp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const result = await env.DB.prepare(
      `INSERT INTO person_types
       (code, label_fa, label_en, color, icon, tab_group, sort_order, is_active, created_at_shamsi, updated_at_shamsi)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    ).bind(
      tempCode,
      label_fa.trim(),
      label_fa.trim(),
      color,
      icon,
      finalTab,
      parseInt(sort_order) || 0,
      nowShamsi,
      nowShamsi
    ).run();

    // ۲) UPDATE کد با id واقعی (خوانا + یکتا)
    const newId = result.meta.last_row_id;
    const finalCode = `type_${newId}`;
    await env.DB.prepare(
      `UPDATE person_types SET code = ? WHERE id = ?`
    ).bind(finalCode, newId).run();

    return new Response(JSON.stringify({
      success: true,
      id: newId,
      code: finalCode,
      icon,
      color,
    }), { status: 201, headers });

  } catch (error) {
    console.error("person-types POST error:", error);
    return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
  }
}
// ============================================
// PUT: ویرایش نوع شخص
// ============================================
if (url.pathname.match(/^\/api\/person-types\/\d+$/) && request.method === "PUT") {
  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader) return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), { status: 401, headers });
    const userData = await verifyToken(authHeader.replace("Bearer ", ""), env.JWT_SECRET);
    if (!userData || !["admin", "manager"].includes(userData.role)) {
      return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), { status: 403, headers });
    }

    const id = url.pathname.split("/").pop();
    const body = await request.json();
    const { label_fa, label_en, color, icon, sort_order, is_active } = body;

    if (!label_fa) {
      return new Response(JSON.stringify({ error: "عنوان الزامی است" }), { status: 400, headers });
    }

    const nowShamsi = toShamsi(new Date());
    await env.DB.prepare(
      `UPDATE person_types SET label_fa = ?, label_en = ?, color = ?, icon = ?, sort_order = ?, is_active = ?, updated_at_shamsi = ? WHERE id = ?`
    ).bind(
      label_fa, label_en || null, color || "#667eea", icon || "👤",
      parseInt(sort_order) || 0, is_active ? 1 : 0, nowShamsi, id
    ).run();

    return new Response(JSON.stringify({ success: true }), { status: 200, headers });
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
  }
}

// ============================================
// DELETE: حذف نوع شخص (فقط اگه استفاده نشده باشه)
// ============================================
if (url.pathname.match(/^\/api\/person-types\/\d+$/) && request.method === "DELETE") {
  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), { status: 401, headers });
    }
    const userData = await verifyToken(authHeader.replace("Bearer ", ""), env.JWT_SECRET);
    if (!userData || !["admin", "manager"].includes(userData.role)) {
      return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), { status: 403, headers });
    }

    const id = url.pathname.split("/").pop();
    const pt = await env.DB.prepare(
      "SELECT code, label_fa FROM person_types WHERE id = ?"
    ).bind(id).first();

    if (!pt) {
      return new Response(JSON.stringify({ error: "نوع شخص یافت نشد" }), { status: 404, headers });
    }

    // ✅ ۴ نوع پایه قابل حذف نیستن (از ثابت بالای فایل استفاده می‌کنیم)
    if (BASE_PERSON_TYPES.includes(pt.code)) {
      return new Response(JSON.stringify({
        error: "۴ نوع پایه (کارمند، شهروند، حقوقی، اتباع) قابل حذف نیستند. می‌توانید غیرفعالشان کنید."
      }), { status: 400, headers });
    }

    // چک: آیا در persons استفاده شده؟
    const used = await env.DB.prepare(
      "SELECT COUNT(*) as count FROM persons WHERE person_type = ?"
    ).bind(pt.code).first();

    if (used.count > 0) {
      return new Response(JSON.stringify({
        error: `این نوع شخص در ${used.count} رکورد استفاده شده و قابل حذف نیست. ابتدا آن‌ها را ویرایش کنید یا نوع را غیرفعال کنید.`
      }), { status: 400, headers });
    }

    await env.DB.prepare("DELETE FROM person_types WHERE id = ?").bind(id).run();
    return new Response(JSON.stringify({ success: true }), { status: 200, headers });

  } catch (error) {
    console.error("person-types DELETE error:", error);
    return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
  }
}

      // ============================================
      // بودجه پیشنهادی (budget_lines) — نسخه جدید
      // ============================================

      // GET: لیست ردیف‌های بودجه
      if (url.pathname === "/api/budget-lines" && request.method === "GET") {
        try {
          const fiscalYearId = url.searchParams.get("fiscal_year_id");
          const status = url.searchParams.get("status");

          let query = `
            SELECT bl.*,
                   org.code as organization_code,
                   org.title as organization_title,
                   p.full_name as person_name,
                   p.code as person_code,
                   op.code as operational_code,
                   op.title as operational_title,
                   g.code as goods_code,
                   g.title as goods_title,
                   dt.title as decree_type_title,
                   e.code as economic_code,
                   e.title as economic_title,
                   u.full_name as creator_name
            FROM budget_lines bl
            LEFT JOIN base_data org ON bl.organization_id = org.id
            LEFT JOIN persons p ON bl.person_id = p.id
            LEFT JOIN base_data op ON bl.operational_id = op.id
            LEFT JOIN base_data g ON bl.goods_id = g.id
            LEFT JOIN base_data dt ON bl.decree_type_id = dt.id
            LEFT JOIN base_data e ON bl.economic_id = e.id
            LEFT JOIN users u ON bl.created_by = u.id
            WHERE bl.is_active = 1
          `;
          const params = [];

          if (fiscalYearId) {
            query += " AND bl.fiscal_year_id = ?";
            params.push(parseInt(fiscalYearId));
          }
          if (status) {
            query += " AND bl.status = ?";
            params.push(status);
          }

          query += " ORDER BY bl.sort_order, bl.id";

          const items = await env.DB.prepare(query).bind(...params).all();

          return new Response(JSON.stringify(items.results), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("budget-lines GET error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // GET: نرخ تورم جاری برای یه سال مالی
      if (
        url.pathname === "/api/budget-lines/inflation-rate" &&
        request.method === "GET"
      ) {
        try {
          const fiscalYearId = url.searchParams.get("fiscal_year_id");

          let query = `
            SELECT rate_value, rate_type, unit, title
            FROM economic_rates
            WHERE rate_key = 'inflation' AND is_active = 1
          `;
          const params = [];

          if (fiscalYearId) {
            query += " AND (fiscal_year_id = ? OR fiscal_year_id IS NULL)";
            params.push(parseInt(fiscalYearId));
          } else {
            query += " AND fiscal_year_id IS NULL";
          }

          // اولویت: سال مالی خاص > نرخ جاری
          query += " ORDER BY CASE WHEN fiscal_year_id = ? THEN 0 ELSE 1 END LIMIT 1";
          if (fiscalYearId) params.push(parseInt(fiscalYearId));
          else params.push(-1);

          const rate = await env.DB.prepare(query).bind(...params).first();

          return new Response(
            JSON.stringify({
              inflation_rate: rate ? rate.rate_value : 0,
              rate_type: rate ? rate.rate_type : "percent",
              unit: rate ? rate.unit : "٪",
              title: rate ? rate.title : "نرخ تورم",
            }),
            { status: 200, headers }
          );
        } catch (error) {
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // GET: ارتباطات مؤثر (سازمان/شخص/کالا/حکم) برای یه ردیف اقتصادی
      if (
        url.pathname === "/api/budget-lines/effective-links" &&
        request.method === "GET"
      ) {
        try {
          const economicId = url.searchParams.get("economic_id");
          if (!economicId) {
            return new Response(
              JSON.stringify({ error: "economic_id الزامی است" }),
              { status: 400, headers }
            );
          }

          // ارتباطات خام این ردیف اقتصادی
          const links = await env.DB.prepare(
            `SELECT * FROM economic_links 
             WHERE economic_id = ? AND is_active = 1`
          )
            .bind(parseInt(economicId))
            .all();

          // برای شخص، inherit/exclusion باید اعمال بشه
          // از API موجود effective استفاده می‌کنیم — ولی اینجا مستقیم هم می‌شه
          const result = {
            organizations: [],
            persons: [],
            goods: [],
            decree_types: [],
          };

          for (const link of links.results) {
            if (link.is_excluded === 1) continue;

            if (link.link_type === "organization" && link.is_excluded === 0) {
              result.organizations.push({
                id: link.target_id,
                code: link.target_code,
                title: link.target_title,
              });
            } else if (link.link_type === "goods" && link.is_excluded === 0) {
              result.goods.push({
                id: link.target_id,
                code: link.target_code,
                title: link.target_title,
              });
            } else if (
              link.link_type === "decree_type" &&
              link.is_excluded === 0
            ) {
              result.decree_types.push({
                id: link.target_id,
                code: link.target_code,
                title: link.target_title,
              });
            } else if (link.link_type === "person" && link.is_excluded === 0) {
              result.persons.push({
                id: link.target_id,
                code: link.target_code,
                title: link.target_title,
                inherit: link.inherit,
              });
            }
          }

          // برای شخص: اگه inherit داریم، همه زیرمجموعه‌ها رو هم اضافه کن
          const personsWithInherit = result.persons.filter(
            (p) => p.inherit === 1
          );
          if (personsWithInherit.length > 0) {
            const existingIds = new Set(result.persons.map((p) => p.id));
            for (const parent of personsWithInherit) {
              // گرفتن همه زیرمجموعه‌های سطح ۴ این والد
              const descendants = await env.DB.prepare(
                `WITH RECURSIVE subtree(id) AS (
                  SELECT id FROM persons WHERE id = ?
                  UNION ALL
                  SELECT p.id FROM persons p
                  INNER JOIN subtree s ON p.parent_id = s.id
                )
                SELECT p.id, p.code, p.full_name as title
                FROM persons p
                INNER JOIN subtree s ON p.id = s.id
                WHERE p.level = 4 AND p.is_active = 1`
              )
                .bind(parent.id)
                .all();

              for (const d of descendants.results) {
                if (!existingIds.has(d.id)) {
                  result.persons.push({
                    id: d.id,
                    code: d.code,
                    title: d.title,
                    inherit: 0,
                    inherited_from: parent.id,
                  });
                  existingIds.add(d.id);
                }
              }
            }
          }

          return new Response(JSON.stringify(result), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("effective-links error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // POST: ایجاد ردیف بودجه
      if (url.pathname === "/api/budget-lines" && request.method === "POST") {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              { status: 401, headers }
            );
          }
          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);
          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(
              JSON.stringify({ error: "دسترسی غیرمجاز" }),
              { status: 403, headers }
            );
          }

          const body = await request.json();
          const {
            fiscal_year_id,
            organization_id,
            person_id,
            operational_id,
            goods_id,
            decree_type_id,
            economic_id,
            description,
            priority,
            target_date_shamsi,
            neighborhood,
            consumption_type,
            quantity,
            unit,
            unit_price_current,
            inflation_rate,
            quantity_approved,
            amount_final_municipality,
            amount_approved_1405,
            amount_approved_council,
            amount_approved_1404,
            notes,
          } = body;

          if (!fiscal_year_id || !organization_id || !description) {
            return new Response(
              JSON.stringify({
                error: "سال مالی، سازمان و شرح مصرف الزامی است",
              }),
              { status: 400, headers }
            );
          }

          // محاسبات
          const qty = parseFloat(quantity) || 1;
          const unitPrice = parseFloat(unit_price_current) || 0;
          const infl = parseFloat(inflation_rate) || 0;
          const unitPriceAdjusted = unitPrice * (1 + infl / 100);
          const totalAmount = qty * unitPriceAdjusted;

          const nowShamsi = toShamsi(new Date());

          const result = await env.DB.prepare(
            `INSERT INTO budget_lines
             (fiscal_year_id, organization_id, person_id, operational_id,
              goods_id, decree_type_id, economic_id,
              description, priority, target_date_shamsi, neighborhood, consumption_type,
              quantity, unit, unit_price_current, inflation_rate, unit_price_adjusted, total_amount,
              quantity_approved, amount_final_municipality, amount_approved_1405,
              amount_approved_council, amount_approved_1404,
              status, notes, created_by, created_at_shamsi, updated_at_shamsi)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?)`
          )
            .bind(
              parseInt(fiscal_year_id),
              parseInt(organization_id),
              person_id ? parseInt(person_id) : null,
              operational_id ? parseInt(operational_id) : null,
              goods_id ? parseInt(goods_id) : null,
              decree_type_id ? parseInt(decree_type_id) : null,
              economic_id ? parseInt(economic_id) : null,
              description,
              parseInt(priority) || 1,
              target_date_shamsi || null,
              neighborhood || null,
              consumption_type || null,
              qty,
              unit || null,
              unitPrice,
              infl,
              unitPriceAdjusted,
              totalAmount,
              quantity_approved ? parseFloat(quantity_approved) : null,
              amount_final_municipality ? parseFloat(amount_final_municipality) : null,
              amount_approved_1405 ? parseFloat(amount_approved_1405) : null,
              amount_approved_council ? parseFloat(amount_approved_council) : null,
              amount_approved_1404 ? parseFloat(amount_approved_1404) : null,
              notes || null,
              userData.userId,
              nowShamsi,
              nowShamsi
            )
            .run();

          return new Response(
            JSON.stringify({
              success: true,
              id: result.meta.last_row_id,
            }),
            { status: 201, headers }
          );
        } catch (error) {
          console.error("budget-lines POST error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // PUT: ویرایش ردیف بودجه
      if (
        url.pathname.match(/^\/api\/budget-lines\/\d+$/) &&
        request.method === "PUT"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              { status: 401, headers }
            );
          }
          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);
          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(
              JSON.stringify({ error: "دسترسی غیرمجاز" }),
              { status: 403, headers }
            );
          }

          const id = url.pathname.split("/").pop();
          const body = await request.json();
          const {
            organization_id,
            person_id,
            operational_id,
            goods_id,
            decree_type_id,
            economic_id,
            description,
            priority,
            target_date_shamsi,
            neighborhood,
            consumption_type,
            quantity,
            unit,
            unit_price_current,
            inflation_rate,
            quantity_approved,
            amount_final_municipality,
            amount_approved_1405,
            amount_approved_council,
            amount_approved_1404,
            status,
            notes,
          } = body;

          const qty = parseFloat(quantity) || 1;
          const unitPrice = parseFloat(unit_price_current) || 0;
          const infl = parseFloat(inflation_rate) || 0;
          const unitPriceAdjusted = unitPrice * (1 + infl / 100);
          const totalAmount = qty * unitPriceAdjusted;

          const nowShamsi = toShamsi(new Date());

          const result = await env.DB.prepare(
            `UPDATE budget_lines SET
              organization_id = ?, person_id = ?, operational_id = ?,
              goods_id = ?, decree_type_id = ?, economic_id = ?,
              description = ?, priority = ?, target_date_shamsi = ?,
              neighborhood = ?, consumption_type = ?,
              quantity = ?, unit = ?, unit_price_current = ?,
              inflation_rate = ?, unit_price_adjusted = ?, total_amount = ?,
              quantity_approved = ?, amount_final_municipality = ?,
              amount_approved_1405 = ?, amount_approved_council = ?,
              amount_approved_1404 = ?,
              status = ?, notes = ?,
              updated_at = CURRENT_TIMESTAMP, updated_at_shamsi = ?
             WHERE id = ?`
          )
            .bind(
              parseInt(organization_id),
              person_id ? parseInt(person_id) : null,
              operational_id ? parseInt(operational_id) : null,
              goods_id ? parseInt(goods_id) : null,
              decree_type_id ? parseInt(decree_type_id) : null,
              economic_id ? parseInt(economic_id) : null,
              description,
              parseInt(priority) || 1,
              target_date_shamsi || null,
              neighborhood || null,
              consumption_type || null,
              qty,
              unit || null,
              unitPrice,
              infl,
              unitPriceAdjusted,
              totalAmount,
              quantity_approved ? parseFloat(quantity_approved) : null,
              amount_final_municipality ? parseFloat(amount_final_municipality) : null,
              amount_approved_1405 ? parseFloat(amount_approved_1405) : null,
              amount_approved_council ? parseFloat(amount_approved_council) : null,
              amount_approved_1404 ? parseFloat(amount_approved_1404) : null,
              status || "draft",
              notes || null,
              nowShamsi,
              id
            )
            .run();

          if (result.meta.changes === 0) {
            return new Response(
              JSON.stringify({ error: "ردیف یافت نشد" }),
              { status: 404, headers }
            );
          }

          return new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("budget-lines PUT error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // DELETE: حذف ردیف بودجه
      if (
        url.pathname.match(/^\/api\/budget-lines\/\d+$/) &&
        request.method === "DELETE"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              { status: 401, headers }
            );
          }
          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);
          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(
              JSON.stringify({ error: "دسترسی غیرمجاز" }),
              { status: 403, headers }
            );
          }

          const id = url.pathname.split("/").pop();

          await env.DB.prepare(
            "UPDATE budget_lines SET is_active = 0 WHERE id = ?"
          )
            .bind(id)
            .run();

          return new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers,
          });
        } catch (error) {
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // GET: وظائف یه شخص (برای cascade انتخاب عملیاتی)
      if (
        url.pathname.match(/^\/api\/budget-lines\/person-tasks\/\d+$/) &&
        request.method === "GET"
      ) {
        try {
          const personId = url.pathname.split("/").pop();

          const tasks = await env.DB.prepare(
            `SELECT et.id, et.task_id, et.task_type, et.percentage,
                    bd.code, bd.title, bd.type
             FROM employee_tasks et
             LEFT JOIN base_data bd ON et.task_id = bd.id
             WHERE et.person_id = ? AND (et.is_active IS NULL OR et.is_active = 1)
             ORDER BY et.id`
          )
            .bind(personId)
            .all();

          return new Response(JSON.stringify(tasks.results), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("person-tasks error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ============================================
      // POST: sync خودکار budget_lines از economic_links
      // ============================================
      if (
        url.pathname === "/api/budget-lines/sync" &&
        request.method === "POST"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              { status: 401, headers }
            );
          }
          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);
          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(
              JSON.stringify({ error: "دسترسی غیرمجاز" }),
              { status: 403, headers }
            );
          }

          const body = await request.json();
          const { fiscal_year_id } = body;
          if (!fiscal_year_id) {
            return new Response(
              JSON.stringify({ error: "سال مالی الزامی است" }),
              { status: 400, headers }
            );
          }

          const nowShamsi = toShamsi(new Date());
          let created = 0;
          let updated = 0;
          let deactivated = 0;

          // همه ردیف‌های اقتصادی
          const econRows = await env.DB.prepare(
            `SELECT id, code, title FROM base_data 
             WHERE section = 'economic' AND is_active = 1`
          ).all();

          const seenHashes = new Set();

          for (const econ of econRows.results) {
            // ارتباطات این economic
            const links = await env.DB.prepare(
              `SELECT * FROM economic_links 
               WHERE economic_id = ? AND is_active = 1`
            )
              .bind(econ.id)
              .all();

            if (links.results.length === 0) continue;

            // سازمان پایه (اولین organization)
            const orgLink = links.results.find(
              (l) => l.link_type === "organization" && l.is_excluded === 0
            );
            const baseOrgId = orgLink ? orgLink.target_id : null;

            // ۱. اشخاص + وظائف
            const personLinks = links.results.filter(
              (l) => l.link_type === "person" && l.is_excluded === 0
            );
            for (const pLink of personLinks) {
              const tasks = await env.DB.prepare(
                `SELECT et.task_id, bd.code, bd.title
                 FROM employee_tasks et
                 LEFT JOIN base_data bd ON et.task_id = bd.id
                 WHERE et.person_id = ? AND (et.is_active IS NULL OR et.is_active = 1)`
              )
                .bind(pLink.target_id)
                .all();

              if (tasks.results.length === 0) {
                // بدون وظیفه
                const hash = `${econ.id}-person-${pLink.target_id}`;
                seenHashes.add(hash);
                const r = await upsertBudgetLine(env, {
                  fiscal_year_id,
                  unique_hash: hash,
                  link_type: "person",
                  link_target_id: pLink.target_id,
                  organization_id: baseOrgId,
                  description: `${econ.title} - ${pLink.target_title}`,
                  description_edited: 0,
                  created_by: userData.userId,
                  nowShamsi,
                });
                if (r === "created") created++;
                else if (r === "updated") updated++;
              } else {
                for (const task of tasks.results) {
                  const hash = `${econ.id}-person-${pLink.target_id}-task-${task.task_id}`;
                  seenHashes.add(hash);
                  const r = await upsertBudgetLine(env, {
                    fiscal_year_id,
                    unique_hash: hash,
                    link_type: "person",
                    link_target_id: pLink.target_id,
                    task_id: task.task_id,
                    operational_id: task.task_id,
                    organization_id: baseOrgId,
                    description: `${econ.title} - ${pLink.target_title} - ${task.title || ""}`,
                    description_edited: 0,
                    created_by: userData.userId,
                    nowShamsi,
                  });
                  if (r === "created") created++;
                  else if (r === "updated") updated++;
                }
              }
            }

            // ۲. کالا / خدمات
            const goodsLinks = links.results.filter(
              (l) => l.link_type === "goods" && l.is_excluded === 0
            );
            for (const gLink of goodsLinks) {
              const hash = `${econ.id}-goods-${gLink.target_id}`;
              seenHashes.add(hash);
              const r = await upsertBudgetLine(env, {
                fiscal_year_id,
                unique_hash: hash,
                link_type: "goods",
                link_target_id: gLink.target_id,
                goods_id: gLink.target_id,
                organization_id: baseOrgId,
                description: `${econ.title} - ${gLink.target_title}`,
                description_edited: 0,
                created_by: userData.userId,
                nowShamsi,
              });
              if (r === "created") created++;
              else if (r === "updated") updated++;
            }

            // ۳. احکام → همه decree ها از این نوع → همه items با amount > 0
            const decreeLinks = links.results.filter(
              (l) => l.link_type === "decree_type" && l.is_excluded === 0
            );
            for (const dLink of decreeLinks) {
              // همه احکام این نوع (فعال)
              const decrees = await env.DB.prepare(
                `SELECT id, employee_person_id, items 
                 FROM decrees 
                 WHERE decree_type = ? AND is_active = 1`
              )
                .bind(dLink.target_code)
                .all();

              for (const decree of decrees.results) {
                let items = [];
                try {
                  items = JSON.parse(decree.items || "[]");
                } catch (e) {}

                for (const item of items) {
                  if (!item.amount || item.amount <= 0) continue;
                  const hash = `${econ.id}-decree-${dLink.target_id}-d${decree.id}-item-${item.code}`;
                  seenHashes.add(hash);
                  const r = await upsertBudgetLine(env, {
                    fiscal_year_id,
                    unique_hash: hash,
                    link_type: "decree_type",
                    link_target_id: dLink.target_id,
                    decree_item_code: item.code,
                    person_id: decree.employee_person_id,
                    organization_id: baseOrgId,
                    description: `${econ.title} - ${item.title}`,
                    description_edited: 0,
                    created_by: userData.userId,
                    nowShamsi,
                  });
                  if (r === "created") created++;
                  else if (r === "updated") updated++;
                }
              }
            }
          }

          // ردیف‌های auto_generated که دیگه توی seenHashes نیستن → is_active=0
          const existing = await env.DB.prepare(
            `SELECT id, unique_hash FROM budget_lines
             WHERE fiscal_year_id = ? AND is_auto_generated = 1 AND is_active = 1`
          )
            .bind(fiscal_year_id)
            .all();

          for (const ex of existing.results) {
            if (!seenHashes.has(ex.unique_hash)) {
              await env.DB.prepare(
                `UPDATE budget_lines SET is_active = 0, updated_at_shamsi = ? WHERE id = ?`
              )
                .bind(nowShamsi, ex.id)
                .run();
              deactivated++;
            }
          }

          return new Response(
            JSON.stringify({
              success: true,
              created,
              updated,
              deactivated,
              total_hashes: seenHashes.size,
            }),
            { status: 200, headers }
          );
        } catch (error) {
          console.error("sync error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }





      // ========== طبقه‌بندی اقتصادی ==========

      // دریافت لیست طبقه‌بندی‌ها (از base_data)
      if (
        url.pathname === "/api/economic-classifications" &&
        request.method === "GET"
      ) {
        const fiscalYearId = url.searchParams.get("fiscal_year_id");
        const type = url.searchParams.get("type");

        let query =
          "SELECT * FROM base_data WHERE section = 'economic' AND is_active = 1";
        const params = [];

        if (fiscalYearId) {
          query += " AND (fiscal_year_id = ? OR fiscal_year_id IS NULL)";
          params.push(fiscalYearId);
        }

        if (type) {
          query += " AND type = ?";
          params.push(type);
        }

        query += " ORDER BY code";

        const items = await env.DB.prepare(query)
          .bind(...params)
          .all();

        return new Response(JSON.stringify(items.results), {
          status: 200,
          headers,
        });
      }

      // ساخت طبقه‌بندی جدید
      if (
        url.pathname === "/api/economic-classifications" &&
        request.method === "POST"
      ) {
        const {
          fiscal_year_id,
          type,
          category,
          main_code,
          chapter_code,
          sub_code,
          title,
          parent_id,
        } = await request.json();

        // اعتبارسنجی
        if (
          !fiscal_year_id ||
          !type ||
          !category ||
          !main_code ||
          !chapter_code ||
          !sub_code ||
          !title
        ) {
          return new Response(
            JSON.stringify({ error: "همه فیلدها الزامی است" }),
            {
              status: 400,
              headers,
            },
          );
        }

        try {
          const result = await env.DB.prepare(
            `
            INSERT INTO economic_classifications 
            (fiscal_year_id, type, category, main_code, chapter_code, sub_code, title, parent_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `,
          )
            .bind(
              fiscal_year_id,
              type,
              category,
              main_code,
              chapter_code,
              sub_code,
              title,
              parent_id || null,
            )
            .run();

          return new Response(
            JSON.stringify({
              success: true,
              id: result.meta.last_row_id,
            }),
            { status: 201, headers },
          );
        } catch (error) {
          return new Response(JSON.stringify({ error: "خطا در ثبت" }), {
            status: 400,
            headers,
          });
        }
      }

      // حذف طبقه‌بندی
      if (
        url.pathname.startsWith("/api/economic-classifications/") &&
        request.method === "DELETE"
      ) {
        const id = url.pathname.split("/").pop();

        await env.DB.prepare(
          "DELETE FROM economic_classifications WHERE id = ?",
        )
          .bind(id)
          .run();

        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers,
        });
      }

      // ========== ساختار سازمانی ==========

      // دریافت لیست سازمان‌ها (از base_data)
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

        const items = await env.DB.prepare(query)
          .bind(...params)
          .all();

        return new Response(JSON.stringify(items.results), {
          status: 200,
          headers,
        });
      }

      // ساخت سازمان جدید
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
          return new Response(
            JSON.stringify({ error: "همه فیلدهای الزامی را پر کنید" }),
            {
              status: 400,
              headers,
            },
          );
        }

        try {
          const result = await env.DB.prepare(
            `
            INSERT INTO organizations 
            (fiscal_year_id, name, type, manager_name, finance_manager_name, parent_id, is_cost_center)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `,
          )
            .bind(
              fiscal_year_id,
              name,
              type,
              manager_name || null,
              finance_manager_name || null,
              parent_id || null,
              is_cost_center ? 1 : 0,
            )
            .run();

          const newPoId = result.meta.last_row_id;

          // ============================================
          // آپدیت نقش کاربر (اگه سازمان اصلی بود)
          // ============================================
          if (is_primary && role) {
            try {
              const person = await env.DB.prepare(
                "SELECT user_id FROM persons WHERE id = ?",
              )
                .bind(personId)
                .first();

              if (person && person.user_id) {
                const newRole = getRoleFromPosition(role);

                await env.DB.prepare(
                  "UPDATE users SET role = ?, organization = ? WHERE id = ?",
                )
                  .bind(newRole, role, person.user_id)
                  .run();

                console.log(`✅ نقش کاربر آپدیت شد: ${newRole} (پست: ${role})`);
              }
            } catch (roleError) {
              console.error("Update role error:", roleError);
            }
          }

          return new Response(
            JSON.stringify({
              success: true,
              id: newPoId,
            }),
            {
              status: 201,
              headers,
            },
          );
        } catch (error) {
          return new Response(JSON.stringify({ error: "خطا در ثبت" }), {
            status: 400,
            headers,
          });
        }
      }

      // حذف سازمان
      if (
        url.pathname.startsWith("/api/organizations/") &&
        request.method === "DELETE"
      ) {
        const id = url.pathname.split("/").pop();

        await env.DB.prepare("DELETE FROM organizations WHERE id = ?")
          .bind(id)
          .run();

        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers,
        });
      }

      // ========== بودجه پیشنهادی ==========

      // دریافت لیست بودجه‌ها
      if (
        url.pathname === "/api/budget-proposals" &&
        request.method === "GET"
      ) {
        const fiscalYearId = url.searchParams.get("fiscal_year_id");

        let query = `
              SELECT bp.*, 
                     org.title as organization_name,
                     ec.title as economic_title,
                     ec.code as economic_sub_code,
                     ec.type as economic_type,
                     u.full_name as proposer_name
              FROM budget_proposals bp
              LEFT JOIN base_data org ON bp.organization_id = org.id
              LEFT JOIN base_data ec ON bp.economic_class_id = ec.id
              LEFT JOIN users u ON bp.proposed_by = u.id
            `;
        const params = [];

        if (fiscalYearId) {
          query += " WHERE bp.fiscal_year_id = ?";
          params.push(fiscalYearId);
        }

        query += " ORDER BY bp.created_at DESC";

        const items = await env.DB.prepare(query)
          .bind(...params)
          .all();

        return new Response(JSON.stringify(items.results), {
          status: 200,
          headers,
        });
      }

      // ثبت بودجه جدید
      if (
        url.pathname === "/api/budget-proposals" &&
        request.method === "POST"
      ) {
        const {
          fiscal_year_id,
          organization_id,
          economic_class_id,
          title,
          amount,
          description,
        } = await request.json();

        if (
          !fiscal_year_id ||
          !organization_id ||
          !economic_class_id ||
          !title ||
          !amount
        ) {
          return new Response(
            JSON.stringify({ error: "همه فیلدهای الزامی را پر کنید" }),
            {
              status: 400,
              headers,
            },
          );
        }

        // گرفتن userId از توکن
        const authHeader = request.headers.get("Authorization");
        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);

        if (!userData) {
          return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
            status: 401,
            headers,
          });
        }

        // اعتبارسنجی: organization_id و economic_class_id باید توی base_data باشن
        const org = await env.DB.prepare(
          "SELECT id FROM base_data WHERE id = ? AND section = 'organization'",
        )
          .bind(organization_id)
          .first();

        if (!org) {
          return new Response(
            JSON.stringify({ error: "سازمان انتخاب شده معتبر نیست" }),
            { status: 400, headers },
          );
        }

        const econ = await env.DB.prepare(
          "SELECT id FROM base_data WHERE id = ? AND section = 'economic'",
        )
          .bind(economic_class_id)
          .first();

        if (!econ) {
          return new Response(
            JSON.stringify({
              error: "طبقه‌بندی اقتصادی انتخاب شده معتبر نیست",
            }),
            { status: 400, headers },
          );
        }

        try {
          const nowShamsi = toShamsi(new Date());

          const result = await env.DB.prepare(
            `
                  INSERT INTO budget_proposals 
                  (fiscal_year_id, organization_id, economic_class_id, title, amount, description, proposed_by, created_at_shamsi)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                `,
          )
            .bind(
              fiscal_year_id,
              organization_id,
              economic_class_id,
              title,
              amount,
              description || null,
              userData.userId,
              nowShamsi,
            )
            .run();

          return new Response(
            JSON.stringify({
              success: true,
              id: result.meta.last_row_id,
            }),
            { status: 201, headers },
          );
        } catch (error) {
          console.error("Budget proposal POST error:", error);
          return new Response(
            JSON.stringify({ error: "خطا در ثبت: " + error.message }),
            { status: 400, headers },
          );
        }
      }

      // حذف بودجه
      if (
        url.pathname.startsWith("/api/budget-proposals/") &&
        request.method === "DELETE"
      ) {
        const id = url.pathname.split("/").pop();

        await env.DB.prepare("DELETE FROM budget_proposals WHERE id = ?")
          .bind(id)
          .run();

        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers,
        });
      }

      // ========== تایید و تصویب بودجه ==========

      // تغییر وضعیت بودجه
      if (
        url.pathname === "/api/budget-proposals/change-status" &&
        request.method === "PUT"
      ) {
        const { id, new_status, comment } = await request.json();

        if (!id || !new_status) {
          return new Response(JSON.stringify({ error: "اطلاعات ناقص" }), {
            status: 400,
            headers,
          });
        }

        // گرفتن userId از توکن
        const authHeader = request.headers.get("Authorization");
        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);

        if (!userData) {
          return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
            status: 401,
            headers,
          });
        }

        // دریافت وضعیت فعلی
        const current = await env.DB.prepare(
          "SELECT status FROM budget_proposals WHERE id = ?",
        )
          .bind(id)
          .first();

        if (!current) {
          return new Response(JSON.stringify({ error: "بودجه یافت نشد" }), {
            status: 404,
            headers,
          });
        }

        // جلوگیری از تغییر وضعیت تکراری
        if (current.status === new_status) {
          return new Response(
            JSON.stringify({
              error: "این بودجه در حال حاضر در این وضعیت است",
            }),
            { status: 400, headers },
          );
        }

        // جلوگیری از تغییر وضعیت تکراری
        if (current.status === new_status) {
          return new Response(
            JSON.stringify({
              error: "این بودجه در حال حاضر در این وضعیت است",
            }),
            { status: 400, headers },
          );
        }

        // بررسی دسترسی بر اساس وضعیت جدید
        const statusPermissions = {
          submitted: ["expert", "manager", "admin"],
          manager_approved: ["manager", "admin"],
          finance_approved: ["manager", "admin"],
          approved: ["admin"],
          rejected: ["manager", "admin"],
          draft: ["admin"],
        };

        // ادمین همیشه دسترسی داره
        if (userData.role !== "admin") {
          const allowedRoles = statusPermissions[new_status] || [];
          if (!allowedRoles.includes(userData.role)) {
            return new Response(
              JSON.stringify({
                error: "شما دسترسی این تغییر وضعیت را ندارید",
              }),
              { status: 403, headers },
            );
          }
        }

        // ثبت در تاریخچه
        try {
          await env.DB.prepare(
            `
            INSERT INTO approval_history 
            (budget_proposal_id, from_status, to_status, action_by, comment)
            VALUES (?, ?, ?, ?, ?)
          `,
          )
            .bind(
              id,
              current.status,
              new_status,
              userData.userId,
              comment || null,
            )
            .run();
        } catch (historyError) {
          return new Response(
            JSON.stringify({
              error: "خطا در ثبت تاریخچه: " + historyError.message,
              details: {
                id: id,
                from_status: current.status,
                to_status: new_status,
                action_by: userData.userId,
              },
            }),
            { status: 500, headers },
          );
        }

        // آپدیت وضعیت
        await env.DB.prepare(
          "UPDATE budget_proposals SET status = ? WHERE id = ?",
        )
          .bind(new_status, id)
          .run();

        // ثبت لاگ
        ctx.waitUntil(
          logAction(
            env,
            request,
            userData,
            "budget_status_changed",
            "budget_proposal",
            id,
            { from: current.status, to: new_status, comment: comment },
          ),
        );

        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers,
        });
      }

      // دریافت تاریخچه تایید یک بودجه
      if (
        url.pathname.startsWith("/api/approval-history/") &&
        request.method === "GET"
      ) {
        const budgetId = url.pathname.split("/").pop();

        const history = await env.DB.prepare(
          `
          SELECT ah.*, u.full_name as action_by_name
          FROM approval_history ah
          LEFT JOIN users u ON ah.action_by = u.id
          WHERE ah.budget_proposal_id = ?
          ORDER BY ah.action_at DESC
        `,
        )
          .bind(budgetId)
          .all();

        return new Response(JSON.stringify(history.results), {
          status: 200,
          headers,
        });
      }

      // ========== گزارشات ==========

      // گزارش خلاصه بودجه
      if (url.pathname === "/api/reports/summary" && request.method === "GET") {
        const fiscalYearId = url.searchParams.get("fiscal_year_id");

        if (!fiscalYearId) {
          return new Response(
            JSON.stringify({ error: "سال مالی الزامی است" }),
            {
              status: 400,
              headers,
            },
          );
        }

        // جمع کل بر اساس وضعیت
        const byStatus = await env.DB.prepare(
          `
          SELECT status, COUNT(*) as count, SUM(amount) as total
          FROM budget_proposals
          WHERE fiscal_year_id = ?
          GROUP BY status
        `,
        )
          .bind(fiscalYearId)
          .all();

        // جمع کل بر اساس سازمان
        const byOrganization = await env.DB.prepare(
          `
          SELECT o.name as organization_name, COUNT(*) as count, SUM(bp.amount) as total
          FROM budget_proposals bp
          LEFT JOIN organizations o ON bp.organization_id = o.id
          WHERE bp.fiscal_year_id = ?
          GROUP BY bp.organization_id
          ORDER BY total DESC
        `,
        )
          .bind(fiscalYearId)
          .all();

        // جمع کل بر اساس نوع (منابع/مصارف)
        const byType = await env.DB.prepare(
          `
          SELECT ec.type, COUNT(*) as count, SUM(bp.amount) as total
          FROM budget_proposals bp
          LEFT JOIN economic_classifications ec ON bp.economic_class_id = ec.id
          WHERE bp.fiscal_year_id = ?
          GROUP BY ec.type
        `,
        )
          .bind(fiscalYearId)
          .all();

        // جمع کل
        const total = await env.DB.prepare(
          `
          SELECT SUM(amount) as total_amount, COUNT(*) as total_count
          FROM budget_proposals
          WHERE fiscal_year_id = ?
        `,
        )
          .bind(fiscalYearId)
          .first();

        return new Response(
          JSON.stringify({
            total: total,
            byStatus: byStatus.results,
            byOrganization: byOrganization.results,
            byType: byType.results,
          }),
          { status: 200, headers },
        );
      }

      // گزارش تفصیلی
      if (
        url.pathname === "/api/reports/detailed" &&
        request.method === "GET"
      ) {
        const fiscalYearId = url.searchParams.get("fiscal_year_id");

        if (!fiscalYearId) {
          return new Response(
            JSON.stringify({ error: "سال مالی الزامی است" }),
            {
              status: 400,
              headers,
            },
          );
        }

        const items = await env.DB.prepare(
          `
          SELECT bp.*, 
                 o.name as organization_name,
                 ec.title as economic_title,
                 ec.sub_code as economic_sub_code,
                 ec.type as economic_type,
                 u.full_name as proposer_name
          FROM budget_proposals bp
          LEFT JOIN organizations o ON bp.organization_id = o.id
          LEFT JOIN economic_classifications ec ON bp.economic_class_id = ec.id
          LEFT JOIN users u ON bp.proposed_by = u.id
          WHERE bp.fiscal_year_id = ?
          ORDER BY bp.created_at DESC
        `,
        )
          .bind(fiscalYearId)
          .all();

        return new Response(JSON.stringify(items.results), {
          status: 200,
          headers,
        });
      }

      // ========== تخصیص اعتبار ==========

      // دریافت لیست تخصیص‌ها
      if (url.pathname === "/api/allocations" && request.method === "GET") {
        const fiscalYearId = url.searchParams.get("fiscal_year_id");
        const organizationId = url.searchParams.get("organization_id");

        let query = `
          SELECT ba.*, 
                 bp.title as budget_title,
                 bp.amount as budget_amount,
                 o.name as organization_name
          FROM budget_allocations ba
          LEFT JOIN budget_proposals bp ON ba.approved_budget_id = bp.id
          LEFT JOIN organizations o ON ba.organization_id = o.id
        `;
        const params = [];

        if (fiscalYearId || organizationId) {
          query += " WHERE 1=1";
          if (fiscalYearId) {
            query += " AND bp.fiscal_year_id = ?";
            params.push(fiscalYearId);
          }
          if (organizationId) {
            query += " AND ba.organization_id = ?";
            params.push(organizationId);
          }
        }

        query += " ORDER BY ba.created_at DESC";

        const items = await env.DB.prepare(query)
          .bind(...params)
          .all();

        return new Response(JSON.stringify(items.results), {
          status: 200,
          headers,
        });
      }

      // ثبت تخصیص جدید
      if (url.pathname === "/api/allocations" && request.method === "POST") {
        const {
          approved_budget_id,
          organization_id,
          amount,
          percentage,
          allocation_date,
        } = await request.json();

        if (!approved_budget_id || !organization_id || !amount) {
          return new Response(
            JSON.stringify({ error: "همه فیلدهای الزامی را پر کنید" }),
            {
              status: 400,
              headers,
            },
          );
        }

        // بررسی سقف بودجه
        const budget = await env.DB.prepare(
          "SELECT amount FROM budget_proposals WHERE id = ?",
        )
          .bind(approved_budget_id)
          .first();

        if (!budget) {
          return new Response(JSON.stringify({ error: "بودجه یافت نشد" }), {
            status: 404,
            headers,
          });
        }

        // جمع تخصیص‌های قبلی
        const previousAllocations = await env.DB.prepare(
          "SELECT SUM(amount) as total FROM budget_allocations WHERE approved_budget_id = ?",
        )
          .bind(approved_budget_id)
          .first();

        const totalAllocated =
          (previousAllocations.total || 0) + parseFloat(amount);

        if (totalAllocated > budget.amount) {
          return new Response(
            JSON.stringify({
              error: `مجموع تخصیص (${totalAllocated}) از سقف بودجه (${budget.amount}) بیشتر است`,
            }),
            { status: 400, headers },
          );
        }

        try {
          const result = await env.DB.prepare(
            `
            INSERT INTO budget_allocations 
            (approved_budget_id, organization_id, amount, percentage, allocation_date)
            VALUES (?, ?, ?, ?, ?)
          `,
          )
            .bind(
              approved_budget_id,
              organization_id,
              amount,
              percentage || null,
              allocation_date || null,
            )
            .run();

          // ثبت لاگ
          ctx.waitUntil(
            logAction(
              env,
              request,
              null,
              "allocation_created",
              "budget_allocation",
              result.meta.last_row_id,
              { amount: amount, organization_id: organization_id },
            ),
          );

          return new Response(
            JSON.stringify({
              success: true,
              id: result.meta.last_row_id,
            }),
            { status: 201, headers },
          );
        } catch (error) {
          return new Response(
            JSON.stringify({ error: "خطا در ثبت: " + error.message }),
            {
              status: 400,
              headers,
            },
          );
        }
      }

      // حذف تخصیص
      if (
        url.pathname.startsWith("/api/allocations/") &&
        request.method === "DELETE"
      ) {
        const id = url.pathname.split("/").pop();

        await env.DB.prepare("DELETE FROM budget_allocations WHERE id = ?")
          .bind(id)
          .run();

        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers,
        });
      }

      // ========== تامین اعتبار (اجرای بودجه) ==========

      // دریافت لیست اجراها
      if (url.pathname === "/api/executions" && request.method === "GET") {
        const allocationId = url.searchParams.get("allocation_id");

        let query = `
          SELECT be.*, 
                 ba.amount as allocation_amount,
                 bp.title as budget_title,
                 o.name as organization_name
          FROM budget_executions be
          LEFT JOIN budget_allocations ba ON be.allocation_id = ba.id
          LEFT JOIN budget_proposals bp ON ba.approved_budget_id = bp.id
          LEFT JOIN organizations o ON ba.organization_id = o.id
        `;
        const params = [];

        if (allocationId) {
          query += " WHERE be.allocation_id = ?";
          params.push(allocationId);
        }

        query += " ORDER BY be.created_at DESC";

        const items = await env.DB.prepare(query)
          .bind(...params)
          .all();

        return new Response(JSON.stringify(items.results), {
          status: 200,
          headers,
        });
      }

      // ثبت تامین اعتبار جدید
      if (url.pathname === "/api/executions" && request.method === "POST") {
        const {
          allocation_id,
          technical_code,
          amount,
          description,
          execution_date,
          accounting_doc_no,
        } = await request.json();

        if (!allocation_id || !technical_code || !amount) {
          return new Response(
            JSON.stringify({ error: "همه فیلدهای الزامی را پر کنید" }),
            {
              status: 400,
              headers,
            },
          );
        }

        // بررسی سقف تخصیص
        const allocation = await env.DB.prepare(
          "SELECT amount FROM budget_allocations WHERE id = ?",
        )
          .bind(allocation_id)
          .first();

        if (!allocation) {
          return new Response(JSON.stringify({ error: "تخصیص یافت نشد" }), {
            status: 404,
            headers,
          });
        }

        // جمع اجراهای قبلی
        const previousExecutions = await env.DB.prepare(
          "SELECT SUM(amount) as total FROM budget_executions WHERE allocation_id = ?",
        )
          .bind(allocation_id)
          .first();

        const totalExecuted =
          (previousExecutions.total || 0) + parseFloat(amount);

        if (totalExecuted > allocation.amount) {
          const remaining = allocation.amount - (previousExecutions.total || 0);
          return new Response(
            JSON.stringify({
              error: `مبلغ درخواستی از مانده تخصیص بیشتر است. مانده: ${remaining} ریال`,
            }),
            { status: 400, headers },
          );
        }

        // گرفتن userId
        const authHeader = request.headers.get("Authorization");
        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);

        if (!userData) {
          return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
            status: 401,
            headers,
          });
        }

        try {
          const result = await env.DB.prepare(
            `
            INSERT INTO budget_executions 
            (allocation_id, technical_code, amount, description, execution_date, accounting_doc_no)
            VALUES (?, ?, ?, ?, ?, ?)
          `,
          )
            .bind(
              allocation_id,
              technical_code,
              amount,
              description || null,
              execution_date || null,
              accounting_doc_no || null,
            )
            .run();

          return new Response(
            JSON.stringify({
              success: true,
              id: result.meta.last_row_id,
            }),
            { status: 201, headers },
          );
        } catch (error) {
          return new Response(
            JSON.stringify({ error: "خطا در ثبت: " + error.message }),
            {
              status: 400,
              headers,
            },
          );
        }
      }

      // حذف اجرا
      if (
        url.pathname.startsWith("/api/executions/") &&
        request.method === "DELETE"
      ) {
        const id = url.pathname.split("/").pop();

        await env.DB.prepare("DELETE FROM budget_executions WHERE id = ?")
          .bind(id)
          .run();

        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers,
        });
      }

      // دریافت مانده تخصیص
      if (
        url.pathname.startsWith("/api/allocations/balance/") &&
        request.method === "GET"
      ) {
        const allocationId = url.pathname.split("/").pop();

        const allocation = await env.DB.prepare(
          "SELECT amount FROM budget_allocations WHERE id = ?",
        )
          .bind(allocationId)
          .first();

        if (!allocation) {
          return new Response(JSON.stringify({ error: "تخصیص یافت نشد" }), {
            status: 404,
            headers,
          });
        }

        const executed = await env.DB.prepare(
          "SELECT SUM(amount) as total FROM budget_executions WHERE allocation_id = ?",
        )
          .bind(allocationId)
          .first();

        const totalExecuted = executed.total || 0;
        const remaining = allocation.amount - totalExecuted;

        return new Response(
          JSON.stringify({
            total: allocation.amount,
            executed: totalExecuted,
            remaining: remaining,
          }),
          { status: 200, headers },
        );
      }


// ============================================
// ارتباطات طبقه‌بندی اقتصادی (economic_links)
// ============================================

// تابع کمکی: گرفتن اطلاعات denormalized از منبع
async function getLinkTargetInfo(env, linkType, targetId) {
    try {
        if (linkType === 'person') {
            const p = await env.DB.prepare(
                "SELECT code, full_name, level FROM persons WHERE id = ?"
            ).bind(targetId).first();
            if (p) return { code: p.code, title: p.full_name, level: p.level };
        } else if (linkType === 'decree_type') {
            const t = await env.DB.prepare(
                "SELECT code, title FROM base_data WHERE id = ? AND section = 'decree_type'"
            ).bind(targetId).first();
            if (t) return { code: t.code, title: t.title };
        } else {
            // goods, organization
            const t = await env.DB.prepare(
                "SELECT code, title, level FROM base_data WHERE id = ?"
            ).bind(targetId).first();
            if (t) return { code: t.code, title: t.title, level: t.level };
        }
    } catch (e) {
        console.error("getLinkTargetInfo error:", e);
    }
    return null;
}

// تابع کمکی: گرفتن همه سطح ۴های زیر یک شاخه از persons
async function getPersonDescendantsLevel4(env, personId) {
    // با CTE بازگشتی — D1/SQLite پشتیبانی می‌کنه
    const rows = await env.DB.prepare(`
        WITH RECURSIVE subtree(id) AS (
            SELECT id FROM persons WHERE id = ?
            UNION ALL
            SELECT p.id FROM persons p
            INNER JOIN subtree s ON p.parent_id = s.id
        )
        SELECT id FROM persons
        WHERE id IN (SELECT id FROM subtree) AND level = 4 AND is_active = 1
    `).bind(personId).all();
    return (rows.results || []).map(r => r.id);
}

// GET: لیست ارتباطات یک ردیف اقتصادی (یا همه)
if (url.pathname === "/api/economic-links" && request.method === "GET") {
    try {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) {
            return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), { status: 401, headers });
        }
        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);
        if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), { status: 401, headers });
        }

        const economicId = url.searchParams.get("economic_id");
        const linkType = url.searchParams.get("link_type");

        let query = "SELECT * FROM economic_links WHERE is_active = 1";
        const params = [];

        if (economicId) {
            query += " AND economic_id = ?";
            params.push(parseInt(economicId));
        }
        if (linkType) {
            query += " AND link_type = ?";
            params.push(linkType);
        }

        query += " ORDER BY link_type, sort_order, id";

        const items = await env.DB.prepare(query).bind(...params).all();
        return new Response(JSON.stringify(items.results), { status: 200, headers });
    } catch (error) {
        console.error("economic-links GET error:", error);
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
    }
}

// POST: افزودن ارتباط (bulk)
if (url.pathname === "/api/economic-links" && request.method === "POST") {
    try {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) {
            return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), { status: 401, headers });
        }
        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);
        if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), { status: 403, headers });
        }

        const body = await request.json();
        // دو حالت:
        //   1. { economic_id, link_type, target_ids: [...] } → insert ساده
        //   2. { economic_id, link_type, items: [{target_id, inherit, is_excluded}] } → با inherit
        const { economic_id, link_type } = body;

        if (!economic_id || !link_type) {
            return new Response(JSON.stringify({ error: "economic_id و link_type الزامی است" }), { status: 400, headers });
        }

        const validTypes = ["goods", "organization", "decree_type", "person"];
        if (!validTypes.includes(link_type)) {
            return new Response(JSON.stringify({ error: "نوع ارتباط نامعتبر" }), { status: 400, headers });
        }

        // ساخت نرمال‌شده items
        let items = [];
        if (Array.isArray(body.items) && body.items.length > 0) {
            items = body.items;
        } else if (Array.isArray(body.target_ids) && body.target_ids.length > 0) {
            items = body.target_ids.map(id => ({ target_id: id, inherit: 0, is_excluded: 0 }));
        } else {
            return new Response(JSON.stringify({ error: "اطلاعات ناقص است" }), { status: 400, headers });
        }

        const nowShamsi = toShamsi(new Date());
        let inserted = 0, updated = 0;

        for (const item of items) {
            try {
                const targetId = parseInt(item.target_id);
                if (!targetId) continue;

                const inherit = (link_type === 'person' && item.inherit) ? 1 : 0;
                const isExcluded = (link_type === 'person' && item.is_excluded) ? 1 : 0;

                const info = await getLinkTargetInfo(env, link_type, targetId);

                // چک وجود قبلی
                const existing = await env.DB.prepare(
                    "SELECT id FROM economic_links WHERE economic_id = ? AND link_type = ? AND target_id = ?"
                ).bind(economic_id, link_type, targetId).first();

                if (existing) {
                    // آپدیت
                    await env.DB.prepare(
                        `UPDATE economic_links
                         SET inherit = ?, is_excluded = ?, is_active = 1,
                             target_code = ?, target_title = ?
                         WHERE id = ?`
                    ).bind(inherit, isExcluded, info?.code || null, info?.title || null, existing.id).run();
                    updated++;
                } else {
                    // درج
                    await env.DB.prepare(
                        `INSERT INTO economic_links
                         (economic_id, link_type, target_id, target_code, target_title,
                          inherit, is_excluded, created_at_shamsi)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
                    ).bind(
                        economic_id, link_type, targetId,
                        info?.code || null, info?.title || null,
                        inherit, isExcluded, nowShamsi
                    ).run();
                    inserted++;
                }
            } catch (e) {
                console.error("Insert link error:", e);
            }
        }

        ctx.waitUntil(logAction(env, request, userData, "economic_links_added", "economic_links", economic_id, {
            link_type, inserted, updated
        }));

        return new Response(JSON.stringify({ success: true, inserted, updated }), { status: 200, headers });
    } catch (error) {
        console.error("economic-links POST error:", error);
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
    }
}

// DELETE: حذف یک ارتباط
if (url.pathname.match(/^\/api\/economic-links\/\d+$/) && request.method === "DELETE") {
    try {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) {
            return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), { status: 401, headers });
        }
        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);
        if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), { status: 403, headers });
        }

        const linkId = parseInt(url.pathname.split("/").pop());
        await env.DB.prepare("DELETE FROM economic_links WHERE id = ?").bind(linkId).run();
        return new Response(JSON.stringify({ success: true }), { status: 200, headers });
    } catch (error) {
        console.error("economic-links DELETE error:", error);
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
    }
}

// GET: خلاصه ارتباطات برای همه ردیف‌های اقتصادی
if (url.pathname === "/api/economic-links/summary" && request.method === "GET") {
    try {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) {
            return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), { status: 401, headers });
        }
        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);
        if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), { status: 401, headers });
        }

        // شمارش ساده — فقط ردیف‌های is_active=1 و is_excluded=0
        const rows = await env.DB.prepare(
            `SELECT economic_id, link_type, COUNT(*) as count
             FROM economic_links
             WHERE is_active = 1 AND is_excluded = 0
             GROUP BY economic_id, link_type`
        ).all();

        const summary = {};
        for (const row of rows.results) {
            if (!summary[row.economic_id]) summary[row.economic_id] = {};
            summary[row.economic_id][row.link_type] = row.count;
        }

        return new Response(JSON.stringify(summary), { status: 200, headers });
    } catch (error) {
        console.error("economic-links summary error:", error);
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
    }
}

// GET: لیست موثر شخص‌ها (با احتساب inherit و is_excluded)
if (url.pathname.match(/^\/api\/economic-links\/effective\/\d+$/) && request.method === "GET") {
    try {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) {
            return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), { status: 401, headers });
        }
        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);
        if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), { status: 401, headers });
        }

        const economicId = parseInt(url.pathname.split("/").pop());

        // ۱. همه ردیف‌های شخص این economic_id
        const directRows = await env.DB.prepare(
            `SELECT * FROM economic_links
             WHERE economic_id = ? AND link_type = 'person' AND is_active = 1`
        ).bind(economicId).all();

        const finalSet = new Map(); // person_id → {source, link_id, is_excluded}

        for (const row of directRows.results) {
            if (row.is_excluded === 1) {
                // override منفی → حذف از نتیجه
                finalSet.delete(row.target_id);
                // ولی خود exclusion رو نگه داریم برای UI
                finalSet.set(row.target_id, { ...row, _excluded: true });
                continue;
            }

            if (row.inherit === 1) {
                // همه سطح ۴های زیردرخت
                const descendants = await getPersonDescendantsLevel4(env, row.target_id);
                for (const did of descendants) {
                    if (!finalSet.has(did) || finalSet.get(did)._excluded) {
                        finalSet.set(did, { ...row, target_id: did, _inherited: true });
                    }
                }
            } else {
                // فقط خودش
                if (!finalSet.has(row.target_id)) {
                    finalSet.set(row.target_id, { ...row, _direct: true });
                }
            }
        }

        // ۲. حذف excludedها از خروجی نهایی
        const effective = [];
        for (const [pid, item] of finalSet) {
            if (!item._excluded) {
                // گرفتن اطلاعات کامل شخص
                const p = await env.DB.prepare(
                    "SELECT id, code, full_name, level FROM persons WHERE id = ?"
                ).bind(pid).first();
                if (p) {
                    effective.push({
                        person_id: p.id,
                        person_code: p.code,
                        person_name: p.full_name,
                        person_level: p.level,
                        source_link_id: item.id,
                        inherited: !!item._inherited,
                        direct: !!item._direct,
                    });
                }
            }
        }

        return new Response(JSON.stringify(effective), { status: 200, headers });
    } catch (error) {
        console.error("economic-links effective error:", error);
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
    }
}

// ============================================
// نرخ‌های کلان اقتصادی (economic_rates)
// ============================================

// GET: لیست نرخ‌ها
if (url.pathname === "/api/economic-rates" && request.method === "GET") {
    try {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) {
            return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), { status: 401, headers });
        }
        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);
        if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), { status: 401, headers });
        }

        const fiscalYearId = url.searchParams.get("fiscal_year_id");

        let query = "SELECT * FROM economic_rates WHERE is_active = 1";
        const params = [];

        if (fiscalYearId && fiscalYearId !== "null" && fiscalYearId !== "") {
            query += " AND (fiscal_year_id = ? OR fiscal_year_id IS NULL)";
            params.push(parseInt(fiscalYearId));
        } else {
            query += " AND fiscal_year_id IS NULL";
        }

        query += " ORDER BY sort_order, id";

        const items = await env.DB.prepare(query).bind(...params).all();
        return new Response(JSON.stringify(items.results), { status: 200, headers });
    } catch (error) {
        console.error("economic-rates GET error:", error);
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
    }
}

// POST: ذخیره نرخ‌ها (bulk — جایگزینی کامل برای سال انتخاب‌شده)
if (url.pathname === "/api/economic-rates" && request.method === "POST") {
    try {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) {
            return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), { status: 401, headers });
        }
        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);
        if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), { status: 403, headers });
        }

        const body = await request.json();
        const { fiscal_year_id, rates } = body;

        if (!Array.isArray(rates) || rates.length === 0) {
            return new Response(JSON.stringify({ error: "لیست نرخ‌ها خالی است" }), { status: 400, headers });
        }

        const nowShamsi = toShamsi(new Date());
        const fyId = (fiscal_year_id !== null && fiscal_year_id !== undefined && fiscal_year_id !== "")
            ? parseInt(fiscal_year_id)
            : null;

        // حذف قبلی‌های همین سال
        if (fyId === null) {
            await env.DB.prepare("DELETE FROM economic_rates WHERE fiscal_year_id IS NULL").run();
        } else {
            await env.DB.prepare("DELETE FROM economic_rates WHERE fiscal_year_id = ?").bind(fyId).run();
        }

        // درج جدید
        let inserted = 0;
        for (const r of rates) {
            if (!r.rate_key) continue;
            if (r.rate_value === undefined || r.rate_value === null || r.rate_value === "") continue;

            await env.DB.prepare(
                `INSERT INTO economic_rates
                 (fiscal_year_id, rate_key, rate_value, rate_type, unit, title, description, sort_order, is_active, created_at_shamsi)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
            ).bind(
                fyId,
                r.rate_key,
                parseFloat(r.rate_value) || 0,
                r.rate_type || "percent",
                r.unit || "٪",
                r.title || r.rate_key,
                r.description || null,
                r.sort_order || 0,
                nowShamsi
            ).run();
            inserted++;
        }

        ctx.waitUntil(logAction(env, request, userData, "economic_rates_updated", "economic_rates", null, {
            fiscal_year_id: fyId,
            count: inserted
        }));

        return new Response(JSON.stringify({ success: true, count: inserted }), { status: 200, headers });
    } catch (error) {
        console.error("economic-rates POST error:", error);
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
    }
}


// ============================================
// API: محله‌ها (neighborhoods) — Migration 067
// ============================================

// GET: لیست همه محله‌ها
if (url.pathname === "/api/neighborhoods" && request.method === "GET") {
  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), {
        status: 401,
        headers,
      });
    }
    const token = authHeader.replace("Bearer ", "");
    const userData = await verifyToken(token, env.JWT_SECRET);
    if (!userData) {
      return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
        status: 401,
        headers,
      });
    }

    const { results } = await env.DB.prepare(
      `SELECT * FROM neighborhoods ORDER BY sort_order ASC, title ASC`
    ).all();

    return new Response(JSON.stringify(results || []), {
      status: 200,
      headers,
    });
  } catch (error) {
    console.error("neighborhoods GET error:", error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers,
    });
  }
}

// GET: فقط محله‌های فعال (برای dropdown)
if (url.pathname === "/api/neighborhoods/active" && request.method === "GET") {
  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), {
        status: 401,
        headers,
      });
    }
    const token = authHeader.replace("Bearer ", "");
    const userData = await verifyToken(token, env.JWT_SECRET);
    if (!userData) {
      return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
        status: 401,
        headers,
      });
    }

    const { results } = await env.DB.prepare(
      `SELECT id, title, code FROM neighborhoods 
       WHERE is_active = 1 
       ORDER BY sort_order ASC, title ASC`
    ).all();

    return new Response(JSON.stringify(results || []), {
      status: 200,
      headers,
    });
  } catch (error) {
    console.error("neighborhoods/active error:", error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers,
    });
  }
}

// POST: افزودن محله جدید
if (url.pathname === "/api/neighborhoods" && request.method === "POST") {
  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), {
        status: 401,
        headers,
      });
    }
    const token = authHeader.replace("Bearer ", "");
    const userData = await verifyToken(token, env.JWT_SECRET);
    if (!userData || !["admin", "manager"].includes(userData.role)) {
      return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
        status: 403,
        headers,
      });
    }

    const body = await request.json();
    const { title, code, description, sort_order } = body;

    if (!title || !title.trim()) {
      return new Response(JSON.stringify({ error: "عنوان محله الزامی است" }), {
        status: 400,
        headers,
      });
    }

    const exists = await env.DB.prepare(
      `SELECT id FROM neighborhoods WHERE title = ?`
    )
      .bind(title.trim())
      .first();

    if (exists) {
      return new Response(
        JSON.stringify({ error: "این محله قبلاً ثبت شده است" }),
        { status: 400, headers }
      );
    }

    const result = await env.DB.prepare(
      `INSERT INTO neighborhoods (title, code, description, sort_order, is_active)
       VALUES (?, ?, ?, ?, 1)`
    )
      .bind(
        title.trim(),
        code ? code.trim() : null,
        description ? description.trim() : null,
        sort_order || 0
      )
      .run();

    return new Response(
      JSON.stringify({
        success: true,
        id: result.meta.last_row_id,
        message: "محله اضافه شد",
      }),
      { status: 201, headers }
    );
  } catch (error) {
    console.error("neighborhoods POST error:", error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers,
    });
  }
}

// PUT: مرتب‌سازی (باید قبل از :id بیاد)
if (url.pathname === "/api/neighborhoods/reorder" && request.method === "PUT") {
  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), {
        status: 401,
        headers,
      });
    }
    const token = authHeader.replace("Bearer ", "");
    const userData = await verifyToken(token, env.JWT_SECRET);
    if (!userData || !["admin", "manager"].includes(userData.role)) {
      return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
        status: 403,
        headers,
      });
    }

    const body = await request.json();
    const { items } = body;

    if (!Array.isArray(items)) {
      return new Response(JSON.stringify({ error: "داده نامعتبر" }), {
        status: 400,
        headers,
      });
    }

    const stmts = items.map((item) =>
      env.DB.prepare(`UPDATE neighborhoods SET sort_order = ? WHERE id = ?`).bind(
        item.sort_order,
        item.id
      )
    );

    await env.DB.batch(stmts);

    return new Response(
      JSON.stringify({ success: true, message: "ترتیب ذخیره شد" }),
      { status: 200, headers }
    );
  } catch (error) {
    console.error("neighborhoods reorder error:", error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers,
    });
  }
}

// PUT: ویرایش محله
if (
  url.pathname.match(/^\/api\/neighborhoods\/\d+$/) &&
  request.method === "PUT"
) {
  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), {
        status: 401,
        headers,
      });
    }
    const token = authHeader.replace("Bearer ", "");
    const userData = await verifyToken(token, env.JWT_SECRET);
    if (!userData || !["admin", "manager"].includes(userData.role)) {
      return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
        status: 403,
        headers,
      });
    }

    const id = parseInt(url.pathname.split("/").pop());
    const body = await request.json();
    const { title, code, description, sort_order, is_active } = body;

    if (!title || !title.trim()) {
      return new Response(JSON.stringify({ error: "عنوان محله الزامی است" }), {
        status: 400,
        headers,
      });
    }

    const exists = await env.DB.prepare(
      `SELECT id FROM neighborhoods WHERE title = ? AND id != ?`
    )
      .bind(title.trim(), id)
      .first();

    if (exists) {
      return new Response(
        JSON.stringify({ error: "این محله قبلاً ثبت شده است" }),
        { status: 400, headers }
      );
    }

    await env.DB.prepare(
      `UPDATE neighborhoods 
       SET title = ?, code = ?, description = ?, sort_order = ?, 
           is_active = ?, updated_at = datetime('now')
       WHERE id = ?`
    )
      .bind(
        title.trim(),
        code ? code.trim() : null,
        description ? description.trim() : null,
        sort_order || 0,
        is_active === 0 ? 0 : 1,
        id
      )
      .run();

    return new Response(
      JSON.stringify({ success: true, message: "محله ویرایش شد" }),
      { status: 200, headers }
    );
  } catch (error) {
    console.error("neighborhoods PUT error:", error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers,
    });
  }
}

// DELETE: حذف محله
if (
  url.pathname.match(/^\/api\/neighborhoods\/\d+$/) &&
  request.method === "DELETE"
) {
  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), {
        status: 401,
        headers,
      });
    }
    const token = authHeader.replace("Bearer ", "");
    const userData = await verifyToken(token, env.JWT_SECRET);
    if (!userData || !["admin", "manager"].includes(userData.role)) {
      return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
        status: 403,
        headers,
      });
    }

    const id = parseInt(url.pathname.split("/").pop());

    const used = await env.DB.prepare(
      `SELECT COUNT(*) as cnt FROM budget_lines WHERE neighborhood = (
         SELECT title FROM neighborhoods WHERE id = ?
       )`
    )
      .bind(id)
      .first();

    if (used && used.cnt > 0) {
      return new Response(
        JSON.stringify({
          error: `این محله در ${used.cnt} ردیف بودجه استفاده شده و قابل حذف نیست. می‌توانید آن را غیرفعال کنید.`,
        }),
        { status: 400, headers }
      );
    }

    await env.DB.prepare(`DELETE FROM neighborhoods WHERE id = ?`).bind(id).run();

    return new Response(
      JSON.stringify({ success: true, message: "محله حذف شد" }),
      { status: 200, headers }
    );
  } catch (error) {
    console.error("neighborhoods DELETE error:", error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers,
    });
  }
}


// ============================================
// جزئیات کالا و خدمات (goods_details + goods_persons)
// ============================================

// GET: دریافت جزئیات یک کالا + اشخاص مربوط
if (url.pathname.match(/^\/api\/goods\/\d+\/details$/) && request.method === "GET") {
    try {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) {
            return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), { status: 401, headers });
        }
        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);
        if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), { status: 401, headers });
        }

        const goodsId = parseInt(url.pathname.split("/")[3]);

        const details = await env.DB.prepare(
            "SELECT * FROM goods_details WHERE base_data_id = ?"
        ).bind(goodsId).first();

const persons = await env.DB.prepare(
    `SELECT gp.*, 
            p.full_name as person_full_name,
            p.national_id as person_national_id,
            p.code as person_code
     FROM goods_persons gp
     LEFT JOIN persons p ON gp.person_id = p.id
     WHERE gp.base_data_id = ?
     ORDER BY gp.id`
).bind(goodsId).all();

// برای هر شخص، وظایف انتخاب‌شده رو بگیر
for (const gp of persons.results) {
    const tasks = await env.DB.prepare(
        `SELECT gpt.id as link_id, gpt.task_id, et.task_title, et.task_type
         FROM goods_person_tasks gpt
         LEFT JOIN employee_tasks et ON gpt.task_id = et.id
         WHERE gpt.goods_person_id = ? AND gpt.is_active = 1
         ORDER BY et.task_title`
    ).bind(gp.id).all();
    gp.selected_tasks = tasks.results || [];
}


// 👇👇👇 این را اضافه کنید 👇👇👇
const tires = await env.DB.prepare(
    "SELECT * FROM goods_tires WHERE base_data_id = ? ORDER BY is_active DESC, tire_number, sort_order"
).bind(goodsId).all();

const batteries = await env.DB.prepare(
    "SELECT * FROM goods_batteries WHERE base_data_id = ? ORDER BY is_active DESC, battery_number, sort_order"
).bind(goodsId).all();
// 👆👆👆 تا اینجا 👆👆👆

        // پارس JSONها
        let customFields = [], vehicleCustomFields = [];
        let serviceVehicle = null, serviceOilFilter = null, serviceAirFilter = null;
        let serviceAcFilter = null, serviceAntifreeze = null, serviceTimingBelt = null;
        let fuelStandard = null;

        if (details) {
            const parseSafe = (str) => {
                if (!str) return null;
                try { return JSON.parse(str); } catch { return null; }
            };
            customFields = parseSafe(details.custom_fields) || [];
            vehicleCustomFields = parseSafe(details.vehicle_custom_fields) || [];
            serviceVehicle = parseSafe(details.service_vehicle_standard);
            serviceOilFilter = parseSafe(details.service_oil_filter_standard);
            serviceAirFilter = parseSafe(details.service_air_filter_standard);
            serviceAcFilter = parseSafe(details.service_ac_filter_standard);
            serviceAntifreeze = parseSafe(details.service_antifreeze_standard);
            serviceTimingBelt = parseSafe(details.service_timing_belt_standard);
            fuelStandard = parseSafe(details.fuel_standard);
        }

        return new Response(JSON.stringify({
            details: details ? {
                ...details,
                custom_fields_parsed: customFields,
                vehicle_custom_fields_parsed: vehicleCustomFields,
                service_vehicle_parsed: serviceVehicle,
                service_oil_filter_parsed: serviceOilFilter,
                service_air_filter_parsed: serviceAirFilter,
                service_ac_filter_parsed: serviceAcFilter,
                service_antifreeze_parsed: serviceAntifreeze,
                service_timing_belt_parsed: serviceTimingBelt,
                fuel_standard_parsed: fuelStandard
            } : null,
            persons: persons.results || [],
                tires: tires.results || [],           // ← این خط
    batteries: batteries.results || []    // ← این خط
        }), { status: 200, headers });
    } catch (error) {
        console.error("goods details GET error:", error);
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
    }
}

// POST: ذخیره جزئیات کالا (upsert)
if (url.pathname.match(/^\/api\/goods\/\d+\/details$/) && request.method === "POST") {
    try {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) {
            return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), { status: 401, headers });
        }
        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);
        if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), { status: 403, headers });
        }

        const goodsId = parseInt(url.pathname.split("/")[3]);
        const body = await request.json();

        const goods = await env.DB.prepare(
            "SELECT id FROM base_data WHERE id = ? AND section = 'goods'"
        ).bind(goodsId).first();
        if (!goods) {
            return new Response(JSON.stringify({ error: "کالا یافت نشد" }), { status: 404, headers });
        }

        const {
            asset_number, purchase_date_shamsi, operation_date_shamsi,
            storage_location, purchase_price, custom_fields,
            is_vehicle,
            tire_count, tire_basis,
            battery_count, battery_last_replace_shamsi,
            service_vehicle_standard, service_oil_filter_standard,
            service_air_filter_standard, service_ac_filter_standard,
            service_antifreeze_standard, service_timing_belt_standard,
            fuel_standard, vehicle_custom_fields, current_km, 
            notes
        } = body;

        const nowShamsi = toShamsi(new Date());

        // تبدیل‌ها به JSON
        const jsonify = (val) => {
            if (val === null || val === undefined) return null;
            if (typeof val === 'string') return val || null;
            return JSON.stringify(val);
        };

        const existing = await env.DB.prepare(
            "SELECT id FROM goods_details WHERE base_data_id = ?"
        ).bind(goodsId).first();

 if (existing) {
    await env.DB.prepare(
        `UPDATE goods_details SET
            asset_number = ?, purchase_date_shamsi = ?, operation_date_shamsi = ?,
            storage_location = ?, purchase_price = ?, custom_fields = ?,
            is_vehicle = ?, tire_count = ?, tire_basis = ?,
            battery_count = ?, battery_last_replace_shamsi = ?,
            service_vehicle_standard = ?, service_oil_filter_standard = ?,
            service_air_filter_standard = ?, service_ac_filter_standard = ?,
            service_antifreeze_standard = ?, service_timing_belt_standard = ?,
            fuel_standard = ?, vehicle_custom_fields = ?,
            current_km = ?, current_km_updated_at_shamsi = ?,
            notes = ?,
            updated_at = CURRENT_TIMESTAMP, updated_at_shamsi = ?
         WHERE base_data_id = ?`
    ).bind(
        asset_number || null, purchase_date_shamsi || null, operation_date_shamsi || null,
        storage_location || null, purchase_price || null, jsonify(custom_fields),
        is_vehicle ? 1 : 0, tire_count || null, tire_basis || null,
        battery_count || null, battery_last_replace_shamsi || null,
        jsonify(service_vehicle_standard), jsonify(service_oil_filter_standard),
        jsonify(service_air_filter_standard), jsonify(service_ac_filter_standard),
        jsonify(service_antifreeze_standard), jsonify(service_timing_belt_standard),
        jsonify(fuel_standard), jsonify(vehicle_custom_fields),
        current_km || null, current_km ? nowShamsi : null,   // ← این دو خط جدید
        notes || null,
        nowShamsi, goodsId
    ).run();
} else {
    await env.DB.prepare(
        `INSERT INTO goods_details
            (base_data_id, asset_number, purchase_date_shamsi, operation_date_shamsi,
             storage_location, purchase_price, custom_fields,
             is_vehicle, tire_count, tire_basis,
             battery_count, battery_last_replace_shamsi,
             service_vehicle_standard, service_oil_filter_standard,
             service_air_filter_standard, service_ac_filter_standard,
             service_antifreeze_standard, service_timing_belt_standard,
             fuel_standard, vehicle_custom_fields,
             current_km, current_km_updated_at_shamsi, notes,
             created_at_shamsi, updated_at_shamsi)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
        goodsId, asset_number || null, purchase_date_shamsi || null, operation_date_shamsi || null,
        storage_location || null, purchase_price || null, jsonify(custom_fields),
        is_vehicle ? 1 : 0, tire_count || null, tire_basis || null,
        battery_count || null, battery_last_replace_shamsi || null,
        jsonify(service_vehicle_standard), jsonify(service_oil_filter_standard),
        jsonify(service_air_filter_standard), jsonify(service_ac_filter_standard),
        jsonify(service_antifreeze_standard), jsonify(service_timing_belt_standard),
        jsonify(fuel_standard), jsonify(vehicle_custom_fields),
        current_km || null, current_km ? nowShamsi : null,   // ← این دو خط جدید
        notes || null,
        nowShamsi, nowShamsi
    ).run();
}

        ctx.waitUntil(logAction(env, request, userData, "goods_details_saved", "goods", goodsId, { asset_number }));
        return new Response(JSON.stringify({ success: true }), { status: 200, headers });
    } catch (error) {
        console.error("goods details POST error:", error);
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
    }
}

// POST: افزودن شخص به کالا
if (url.pathname.match(/^\/api\/goods\/\d+\/persons$/) && request.method === "POST") {
    try {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) {
            return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), { status: 401, headers });
        }
        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);
        if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), { status: 403, headers });
        }

        const goodsId = parseInt(url.pathname.split("/")[3]);
        const { person_id, relation_type, notes } = await request.json();

        if (!person_id) {
            return new Response(JSON.stringify({ error: "شخص الزامی است" }), { status: 400, headers });
        }

        const nowShamsi = toShamsi(new Date());
        const result = await env.DB.prepare(
            `INSERT INTO goods_persons
                (base_data_id, person_id, relation_type, notes, created_at_shamsi)
             VALUES (?, ?, ?, ?, ?)`
        ).bind(
            goodsId, person_id,
            relation_type || "owner", notes || null, nowShamsi
        ).run();

        return new Response(JSON.stringify({ success: true, id: result.meta.last_row_id }), { status: 201, headers });
    } catch (error) {
        console.error("goods persons POST error:", error);
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
    }
}



// ============================================
// لاستیک‌ها (goods_tires)
// ============================================

// GET: لیست لاستیک‌های یک کالا
if (url.pathname.match(/^\/api\/goods\/\d+\/tires$/) && request.method === "GET") {
    try {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), { status: 401, headers });
        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);
        if (!userData) return new Response(JSON.stringify({ error: "توکن نامعتبر" }), { status: 401, headers });

        const goodsId = parseInt(url.pathname.split("/")[3]);
        const items = await env.DB.prepare(
            "SELECT * FROM goods_tires WHERE base_data_id = ? ORDER BY is_active DESC, tire_number, sort_order"
        ).bind(goodsId).all();
        return new Response(JSON.stringify(items.results), { status: 200, headers });
    } catch (error) {
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
    }
}

// POST: ذخیره bulk (جایگزینی کامل)
if (url.pathname.match(/^\/api\/goods\/\d+\/tires$/) && request.method === "POST") {
    try {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), { status: 401, headers });
        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);
        if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), { status: 403, headers });
        }

        const goodsId = parseInt(url.pathname.split("/")[3]);
        const { tires } = await request.json();
        const nowShamsi = toShamsi(new Date());

        const goods = await env.DB.prepare(
            "SELECT id FROM base_data WHERE id = ? AND section = 'goods'"
        ).bind(goodsId).first();
        if (!goods) return new Response(JSON.stringify({ error: "کالا یافت نشد" }), { status: 404, headers });

        // استراتژی: حذف همه و درج مجدد (چون تعداد کم است و ساده‌تر است)
        await env.DB.prepare("DELETE FROM goods_tires WHERE base_data_id = ?").bind(goodsId).run();

        let inserted = 0;
        for (const t of (tires || [])) {
            if (!t.tire_number && !t.position && !t.install_date_shamsi) continue; // ردیف خالی

            await env.DB.prepare(
                `INSERT INTO goods_tires
                 (base_data_id, tire_number, position, brand, size,
                  install_date_shamsi, install_km, expected_life_km, expected_life_months,
                  tolerance_km, tolerance_months,
                  removed_date_shamsi, removed_km, removal_reason,
                  is_active, notes, sort_order, created_at_shamsi, updated_at_shamsi)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).bind(
                goodsId,
                t.tire_number || (inserted + 1),
                t.position || null,
                t.brand || null,
                t.size || null,
                t.install_date_shamsi || null,
                t.install_km != null ? parseInt(t.install_km) : null,
                t.expected_life_km != null ? parseInt(t.expected_life_km) : null,
                t.expected_life_months != null ? parseInt(t.expected_life_months) : null,
                t.tolerance_km != null ? parseInt(t.tolerance_km) : null,
                t.tolerance_months != null ? parseInt(t.tolerance_months) : null,
                t.removed_date_shamsi || null,
                t.removed_km != null ? parseInt(t.removed_km) : null,
                t.removal_reason || null,
                t.is_active === 0 ? 0 : 1,
                t.notes || null,
                t.sort_order != null ? t.sort_order : inserted,
                nowShamsi,
                nowShamsi
            ).run();
            inserted++;
        }

        ctx.waitUntil(logAction(env, request, userData, "goods_tires_saved", "goods", goodsId, { count: inserted }));
        return new Response(JSON.stringify({ success: true, count: inserted }), { status: 200, headers });
    } catch (error) {
        console.error("goods tires POST error:", error);
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
    }
}

// ============================================
// باتری‌ها (goods_batteries)
// ============================================

if (url.pathname.match(/^\/api\/goods\/\d+\/batteries$/) && request.method === "GET") {
    try {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), { status: 401, headers });
        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);
        if (!userData) return new Response(JSON.stringify({ error: "توکن نامعتبر" }), { status: 401, headers });

        const goodsId = parseInt(url.pathname.split("/")[3]);
        const items = await env.DB.prepare(
            "SELECT * FROM goods_batteries WHERE base_data_id = ? ORDER BY is_active DESC, battery_number, sort_order"
        ).bind(goodsId).all();
        return new Response(JSON.stringify(items.results), { status: 200, headers });
    } catch (error) {
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
    }
}

if (url.pathname.match(/^\/api\/goods\/\d+\/batteries$/) && request.method === "POST") {
    try {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), { status: 401, headers });
        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);
        if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), { status: 403, headers });
        }

        const goodsId = parseInt(url.pathname.split("/")[3]);
        const { batteries } = await request.json();
        const nowShamsi = toShamsi(new Date());

        const goods = await env.DB.prepare(
            "SELECT id FROM base_data WHERE id = ? AND section = 'goods'"
        ).bind(goodsId).first();
        if (!goods) return new Response(JSON.stringify({ error: "کالا یافت نشد" }), { status: 404, headers });

        await env.DB.prepare("DELETE FROM goods_batteries WHERE base_data_id = ?").bind(goodsId).run();

        let inserted = 0;
        for (const b of (batteries || [])) {
            if (!b.battery_number && !b.brand && !b.install_date_shamsi) continue;

            await env.DB.prepare(
                `INSERT INTO goods_batteries
                 (base_data_id, battery_number, brand, model, capacity_amp,
                  install_date_shamsi, install_km,
                  expected_life_months, expected_life_km,
                  tolerance_months, tolerance_km,
                  warranty_until_shamsi,
                  removed_date_shamsi, removed_km, removal_reason,
                  is_active, notes, sort_order, created_at_shamsi, updated_at_shamsi)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).bind(
                goodsId,
                b.battery_number || (inserted + 1),
                b.brand || null,
                b.model || null,
                b.capacity_amp != null ? parseFloat(b.capacity_amp) : null,
                b.install_date_shamsi || null,
                b.install_km != null ? parseInt(b.install_km) : null,
                b.expected_life_months != null ? parseInt(b.expected_life_months) : null,
                b.expected_life_km != null ? parseInt(b.expected_life_km) : null,
                b.tolerance_months != null ? parseInt(b.tolerance_months) : null,
                b.tolerance_km != null ? parseInt(b.tolerance_km) : null,
                b.warranty_until_shamsi || null,
                b.removed_date_shamsi || null,
                b.removed_km != null ? parseInt(b.removed_km) : null,
                b.removal_reason || null,
                b.is_active === 0 ? 0 : 1,
                b.notes || null,
                b.sort_order != null ? b.sort_order : inserted,
                nowShamsi,
                nowShamsi
            ).run();
            inserted++;
        }

        ctx.waitUntil(logAction(env, request, userData, "goods_batteries_saved", "goods", goodsId, { count: inserted }));
        return new Response(JSON.stringify({ success: true, count: inserted }), { status: 200, headers });
    } catch (error) {
        console.error("goods batteries POST error:", error);
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
    }
}


// ============================================
// GET: لیست وظایف یک شخص در یک کالا + وضعیت انتخاب
// ============================================
if (url.pathname.match(/^\/api\/goods\/persons\/\d+\/tasks$/) && request.method === "GET") {
    try {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) {
            return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), { status: 401, headers });
        }
        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);
        if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), { status: 401, headers });
        }

        const gpId = parseInt(url.pathname.split("/")[4]);

        // گرفتن person_id از goods_persons
        const gp = await env.DB.prepare(
            "SELECT person_id FROM goods_persons WHERE id = ?"
        ).bind(gpId).first();

        if (!gp) {
            return new Response(JSON.stringify({ error: "شخص یافت نشد" }), { status: 404, headers });
        }

        // همه وظایف این شخص از employee_tasks
        const allTasks = await env.DB.prepare(
            `SELECT id, task_type, task_title, percentage
             FROM employee_tasks
             WHERE person_id = ? AND is_active = 1
             ORDER BY task_title`
        ).bind(gp.person_id).all();

        // وظایف انتخاب‌شده (از goods_person_tasks)
        const selected = await env.DB.prepare(
            `SELECT task_id FROM goods_person_tasks
             WHERE goods_person_id = ? AND is_active = 1`
        ).bind(gpId).all();
        const selectedIds = new Set((selected.results || []).map(r => r.task_id));

        const tasks = (allTasks.results || []).map(t => ({
            ...t,
            is_selected: selectedIds.has(t.id)
        }));

        return new Response(JSON.stringify({
            person_id: gp.person_id,
            tasks: tasks
        }), { status: 200, headers });
    } catch (error) {
        console.error("goods person tasks GET error:", error);
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
    }
}

// ============================================
// POST: ذخیره وظایف انتخاب‌شده برای یک شخص در کالا (bulk)
// ============================================
if (url.pathname.match(/^\/api\/goods\/persons\/\d+\/tasks$/) && request.method === "POST") {
    try {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) {
            return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), { status: 401, headers });
        }
        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);
        if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), { status: 403, headers });
        }

        const gpId = parseInt(url.pathname.split("/")[4]);
        const { task_ids } = await request.json();

        if (!Array.isArray(task_ids)) {
            return new Response(JSON.stringify({ error: "task_ids باید آرایه باشد" }), { status: 400, headers });
        }

        // چک وجود goods_person
        const gp = await env.DB.prepare("SELECT id FROM goods_persons WHERE id = ?").bind(gpId).first();
        if (!gp) {
            return new Response(JSON.stringify({ error: "شخص یافت نشد" }), { status: 404, headers });
        }

        // حذف قبلی‌ها
        await env.DB.prepare("DELETE FROM goods_person_tasks WHERE goods_person_id = ?").bind(gpId).run();

        // درج جدیدها
        const nowShamsi = toShamsi(new Date());
        let inserted = 0;
        for (const taskId of task_ids) {
            try {
                await env.DB.prepare(
                    `INSERT OR IGNORE INTO goods_person_tasks
                        (goods_person_id, task_id, is_active, created_at_shamsi)
                     VALUES (?, ?, 1, ?)`
                ).bind(gpId, taskId, nowShamsi).run();
                inserted++;
            } catch (e) {
                console.error("insert task error:", e);
            }
        }

        ctx.waitUntil(logAction(env, request, userData, "goods_person_tasks_saved", "goods_persons", gpId, {
            task_count: inserted
        }));

        return new Response(JSON.stringify({ success: true, inserted }), { status: 200, headers });
    } catch (error) {
        console.error("goods person tasks POST error:", error);
        return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
    }
}

      // ========== Permissions ==========

      // GET: لیست کلیدهای دسترسی
      if (
        url.pathname === "/api/permissions/keys" &&
        request.method === "GET"
      ) {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) {
          return new Response(
            JSON.stringify({ error: "احراز هویت لازم است" }),
            {
              status: 401,
              headers,
            },
          );
        }

        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);

        if (!userData) {
          return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
            status: 401,
            headers,
          });
        }

        // دسته‌بندی کلیدها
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
        ];

        return new Response(JSON.stringify(groups), { status: 200, headers });
      }

      // GET: Permission های یک کاربر
      if (
        url.pathname.match(/^\/api\/users\/\d+\/permissions$/) &&
        request.method === "GET"
      ) {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) {
          return new Response(
            JSON.stringify({ error: "احراز هویت لازم است" }),
            {
              status: 401,
              headers,
            },
          );
        }

        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);

        if (!userData || !["admin", "manager"].includes(userData.role)) {
          return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
            status: 403,
            headers,
          });
        }

        const userId = url.pathname.split("/")[3];

        // گرفتن کاربر
        const user = await env.DB.prepare(
          "SELECT id, username, full_name, role FROM users WHERE id = ?",
        )
          .bind(userId)
          .first();

        if (!user) {
          return new Response(JSON.stringify({ error: "کاربر یافت نشد" }), {
            status: 404,
            headers,
          });
        }

        // Permission های نقش
        const rolePerms = await env.DB.prepare(
          "SELECT permission_key, granted FROM role_permissions WHERE role = ?",
        )
          .bind(user.role)
          .all();

        // Permission های اختصاصی
        const userPerms = await env.DB.prepare(
          "SELECT permission_key, granted FROM user_permissions WHERE user_id = ?",
        )
          .bind(userId)
          .all();

        return new Response(
          JSON.stringify({
            user: user,
            role_permissions: rolePerms.results,
            user_permissions: userPerms.results,
          }),
          { status: 200, headers },
        );
      }

      // POST: ذخیره Permission های یک کاربر
      if (
        url.pathname.match(/^\/api\/users\/\d+\/permissions$/) &&
        request.method === "POST"
      ) {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) {
          return new Response(
            JSON.stringify({ error: "احراز هویت لازم است" }),
            {
              status: 401,
              headers,
            },
          );
        }

        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);

        if (!userData || userData.role !== "admin") {
          return new Response(
            JSON.stringify({
              error: "فقط مدیر سیستم می‌تواند دسترسی‌ها را تغییر دهد",
            }),
            {
              status: 403,
              headers,
            },
          );
        }

        const userId = url.pathname.split("/")[3];
        const { permissions } = await request.json();

        // چک کاربر
        const user = await env.DB.prepare("SELECT id FROM users WHERE id = ?")
          .bind(userId)
          .first();

        if (!user) {
          return new Response(JSON.stringify({ error: "کاربر یافت نشد" }), {
            status: 404,
            headers,
          });
        }

        // پاک کردن permission های قبلی
        await env.DB.prepare("DELETE FROM user_permissions WHERE user_id = ?")
          .bind(userId)
          .run();

        // درج permission های جدید
        for (const perm of permissions) {
          // اگه granted === null، یعنی کاربر می‌خواد به «پیش‌فرض» برگرده → حذف از user_permissions
          if (perm.granted === null || perm.granted === undefined) {
            // حذف از user_permissions (به پیش‌فرض برمی‌گرده)
            await env.DB.prepare(
              `DELETE FROM user_permissions WHERE user_id = ? AND permission_key = ?`,
            )
              .bind(userId, perm.permission_key)
              .run();
          } else {
            // درج/آپدیت
            await env.DB.prepare(
              `INSERT OR REPLACE INTO user_permissions (user_id, permission_key, granted, granted_by)
               VALUES (?, ?, ?, ?)`,
            )
              .bind(
                userId,
                perm.permission_key,
                perm.granted ? 1 : 0,
                userData.userId,
              )
              .run();
          }
        }

        // ثبت لاگ
        ctx.waitUntil(
          logAction(
            env,
            request,
            userData,
            "permissions_changed",
            "user",
            parseInt(userId),
            {
              count: permissions.length,
            },
          ),
        );

        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers,
        });
      }

      // GET: چک کردن permission کاربر فعلی
      if (url.pathname === "/api/me/permissions" && request.method === "GET") {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) {
          return new Response(
            JSON.stringify({ error: "احراز هویت لازم است" }),
            {
              status: 401,
              headers,
            },
          );
        }

        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);

        if (!userData) {
          return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
            status: 401,
            headers,
          });
        }

        // گرفتن نقش کاربر
        const user = await env.DB.prepare("SELECT role FROM users WHERE id = ?")
          .bind(userData.userId)
          .first();

        if (!user) {
          return new Response(JSON.stringify({ error: "کاربر یافت نشد" }), {
            status: 404,
            headers,
          });
        }

        // Permission های نقش
        const rolePerms = await env.DB.prepare(
          "SELECT permission_key, granted FROM role_permissions WHERE role = ? AND granted = 1",
        )
          .bind(user.role)
          .all();

        // Permission های اختصاصی کاربر
        const userPerms = await env.DB.prepare(
          "SELECT permission_key, granted FROM user_permissions WHERE user_id = ?",
        )
          .bind(userData.userId)
          .all();

        // ترکیب (user_permissions روی role_permissions override می‌کنه)
        const permissions = {};
        rolePerms.results.forEach(
          (p) => (permissions[p.permission_key] = true),
        );
        userPerms.results.forEach(
          (p) => (permissions[p.permission_key] = p.granted === 1),
        );

        return new Response(JSON.stringify({ permissions }), {
          status: 200,
          headers,
        });
      }


// ============================================
// GET: شخص مرتبط با کاربر فعلی
// ============================================
if (url.pathname === "/api/me/person" && request.method === "GET") {
  try {
      const authHeader = request.headers.get("Authorization");
      if (!authHeader) {
          return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), {
              status: 401, headers,
          });
      }

      const token = authHeader.replace("Bearer ", "");
      const userData = await verifyToken(token, env.JWT_SECRET);
      if (!userData) {
          return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401, headers,
          });
      }

      // پیدا کردن person مرتبط
      const person = await env.DB.prepare(
          `SELECT id, person_type, full_name, national_id, code, level,
                  first_name, last_name, mobile
           FROM persons 
           WHERE user_id = ? AND level = 4 AND is_active = 1
           LIMIT 1`
      ).bind(userData.userId).first();

      if (!person) {
          return new Response(JSON.stringify({ 
              error: "شخصی برای این کاربر یافت نشد",
              found: false 
          }), {
              status: 404, headers,
          });
      }

      return new Response(JSON.stringify({
          found: true,
          person_id: person.id,
          person: person,
      }), {
          status: 200, headers,
      });
  } catch (error) {
      console.error("me/person error:", error);
      return new Response(JSON.stringify({ error: error.message }), {
          status: 500, headers,
      });
  }
}


// ============================================
// جستجوی شخص (کد ملی یا نام)
// ============================================
if (url.pathname === "/api/persons/search" && request.method === "GET") {
  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: "احراز هویت لازم است" }),
        { status: 401, headers }
      );
    }

    const token = authHeader.replace("Bearer ", "");
    const userData = await verifyToken(token, env.JWT_SECRET);

    if (!userData) {
      return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
        status: 401,
        headers,
      });
    }

    // پشتیبانی از هر دو پارامتر: q (عمومی) و national_id (سازگاری با کد قبلی)
    let query = (url.searchParams.get("q") || "").trim();
    const nationalIdParam = (url.searchParams.get("national_id") || "").trim();

    // اگه national_id اومده بود، از همون استفاده کن
    if (!query && nationalIdParam) {
      query = nationalIdParam;
    }

    if (!query) {
      return new Response(
        JSON.stringify({ error: "عبارت جستجو الزامی است", found: false }),
        { status: 400, headers }
      );
    }

    // نرمال‌سازی: تبدیل اعداد فارسی به انگلیسی
    query = query.replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));

    // نرمال‌سازی حروف عربی → فارسی
    query = query.replace(/ي/g, "ی").replace(/ك/g, "ک");

    // تشخیص: آیا ورودی عددی است؟
    const isNumeric = /^\d+$/.test(query);

    let items = [];

    if (isNumeric) {
      // ورودی عددی → جستجوی کد ملی (دقیق یا شروع با)
      if (query.length === 10) {
        // کد ملی کامل → جستجوی دقیق
        const r = await env.DB.prepare(
          `SELECT id, national_id, code, full_name, first_name, last_name,
                  person_type, level, parent_id, is_active, mobile
           FROM persons
           WHERE national_id = ? AND level = 4`
        )
          .bind(query)
          .all();
        items = r.results;
      } else {
        // کد ملی ناقص → جستجوی شروع با
        const r = await env.DB.prepare(
          `SELECT id, national_id, code, full_name, first_name, last_name,
                  person_type, level, parent_id, is_active, mobile
           FROM persons
           WHERE national_id LIKE ? AND level = 4
           ORDER BY code
           LIMIT 30`
        )
          .bind(query + "%")
          .all();
        items = r.results;
      }
    } else {
      // ورودی متنی → جستجوی نام کامل / نام / نام خانوادگی
      const like = "%" + query + "%";
      const r = await env.DB.prepare(
        `SELECT id, national_id, code, full_name, first_name, last_name,
                person_type, level, parent_id, is_active, mobile
         FROM persons
         WHERE level = 4
           AND (full_name LIKE ? OR first_name LIKE ? OR last_name LIKE ?)
         ORDER BY code
         LIMIT 30`
      )
        .bind(like, like, like)
        .all();
      items = r.results;
    }

    if (!items || items.length === 0) {
      return new Response(
        JSON.stringify({
          error: "شخصی با این مشخصات یافت نشد",
          found: false,
          results: [],
        }),
        { status: 200, headers }
      );
    }

    // اگه یک نتیجه بود → سازگاری با ساختار قبلی (person)
    if (items.length === 1) {
      return new Response(
        JSON.stringify({
          found: true,
          person: items[0],
          results: items,
        }),
        { status: 200, headers }
      );
    }

    // چند نتیجه → لیست
    return new Response(
      JSON.stringify({
        found: true,
        results: items,
        count: items.length,
      }),
      { status: 200, headers }
    );
  } catch (error) {
    console.error("Search error:", error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers,
    });
  }
}

      // ============================================
      // Employees API
      // ============================================

      // GET: اطلاعات استخدامی یک شخص
      if (
        url.pathname.match(/^\/api\/employees\/\d+$/) &&
        request.method === "GET"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const personId = url.pathname.split("/").pop();

          const employee = await env.DB.prepare(
            `SELECT * FROM employees WHERE person_id = ?`,
          )
            .bind(personId)
            .first();

          // اطلاعات شخص
          const person = await env.DB.prepare(
            `SELECT * FROM persons WHERE id = ?`,
          )
            .bind(personId)
            .first();

          if (!person) {
            return new Response(JSON.stringify({ error: "شخص یافت نشد" }), {
              status: 404,
              headers,
            });
          }

          return new Response(
            JSON.stringify({
              person: person,
              employee: employee || null,
            }),
            {
              status: 200,
              headers,
            },
          );
        } catch (error) {
          console.error("Employee GET error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }
   
// POST/PUT: ذخیره اطلاعات استخدامی
if (
  url.pathname.match(/^\/api\/employees\/\d+$/) &&
  (request.method === "POST" || request.method === "PUT")
) {
  try {
      const authHeader = request.headers.get("Authorization");
      if (!authHeader) {
          return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), {
              status: 401, headers,
          });
      }

      const token = authHeader.replace("Bearer ", "");
      const userData = await verifyToken(token, env.JWT_SECRET);

      if (!userData) {
          return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401, headers,
          });
      }

      const personId = url.pathname.split("/").pop();
      const body = await request.json();

      // ============================================
      // چک دسترسی: مدیر یا صاحب پرونده
      // ============================================
      const isManager = ["admin", "manager"].includes(userData.role);

      // چک کن این پرونده مال خودشه؟
      let isOwnProfile = false;
      if (!isManager) {
          const person = await env.DB.prepare(
              "SELECT user_id FROM persons WHERE id = ?"
          ).bind(personId).first();

          isOwnProfile = person && person.user_id === userData.userId;
      }

      if (!isManager && !isOwnProfile) {
          return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403, headers,
          });
      }

      // ============================================
      // برای کاربر عادی: فقط experience_description
      // ============================================
      let finalData = body;

      if (!isManager && isOwnProfile) {
          // فیلدهای فعلی رو بگیر
          const current = await env.DB.prepare(
              "SELECT * FROM employees WHERE person_id = ?"
          ).bind(personId).first();

          finalData = {
              ...current,
              experience_description: body.experience_description || null,
          };
      }

      // ============================================
      // بقیه کد (INSERT/UPDATE با finalData)
      // ============================================
      const {
          contract_type,
          contract_start_shamsi,
          contract_end_shamsi,
          hire_date_shamsi,
          decree_type,
          employment_type,
          position,
          department,
          unit_start_shamsi,
          personnel_code,
          years_of_service,
          insurance_history_months,
          insurance_number,
          education_level,
          education_field,
          education_university,
          education_year_shamsi,
          specialties,
          experience_years,
          experience_description,
          birthday_shamsi,
          other_occasion_shamsi,
          other_occasion_title,
          notes,
      } = finalData;

      const nowShamsi = toShamsi(new Date());

      // ... (بقیه کد INSERT/UPDATE، همونطور که هست)
  } catch (error) {
      // ...
  }
}

      // ============================================
      // Employee Tasks API
      // ============================================

      // GET: وظایف یک کارمند
      if (
        url.pathname.match(/^\/api\/employees\/\d+\/tasks$/) &&
        request.method === "GET"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const personId = url.pathname.split("/")[3];

          const tasks = await env.DB.prepare(
            `SELECT * FROM employee_tasks WHERE person_id = ? ORDER BY id`,
          )
            .bind(personId)
            .all();

          return new Response(JSON.stringify(tasks.results), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Tasks GET error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // POST: ذخیره وظایف یک کارمند
      if (
        url.pathname.match(/^\/api\/employees\/\d+\/tasks$/) &&
        request.method === "POST"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const personId = url.pathname.split("/")[3];
          const { tasks } = await request.json();

          if (!Array.isArray(tasks)) {
            return new Response(
              JSON.stringify({ error: "tasks باید آرایه باشد" }),
              {
                status: 400,
                headers,
              },
            );
          }

          // چک جمع درصد
          const totalPercentage = tasks.reduce(
            (sum, t) => sum + (t.percentage || 0),
            0,
          );
          if (totalPercentage > 100) {
            return new Response(
              JSON.stringify({
                error: `جمع درصدها (${totalPercentage}) نباید از ۱۰۰ بیشتر باشد`,
              }),
              {
                status: 400,
                headers,
              },
            );
          }

          const nowShamsi = toShamsi(new Date());

          // حذف وظایف قبلی
          await env.DB.prepare("DELETE FROM employee_tasks WHERE person_id = ?")
            .bind(personId)
            .run();

          // درج وظایف جدید
          for (const t of tasks) {
            if (!t.task_id || !t.task_type) continue;

            await env.DB.prepare(
              `INSERT INTO employee_tasks 
               (person_id, task_type, task_id, task_title, percentage, notes, created_at_shamsi, updated_at_shamsi)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            )
              .bind(
                personId,
                t.task_type,
                t.task_id,
                t.task_title || null,
                t.percentage || 0,
                t.notes || null,
                nowShamsi,
                nowShamsi,
              )
              .run();
          }

          return new Response(
            JSON.stringify({
              success: true,
              total: totalPercentage,
            }),
            {
              status: 200,
              headers,
            },
          );
        } catch (error) {
          console.error("Tasks POST error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // GET: لیست طبقه‌بندی عملیاتی (برای dropdown)
      if (
        url.pathname === "/api/operational-tree" &&
        request.method === "GET"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const items = await env.DB.prepare(
            `SELECT id, code, title, type, parent_id, level FROM base_data 
             WHERE section = 'operational' AND is_active = 1 
             ORDER BY code`,
          ).all();

          return new Response(JSON.stringify(items.results), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Operational tree error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ============================================
      // GET: فرزندان یک گره در طبقه‌بندی عملیاتی
      // ============================================
      if (
        url.pathname === "/api/operational-children" &&
        request.method === "GET"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const parentId = url.searchParams.get("parent_id");

          let items;
          if (parentId === "null" || parentId === "" || parentId === null) {
            // سطح ۱: مأموریت‌ها (بدون والد)
            items = await env.DB.prepare(
              `SELECT id, code, title, type, level, parent_id 
               FROM base_data
               WHERE section = 'operational' 
                 AND parent_id IS NULL 
                 AND is_active = 1
               ORDER BY code`,
            ).all();
          } else {
            items = await env.DB.prepare(
              `SELECT id, code, title, type, level, parent_id 
               FROM base_data
               WHERE section = 'operational' 
                 AND parent_id = ? 
                 AND is_active = 1
               ORDER BY code`,
            )
              .bind(parentId)
              .all();
          }

          return new Response(JSON.stringify(items.results), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Operational children error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ============================================
      // Dependents API
      // ============================================

      // GET: افراد تحت تکفل یک کارمند
      if (
        url.pathname.match(/^\/api\/employees\/\d+\/dependents$/) &&
        request.method === "GET"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const personId = url.pathname.split("/")[3];

          const deps = await env.DB.prepare(
            `SELECT * FROM dependents WHERE employee_person_id = ? ORDER BY id`,
          )
            .bind(personId)
            .all();

          return new Response(JSON.stringify(deps.results), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Dependents GET error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // POST: افزودن/ویرایش فرد تحت تکفل
      if (
        url.pathname.match(/^\/api\/employees\/\d+\/dependents$/) &&
        request.method === "POST"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              { status: 401, headers }
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(
              JSON.stringify({ error: "دسترسی غیرمجاز" }),
              { status: 403, headers }
            );
          }

          const personId = url.pathname.split("/")[3];

          // ============================================
          // چک دسترسی: مدیر یا صاحب پرونده
          // ============================================
          const isManager = ["admin", "manager"].includes(userData.role);

          if (!isManager) {
            const person = await env.DB.prepare(
              "SELECT user_id FROM persons WHERE id = ?"
            ).bind(personId).first();

            if (!person || person.user_id !== userData.userId) {
              return new Response(
                JSON.stringify({ error: "شما فقط می‌توانید برای پرونده خودتان اضافه کنید" }),
                { status: 403, headers }
              );
            }
          }

          const body = await request.json();

          const {
            id,
            national_id,
            relation_type,
            first_name,
            last_name,
            full_name,
            father_name,
            id_number,
            birth_date_shamsi,
            gender,
            mobile,
            education_status,
            military_status,
            marital_status,
            marriage_date_shamsi,
            is_disabled,
            notes,
          } = body;

          const nowShamsi = toShamsi(new Date());

          // چک کن کاربر عادی هست یا مدیر
          const approvalStatus = isManager ? "approved" : "pending";

          // چک کد ملی تکراری
          if (national_id) {
            const existing = await env.DB.prepare(
              `SELECT id FROM dependents WHERE employee_person_id = ? AND national_id = ? AND id != ?`
            )
              .bind(personId, national_id, id || 0)
              .first();

            if (existing) {
              return new Response(
                JSON.stringify({
                  error: "این کد ملی قبلاً برای این کارمند ثبت شده است",
                }),
                { status: 400, headers }
              );
            }
          }

          if (id) {
            // UPDATE
            await env.DB.prepare(
              `UPDATE dependents SET
                national_id = ?, relation_type = ?,
                first_name = ?, last_name = ?, full_name = ?, father_name = ?,
                id_number = ?, birth_date_shamsi = ?, gender = ?, mobile = ?,
                education_status = ?, military_status = ?, marital_status = ?, marriage_date_shamsi = ?,
                is_disabled = ?, notes = ?,
                approval_status = CASE WHEN ? = 1 THEN approval_status ELSE 'pending' END,
                updated_at = CURRENT_TIMESTAMP, updated_at_shamsi = ?
              WHERE id = ? AND employee_person_id = ?`
            )
              .bind(
                national_id || null,
                relation_type,
                first_name || null,
                last_name || null,
                full_name,
                father_name || null,
                id_number || null,
                birth_date_shamsi || null,
                gender || null,
                mobile || null,
                education_status || null,
                military_status || null,
                marital_status || null,
                marriage_date_shamsi || null,
                is_disabled ? 1 : 0,
                notes || null,
                isManager ? 1 : 0,
                nowShamsi,
                id,
                personId
              )
              .run();

            return new Response(JSON.stringify({ success: true, id: id }), {
              status: 200,
              headers,
            });
          } else {
            // INSERT
            const result = await env.DB.prepare(
              `INSERT INTO dependents 
               (employee_person_id, national_id, relation_type, first_name, last_name, full_name,
                father_name, id_number, birth_date_shamsi, gender, mobile,
                education_status, military_status, marital_status, marriage_date_shamsi,
                is_disabled, notes, approval_status, created_by, created_at_shamsi, updated_at_shamsi)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
              .bind(
                personId,
                national_id || null,
                relation_type,
                first_name || null,
                last_name || null,
                full_name,
                father_name || null,
                id_number || null,
                birth_date_shamsi || null,
                gender || null,
                mobile || null,
                education_status || null,
                military_status || null,
                marital_status || null,
                marriage_date_shamsi || null,
                is_disabled ? 1 : 0,
                notes || null,
                approvalStatus,
                userData.userId,
                nowShamsi,
                nowShamsi
              )
              .run();

            return new Response(
              JSON.stringify({
                success: true,
                id: result.meta.last_row_id,
              }),
              { status: 201, headers }
            );
          }
        } catch (error) {
          console.error("Dependent POST error:", error);
          return new Response(
            JSON.stringify({ error: error.message }),
            { status: 500, headers }
          );
        }
      }
      // DELETE: حذف فرد تحت تکفل
      if (
        url.pathname.match(/^\/api\/dependents\/\d+$/) &&
        request.method === "DELETE"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const dependentId = url.pathname.split("/").pop();

          await env.DB.prepare("DELETE FROM dependents WHERE id = ?")
            .bind(dependentId)
            .run();

          return new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Dependent DELETE error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }


// ============================================
// POST: حذف چندتایی اشخاص (chunked + چک فرزند)
// ============================================
if (url.pathname === "/api/persons/bulk-delete" && request.method === "POST") {
  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), {
        status: 401, headers,
      });
    }

    const token = authHeader.replace("Bearer ", "");
    const userData = await verifyToken(token, env.JWT_SECRET);
    if (!userData || !["admin", "manager"].includes(userData.role)) {
      return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
        status: 403, headers,
      });
    }

    const body = await request.json();
    const { ids } = body;

    if (!Array.isArray(ids) || ids.length === 0) {
      return new Response(JSON.stringify({ error: "لیست شناسه‌ها خالی است" }), {
        status: 400, headers,
      });
    }

    let deletedCount = 0;
    const errors = [];
    const CHUNK_SIZE = 50; // زیر سقف ۱۰۰ D1

    // ============================================
    // ۱. چک فرزند به صورت chunked
    // ============================================
    const idsWithChildren = new Set();

    for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
      const chunk = ids.slice(i, i + CHUNK_SIZE);
      const placeholders = chunk.map(() => "?").join(",");

      const childRows = await env.DB.prepare(
        `SELECT DISTINCT parent_id FROM persons WHERE parent_id IN (${placeholders})`
      ).bind(...chunk).all();

      for (const row of childRows.results) {
        idsWithChildren.add(row.parent_id);
      }
    }

    // ============================================
    // ۲. حذف به صورت chunked (فقط آن‌هایی که فرزند ندارند)
    // ============================================
    const deletableIds = ids.filter(id => !idsWithChildren.has(id));

    // ثبت خطا برای آن‌هایی که فرزند دارند
    for (const id of ids) {
      if (idsWithChildren.has(id)) {
        errors.push({
          id,
          reason: "دارای زیرمجموعه است. ابتدا زیرمجموعه‌ها را حذف کنید.",
        });
      }
    }

    for (let i = 0; i < deletableIds.length; i += CHUNK_SIZE) {
      const chunk = deletableIds.slice(i, i + CHUNK_SIZE);
      const placeholders = chunk.map(() => "?").join(",");

      // ۲-۱. budget_lines را NULL کن
      await env.DB.prepare(
        `UPDATE budget_lines SET person_id = NULL WHERE person_id IN (${placeholders})`
      ).bind(...chunk).run();

      // ✅ پاک‌سازی ارتباطات اقتصادی این اشخاص (و زیرمجموعه‌هایشان)
const collectAllPersonIds = async (rootIds) => {
  const allIds = new Set(rootIds);
  const queue = [...rootIds];
  while (queue.length > 0) {
    const current = queue.shift();
    const children = await env.DB.prepare(
      `SELECT id FROM persons WHERE parent_id = ?`
    ).bind(current).all();
    for (const c of (children.results || [])) {
      if (!allIds.has(c.id)) {
        allIds.add(c.id);
        queue.push(c.id);
      }
    }
  }
  return Array.from(allIds);
};

const allIdsToClean = await collectAllPersonIds(ids);
if (allIdsToClean.length > 0) {
  const ph = allIdsToClean.map(() => '?').join(',');
  await env.DB.prepare(
    `DELETE FROM economic_links WHERE link_type = 'person' AND target_id IN (${ph})`
  ).bind(...allIdsToClean).run();
}
      
      
      // ۲-۲. persons را حذف کن (بقیه CASCADE می‌شوند)
      const result = await env.DB.prepare(
        `DELETE FROM persons WHERE id IN (${placeholders})`
      ).bind(...chunk).run();

      deletedCount += result.meta.changes || 0;
    }

    ctx.waitUntil(logAction(
      env, request,
      { userId: userData.userId, username: userData.username },
      "persons_bulk_delete", "persons", null,
      { requested: ids.length, deleted: deletedCount, errors }
    ));

    return new Response(
      JSON.stringify({
        success: true,
        requested: ids.length,
        deleted_count: deletedCount,
        errors: errors.length > 0 ? errors : undefined,
      }),
      { status: 200, headers }
    );
  } catch (error) {
    console.error("bulk-delete error:", error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500, headers,
    });
  }
}

// ============================================
// PUT: تایید یا رد فرد تحت تکفل (مدیر)
// ============================================
if (url.pathname.match(/^\/api\/dependents\/\d+\/approve$/) && request.method === "PUT") {
  try {
      const authHeader = request.headers.get("Authorization");
      if (!authHeader) {
          return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), {
              status: 401, headers,
          });
      }

      const token = authHeader.replace("Bearer ", "");
      const userData = await verifyToken(token, env.JWT_SECRET);
      if (!userData || !["admin", "manager"].includes(userData.role)) {
          return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403, headers,
          });
      }

      const depId = url.pathname.split("/")[3];
      const body = await request.json();
      const { action, reason } = body; // action: 'approve' | 'reject'

      if (!["approve", "reject"].includes(action)) {
          return new Response(JSON.stringify({ error: "action نامعتبر" }), {
              status: 400, headers,
          });
      }

      const newStatus = action === "approve" ? "approved" : "rejected";

      const result = await env.DB.prepare(
          `UPDATE dependents 
           SET approval_status = ?, 
               approved_by = ?, 
               approved_at = CURRENT_TIMESTAMP, 
               rejection_reason = ?,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
      ).bind(
          newStatus,
          userData.userId,
          action === "reject" ? (reason || null) : null,
          depId
      ).run();

      if (result.meta.changes === 0) {
          return new Response(JSON.stringify({ error: "فرد تحت تکفل یافت نشد" }), {
              status: 404, headers,
          });
      }

      return new Response(JSON.stringify({ 
          success: true, 
          status: newStatus 
      }), {
          status: 200, headers,
      });
  } catch (error) {
      console.error("Dependent approve error:", error);
      return new Response(JSON.stringify({ error: error.message }), {
          status: 500, headers,
      });
  }
}

      // ============================================
      // Decrees API (احکام کارگزینی)
      // ============================================

      // ============================================
      // POST: امضای مدیر
      // ============================================
      if (
        url.pathname.match(/^\/api\/decrees\/\d+\/sign-manager$/) &&
        request.method === "POST"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const decreeId = url.pathname.split("/")[3];

          await env.DB.prepare(
            `UPDATE decrees SET signed_by_manager = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          )
            .bind(decreeId)
            .run();

          return new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers,
          });
        } catch (error) {
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ============================================
      // POST: امضای شهردار
      // ============================================
      if (
        url.pathname.match(/^\/api\/decrees\/\d+\/sign-mayor$/) &&
        request.method === "POST"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || userData.role !== "admin") {
            return new Response(
              JSON.stringify({ error: "فقط شهردار (مدیر سیستم) دسترسی دارد" }),
              { status: 403, headers },
            );
          }

          const decreeId = url.pathname.split("/")[3];

          await env.DB.prepare(
            `UPDATE decrees SET signed_by_mayor = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          )
            .bind(decreeId)
            .run();

          return new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers,
          });
        } catch (error) {
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // GET: آیتم‌های حقوق بر اساس نوع حکم
      if (url.pathname === "/api/decree-items" && request.method === "GET") {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const decreeType = url.searchParams.get("decree_type");

          if (!decreeType) {
            return new Response(
              JSON.stringify({ error: "decree_type الزامی است" }),
              {
                status: 400,
                headers,
              },
            );
          }

          const items = await env.DB.prepare(
            `SELECT * FROM decree_items WHERE decree_type = ? AND is_active = 1 ORDER BY sort_order`,
          )
            .bind(decreeType)
            .all();

          return new Response(JSON.stringify(items.results), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Decree items error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // GET: لیست احکام یک کارمند
      if (
        url.pathname.match(/^\/api\/employees\/\d+\/decrees$/) &&
        request.method === "GET"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const personId = url.pathname.split("/")[3];

          const decrees = await env.DB.prepare(
            `SELECT * FROM decrees WHERE employee_person_id = ? ORDER BY id DESC`,
          )
            .bind(personId)
            .all();

          return new Response(JSON.stringify(decrees.results), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Decrees GET error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // GET: یک حکم خاص
      if (
        url.pathname.match(/^\/api\/decrees\/\d+$/) &&
        request.method === "GET"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const decreeId = url.pathname.split("/").pop();

          const decree = await env.DB.prepare(
            `SELECT * FROM decrees WHERE id = ?`,
          )
            .bind(decreeId)
            .first();

          if (!decree) {
            return new Response(JSON.stringify({ error: "حکم یافت نشد" }), {
              status: 404,
              headers,
            });
          }

          // آیتم‌ها رو parse کن
          if (decree.items) {
            try {
              decree.items_parsed = JSON.parse(decree.items);
            } catch (e) {
              decree.items_parsed = [];
            }
          }

          return new Response(JSON.stringify(decree), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Decree GET error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // POST: افزودن/ویرایش حکم
      if (
        url.pathname.match(/^\/api\/employees\/\d+\/decrees$/) &&
        request.method === "POST"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const personId = url.pathname.split("/")[3];
          const body = await request.json();

          const {
            id,
            decree_type,
            decree_number,
            decree_date_shamsi,
            execution_date_shamsi,
            contract_start_shamsi,
            contract_end_shamsi,
            description,
            organization_unit,
            service_location,
            position_title,
            job_group,
            job_rank,
            job_class,
            employment_type,
            employment_duration,
            person_first_name,
            person_last_name,
            person_father_name,
            person_national_id,
            person_id_number,
            person_birth_date_shamsi,
            person_birth_place,
            person_education_level,
            person_education_field,
            person_marital_status,
            person_children_count,
            person_military_status,
            person_employment_date_shamsi,
            service_history_years,
            service_history_months,
            service_history_days,
            experience_years,
            experience_months,
            experience_days,
            items,
            total_amount,
            total_in_words,
            extra_data,
            notes,
          } = body;

          if (!decree_type) {
            return new Response(
              JSON.stringify({ error: "نوع حکم الزامی است" }),
              {
                status: 400,
                headers,
              },
            );
          }

          const nowShamsi = toShamsi(new Date());
          const itemsJson = items ? JSON.stringify(items) : null;

          if (id) {
            // UPDATE
            await env.DB.prepare(
              `UPDATE decrees SET
                decree_type = ?,
                decree_number = ?,
                decree_date_shamsi = ?,
                execution_date_shamsi = ?,
                contract_start_shamsi = ?,
                contract_end_shamsi = ?,
                description = ?,
                organization_unit = ?,
                service_location = ?,
                position_title = ?,
                job_group = ?,
                job_rank = ?,
                job_class = ?,
                employment_type = ?,
                employment_duration = ?,
                person_first_name = ?,
                person_last_name = ?,
                person_father_name = ?,
                person_national_id = ?,
                person_id_number = ?,
                person_birth_date_shamsi = ?,
                person_birth_place = ?,
                person_education_level = ?,
                person_education_field = ?,
                person_marital_status = ?,
                person_children_count = ?,
                person_military_status = ?,
                person_employment_date_shamsi = ?,
                service_history_years = ?,
                service_history_months = ?,
                service_history_days = ?,
                experience_years = ?,
                experience_months = ?,
                experience_days = ?,
                items = ?,
                total_amount = ?,
                total_in_words = ?,
                extra_data = ?,
                notes = ?,
                updated_at = CURRENT_TIMESTAMP,
                updated_at_shamsi = ?
              WHERE id = ? AND employee_person_id = ?`,
            )
              .bind(
                decree_type,
                decree_number || null,
                decree_date_shamsi || null,
                execution_date_shamsi || null,
                contract_start_shamsi || null,
                contract_end_shamsi || null,
                description || null,
                organization_unit || null,
                service_location || null,
                position_title || null,
                job_group || null,
                job_rank || null,
                job_class || null,
                employment_type || null,
                employment_duration || null,
                person_first_name || null,
                person_last_name || null,
                person_father_name || null,
                person_national_id || null,
                person_id_number || null,
                person_birth_date_shamsi || null,
                person_birth_place || null,
                person_education_level || null,
                person_education_field || null,
                person_marital_status || null,
                person_children_count || 0,
                person_military_status || null,
                person_employment_date_shamsi || null,
                service_history_years || 0,
                service_history_months || 0,
                service_history_days || 0,
                experience_years || 0,
                experience_months || 0,
                experience_days || 0,
                itemsJson,
                total_amount || 0,
                total_in_words || null,
                extra_data ? JSON.stringify(extra_data) : null,
                notes || null,
                nowShamsi,
                id,
                personId,
              )
              .run();

            return new Response(JSON.stringify({ success: true, id: id }), {
              status: 200,
              headers,
            });
          } else {
            // INSERT
            const result = await env.DB.prepare(
              `INSERT INTO decrees (
                employee_person_id, decree_type, decree_number, decree_date_shamsi,
                execution_date_shamsi, contract_start_shamsi, contract_end_shamsi,
                description, organization_unit, service_location, position_title,
                job_group, job_rank, job_class, employment_type, employment_duration,
                person_first_name, person_last_name, person_father_name, person_national_id,
                person_id_number, person_birth_date_shamsi, person_birth_place,
                person_education_level, person_education_field, person_marital_status,
                person_children_count, person_military_status, person_employment_date_shamsi,
                service_history_years, service_history_months, service_history_days,
                experience_years, experience_months, experience_days,
                items, total_amount, total_in_words, extra_data, notes,
                created_at_shamsi, updated_at_shamsi
              ) VALUES (
                ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
              )`,
            )
              .bind(
                personId,
                decree_type,
                decree_number || null,
                decree_date_shamsi || null,
                execution_date_shamsi || null,
                contract_start_shamsi || null,
                contract_end_shamsi || null,
                description || null,
                organization_unit || null,
                service_location || null,
                position_title || null,
                job_group || null,
                job_rank || null,
                job_class || null,
                employment_type || null,
                employment_duration || null,
                person_first_name || null,
                person_last_name || null,
                person_father_name || null,
                person_national_id || null,
                person_id_number || null,
                person_birth_date_shamsi || null,
                person_birth_place || null,
                person_education_level || null,
                person_education_field || null,
                person_marital_status || null,
                person_children_count || 0,
                person_military_status || null,
                person_employment_date_shamsi || null,
                service_history_years || 0,
                service_history_months || 0,
                service_history_days || 0,
                experience_years || 0,
                experience_months || 0,
                experience_days || 0,
                itemsJson,
                total_amount || 0,
                total_in_words || null,
                extra_data ? JSON.stringify(extra_data) : null,
                notes || null,
                nowShamsi,
                nowShamsi,
              )
              .run();

            return new Response(
              JSON.stringify({
                success: true,
                id: result.meta.last_row_id,
              }),
              {
                status: 201,
                headers,
              },
            );
          }
        } catch (error) {
          console.error("Decree POST error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // DELETE: حذف حکم
      if (
        url.pathname.match(/^\/api\/decrees\/\d+$/) &&
        request.method === "DELETE"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const decreeId = url.pathname.split("/").pop();

          await env.DB.prepare("DELETE FROM decrees WHERE id = ?")
            .bind(decreeId)
            .run();

          return new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Decree DELETE error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ============================================
      // Signatures API (امضای دیجیتال - Mock SMS)
      // ============================================

      // POST: ارسال OTP (mock)
      if (
        url.pathname === "/api/signatures/send-otp" &&
        request.method === "POST"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const body = await request.json();
          const { entity_type, entity_id, employee_person_id, mobile } = body;

          if (!entity_type || !entity_id || !employee_person_id || !mobile) {
            return new Response(JSON.stringify({ error: "اطلاعات ناقص" }), {
              status: 400,
              headers,
            });
          }

          // تولید OTP تصادفی ۶ رقمی
          const otpCode = Math.floor(
            100000 + Math.random() * 900000,
          ).toString();

          const nowShamsi = toShamsi(new Date());

          
          // ثبت در جدول signatures
          const result = await env.DB.prepare(
            `INSERT INTO signatures 
             (entity_type, entity_id, employee_person_id, mobile, otp_code, otp_sent_at, status, created_at_shamsi)
             VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, 'sent', ?)`,
          )
            .bind(
              entity_type,
              entity_id,
              employee_person_id,
              mobile,
              otpCode,
              nowShamsi,
            )
            .run();

          // ثبت در لاگ SMS (mock)
          await env.DB.prepare(
            `INSERT INTO sms_log 
             (mobile, message, message_type, provider, status, entity_type, entity_id, employee_person_id, sent_at_shamsi)
             VALUES (?, ?, 'otp', 'mock', 'sent', ?, ?, ?, ?)`,
          )
            .bind(
              mobile,
              `کد تایید امضای دیجیتال شما: ${otpCode}`,
              entity_type,
              entity_id,
              employee_person_id,
              nowShamsi,
            )
            .run();

          // در production واقعی، اینجا SMS ارسال می‌شه
          console.log(`🔐 [MOCK SMS] OTP برای ${mobile}: ${otpCode}`);

          return new Response(
            JSON.stringify({
              success: true,
              signature_id: result.meta.last_row_id,
              // ⚠️ فقط در حالت mock، OTP رو برمی‌گردونیم
              mock_otp: otpCode,
              message: "کد تایید ارسال شد (mock)",
            }),
            {
              status: 200,
              headers,
            },
          );
        } catch (error) {
          console.error("Send OTP error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // POST: تایید OTP و امضا
      if (
        url.pathname === "/api/signatures/verify" &&
        request.method === "POST"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const body = await request.json();
          const { signature_id, otp_code } = body;

          if (!signature_id || !otp_code) {
            return new Response(JSON.stringify({ error: "اطلاعات ناقص" }), {
              status: 400,
              headers,
            });
          }

          // چک کد
          const signature = await env.DB.prepare(
            `SELECT * FROM signatures WHERE id = ? AND status = 'sent'`,
          )
            .bind(signature_id)
            .first();

          if (!signature) {
            return new Response(
              JSON.stringify({ error: "امضا یافت نشد یا منقضی شده" }),
              {
                status: 404,
                headers,
              },
            );
          }

          // چک تعداد تلاش
          if (signature.otp_attempts >= 5) {
            await env.DB.prepare(
              `UPDATE signatures SET status = 'failed' WHERE id = ?`,
            )
              .bind(signature_id)
              .run();

            return new Response(
              JSON.stringify({ error: "تعداد تلاش بیش از حد مجاز" }),
              {
                status: 400,
                headers,
              },
            );
          }

          if (signature.otp_code !== otp_code) {
            // افزایش تعداد تلاش
            await env.DB.prepare(
              `UPDATE signatures SET otp_attempts = otp_attempts + 1 WHERE id = ?`,
            )
              .bind(signature_id)
              .run();

            return new Response(
              JSON.stringify({ error: "کد تایید اشتباه است" }),
              {
                status: 400,
                headers,
              },
            );
          }

          // تایید موفق
          await env.DB.prepare(
            `UPDATE signatures 
             SET status = 'verified', 
                 otp_verified_at = CURRENT_TIMESTAMP,
                 signed_at = CURRENT_TIMESTAMP
             WHERE id = ?`,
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
               WHERE id = ?`,
            )
              .bind(signature.entity_id)
              .run();
          }

          return new Response(
            JSON.stringify({
              success: true,
              message: "امضا با موفقیت ثبت شد",
            }),
            {
              status: 200,
              headers,
            },
          );
        } catch (error) {
          console.error("Verify OTP error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // GET: وضعیت امضاهای یک حکم
      if (
        url.pathname.match(/^\/api\/signatures\/\w+\/\d+$/) &&
        request.method === "GET"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const parts = url.pathname.split("/");
          const entityType = parts[3];
          const entityId = parts[4];

          const signatures = await env.DB.prepare(
            `SELECT id, entity_type, entity_id, mobile, status, otp_sent_at, otp_verified_at, signed_at
             FROM signatures 
             WHERE entity_type = ? AND entity_id = ?
             ORDER BY id DESC`,
          )
            .bind(entityType, entityId)
            .all();

          return new Response(JSON.stringify(signatures.results), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Signatures GET error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ============================================
      // Payroll Settings API
      // ============================================

      // GET: تنظیمات محاسبات
      if (
        url.pathname === "/api/payroll-settings" &&
        request.method === "GET"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const fiscalYearId = url.searchParams.get("fiscal_year_id");

          let query = "SELECT * FROM payroll_settings WHERE 1=1";
          const params = [];

          if (fiscalYearId) {
            query += " AND (fiscal_year_id = ? OR fiscal_year_id IS NULL)";
            params.push(fiscalYearId);
          } else {
            query += " AND fiscal_year_id IS NULL";
          }

          query += " ORDER BY category, sort_order";

          const items = await env.DB.prepare(query)
            .bind(...params)
            .all();

          // دسته‌بندی
          const grouped = {};
          items.results.forEach((item) => {
            if (!grouped[item.category]) {
              grouped[item.category] = [];
            }
            grouped[item.category].push(item);
          });

          return new Response(
            JSON.stringify({
              items: items.results,
              grouped: grouped,
            }),
            {
              status: 200,
              headers,
            },
          );
        } catch (error) {
          console.error("Payroll settings GET error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // PUT: آپدیت تنظیمات (چندتایی)
      if (
        url.pathname === "/api/payroll-settings" &&
        request.method === "PUT"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || userData.role !== "admin") {
            return new Response(
              JSON.stringify({
                error: "فقط مدیر سیستم می‌تواند تنظیمات را تغییر دهد",
              }),
              {
                status: 403,
                headers,
              },
            );
          }

          const body = await request.json();
          const { settings, fiscal_year_id } = body;

          if (!Array.isArray(settings)) {
            return new Response(
              JSON.stringify({ error: "settings باید آرایه باشد" }),
              {
                status: 400,
                headers,
              },
            );
          }

          const nowShamsi = toShamsi(new Date());

          for (const s of settings) {
            if (!s.setting_key) continue;

            const existing = await env.DB.prepare(
              `SELECT id FROM payroll_settings WHERE setting_key = ? AND (fiscal_year_id = ? OR (fiscal_year_id IS NULL AND ? IS NULL))`,
            )
              .bind(
                s.setting_key,
                fiscal_year_id || null,
                fiscal_year_id || null,
              )
              .first();

            if (existing) {
              await env.DB.prepare(
                `UPDATE payroll_settings SET setting_value = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
              )
                .bind(s.setting_value || null, existing.id)
                .run();
            } else {
              await env.DB.prepare(
                `INSERT INTO payroll_settings (fiscal_year_id, setting_key, setting_value, setting_type, description, category, sort_order)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
              )
                .bind(
                  fiscal_year_id || null,
                  s.setting_key,
                  s.setting_value || null,
                  s.setting_type || "number",
                  s.description || null,
                  s.category || "general",
                  s.sort_order || 0,
                )
                .run();
            }
          }

          return new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Payroll settings PUT error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // GET: آیتم‌های حقوق پایه
      if (url.pathname === "/api/payroll-items" && request.method === "GET") {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const items = await env.DB.prepare(
            "SELECT * FROM payroll_items WHERE is_active = 1 ORDER BY sort_order",
          ).all();

          return new Response(JSON.stringify(items.results), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Payroll items GET error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // PUT: آپدیت آیتم حقوقی (مشمولیت‌ها)
      if (
        url.pathname.match(/^\/api\/payroll-items\/\d+$/) &&
        request.method === "PUT"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || userData.role !== "admin") {
            return new Response(JSON.stringify({ error: "فقط مدیر سیستم" }), {
              status: 403,
              headers,
            });
          }

          const itemId = url.pathname.split("/").pop();
          const body = await request.json();

          const {
            title,
            category,
            calc_type,
            default_formula,
            is_insurance_subject,
            is_tax_subject,
            is_overtime_subject,
            is_holiday_subject,
            is_nightshift_subject,
            is_mission_subject,
            is_family_allowance_subject,
            is_child_allowance_subject,
            is_active,
            sort_order,
            notes,
          } = body;

          await env.DB.prepare(
            `UPDATE payroll_items SET
              title = ?,
              category = ?,
              calc_type = ?,
              default_formula = ?,
              is_insurance_subject = ?,
              is_tax_subject = ?,
              is_overtime_subject = ?,
              is_holiday_subject = ?,
              is_nightshift_subject = ?,
              is_mission_subject = ?,
              is_family_allowance_subject = ?,
              is_child_allowance_subject = ?,
              is_active = ?,
              sort_order = ?,
              notes = ?,
              updated_at = CURRENT_TIMESTAMP
            WHERE id = ?`,
          )
            .bind(
              title,
              category || null,
              calc_type || "fixed",
              default_formula || null,
              is_insurance_subject ? 1 : 0,
              is_tax_subject ? 1 : 0,
              is_overtime_subject ? 1 : 0,
              is_holiday_subject ? 1 : 0,
              is_nightshift_subject ? 1 : 0,
              is_mission_subject ? 1 : 0,
              is_family_allowance_subject ? 1 : 0,
              is_child_allowance_subject ? 1 : 0,
              is_active !== undefined ? (is_active ? 1 : 0) : 1,
              sort_order || 0,
              notes || null,
              itemId,
            )
            .run();

          return new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Payroll item PUT error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ============================================
      // Payroll Calculations API
      // ============================================

      // GET: لیست محاسبات
      if (
        url.pathname === "/api/payroll-calculations" &&
        request.method === "GET"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const employeeId = url.searchParams.get("employee_person_id");
          const year = url.searchParams.get("year");
          const month = url.searchParams.get("month");

          let query = `SELECT pc.*, p.full_name, p.national_id, p.code as person_code
                       FROM payroll_calculations pc
                       LEFT JOIN persons p ON pc.employee_person_id = p.id
                       WHERE 1=1`;
          const params = [];

          if (employeeId) {
            query += " AND pc.employee_person_id = ?";
            params.push(employeeId);
          }
          if (year) {
            query += " AND pc.period_year = ?";
            params.push(year);
          }
          if (month) {
            query += " AND pc.period_month = ?";
            params.push(month);
          }

          query +=
            " ORDER BY pc.period_year DESC, pc.period_month DESC, pc.id DESC LIMIT 200";

          const items = await env.DB.prepare(query)
            .bind(...params)
            .all();

          return new Response(JSON.stringify(items.results), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Payroll calc GET error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // GET: یک محاسبه خاص
      if (
        url.pathname.match(/^\/api\/payroll-calculations\/\d+$/) &&
        request.method === "GET"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const id = url.pathname.split("/").pop();

          const calc = await env.DB.prepare(
            `SELECT pc.*, p.full_name, p.national_id, p.code as person_code, p.mobile
             FROM payroll_calculations pc
             LEFT JOIN persons p ON pc.employee_person_id = p.id
             WHERE pc.id = ?`,
          )
            .bind(id)
            .first();

          if (!calc) {
            return new Response(JSON.stringify({ error: "محاسبه یافت نشد" }), {
              status: 404,
              headers,
            });
          }

          // Parse JSON fields
          try {
            calc.items_parsed = JSON.parse(calc.items || "[]");
          } catch (e) {
            calc.items_parsed = [];
          }
          try {
            calc.settings_parsed = JSON.parse(calc.settings_snapshot || "{}");
          } catch (e) {
            calc.settings_parsed = {};
          }

          return new Response(JSON.stringify(calc), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Payroll calc GET error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // POST: محاسبه و ذخیره حقوق
      if (
        url.pathname === "/api/payroll-calculations/calculate" &&
        request.method === "POST"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const body = await request.json();
          const {
            employee_person_id,
            period_year,
            period_month,
            fiscal_year_id,
            decree_id,
          } = body;

          if (!employee_person_id || !period_year || !period_month) {
            return new Response(JSON.stringify({ error: "اطلاعات ناقص" }), {
              status: 400,
              headers,
            });
          }

          // لود حکم
          let decree;
          if (decree_id) {
            decree = await env.DB.prepare(`SELECT * FROM decrees WHERE id = ?`)
              .bind(decree_id)
              .first();
          } else {
            decree = await env.DB.prepare(
              `SELECT * FROM decrees 
               WHERE employee_person_id = ? AND status IN ('signed', 'active', 'issued')
               ORDER BY id DESC LIMIT 1`,
            )
              .bind(employee_person_id)
              .first();
          }

          if (!decree) {
            return new Response(
              JSON.stringify({ error: "حکم فعالی برای این کارمند یافت نشد" }),
              {
                status: 404,
                headers,
              },
            );
          }

          // Parse آیتم‌های حکم
          let decreeItems = [];
          try {
            decreeItems = JSON.parse(decree.items || "[]");
          } catch (e) {
            decreeItems = [];
          }

          // لود payroll_items برای مشمولیت‌ها
          const payrollItemsData = await env.DB.prepare(
            "SELECT * FROM payroll_items WHERE is_active = 1",
          ).all();

          const payrollItemsMap = {};
          payrollItemsData.results.forEach((p) => {
            payrollItemsMap[p.title] = p;
          });

          // لود تنظیمات
          const settingsData = await env.DB.prepare(
            "SELECT setting_key, setting_value FROM payroll_settings WHERE fiscal_year_id IS NULL",
          ).all();

          const settings = {};
          settingsData.results.forEach((s) => {
            settings[s.setting_key] = s.setting_value;
          });

          // ============================================
          // لود حضور و غیاب
          // ============================================
          const attendance = await env.DB.prepare(
            `SELECT * FROM attendance 
             WHERE employee_person_id = ? 
               AND period_year = ? 
               AND period_month = ?
               AND status IN ('draft', 'submitted', 'manager_approved', 'mayor_approved')`,
          )
            .bind(employee_person_id, period_year, period_month)
            .first();

          const baseSalaryItem = decreeItems.find(
            (i) => i.title === "حقوق مبنا" || i.title === "مزد شغل",
          );
          const baseSalary = baseSalaryItem
            ? parseFloat(baseSalaryItem.amount)
            : 0;
          const hourlyRate = baseSalary > 0 ? baseSalary / 220 : 0;

          // ============================================
          // آیتم‌های اضافه‌کاری (بر اساس حضور و غیاب)
          // ============================================
          if (attendance) {
            const overtimeRate =
              parseFloat(settings.overtime_rate || "140") / 100;
            const holidayRate =
              parseFloat(settings.holiday_rate || "140") / 100;
            const nightshiftRate =
              parseFloat(settings.nightshift_rate || "35") / 100;
            const missionRate =
              parseFloat(settings.mission_rate || "100") / 100;

            // اضافه‌کاری
            if (attendance.overtime_hours > 0 && hourlyRate > 0) {
              const overtimeAmount = Math.round(
                attendance.overtime_hours * hourlyRate * overtimeRate,
              );
              decreeItems.push({
                code: "ض",
                title: "اضافه کاری",
                amount: overtimeAmount,
                is_insurance_subject: true,
                is_tax_subject: true,
              });
            }

            // تعطیل‌کاری
            if (attendance.holiday_hours > 0 && hourlyRate > 0) {
              const holidayAmount = Math.round(
                attendance.holiday_hours * hourlyRate * holidayRate,
              );
              decreeItems.push({
                code: "ط",
                title: "تعطیل کاری",
                amount: holidayAmount,
                is_insurance_subject: true,
                is_tax_subject: true,
              });
            }

            // نوبت‌کاری
            if (attendance.nightshift_hours > 0 && hourlyRate > 0) {
              const nightshiftAmount = Math.round(
                attendance.nightshift_hours * hourlyRate * nightshiftRate,
              );
              decreeItems.push({
                code: "ظ",
                title: "فوق العاده نوبت کاری",
                amount: nightshiftAmount,
                is_insurance_subject: true,
                is_tax_subject: true,
              });
            }

            // مأموریت
            if (
              attendance.mission_days_with_stay > 0 ||
              attendance.mission_days_without_stay > 0
            ) {
              const dailyRate = baseSalary / 30;
              const totalMissionDays =
                (attendance.mission_days_with_stay || 0) +
                (attendance.mission_days_without_stay || 0);

              if (totalMissionDays > 0) {
                const missionAmount = Math.round(
                  totalMissionDays * dailyRate * missionRate,
                );
                decreeItems.push({
                  code: "ع",
                  title: "مأموریت",
                  amount: missionAmount,
                  is_insurance_subject: true,
                  is_tax_subject: true,
                });
              }
            }
          }

          // محاسبه
          let totalGross = 0;
          let totalInsuranceSubject = 0;
          let totalTaxSubject = 0;

          const calculatedItems = decreeItems.map((di) => {
            const pi = payrollItemsMap[di.title] || {};
            const amount = parseFloat(di.amount) || 0;
            const isInsurance = pi.is_insurance_subject === 1;
            const isTax = pi.is_tax_subject === 1;

            totalGross += amount;
            if (isInsurance) totalInsuranceSubject += amount;
            if (isTax) totalTaxSubject += amount;

            return {
              code: di.code,
              title: di.title,
              amount: amount,
              is_insurance: isInsurance,
              is_tax: isTax,
            };
          });

          // محاسبه بیمه
          const insuranceRateEmployee =
            parseFloat(settings.insurance_rate_employee || "7") / 100;
          const insuranceRateEmployer =
            parseFloat(settings.insurance_rate_employer || "23") / 100;
          const insuranceEmployee = Math.round(
            totalInsuranceSubject * insuranceRateEmployee,
          );
          const insuranceEmployer = Math.round(
            totalInsuranceSubject * insuranceRateEmployer,
          );

          // محاسبه مالیات (ساده - پله‌ای)
          const taxExemption = parseFloat(
            settings.tax_exemption_monthly || "120000000",
          );
          const taxBase = Math.max(0, totalTaxSubject - taxExemption);

          // نرخ‌های پله‌ای
          const rates = [
            parseFloat(settings.tax_rate_1 || "10") / 100,
            parseFloat(settings.tax_rate_2 || "15") / 100,
            parseFloat(settings.tax_rate_3 || "20") / 100,
            parseFloat(settings.tax_rate_4 || "25") / 100,
          ];

          // محاسبه ساده مالیات (فقط پله اول برای الان)
          const taxAmount = Math.round(taxBase * rates[0]);

          // ============================================
          // کسورات: وام‌ها + سایر کسورات
          // ============================================
          let loanInstallments = 0;
          let otherDeductions = 0;
          const appliedDeductions = [];

          // ۱. وام‌های فعال
          const activeLoans = await env.DB.prepare(
            `SELECT * FROM loans 
             WHERE employee_person_id = ? 
               AND status = 'active' 
               AND is_active = 1
               AND paid_installments < installments_count
             ORDER BY id`,
          )
            .bind(employee_person_id)
            .all();

          for (const loan of activeLoans.results) {
            const installmentAmt = parseFloat(loan.installment_amount) || 0;
            if (installmentAmt > 0) {
              loanInstallments += installmentAmt;
              appliedDeductions.push({
                type: "loan",
                loan_id: loan.id,
                title: `${loan.lender_name || "وام"} - قسط ${loan.paid_installments + 1
                  }`,
                amount: installmentAmt,
              });
            }
          }

          // ۲. سایر کسورات فعال
          const activeDeductions = await env.DB.prepare(
            `SELECT ed.*, dt.title as type_title
             FROM employee_deductions ed
             LEFT JOIN deduction_types dt ON ed.deduction_type_id = dt.id
             WHERE ed.employee_person_id = ? 
               AND ed.status = 'active' 
               AND ed.is_active = 1`,
          )
            .bind(employee_person_id)
            .all();
          // ۲.۵. کسور غیبت (از حضور و غیاب)
          if (attendance && attendance.absence_days > 0 && baseSalary > 0) {
            const dailyRate = baseSalary / 30;
            const absenceAmount = Math.round(
              attendance.absence_days * dailyRate,
            );

            if (absenceAmount > 0) {
              otherDeductions += absenceAmount;
              appliedDeductions.push({
                type: "absence",
                title: `کسر غیبت (${toPersianNumbers(
                  attendance.absence_days,
                )} روز)`,
                amount: absenceAmount,
              });
            }
          }

          for (const ded of activeDeductions.results) {
            const amt = parseFloat(ded.amount) || 0;
            if (amt > 0) {
              otherDeductions += amt;
              appliedDeductions.push({
                type: "deduction",
                deduction_id: ded.id,
                title: ded.title,
                amount: amt,
              });
            }
          }

          // جمع کسورات
          const totalDeductions =
            insuranceEmployee + taxAmount + loanInstallments + otherDeductions;

          // خالص
          const netPay = totalGross - totalDeductions;

          // تنظیمات اضافه برای snapshot
          const extendedSettings = {
            ...settings,
            applied_deductions: appliedDeductions,
            loan_installments: loanInstallments,
            other_deductions: otherDeductions,
          };

          const nowShamsi = toShamsi(new Date());

          // ذخیره
          const result = await env.DB.prepare(
            `INSERT INTO payroll_calculations 
             (employee_person_id, fiscal_year_id, period_year, period_month,
              decree_id, items, total_gross, total_insurance_subject, total_tax_subject,
              insurance_employee, insurance_employer, tax_amount, other_deductions,
              total_deductions, net_pay, settings_snapshot, status,
              calculated_by, calculated_at_shamsi, created_at_shamsi, updated_at_shamsi)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'calculated', ?, ?, ?, ?)`,
          )
            .bind(
              employee_person_id,
              fiscal_year_id || null,
              period_year,
              period_month,
              decree.id,
              JSON.stringify(calculatedItems),
              totalGross,
              totalInsuranceSubject,
              totalTaxSubject,
              insuranceEmployee,
              insuranceEmployer,
              taxAmount,
              otherDeductions + loanInstallments, // ← مجموع کسورات غیر بیمه/مالیات
              totalDeductions,
              netPay,
              JSON.stringify(extendedSettings), // ← settings با applied_deductions
              userData.userId,
              nowShamsi,
              nowShamsi,
              nowShamsi,
            )
            .run();

          // ============================================
          // ثبت پرداخت اقساط وام
          // ============================================
          const calculationId = result.meta.last_row_id;

          for (const loan of activeLoans.results) {
            const installmentAmt = parseFloat(loan.installment_amount) || 0;
            if (installmentAmt <= 0) continue;

            const nextInstallmentNumber = (loan.paid_installments || 0) + 1;

            // ثبت پرداخت
            await env.DB.prepare(
              `INSERT INTO loan_payments 
               (loan_id, employee_person_id, installment_number, amount,
                period_year, period_month, payroll_calculation_id,
                status, created_at_shamsi)
               VALUES (?, ?, ?, ?, ?, ?, ?, 'paid', ?)`,
            )
              .bind(
                loan.id,
                employee_person_id,
                nextInstallmentNumber,
                installmentAmt,
                period_year,
                period_month,
                calculationId,
                nowShamsi,
              )
              .run();

            // آپدیت وام
            const newPaidInstallments = (loan.paid_installments || 0) + 1;
            const newPaidAmount = (loan.paid_amount || 0) + installmentAmt;
            const newRemaining = (loan.total_amount || 0) - newPaidAmount;
            const newStatus =
              newPaidInstallments >= loan.installments_count
                ? "completed"
                : "active";

            await env.DB.prepare(
              `UPDATE loans SET
                paid_installments = ?,
                paid_amount = ?,
                remaining_amount = ?,
                status = ?,
                updated_at = CURRENT_TIMESTAMP,
                updated_at_shamsi = ?
              WHERE id = ?`,
            )
              .bind(
                newPaidInstallments,
                newPaidAmount,
                newRemaining,
                newStatus,
                nowShamsi,
                loan.id,
              )
              .run();
          }

          return new Response(
            JSON.stringify({
              success: true,
              id: result.meta.last_row_id,
              calculation: {
                total_gross: totalGross,
                total_insurance_subject: totalInsuranceSubject,
                total_tax_subject: totalTaxSubject,
                insurance_employee: insuranceEmployee,
                insurance_employer: insuranceEmployer,
                tax_amount: taxAmount,
                loan_installments: loanInstallments, // ← جدید
                other_deductions: otherDeductions, // ← جدید
                total_deductions: totalDeductions,
                net_pay: netPay,
                items: calculatedItems,
                applied_deductions: appliedDeductions, // ← جدید
              },
            }),
            {
              status: 201,
              headers,
            },
          );
        } catch (error) {
          console.error("Payroll calculate error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // POST: لغو محاسبه (به جای حذف)
      if (
        url.pathname.match(/^\/api\/payroll-calculations\/\d+\/cancel$/) &&
        request.method === "POST"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const id = url.pathname.split("/")[3];
          const body = await request.json();
          const { reason } = body;

          // چک کن محاسبه وجود داره
          const calc = await env.DB.prepare(
            `SELECT * FROM payroll_calculations WHERE id = ?`,
          )
            .bind(id)
            .first();

          if (!calc) {
            return new Response(JSON.stringify({ error: "محاسبه یافت نشد" }), {
              status: 404,
              headers,
            });
          }

          if (calc.status === "cancelled") {
            return new Response(
              JSON.stringify({ error: "این محاسبه قبلاً لغو شده" }),
              {
                status: 400,
                headers,
              },
            );
          }

          const nowShamsi = toShamsi(new Date());

          // ۱. بازگرداندن اقساط وام
          const loanPayments = await env.DB.prepare(
            `SELECT * FROM loan_payments 
             WHERE payroll_calculation_id = ? AND status = 'paid'`,
          )
            .bind(id)
            .all();

          for (const payment of loanPayments.results) {
            const loan = await env.DB.prepare(
              `SELECT * FROM loans WHERE id = ?`,
            )
              .bind(payment.loan_id)
              .first();

            if (loan) {
              const newPaidInstallments = Math.max(
                0,
                (loan.paid_installments || 0) - 1,
              );
              const newPaidAmount = Math.max(
                0,
                (loan.paid_amount || 0) - payment.amount,
              );
              const newRemaining = (loan.total_amount || 0) - newPaidAmount;

              // اگه قبلاً completed بود، به active برگردون
              let newStatus = loan.status;
              if (
                loan.status === "completed" &&
                newPaidInstallments < loan.installments_count
              ) {
                newStatus = "active";
              }

              await env.DB.prepare(
                `UPDATE loans SET
                  paid_installments = ?,
                  paid_amount = ?,
                  remaining_amount = ?,
                  status = ?,
                  updated_at = CURRENT_TIMESTAMP,
                  updated_at_shamsi = ?
                WHERE id = ?`,
              )
                .bind(
                  newPaidInstallments,
                  newPaidAmount,
                  newRemaining,
                  newStatus,
                  nowShamsi,
                  loan.id,
                )
                .run();
            }
          }

          // ۲. علامت‌گذاری پرداخت‌ها به عنوان cancelled
          await env.DB.prepare(
            `UPDATE loan_payments SET status = 'cancelled' 
             WHERE payroll_calculation_id = ?`,
          )
            .bind(id)
            .run();

          // ۳. لغو محاسبه
          await env.DB.prepare(
            `UPDATE payroll_calculations SET
              status = 'cancelled',
              cancelled_at = CURRENT_TIMESTAMP,
              cancelled_by = ?,
              cancelled_reason = ?,
              updated_at = CURRENT_TIMESTAMP,
              updated_at_shamsi = ?
            WHERE id = ?`,
          )
            .bind(userData.userId, reason || null, nowShamsi, id)
            .run();

          return new Response(
            JSON.stringify({
              success: true,
              message: "محاسبه لغو شد و اقساط وام بازگردانده شدند",
            }),
            {
              status: 200,
              headers,
            },
          );
        } catch (error) {
          console.error("Payroll cancel error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // DELETE: حذف کامل (فقط admin و فقط اگه cancelled باشه)
      if (
        url.pathname.match(/^\/api\/payroll-calculations\/\d+$/) &&
        request.method === "DELETE"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || userData.role !== "admin") {
            return new Response(JSON.stringify({ error: "فقط مدیر سیستم" }), {
              status: 403,
              headers,
            });
          }

          const id = url.pathname.split("/").pop();

          // چک کن status
          const calc = await env.DB.prepare(
            `SELECT status FROM payroll_calculations WHERE id = ?`,
          )
            .bind(id)
            .first();

          if (!calc) {
            return new Response(JSON.stringify({ error: "محاسبه یافت نشد" }), {
              status: 404,
              headers,
            });
          }

          if (calc.status !== "cancelled") {
            return new Response(
              JSON.stringify({
                error: "فقط محاسبات لغو شده قابل حذف کامل هستند",
              }),
              {
                status: 400,
                headers,
              },
            );
          }

          // حذف پرداخت‌های وام
          await env.DB.prepare(
            "DELETE FROM loan_payments WHERE payroll_calculation_id = ?",
          )
            .bind(id)
            .run();

          // حذف محاسبه
          await env.DB.prepare("DELETE FROM payroll_calculations WHERE id = ?")
            .bind(id)
            .run();

          return new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Payroll calc DELETE error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // GET: لیست کارکنان (برای dropdown)
      if (url.pathname === "/api/employees/list" && request.method === "GET") {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          // کارکنانی که حکم دارن
          const employees = await env.DB.prepare(
            `SELECT DISTINCT p.id, p.code, p.full_name, p.national_id, p.mobile,
                    (SELECT COUNT(*) FROM decrees d WHERE d.employee_person_id = p.id AND d.status IN ('signed', 'active', 'issued')) as decrees_count
             FROM persons p
             INNER JOIN decrees d ON d.employee_person_id = p.id
             WHERE p.person_type = 'employee' AND p.is_active = 1
             ORDER BY p.full_name`,
          ).all();

          return new Response(JSON.stringify(employees.results), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Employees list error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ============================================
      // Deduction Types API (انواع کسورات)
      // ============================================

      // GET: لیست انواع کسورات
      if (url.pathname === "/api/deduction-types" && request.method === "GET") {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const items = await env.DB.prepare(
            "SELECT * FROM deduction_types WHERE is_active = 1 ORDER BY sort_order",
          ).all();

          return new Response(JSON.stringify(items.results), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Deduction types error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ============================================
      // Loans API (وام‌ها)
      // ============================================

      // GET: لیست وام‌های یک کارمند
      if (
        url.pathname.match(/^\/api\/employees\/\d+\/loans$/) &&
        request.method === "GET"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const personId = url.pathname.split("/")[3];

          const loans = await env.DB.prepare(
            `SELECT * FROM loans WHERE employee_person_id = ? ORDER BY id DESC`,
          )
            .bind(personId)
            .all();

          return new Response(JSON.stringify(loans.results), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Loans GET error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // GET: یک وام خاص
      if (
        url.pathname.match(/^\/api\/loans\/\d+$/) &&
        request.method === "GET"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const loanId = url.pathname.split("/").pop();

          const loan = await env.DB.prepare(`SELECT * FROM loans WHERE id = ?`)
            .bind(loanId)
            .first();

          if (!loan) {
            return new Response(JSON.stringify({ error: "وام یافت نشد" }), {
              status: 404,
              headers,
            });
          }

          // پرداخت‌ها
          const payments = await env.DB.prepare(
            `SELECT * FROM loan_payments WHERE loan_id = ? ORDER BY installment_number`,
          )
            .bind(loanId)
            .all();

          return new Response(
            JSON.stringify({
              loan: loan,
              payments: payments.results,
            }),
            {
              status: 200,
              headers,
            },
          );
        } catch (error) {
          console.error("Loan GET error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // POST: افزودن/ویرایش وام
      if (
        url.pathname.match(/^\/api\/employees\/\d+\/loans$/) &&
        request.method === "POST"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const personId = url.pathname.split("/")[3];
          const body = await request.json();

          const {
            id,
            loan_type,
            lender_name,
            loan_number,
            total_amount,
            installments_count,
            installment_amount,
            start_date_shamsi,
            end_date_shamsi,
            first_installment_shamsi,
            notes,
          } = body;

          if (!total_amount || !installments_count) {
            return new Response(
              JSON.stringify({ error: "مبلغ کل و تعداد اقساط الزامی است" }),
              {
                status: 400,
                headers,
              },
            );
          }

          const nowShamsi = toShamsi(new Date());
          const installmentAmt =
            installment_amount || Math.round(total_amount / installments_count);
          const remaining = total_amount; // هنگام درج، مانده = کل

          if (id) {
            // UPDATE
            await env.DB.prepare(
              `UPDATE loans SET
                loan_type = ?,
                lender_name = ?,
                loan_number = ?,
                total_amount = ?,
                installments_count = ?,
                installment_amount = ?,
                start_date_shamsi = ?,
                end_date_shamsi = ?,
                first_installment_shamsi = ?,
                notes = ?,
                updated_at = CURRENT_TIMESTAMP,
                updated_at_shamsi = ?
              WHERE id = ? AND employee_person_id = ?`,
            )
              .bind(
                loan_type || null,
                lender_name || null,
                loan_number || null,
                total_amount,
                installments_count,
                installmentAmt,
                start_date_shamsi || null,
                end_date_shamsi || null,
                first_installment_shamsi || null,
                notes || null,
                nowShamsi,
                id,
                personId,
              )
              .run();

            return new Response(JSON.stringify({ success: true, id: id }), {
              status: 200,
              headers,
            });
          } else {
            // INSERT
            const result = await env.DB.prepare(
              `INSERT INTO loans 
               (employee_person_id, loan_type, lender_name, loan_number,
                total_amount, paid_amount, remaining_amount,
                installments_count, installment_amount, paid_installments,
                start_date_shamsi, end_date_shamsi, first_installment_shamsi,
                status, notes, created_at_shamsi, updated_at_shamsi)
               VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, 0, ?, ?, ?, 'active', ?, ?, ?)`,
            )
              .bind(
                personId,
                loan_type || null,
                lender_name || null,
                loan_number || null,
                total_amount,
                remaining,
                installments_count,
                installmentAmt,
                start_date_shamsi || null,
                end_date_shamsi || null,
                first_installment_shamsi || null,
                notes || null,
                nowShamsi,
                nowShamsi,
              )
              .run();

            return new Response(
              JSON.stringify({
                success: true,
                id: result.meta.last_row_id,
              }),
              {
                status: 201,
                headers,
              },
            );
          }
        } catch (error) {
          console.error("Loan POST error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // DELETE: حذف وام
      if (
        url.pathname.match(/^\/api\/loans\/\d+$/) &&
        request.method === "DELETE"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const loanId = url.pathname.split("/").pop();

          await env.DB.prepare("DELETE FROM loans WHERE id = ?")
            .bind(loanId)
            .run();

          return new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Loan DELETE error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ============================================
      // Employee Deductions API (کسورات غیر وام)
      // ============================================

      // GET: لیست کسورات یک کارمند
      if (
        url.pathname.match(/^\/api\/employees\/\d+\/deductions$/) &&
        request.method === "GET"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const personId = url.pathname.split("/")[3];

          const ded = await env.DB.prepare(
            `SELECT ed.*, dt.title as type_title, dt.code as type_code, dt.category as type_category
             FROM employee_deductions ed
             LEFT JOIN deduction_types dt ON ed.deduction_type_id = dt.id
             WHERE ed.employee_person_id = ?
             ORDER BY ed.id DESC`,
          )
            .bind(personId)
            .all();

          return new Response(JSON.stringify(ded.results), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Deductions GET error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // POST: افزودن/ویرایش کسور
      if (
        url.pathname.match(/^\/api\/employees\/\d+\/deductions$/) &&
        request.method === "POST"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const personId = url.pathname.split("/")[3];
          const body = await request.json();

          const {
            id,
            deduction_type_id,
            title,
            amount,
            start_date_shamsi,
            end_date_shamsi,
            remaining_count,
            notes,
          } = body;

          if (!title || !amount) {
            return new Response(
              JSON.stringify({ error: "عنوان و مبلغ الزامی است" }),
              {
                status: 400,
                headers,
              },
            );
          }

          const nowShamsi = toShamsi(new Date());

          if (id) {
            await env.DB.prepare(
              `UPDATE employee_deductions SET
                deduction_type_id = ?,
                title = ?,
                amount = ?,
                start_date_shamsi = ?,
                end_date_shamsi = ?,
                remaining_count = ?,
                notes = ?,
                updated_at = CURRENT_TIMESTAMP,
                updated_at_shamsi = ?
              WHERE id = ? AND employee_person_id = ?`,
            )
              .bind(
                deduction_type_id || null,
                title,
                amount,
                start_date_shamsi || null,
                end_date_shamsi || null,
                remaining_count || null,
                notes || null,
                nowShamsi,
                id,
                personId,
              )
              .run();

            return new Response(JSON.stringify({ success: true, id: id }), {
              status: 200,
              headers,
            });
          } else {
            const result = await env.DB.prepare(
              `INSERT INTO employee_deductions 
               (employee_person_id, deduction_type_id, title, amount,
                start_date_shamsi, end_date_shamsi, remaining_count,
                status, notes, created_at_shamsi, updated_at_shamsi)
               VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
            )
              .bind(
                personId,
                deduction_type_id || null,
                title,
                amount,
                start_date_shamsi || null,
                end_date_shamsi || null,
                remaining_count || null,
                notes || null,
                nowShamsi,
                nowShamsi,
              )
              .run();

            return new Response(
              JSON.stringify({
                success: true,
                id: result.meta.last_row_id,
              }),
              {
                status: 201,
                headers,
              },
            );
          }
        } catch (error) {
          console.error("Deduction POST error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // DELETE: حذف کسور
      if (
        url.pathname.match(/^\/api\/employee-deductions\/\d+$/) &&
        request.method === "DELETE"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const id = url.pathname.split("/").pop();

          await env.DB.prepare("DELETE FROM employee_deductions WHERE id = ?")
            .bind(id)
            .run();

          return new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Deduction DELETE error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // GET: پرداخت‌های وام
      if (
        url.pathname.match(/^\/api\/loans\/\d+\/payments$/) &&
        request.method === "GET"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const loanId = url.pathname.split("/")[3];

          const payments = await env.DB.prepare(
            `SELECT * FROM loan_payments WHERE loan_id = ? ORDER BY installment_number`,
          )
            .bind(loanId)
            .all();

          return new Response(JSON.stringify(payments.results), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Loan payments GET error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ============================================
      // جستجوی کارکنان (بر اساس کد ملی یا نام)
      // ============================================
      if (
        url.pathname === "/api/employees/search" &&
        request.method === "GET"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const query = url.searchParams.get("q") || "";
          const limit = parseInt(url.searchParams.get("limit") || "20");

          if (!query || query.length < 2) {
            return new Response(
              JSON.stringify({
                error: "حداقل ۲ کاراکتر وارد کنید",
                results: [],
              }),
              {
                status: 400,
                headers,
              },
            );
          }

          // جستجو بر اساس کد ملی یا نام
          const searchPattern = `%${query}%`;

          const employees = await env.DB.prepare(
            `SELECT DISTINCT p.id, p.code, p.full_name, p.national_id, p.mobile,
                    (SELECT COUNT(*) FROM decrees d 
                     WHERE d.employee_person_id = p.id) as decrees_count
             FROM persons p
             WHERE p.person_type = 'employee' 
               AND p.level = 4
               AND p.is_active = 1
               AND (
                 p.national_id LIKE ? 
                 OR p.full_name LIKE ?
                 OR p.code LIKE ?
               )
             ORDER BY p.full_name
             LIMIT ?`,
          )
            .bind(searchPattern, searchPattern, searchPattern, limit)
            .all();

          return new Response(
            JSON.stringify({
              results: employees.results,
              count: employees.results.length,
            }),
            {
              status: 200,
              headers,
            },
          );
        } catch (error) {
          console.error("Employees search error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ============================================
      // Attendance API (حضور و غیاب)
      // ============================================

      // GET: لیست حضور و غیاب
      if (url.pathname === "/api/attendance" && request.method === "GET") {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const employeeId = url.searchParams.get("employee_person_id");
          const year = url.searchParams.get("year");
          const month = url.searchParams.get("month");

          let query = `SELECT a.*, p.full_name, p.code as person_code, p.national_id
                       FROM attendance a
                       LEFT JOIN persons p ON a.employee_person_id = p.id
                       WHERE 1=1`;
          const params = [];

          if (employeeId) {
            query += " AND a.employee_person_id = ?";
            params.push(employeeId);
          }
          if (year) {
            query += " AND a.period_year = ?";
            params.push(year);
          }
          if (month) {
            query += " AND a.period_month = ?";
            params.push(month);
          }

          query +=
            " ORDER BY a.period_year DESC, a.period_month DESC, a.id DESC LIMIT 200";

          const items = await env.DB.prepare(query)
            .bind(...params)
            .all();

          return new Response(JSON.stringify(items.results), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Attendance GET error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // GET: یک رکورد حضور و غیاب
      if (
        url.pathname.match(/^\/api\/attendance\/\d+$/) &&
        request.method === "GET"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const id = url.pathname.split("/").pop();

          const item = await env.DB.prepare(
            `SELECT a.*, p.full_name, p.code as person_code, p.national_id
             FROM attendance a
             LEFT JOIN persons p ON a.employee_person_id = p.id
             WHERE a.id = ?`,
          )
            .bind(id)
            .first();

          if (!item) {
            return new Response(JSON.stringify({ error: "رکورد یافت نشد" }), {
              status: 404,
              headers,
            });
          }

          return new Response(JSON.stringify(item), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Attendance GET error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // POST: افزودن/ویرایش حضور و غیاب
      if (url.pathname === "/api/attendance" && request.method === "POST") {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (
            !userData ||
            !["admin", "manager", "expert"].includes(userData.role)
          ) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const body = await request.json();
          const {
            id,
            employee_person_id,
            period_year,
            period_month,
            working_days,
            absence_days,
            leave_days,
            sick_leave_days,
            overtime_hours,
            holiday_hours,
            nightshift_hours,
            mission_days_with_stay,
            mission_days_without_stay,
            notes,
          } = body;

          if (!employee_person_id || !period_year || !period_month) {
            return new Response(JSON.stringify({ error: "اطلاعات ناقص" }), {
              status: 400,
              headers,
            });
          }

          const nowShamsi = toShamsi(new Date());

          if (id) {
            // UPDATE
            await env.DB.prepare(
              `UPDATE attendance SET
                working_days = ?,
                absence_days = ?,
                leave_days = ?,
                sick_leave_days = ?,
                overtime_hours = ?,
                holiday_hours = ?,
                nightshift_hours = ?,
                mission_days_with_stay = ?,
                mission_days_without_stay = ?,
                notes = ?,
                updated_at = CURRENT_TIMESTAMP,
                updated_at_shamsi = ?
              WHERE id = ?`,
            )
              .bind(
                working_days || 0,
                absence_days || 0,
                leave_days || 0,
                sick_leave_days || 0,
                overtime_hours || 0,
                holiday_hours || 0,
                nightshift_hours || 0,
                mission_days_with_stay || 0,
                mission_days_without_stay || 0,
                notes || null,
                nowShamsi,
                id,
              )
              .run();

            return new Response(JSON.stringify({ success: true, id: id }), {
              status: 200,
              headers,
            });
          } else {
            // INSERT
            const result = await env.DB.prepare(
              `INSERT INTO attendance 
               (employee_person_id, period_year, period_month,
                working_days, absence_days, leave_days, sick_leave_days,
                overtime_hours, holiday_hours, nightshift_hours,
                mission_days_with_stay, mission_days_without_stay,
                status, notes, created_at_shamsi, updated_at_shamsi)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)`,
            )
              .bind(
                employee_person_id,
                period_year,
                period_month,
                working_days || 0,
                absence_days || 0,
                leave_days || 0,
                sick_leave_days || 0,
                overtime_hours || 0,
                holiday_hours || 0,
                nightshift_hours || 0,
                mission_days_with_stay || 0,
                mission_days_without_stay || 0,
                notes || null,
                nowShamsi,
                nowShamsi,
              )
              .run();

            return new Response(
              JSON.stringify({
                success: true,
                id: result.meta.last_row_id,
              }),
              {
                status: 201,
                headers,
              },
            );
          }
        } catch (error) {
          console.error("Attendance POST error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // PUT: تأیید حضور و غیاب
      if (
        url.pathname.match(/^\/api\/attendance\/\d+\/approve$/) &&
        request.method === "PUT"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const id = url.pathname.split("/")[3];
          const body = await request.json();
          const { approve_type, approved } = body;

          if (!["manager", "mayor"].includes(approve_type)) {
            return new Response(
              JSON.stringify({ error: "نوع تأیید نامعتبر" }),
              {
                status: 400,
                headers,
              },
            );
          }

          const nowShamsi = toShamsi(new Date());

          if (approve_type === "manager") {
            await env.DB.prepare(
              `UPDATE attendance SET
                manager_approved = ?,
                manager_approved_by = ?,
                manager_approved_at = CURRENT_TIMESTAMP,
                status = ?,
                updated_at_shamsi = ?
              WHERE id = ?`,
            )
              .bind(
                approved ? 1 : 0,
                userData.userId,
                approved ? "manager_approved" : "rejected",
                nowShamsi,
                id,
              )
              .run();
          } else {
            await env.DB.prepare(
              `UPDATE attendance SET
                mayor_approved = ?,
                mayor_approved_by = ?,
                mayor_approved_at = CURRENT_TIMESTAMP,
                status = ?,
                updated_at_shamsi = ?
              WHERE id = ?`,
            )
              .bind(
                approved ? 1 : 0,
                userData.userId,
                approved ? "mayor_approved" : "rejected",
                nowShamsi,
                id,
              )
              .run();
          }

          return new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Attendance approve error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // DELETE: حذف رکورد
      if (
        url.pathname.match(/^\/api\/attendance\/\d+$/) &&
        request.method === "DELETE"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const id = url.pathname.split("/").pop();

          await env.DB.prepare("DELETE FROM attendance WHERE id = ?")
            .bind(id)
            .run();

          return new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Attendance DELETE error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ============================================
      // Council Members API (اعضای شورای شهر)
      // ============================================

      // GET: لیست اعضای شورا
      if (url.pathname === "/api/council-members" && request.method === "GET") {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const items = await env.DB.prepare(
            `SELECT * FROM council_members ORDER BY position_order, id`,
          ).all();

          return new Response(JSON.stringify(items.results), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Council members GET error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // POST: افزودن/ویرایش عضو شورا
      if (
        url.pathname === "/api/council-members" &&
        request.method === "POST"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || userData.role !== "admin") {
            return new Response(JSON.stringify({ error: "فقط مدیر سیستم" }), {
              status: 403,
              headers,
            });
          }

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
            return new Response(JSON.stringify({ error: "نام الزامی است" }), {
              status: 400,
              headers,
            });
          }

          const nowShamsi = toShamsi(new Date());

          // municipality_info_id
          const mInfo = await env.DB.prepare(
            `SELECT id FROM municipality_info ORDER BY id DESC LIMIT 1`,
          ).first();

          const municipalityId = mInfo ? mInfo.id : null;

          if (id) {
            // UPDATE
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
              WHERE id = ?`,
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
                id,
              )
              .run();

            return new Response(JSON.stringify({ success: true, id: id }), {
              status: 200,
              headers,
            });
          } else {
            // INSERT
            const result = await env.DB.prepare(
              `INSERT INTO council_members 
               (municipality_info_id, full_name, national_id, mobile, phone,
                position, position_order, start_date_shamsi, end_date_shamsi,
                address, email, notes, is_active, created_at_shamsi, updated_at_shamsi)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
                nowShamsi,
              )
              .run();

            return new Response(
              JSON.stringify({
                success: true,
                id: result.meta.last_row_id,
              }),
              {
                status: 201,
                headers,
              },
            );
          }
        } catch (error) {
          console.error("Council member POST error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // DELETE: حذف عضو شورا
      if (
        url.pathname.match(/^\/api\/council-members\/\d+$/) &&
        request.method === "DELETE"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || userData.role !== "admin") {
            return new Response(JSON.stringify({ error: "فقط مدیر سیستم" }), {
              status: 403,
              headers,
            });
          }

          const id = url.pathname.split("/").pop();

          await env.DB.prepare("DELETE FROM council_members WHERE id = ?")
            .bind(id)
            .run();

          return new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Council member DELETE error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ============================================
      // Person-Organization Link API
      // ============================================

      // GET: سازمان‌های یک شخص
      if (
        url.pathname.match(/^\/api\/persons\/\d+\/organizations$/) &&
        request.method === "GET"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const personId = url.pathname.split("/")[3];

          const items = await env.DB.prepare(
            `SELECT po.*, bd.title as organization_title, bd.code as organization_code
             FROM person_organizations po
             LEFT JOIN base_data bd ON po.organization_id = bd.id
             WHERE po.person_id = ?
             ORDER BY po.is_primary DESC, po.id DESC`,
          )
            .bind(personId)
            .all();

          return new Response(JSON.stringify(items.results), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Person orgs GET error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // POST: اتصال شخص به سازمان
      if (
        url.pathname.match(/^\/api\/persons\/\d+\/organizations$/) &&
        request.method === "POST"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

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
            return new Response(
              JSON.stringify({ error: "سازمان الزامی است" }),
              {
                status: 400,
                headers,
              },
            );
          }

          const nowShamsi = toShamsi(new Date());

          // اگه is_primary = true، بقیه رو false کن
          if (is_primary) {
            await env.DB.prepare(
              "UPDATE person_organizations SET is_primary = 0 WHERE person_id = ?",
            )
              .bind(personId)
              .run();
          }

          if (id) {
            // UPDATE
            await env.DB.prepare(
              `UPDATE person_organizations SET
                organization_id = ?,
                position_id = ?,
                role = ?,
                is_primary = ?,
                start_date_shamsi = ?,
                end_date_shamsi = ?,
                notes = ?
              WHERE id = ? AND person_id = ?`,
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
                personId,
              )
              .run();

            // آپدیت نقش کاربر
            if (is_primary && role) {
              try {
                const person = await env.DB.prepare(
                  "SELECT user_id FROM persons WHERE id = ?",
                )
                  .bind(personId)
                  .first();

                if (person && person.user_id) {
                  const newRole = getRoleFromPosition(role);
                  await env.DB.prepare(
                    "UPDATE users SET role = ?, organization = ? WHERE id = ?",
                  )
                    .bind(newRole, role, person.user_id)
                    .run();
                }
              } catch (roleError) {
                console.error("Update role error:", roleError);
              }
            }

            return new Response(JSON.stringify({ success: true, id: id }), {
              status: 200,
              headers,
            });
          } else {
            // INSERT
            const result = await env.DB.prepare(
              `INSERT INTO person_organizations
               (person_id, organization_id, position_id, role, is_primary,
                start_date_shamsi, end_date_shamsi, notes, created_at_shamsi)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
                nowShamsi,
              )
              .run();

            const newPoId = result.meta.last_row_id;

            // آپدیت نقش کاربر
            if (is_primary && role) {
              try {
                const person = await env.DB.prepare(
                  "SELECT user_id FROM persons WHERE id = ?",
                )
                  .bind(personId)
                  .first();

                if (person && person.user_id) {
                  const newRole = getRoleFromPosition(role);
                  await env.DB.prepare(
                    "UPDATE users SET role = ?, organization = ? WHERE id = ?",
                  )
                    .bind(newRole, role, person.user_id)
                    .run();
                }
              } catch (roleError) {
                console.error("Update role error:", roleError);
              }
            }

            return new Response(
              JSON.stringify({
                success: true,
                id: newPoId,
              }),
              {
                status: 201,
                headers,
              },
            );
          }
        } catch (error) {
          console.error("Person org POST error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // DELETE: حذف اتصال
      if (
        url.pathname.match(/^\/api\/person-organizations\/\d+$/) &&
        request.method === "DELETE"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const id = url.pathname.split("/").pop();

          await env.DB.prepare("DELETE FROM person_organizations WHERE id = ?")
            .bind(id)
            .run();

          return new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Person org DELETE error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ============================================
      // POST: ساخت کاربر برای شخص (Mock SMS)
      // ============================================
      if (
        url.pathname.match(/^\/api\/persons\/\d+\/create-user$/) &&
        request.method === "POST"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const personId = url.pathname.split("/")[3];

          // لود شخص
          const person = await env.DB.prepare(
            "SELECT id, full_name, national_id, mobile FROM persons WHERE id = ?",
          )
            .bind(personId)
            .first();

          if (!person) {
            return new Response(JSON.stringify({ error: "شخص یافت نشد" }), {
              status: 404,
              headers,
            });
          }

          if (!person.national_id) {
            return new Response(JSON.stringify({ error: "کد ملی ثبت نشده" }), {
              status: 400,
              headers,
            });
          }

          if (!person.mobile) {
            return new Response(
              JSON.stringify({ error: "شماره موبایل ثبت نشده" }),
              {
                status: 400,
                headers,
              },
            );
          }

          // چک: کاربر قبلاً ساخته شده؟
          const existingUser = await env.DB.prepare(
            "SELECT id FROM users WHERE username = ?",
          )
            .bind(person.national_id)
            .first();

          if (existingUser) {
            return new Response(
              JSON.stringify({ error: "این کاربر قبلاً ساخته شده" }),
              {
                status: 400,
                headers,
              },
            );
          }

          // پست سازمانی اصلی
          const primaryOrg = await env.DB.prepare(
            `SELECT role FROM person_organizations 
             WHERE person_id = ? AND is_primary = 1 LIMIT 1`,
          )
            .bind(personId)
            .first();

          const position = primaryOrg ? primaryOrg.role : null;
          const role = getRoleFromPosition(position);

          // پسورد تصادفی
          const tempPassword = generateRandomPassword(8);

          // ساخت کاربر
          const passwordHash = await hashPassword(tempPassword);

          const nowShamsi = toShamsi(new Date());

          const result = await env.DB.prepare(
            `INSERT INTO users (username, password_hash, full_name, role, organization, is_active)
             VALUES (?, ?, ?, ?, ?, 1)`,
          )
            .bind(
              person.national_id,
              passwordHash,
              person.full_name,
              role,
              position || null,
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
             VALUES (?, ?, ?, ?, ?, 'created', ?)`,
          )
            .bind(
              personId,
              person.national_id,
              person.national_id,
              tempPassword,
              person.mobile,
              nowShamsi,
            )
            .run();

          // ============================================
          // Mock SMS: نمایش پسورد
          // ============================================
          console.log(`📱 [MOCK SMS] به ${person.mobile}:`);
          console.log(`   نام کاربری: ${person.national_id}`);
          console.log(`   رمز عبور: ${tempPassword}`);
          console.log(`   نقش: ${role}`);

          return new Response(
            JSON.stringify({
              success: true,
              user_id: userId,
              username: person.national_id,
              temp_password: tempPassword, // ⚠️ فقط در حالت mock
              role: role,
              position: position,
              mobile: person.mobile,
              message: "کاربر ساخته شد و رمز (mock) به موبایل ارسال شد",
            }),
            {
              status: 201,
              headers,
            },
          );
        } catch (error) {
          console.error("Create user error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ============================================
      // GET: آیا این شخص کاربر داره؟
      // ============================================
      if (
        url.pathname.match(/^\/api\/persons\/\d+\/user-status$/) &&
        request.method === "GET"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

          const personId = url.pathname.split("/")[3];

          const person = await env.DB.prepare(
            `SELECT p.id, p.national_id, p.user_id,
                    u.username, u.role, u.is_active
             FROM persons p
             LEFT JOIN users u ON p.user_id = u.id
             WHERE p.id = ?`,
          )
            .bind(personId)
            .first();

          if (!person) {
            return new Response(JSON.stringify({ error: "شخص یافت نشد" }), {
              status: 404,
              headers,
            });
          }

          // آخرین log
          const lastLog = await env.DB.prepare(
            `SELECT * FROM user_creation_log 
             WHERE person_id = ? 
             ORDER BY id DESC LIMIT 1`,
          )
            .bind(personId)
            .first();

          return new Response(
            JSON.stringify({
              has_user: !!person.user_id,
              user_id: person.user_id,
              username: person.username,
              role: person.role,
              is_active: person.is_active,
              last_creation: lastLog,
            }),
            {
              status: 200,
              headers,
            },
          );
        } catch (error) {
          console.error("User status error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ============================================
      // ساخت کاربر برای یه شخص خاص
      // ============================================
      if (
        url.pathname.match(/^\/api\/persons\/\d+\/fix-user$/) &&
        request.method === "POST"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || userData.role !== "admin") {
            return new Response(JSON.stringify({ error: "فقط مدیر سیستم" }), {
              status: 403,
              headers,
            });
          }

          const personId = url.pathname.split("/")[3];

          const person = await env.DB.prepare(
            "SELECT id, full_name, national_id, mobile FROM persons WHERE id = ?",
          )
            .bind(personId)
            .first();

          if (!person) {
            return new Response(JSON.stringify({ error: "شخص یافت نشد" }), {
              status: 404,
              headers,
            });
          }

          if (!person.national_id) {
            return new Response(JSON.stringify({ error: "کد ملی ثبت نشده" }), {
              status: 400,
              headers,
            });
          }

          // چک وجود کاربر
          const existing = await env.DB.prepare(
            "SELECT id FROM users WHERE username = ?",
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
               VALUES (?, 'OTP_ONLY', ?, 'viewer', NULL, 1, ?)`,
            )
              .bind(person.national_id, person.full_name, person.mobile || null)
              .run();

            userId = result.meta.last_row_id;
          }

          // link
          await env.DB.prepare("UPDATE persons SET user_id = ? WHERE id = ?")
            .bind(userId, personId)
            .run();

          return new Response(
            JSON.stringify({
              success: true,
              user_id: userId,
              username: person.national_id,
              message: "کاربر با موفقیت ساخته/لینک شد",
            }),
            {
              status: 200,
              headers,
            },
          );
        } catch (error) {
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ============================================
      // Org Positions API (پست‌های سازمانی)
      // ============================================

      // GET: پست‌های یک سازمان
      if (url.pathname === "/api/org-positions" && request.method === "GET") {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData) {
            return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
              status: 401,
              headers,
            });
          }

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

          const items = await env.DB.prepare(query)
            .bind(...params)
            .all();

          // برای هر پست، شخص متصل رو بگیر
          const enriched = [];
          for (const pos of items.results) {
            const assignment = await env.DB.prepare(
              `SELECT po.id as po_id, po.person_id, p.full_name, p.national_id
               FROM person_organizations po
               LEFT JOIN persons p ON po.person_id = p.id
               WHERE po.organization_id = ? AND po.position_id = ?
               LIMIT 1`,
            )
              .bind(pos.organization_id, pos.id)
              .first();

            enriched.push({
              ...pos,
              assigned_person: assignment || null,
            });
          }

          return new Response(JSON.stringify(enriched), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Org positions GET error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // POST: افزودن/ویرایش پست
      if (url.pathname === "/api/org-positions" && request.method === "POST") {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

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
            return new Response(
              JSON.stringify({ error: "سازمان و عنوان پست الزامی است" }),
              {
                status: 400,
                headers,
              },
            );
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
              WHERE id = ?`,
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
                id,
              )
              .run();

            return new Response(JSON.stringify({ success: true, id: id }), {
              status: 200,
              headers,
            });
          } else {
            const result = await env.DB.prepare(
              `INSERT INTO org_positions 
               (organization_id, position_code, position_title, position_level,
                position_order, is_primary, description, is_active, created_at_shamsi)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
              )
              .run();

            return new Response(
              JSON.stringify({
                success: true,
                id: result.meta.last_row_id,
              }),
              {
                status: 201,
                headers,
              },
            );
          }
        } catch (error) {
          console.error("Org position POST error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // DELETE: حذف پست
      if (
        url.pathname.match(/^\/api\/org-positions\/\d+$/) &&
        request.method === "DELETE"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const id = url.pathname.split("/").pop();

          // چک: شخصی به این پست وصله؟
          const assigned = await env.DB.prepare(
            "SELECT COUNT(*) as cnt FROM person_organizations WHERE position_id = ?",
          )
            .bind(id)
            .first();

          if (assigned.cnt > 0) {
            return new Response(
              JSON.stringify({
                error: `این پست ${assigned.cnt} شخص متصل دارد. ابتدا اتصال‌ها را حذف کنید.`,
              }),
              {
                status: 400,
                headers,
              },
            );
          }

          await env.DB.prepare("DELETE FROM org_positions WHERE id = ?")
            .bind(id)
            .run();

          return new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Org position DELETE error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

// ============================================
// GET: فلوچارت سازمانی (کامل)
// ============================================
if (
  url.pathname === "/api/organizations-chart" &&
  request.method === "GET"
) {
  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: "احراز هویت لازم است" }),
        { status: 401, headers }
      );
    }

    const token = authHeader.replace("Bearer ", "");
    const userData = await verifyToken(token, env.JWT_SECRET);

    if (!userData) {
      return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
        status: 401,
        headers,
      });
    }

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

    // ۳. همه اتصالات (شخص به سازمان+پست)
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

    // ۴. ساختار درختی + پست‌ها + افراد
    const orgMap = {};
    const roots = [];

    orgs.results.forEach((org) => {
      orgMap[org.id] = {
        ...org,
        positions: [],
        persons: [],   // 👈 جدید
        children: [],
      };
    });

    // تخصیص پست‌ها به سازمان‌ها
    positions.results.forEach((pos) => {
      if (orgMap[pos.organization_id]) {
        const assigned = assignments.results.find(
          (a) =>
            a.organization_id === pos.organization_id &&
            a.position_id === pos.id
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

    // 👇 جدید: تخصیص افراد به سازمان‌ها
    assignments.results.forEach((a) => {
      if (orgMap[a.organization_id] && a.person_id && a.full_name) {
        orgMap[a.organization_id].persons.push({
          id: a.person_id,
          full_name: a.full_name,
          national_id: a.national_id,
          person_code: a.person_code,
          person_type: a.person_type,
          mobile: a.mobile,
          role: a.role,                       // عنوان نقش (متن آزاد)
          position_id: a.position_id,
          position_title: a.assigned_position_title,  // عنوان پست (اگر باشد)
          is_primary: !!a.is_primary,
          has_position: !!a.position_id,      // آیا به پست وصل است؟
          po_id: a.po_id,                     // شناسه اتصال (برای ویرایش)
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

    return new Response(JSON.stringify(roots), {
      status: 200,
      headers,
    });
  } catch (error) {
    console.error("Org chart error:", error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers,
    });
  }
}

      // ============================================
      // PUT: اتصال شخص به پست خاص
      // ============================================
      if (
        url.pathname === "/api/person-organizations/assign-position" &&
        request.method === "PUT"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const body = await request.json();
          const { person_id, organization_id, position_id, role } = body;

          if (!person_id || !organization_id || !position_id) {
            return new Response(JSON.stringify({ error: "اطلاعات ناقص" }), {
              status: 400,
              headers,
            });
          }

          // چک: پست قبلاً به کسی داده شده؟
          const existing = await env.DB.prepare(
            `SELECT id FROM person_organizations 
             WHERE organization_id = ? AND position_id = ? AND person_id != ?`,
          )
            .bind(organization_id, position_id, person_id)
            .first();

          if (existing) {
            return new Response(
              JSON.stringify({
                error: "این پست قبلاً به شخص دیگری اختصاص یافته است",
              }),
              {
                status: 400,
                headers,
              },
            );
          }

          // چک: این شخص قبلاً به این سازمان+پست وصله؟
          const already = await env.DB.prepare(
            `SELECT id FROM person_organizations 
             WHERE person_id = ? AND organization_id = ? AND position_id = ?`,
          )
            .bind(person_id, organization_id, position_id)
            .first();

          if (already) {
            // فقط role رو آپدیت کن
            await env.DB.prepare(
              "UPDATE person_organizations SET role = ? WHERE id = ?",
            )
              .bind(role || null, already.id)
              .run();

            return new Response(
              JSON.stringify({ success: true, id: already.id }),
              {
                status: 200,
                headers,
              },
            );
          }

          const nowShamsi = toShamsi(new Date());

          const result = await env.DB.prepare(
            `INSERT INTO person_organizations 
             (person_id, organization_id, position_id, role, is_primary, created_at_shamsi)
             VALUES (?, ?, ?, ?, 0, ?)`,
          )
            .bind(
              person_id,
              organization_id,
              position_id,
              role || null,
              nowShamsi,
            )
            .run();

          return new Response(
            JSON.stringify({
              success: true,
              id: result.meta.last_row_id,
            }),
            {
              status: 201,
              headers,
            },
          );
        } catch (error) {
          console.error("Assign position error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ============================================
      // PUT: حذف اتصال شخص از پست
      // ============================================
      if (
        url.pathname.match(/^\/api\/person-organizations\/\d+\/unassign$/) &&
        request.method === "PUT"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const poId = url.pathname.split("/")[3];

          await env.DB.prepare(
            "UPDATE person_organizations SET position_id = NULL WHERE id = ?",
          )
            .bind(poId)
            .run();

          return new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Unassign error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ========== مدیریت کاربران ==========

      // دریافت لیست کاربران
      if (url.pathname === "/api/users" && request.method === "GET") {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) {
          return new Response(
            JSON.stringify({ error: "احراز هویت لازم است" }),
            {
              status: 401,
              headers,
            },
          );
        }

        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);

        if (!userData) {
          return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
            status: 401,
            headers,
          });
        }

        // چک Permission
        const hasAccess = await checkPermission(
          env,
          userData.userId,
          "users.view",
        );
        if (!hasAccess) {
          return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
            status: 403,
            headers,
          });
        }

        const users = await env.DB.prepare(
          "SELECT id, username, full_name, role, organization, is_active, created_at FROM users ORDER BY created_at DESC",
        ).all();

        return new Response(JSON.stringify(users.results), {
          status: 200,
          headers,
        });
      }

      // ساخت کاربر جدید
      if (url.pathname === "/api/users" && request.method === "POST") {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) {
          return new Response(
            JSON.stringify({ error: "احراز هویت لازم است" }),
            {
              status: 401,
              headers,
            },
          );
        }

        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);

        if (!userData || userData.role !== "admin") {
          return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
            status: 403,
            headers,
          });
        }

        const { username, password, full_name, role, organization } =
          await request.json();

        if (!username || !password || !full_name || !role) {
          return new Response(
            JSON.stringify({ error: "همه فیلدهای الزامی را پر کنید" }),
            {
              status: 400,
              headers,
            },
          );
        }

        // هش پسورد
        const password_hash = await hashPassword(password);

        try {
          const result = await env.DB.prepare(
            `
            INSERT INTO users (username, password_hash, full_name, role, organization)
            VALUES (?, ?, ?, ?, ?)
          `,
          )
            .bind(
              username,
              password_hash,
              full_name,
              role,
              organization || null,
            )
            .run();

          return new Response(
            JSON.stringify({
              success: true,
              id: result.meta.last_row_id,
            }),
            { status: 201, headers },
          );
        } catch (error) {
          return new Response(
            JSON.stringify({ error: "نام کاربری تکراری است" }),
            {
              status: 400,
              headers,
            },
          );
        }
      }

      // ویرایش کاربر
      if (url.pathname.startsWith("/api/users/") && request.method === "PUT") {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) {
          return new Response(
            JSON.stringify({ error: "احراز هویت لازم است" }),
            {
              status: 401,
              headers,
            },
          );
        }

        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);

        if (!userData || userData.role !== "admin") {
          return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
            status: 403,
            headers,
          });
        }

        const id = url.pathname.split("/").pop();
        const { full_name, role, organization, is_active, password } =
          await request.json();

        if (password) {
          const password_hash = await hashPassword(password);
          await env.DB.prepare(
            `
            UPDATE users SET full_name = ?, role = ?, organization = ?, is_active = ?, password_hash = ?
            WHERE id = ?
          `,
          )
            .bind(
              full_name,
              role,
              organization || null,
              is_active ? 1 : 0,
              password_hash,
              id,
            )
            .run();
        } else {
          await env.DB.prepare(
            `
            UPDATE users SET full_name = ?, role = ?, organization = ?, is_active = ?
            WHERE id = ?
          `,
          )
            .bind(full_name, role, organization || null, is_active ? 1 : 0, id)
            .run();
        }

        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers,
        });
      }

      // حذف کاربر
      if (
        url.pathname.startsWith("/api/users/") &&
        request.method === "DELETE"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              {
                status: 401,
                headers,
              },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || userData.role !== "admin") {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const id = url.pathname.split("/").pop();

          // جلوگیری از حذف خود
          if (parseInt(id) === userData.userId) {
            return new Response(
              JSON.stringify({ error: "نمی‌توانید خودتان را حذف کنید" }),
              {
                status: 400,
                headers,
              },
            );
          }

          // بررسی وابستگی‌ها
          const dependencies = await env.DB.prepare(
            `
            SELECT 
              (SELECT COUNT(*) FROM budget_proposals WHERE proposed_by = ?) as budget_count,
              (SELECT COUNT(*) FROM approval_history WHERE action_by = ?) as approval_count,
              (SELECT COUNT(*) FROM budget_revisions WHERE created_by = ?) as revision_count,
              (SELECT COUNT(*) FROM budget_executions WHERE id IN (
                SELECT id FROM budget_executions LIMIT 1
              )) as exec_check,
              (SELECT COUNT(*) FROM audit_log WHERE user_id = ?) as audit_count
          `,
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

            return new Response(
              JSON.stringify({
                success: true,
                message: "کاربر به دلیل داشتن سوابق، غیرفعال شد",
                deactivated: true,
              }),
              { status: 200, headers },
            );
          }

          // اگه وابستگی نداره، حذف کن
          await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(id).run();

          return new Response(
            JSON.stringify({
              success: true,
              message: "کاربر حذف شد",
              deleted: true,
            }),
            { status: 200, headers },
          );
        } catch (error) {
          console.error("Delete user error:", error.message);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // ========== اصلاح بودجه ==========

      // دریافت لیست اصلاحات
      if (url.pathname === "/api/revisions" && request.method === "GET") {
        const fiscalYearId = url.searchParams.get("fiscal_year_id");

        let query = `
          SELECT br.*, 
                 bp.title as budget_title,
                 u1.full_name as creator_name,
                 u2.full_name as approver_name
          FROM budget_revisions br
          LEFT JOIN budget_proposals bp ON br.budget_proposal_id = bp.id
          LEFT JOIN users u1 ON br.created_by = u1.id
          LEFT JOIN users u2 ON br.approved_by = u2.id
        `;
        const params = [];

        if (fiscalYearId) {
          query += " WHERE br.fiscal_year_id = ?";
          params.push(fiscalYearId);
        }

        query += " ORDER BY br.created_at DESC";

        const items = await env.DB.prepare(query)
          .bind(...params)
          .all();

        return new Response(JSON.stringify(items.results), {
          status: 200,
          headers,
        });
      }

      // ثبت اصلاح جدید
      if (url.pathname === "/api/revisions" && request.method === "POST") {
        const authHeader = request.headers.get("Authorization");
        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);

        if (!userData) {
          return new Response(JSON.stringify({ error: "توکن نامعتبر" }), {
            status: 401,
            headers,
          });
        }

        const {
          fiscal_year_id,
          budget_proposal_id,
          revision_type,
          new_amount,
          reason,
        } = await request.json();

        if (!fiscal_year_id || !revision_type || !reason) {
          return new Response(
            JSON.stringify({ error: "همه فیلدهای الزامی را پر کنید" }),
            {
              status: 400,
              headers,
            },
          );
        }

        let old_amount = 0;
        let difference = 0;

        // برای increase/decrease/remove باید budget_proposal_id باشه
        if (revision_type !== "add") {
          if (!budget_proposal_id) {
            return new Response(
              JSON.stringify({ error: "بودجه را انتخاب کنید" }),
              {
                status: 400,
                headers,
              },
            );
          }

          const budget = await env.DB.prepare(
            "SELECT amount FROM budget_proposals WHERE id = ?",
          )
            .bind(budget_proposal_id)
            .first();

          if (!budget) {
            return new Response(JSON.stringify({ error: "بودجه یافت نشد" }), {
              status: 404,
              headers,
            });
          }

          old_amount = budget.amount;

          if (revision_type === "increase") {
            if (!new_amount || new_amount <= 0) {
              return new Response(
                JSON.stringify({ error: "مبلغ افزایش الزامی است" }),
                {
                  status: 400,
                  headers,
                },
              );
            }
            difference = parseFloat(new_amount);
          } else if (revision_type === "decrease") {
            if (!new_amount || new_amount <= 0) {
              return new Response(
                JSON.stringify({ error: "مبلغ کاهش الزامی است" }),
                {
                  status: 400,
                  headers,
                },
              );
            }
            difference = -parseFloat(new_amount);
          } else if (revision_type === "remove") {
            difference = -old_amount;
          } else if (revision_type === "add") {
            difference = parseFloat(new_amount);
          }
        } else {
          // add
          if (!new_amount || new_amount <= 0) {
            return new Response(JSON.stringify({ error: "مبلغ الزامی است" }), {
              status: 400,
              headers,
            });
          }
          difference = parseFloat(new_amount);
        }

        try {
          const result = await env.DB.prepare(
            `
            INSERT INTO budget_revisions 
            (fiscal_year_id, budget_proposal_id, revision_type, old_amount, new_amount, difference, reason, created_by)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `,
          )
            .bind(
              fiscal_year_id,
              budget_proposal_id || null,
              revision_type,
              old_amount,
              new_amount || null,
              difference,
              reason,
              userData.userId,
            )
            .run();

          return new Response(
            JSON.stringify({
              success: true,
              id: result.meta.last_row_id,
            }),
            { status: 201, headers },
          );
        } catch (error) {
          return new Response(
            JSON.stringify({ error: "خطا در ثبت: " + error.message }),
            {
              status: 400,
              headers,
            },
          );
        }
      }

      // تایید یا رد اصلاح
      if (
        url.pathname === "/api/revisions/approve" &&
        request.method === "PUT"
      ) {
        const authHeader = request.headers.get("Authorization");
        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);

        if (!userData || !["admin", "manager"].includes(userData.role)) {
          return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
            status: 403,
            headers,
          });
        }

        const { id, status } = await request.json();

        if (!id || !["approved", "rejected"].includes(status)) {
          return new Response(JSON.stringify({ error: "اطلاعات ناقص" }), {
            status: 400,
            headers,
          });
        }

        // اگر تایید شد، تغییرات رو اعمال کن
        if (status === "approved") {
          const revision = await env.DB.prepare(
            "SELECT * FROM budget_revisions WHERE id = ?",
          )
            .bind(id)
            .first();

          if (!revision) {
            return new Response(JSON.stringify({ error: "اصلاح یافت نشد" }), {
              status: 404,
              headers,
            });
          }

          if (revision.status !== "pending") {
            return new Response(
              JSON.stringify({ error: "این اصلاح قبلاً بررسی شده" }),
              {
                status: 400,
                headers,
              },
            );
          }

          // اعمال تغییرات
          if (revision.revision_type === "add") {
            // ردیف جدید اضافه کن
            await env.DB.prepare(
              `
              INSERT INTO budget_proposals 
              (fiscal_year_id, organization_id, economic_class_id, title, amount, status, proposed_by)
              VALUES (?, ?, ?, ?, ?, 'approved', ?)
            `,
            )
              .bind(
                revision.fiscal_year_id,
                1, // پیش‌فرض
                1, // پیش‌فرض
                "ردیف جدید (اصلاح بودجه)",
                revision.new_amount,
                revision.created_by,
              )
              .run();
          } else if (revision.revision_type === "increase") {
            // مبلغ جدید = مبلغ فعلی بودجه + مبلغ افزایش
            const currentBudget = await env.DB.prepare(
              "SELECT amount FROM budget_proposals WHERE id = ?",
            )
              .bind(revision.budget_proposal_id)
              .first();

            const newTotal = currentBudget.amount + revision.new_amount;
            await env.DB.prepare(
              `
              UPDATE budget_proposals SET amount = ? WHERE id = ?
            `,
            )
              .bind(newTotal, revision.budget_proposal_id)
              .run();
          } else if (revision.revision_type === "decrease") {
            // مبلغ جدید = مبلغ فعلی بودجه - مبلغ کاهش
            const currentBudget = await env.DB.prepare(
              "SELECT amount FROM budget_proposals WHERE id = ?",
            )
              .bind(revision.budget_proposal_id)
              .first();

            const newTotal = currentBudget.amount - revision.new_amount;
            await env.DB.prepare(
              `
              UPDATE budget_proposals SET amount = ? WHERE id = ?
            `,
            )
              .bind(newTotal, revision.budget_proposal_id)
              .run();
          }
        }

        // آپدیت وضعیت
        await env.DB.prepare(
          `
          UPDATE budget_revisions 
          SET status = ?, approved_by = ?, approved_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `,
        )
          .bind(status, userData.userId, id)
          .run();

        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers,
        });
      }

      // ========== گزارش پیشرفته ==========

      // گزارش مبسوط
      if (
        url.pathname === "/api/reports/detailed-form" &&
        request.method === "GET"
      ) {
        const fiscalYearId = url.searchParams.get("fiscal_year_id");

        if (!fiscalYearId) {
          return new Response(
            JSON.stringify({ error: "سال مالی الزامی است" }),
            {
              status: 400,
              headers,
            },
          );
        }

        // اطلاعات سال مالی
        const fiscalYear = await env.DB.prepare(
          "SELECT * FROM fiscal_years WHERE id = ?",
        )
          .bind(fiscalYearId)
          .first();

        // جمع کل بر اساس نوع
        const byType = await env.DB.prepare(
          `
          SELECT ec.type, SUM(bp.amount) as total
          FROM budget_proposals bp
          LEFT JOIN economic_classifications ec ON bp.economic_class_id = ec.id
          WHERE bp.fiscal_year_id = ? AND bp.status = 'approved'
          GROUP BY ec.type
        `,
        )
          .bind(fiscalYearId)
          .all();

        // بر اساس طبقه‌بندی اقتصادی (سرفصل)
        const byMainCode = await env.DB.prepare(
          `
          SELECT ec.main_code, ec.chapter_code, ec.sub_code, ec.title, 
                 ec.type, SUM(bp.amount) as total
          FROM budget_proposals bp
          LEFT JOIN economic_classifications ec ON bp.economic_class_id = ec.id
          WHERE bp.fiscal_year_id = ? AND bp.status = 'approved'
          GROUP BY ec.sub_code
          ORDER BY ec.main_code, ec.chapter_code, ec.sub_code
        `,
        )
          .bind(fiscalYearId)
          .all();

        // بر اساس سازمان
        const byOrganization = await env.DB.prepare(
          `
          SELECT o.name as organization_name, 
                 SUM(bp.amount) as total,
                 COUNT(*) as count
          FROM budget_proposals bp
          LEFT JOIN organizations o ON bp.organization_id = o.id
          WHERE bp.fiscal_year_id = ? AND bp.status = 'approved'
          GROUP BY bp.organization_id
          ORDER BY total DESC
        `,
        )
          .bind(fiscalYearId)
          .all();

        // جمع کل
        const grandTotal = await env.DB.prepare(
          `
          SELECT SUM(amount) as total, COUNT(*) as count
          FROM budget_proposals
          WHERE fiscal_year_id = ? AND status = 'approved'
        `,
        )
          .bind(fiscalYearId)
          .first();

        return new Response(
          JSON.stringify({
            fiscalYear,
            byType: byType.results,
            byMainCode: byMainCode.results,
            byOrganization: byOrganization.results,
            grandTotal,
          }),
          { status: 200, headers },
        );
      }

      // گزارش تفصیلی پروژه‌ها
      if (
        url.pathname === "/api/reports/projects" &&
        request.method === "GET"
      ) {
        const fiscalYearId = url.searchParams.get("fiscal_year_id");

        if (!fiscalYearId) {
          return new Response(
            JSON.stringify({ error: "سال مالی الزامی است" }),
            {
              status: 400,
              headers,
            },
          );
        }

        const projects = await env.DB.prepare(
          `
          SELECT bp.*, 
                 o.name as organization_name,
                 ec.title as economic_title,
                 ec.sub_code as economic_sub_code,
                 ec.type as economic_type
          FROM budget_proposals bp
          LEFT JOIN organizations o ON bp.organization_id = o.id
          LEFT JOIN economic_classifications ec ON bp.economic_class_id = ec.id
          WHERE bp.fiscal_year_id = ? AND bp.status = 'approved'
          ORDER BY bp.amount DESC
        `,
        )
          .bind(fiscalYearId)
          .all();

        return new Response(JSON.stringify(projects.results), {
          status: 200,
          headers,
        });
      }

      // گزارش مقایسه‌ای (دو سال مالی)
      if (
        url.pathname === "/api/reports/comparison" &&
        request.method === "GET"
      ) {
        const fiscalYear1 = url.searchParams.get("year1");
        const fiscalYear2 = url.searchParams.get("year2");

        if (!fiscalYear1 || !fiscalYear2) {
          return new Response(
            JSON.stringify({ error: "دو سال مالی الزامی است" }),
            {
              status: 400,
              headers,
            },
          );
        }

        // جمع کل هر سال
        const year1Total = await env.DB.prepare(
          `
          SELECT SUM(amount) as total, COUNT(*) as count
          FROM budget_proposals
          WHERE fiscal_year_id = ? AND status = 'approved'
        `,
        )
          .bind(fiscalYear1)
          .first();

        const year2Total = await env.DB.prepare(
          `
          SELECT SUM(amount) as total, COUNT(*) as count
          FROM budget_proposals
          WHERE fiscal_year_id = ? AND status = 'approved'
        `,
        )
          .bind(fiscalYear2)
          .first();

        // جزئیات هر سال
        const year1Details = await env.DB.prepare(
          `
          SELECT ec.sub_code, ec.title, SUM(bp.amount) as total
          FROM budget_proposals bp
          LEFT JOIN economic_classifications ec ON bp.economic_class_id = ec.id
          WHERE bp.fiscal_year_id = ? AND bp.status = 'approved'
          GROUP BY ec.sub_code
          ORDER BY ec.sub_code
        `,
        )
          .bind(fiscalYear1)
          .all();

        const year2Details = await env.DB.prepare(
          `
          SELECT ec.sub_code, ec.title, SUM(bp.amount) as total
          FROM budget_proposals bp
          LEFT JOIN economic_classifications ec ON bp.economic_class_id = ec.id
          WHERE bp.fiscal_year_id = ? AND bp.status = 'approved'
          GROUP BY ec.sub_code
          ORDER BY ec.sub_code
        `,
        )
          .bind(fiscalYear2)
          .all();

        return new Response(
          JSON.stringify({
            year1: { total: year1Total, details: year1Details.results },
            year2: { total: year2Total, details: year2Details.results },
          }),
          { status: 200, headers },
        );
      }

      // ========== تفریغ بودجه ==========

      // گزارش تفریغ
      if (url.pathname === "/api/reports/tafriq" && request.method === "GET") {
        const fiscalYearId = url.searchParams.get("fiscal_year_id");

        if (!fiscalYearId) {
          return new Response(
            JSON.stringify({ error: "سال مالی الزامی است" }),
            {
              status: 400,
              headers,
            },
          );
        }

        // دریافت همه بودجه‌های مصوب
        const budgets = await env.DB.prepare(
          `
          SELECT bp.id, bp.title, bp.amount as approved_amount,
                 o.name as organization_name,
                 ec.sub_code, ec.title as economic_title, ec.type as economic_type
          FROM budget_proposals bp
          LEFT JOIN organizations o ON bp.organization_id = o.id
          LEFT JOIN economic_classifications ec ON bp.economic_class_id = ec.id
          WHERE bp.fiscal_year_id = ? AND bp.status = 'approved'
          ORDER BY bp.id
        `,
        )
          .bind(fiscalYearId)
          .all();

        // برای هر بودجه، تخصیص و تامین اعتبار رو حساب کن
        const details = [];
        let totalApproved = 0;
        let totalAllocated = 0;
        let totalExecuted = 0;

        for (const budget of budgets.results) {
          // جمع تخصیص‌ها
          const allocation = await env.DB.prepare(
            `
            SELECT SUM(amount) as total FROM budget_allocations
            WHERE approved_budget_id = ?
          `,
          )
            .bind(budget.id)
            .first();

          const allocatedAmount = allocation.total || 0;

          // جمع تامین اعتبارها (از طریق تخصیص)
          const execution = await env.DB.prepare(
            `
            SELECT SUM(be.amount) as total 
            FROM budget_executions be
            LEFT JOIN budget_allocations ba ON be.allocation_id = ba.id
            WHERE ba.approved_budget_id = ?
          `,
          )
            .bind(budget.id)
            .first();

          const executedAmount = execution.total || 0;

          details.push({
            id: budget.id,
            title: budget.title,
            organization_name: budget.organization_name,
            economic_sub_code: budget.sub_code,
            economic_title: budget.economic_title,
            economic_type: budget.economic_type,
            approved_amount: budget.approved_amount,
            allocated_amount: allocatedAmount,
            executed_amount: executedAmount,
            remaining_amount: budget.approved_amount - executedAmount,
            allocation_percentage:
              budget.approved_amount > 0
                ? ((allocatedAmount / budget.approved_amount) * 100).toFixed(2)
                : 0,
            execution_percentage:
              budget.approved_amount > 0
                ? ((executedAmount / budget.approved_amount) * 100).toFixed(2)
                : 0,
          });

          totalApproved += budget.approved_amount;
          totalAllocated += allocatedAmount;
          totalExecuted += executedAmount;
        }

        return new Response(
          JSON.stringify({
            details,
            summary: {
              total_approved: totalApproved,
              total_allocated: totalAllocated,
              total_executed: totalExecuted,
              total_remaining: totalApproved - totalExecuted,
              overall_execution_percentage:
                totalApproved > 0
                  ? ((totalExecuted / totalApproved) * 100).toFixed(2)
                  : 0,
            },
          }),
          { status: 200, headers },
        );
      }

      // بستن سال مالی (تغییر وضعیت)
      if (
        url.pathname === "/api/fiscal-years/close" &&
        request.method === "PUT"
      ) {
        const authHeader = request.headers.get("Authorization");
        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);

        if (!userData || userData.role !== "admin") {
          return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
            status: 403,
            headers,
          });
        }

        const { year } = await request.json();

        await env.DB.prepare(
          `
          UPDATE fiscal_years SET status = 'closed' WHERE year = ?
        `,
        )
          .bind(year)
          .run();

        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers,
        });
      }

      // ========== لاگ سیستم ==========

      // دریافت لاگ‌ها
      if (url.pathname === "/api/audit-log" && request.method === "GET") {
        const authHeader = request.headers.get("Authorization");
        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);

        if (!userData || !["admin", "manager"].includes(userData.role)) {
          return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
            status: 403,
            headers,
          });
        }

        const action = url.searchParams.get("action");

        let query = "SELECT * FROM audit_log";
        const params = [];

        if (action) {
          query += " WHERE action = ?";
          params.push(action);
        }

        query += " ORDER BY created_at DESC LIMIT 500";

        const logs = await env.DB.prepare(query)
          .bind(...params)
          .all();

        return new Response(JSON.stringify(logs.results), {
          status: 200,
          headers,
        });
      }

      // ========== مشخصات شهرداری ==========

      // دریافت مشخصات
      if (
        url.pathname === "/api/municipality-info" &&
        request.method === "GET"
      ) {
        const info = await env.DB.prepare(
          "SELECT * FROM municipality_info ORDER BY id DESC LIMIT 1",
        ).first();

        return new Response(JSON.stringify(info || {}), {
          status: 200,
          headers,
        });
      }

      // ذخیره مشخصات (ثبت یا ویرایش)
      if (
        url.pathname === "/api/municipality-info" &&
        request.method === "POST"
      ) {
        const authHeader = request.headers.get("Authorization");
        if (!authHeader) {
          return new Response(
            JSON.stringify({ error: "احراز هویت لازم است" }),
            {
              status: 401,
              headers,
            },
          );
        }

        const token = authHeader.replace("Bearer ", "");
        const userData = await verifyToken(token, env.JWT_SECRET);

        const hasAccess = await checkPermission(
          env,
          userData.userId,
          "municipality_info.edit",
        );
        if (!hasAccess) {
          return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
            status: 403,
            headers,
          });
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
          return new Response(
            JSON.stringify({ error: "عنوان شهرداری الزامی است" }),
            {
              status: 400,
              headers,
            },
          );
        }

        // بررسی وجود رکورد
        const existing = await env.DB.prepare(
          "SELECT id FROM municipality_info LIMIT 1",
        ).first();

        if (existing) {
          // ویرایش
          await env.DB.prepare(
            `
            UPDATE municipality_info SET
              province = ?, county = ?, city = ?,
              title = ?, grade = ?, address = ?, postal_code = ?, 
              economic_code = ?, national_id = ?,
              mayor_name = ?, mayor_details = ?,
              finance_signers = ?, treasury_signers = ?, 
              allocation_signers = ?, execution_signers = ?,
              updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
          `,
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
              existing.id,
            )
            .run();

          // ثبت لاگ
          ctx.waitUntil(
            logAction(
              env,
              request,
              userData,
              "municipality_info_updated",
              "municipality_info",
              existing.id,
              { title },
            ),
          );

          return new Response(
            JSON.stringify({
              success: true,
              id: existing.id,
              action: "updated",
            }),
            {
              status: 200,
              headers,
            },
          );
        } else {
          // ثبت جدید
          const result = await env.DB.prepare(
            `
            INSERT INTO municipality_info (
              province, county, city,
              title, grade, address, postal_code, economic_code, national_id,
              mayor_name, mayor_details,
              finance_signers, treasury_signers, allocation_signers, execution_signers
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `,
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
            )
            .run();

          // ثبت لاگ
          ctx.waitUntil(
            logAction(
              env,
              request,
              userData,
              "municipality_info_created",
              "municipality_info",
              result.meta.last_row_id,
              { title },
            ),
          );

          return new Response(
            JSON.stringify({
              success: true,
              id: result.meta.last_row_id,
              action: "created",
            }),
            {
              status: 201,
              headers,
            },
          );
        }
      }

      // ========== Base Data (ساختارهای درختی) ==========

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

        const items = await env.DB.prepare(query)
          .bind(...params)
          .all();

        return new Response(JSON.stringify(items.results), {
          status: 200,
          headers,
        });
      }

      // GET: درخت
      if (url.pathname === "/api/base-data/tree" && request.method === "GET") {
        const section = url.searchParams.get("section");
        const type = url.searchParams.get("type");
        const fiscalYearId = url.searchParams.get("fiscal_year_id");

        let query = "SELECT * FROM base_data WHERE is_active = 1";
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

        query += " ORDER BY code";

        const items = await env.DB.prepare(query)
          .bind(...params)
          .all();
        const tree = buildTree(items.results);

        return new Response(JSON.stringify(tree), {
          status: 200,
          headers,
        });
      }

      // GET: کد بعدی
      if (
        url.pathname === "/api/base-data/next-code" &&
        request.method === "GET"
      ) {
        try {
          const section = url.searchParams.get("section");
          const type = url.searchParams.get("type");
          const parentId = url.searchParams.get("parent_id");
          const digitCount = parseInt(
            url.searchParams.get("digit_count") || "3",
          );
          const prefix = url.searchParams.get("prefix");

          if (!section) {
            return new Response(
              JSON.stringify({ error: "section الزامی است" }),
              { status: 400, headers },
            );
          }

          const nextCode = await generateNextCode(env, {
            section,
            type,
            parent_id: parentId ? parseInt(parentId) : null,
            digit_count: digitCount,
            prefix,
          });

          return new Response(JSON.stringify({ next_code: nextCode }), {
            status: 200,
            headers,
          });
        } catch (error) {
          return new Response(JSON.stringify({ error: error.message }), {
            status: 400,
            headers,
          });
        }
      }

// ============================================
// POST: ایمپورت فایل اکسل مستقیم (منابع و مصارف اقتصادی)
// ============================================
if (
  url.pathname === "/api/base-data/import-excel" &&
  request.method === "POST"
) {
  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: "احراز هویت لازم است" }),
        { status: 401, headers },
      );
    }

    const token = authHeader.replace("Bearer ", "");
    const userData = await verifyToken(token, env.JWT_SECRET);

    if (!userData || !["admin", "manager"].includes(userData.role)) {
      return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
        status: 403,
        headers,
      });
    }

    const formData = await request.formData();
    const file = formData.get("file");
    const section = formData.get("section");
    const type = formData.get("type"); // 'resource' یا 'expense'

    if (!file || !section || !type) {
      return new Response(
        JSON.stringify({ error: "فایل یا اطلاعات ناقص است" }),
        { status: 400, headers },
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const workbook = XLSX.read(arrayBuffer, { type: "array" });

    // اعتبارسنجی ۱: وجود شیت
    if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
      return new Response(
        JSON.stringify({ error: "فایل اکسل خالی است یا معتبر نیست." }),
        { status: 400, headers },
      );
    }

    // اعتبارسنجی ۲: انتخاب شیت‌های مرتبط با نوع
    const keyword = type === "resource" ? "منابع" : "مصارف";
    const sheetsToRead = workbook.SheetNames.filter((n) => n.includes(keyword));

    if (sheetsToRead.length === 0) {
      return new Response(
        JSON.stringify({
          error: `هیچ شیتی با کلمه «${keyword}» در فایل پیدا نشد. لطفاً از فایل نمونه استفاده کنید.`,
        }),
        { status: 400, headers },
      );
    }

    // اعتبارسنجی ۳: ساختار حداقل ۲ ستون
    for (const sheetName of sheetsToRead) {
      const ws = workbook.Sheets[sheetName];
      const testRows = XLSX.utils.sheet_to_json(ws, { header: 1 });
      if (
        !testRows ||
        testRows.length < 2 ||
        !testRows[0] ||
        testRows[0].length < 2
      ) {
        return new Response(
          JSON.stringify({
            error: `ساختار شیت «${sheetName}» نامعتبر است. ستون‌ها باید شامل «کد طبقه‌بندی» و «عنوان» باشند.`,
          }),
          { status: 400, headers },
        );
      }
    }

    // استخراج ردیف‌های معتبر (فیلتر کردن سطرهای «جمع» و غیرعددی)
    const rawItems = [];
    for (const sheetName of sheetsToRead) {
      const ws = workbook.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1 });


      console.log("=== DEBUG ===");
console.log("rows.length:", rows.length);
console.log("first 10 rows:", JSON.stringify(rows.slice(0, 10)));
console.log("row[0] samples:", rows.slice(0, 30).map(r => r && r[0]));
console.log("row[4] samples:", rows.slice(0, 30).map(r => r && r[4]));

      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        if (!row || row.length < 2 || row[0] === undefined || row[0] === null || !row[1]) {
          continue;
        }

        const rawCodeStr = toEnglishNumbers(row[0].toString()).trim();
        const title = row[1].toString().trim();

        if (
          !rawCodeStr ||
          rawCodeStr.includes("جمع") ||
          title.startsWith("جمع") ||
          !/^\d+$/.test(rawCodeStr) ||
          !title
        ) {
          continue;
        }

        rawItems.push({
          code: rawCodeStr.padStart(6, "0"),
          title,
        });
      }
    }

    if (rawItems.length === 0) {
      return new Response(
        JSON.stringify({ error: "هیچ داده معتبری در فایل یافت نشد" }),
        { status: 400, headers },
      );
    }

    // توابع الگوی ۴ سطحی رسمی:
    // سطح ۱: X00000
    // سطح ۲: XX0000
    // سطح ۳: XXXX00
    // سطح ۴: XXXXXX
    const getLevel = (code) => {
      const c = String(code).trim().padStart(6, "0");
      if (c.endsWith("00000")) return 1;
      if (c.endsWith("0000"))  return 2;
      if (c.endsWith("00"))    return 3;
      return 4;
    };

    const getParentCode = (code) => {
      const c = String(code).trim().padStart(6, "0");
      const lvl = getLevel(c);
      if (lvl === 1) return null;
      if (lvl === 2) return c[0] + "00000";
      if (lvl === 3) return c.slice(0, 2) + "0000";
      if (lvl === 4) return c.slice(0, 4) + "00";
      return null;
    };

    const LEVEL_NAMES = {
      1: "گروه",
      2: "سرفصل",
      3: "بند",
      4: "جزء",
    };

    // حذف موارد تکراری با حفظ ترتیب و مرتب‌سازی صعودی کد ۶ رقمی
    const uniqueByCode = new Map();
    for (const item of rawItems) {
      if (/^\d{6}$/.test(item.code) && !uniqueByCode.has(item.code)) {
        uniqueByCode.set(item.code, item);
      }
    }

    const sortedRows = Array.from(uniqueByCode.values()).sort((a, b) =>
      a.code.localeCompare(b.code),
    );

    const nowShamsi = toShamsi(new Date());

    // پاک کردن داده‌های قبلی همین بخش و نوع
    await env.DB.prepare(
      "DELETE FROM base_data WHERE section = ? AND type = ?",
    )
      .bind(section, type)
      .run();

    const codeToId = new Map();
    let insertedCount = 0;

    for (let idx = 0; idx < sortedRows.length; idx++) {
      const row = sortedRows[idx];
      const level = getLevel(row.code);
      const parentCode = getParentCode(row.code);
      const parentId = parentCode ? (codeToId.get(parentCode) ?? null) : null;
      const levelName = LEVEL_NAMES[level] || null;

      const result = await env.DB.prepare(
        `INSERT INTO base_data
         (section, type, code, title, parent_id, level, level_name, digit_count, extra_data, is_active, sort_order, created_at_shamsi, updated_at_shamsi)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
      )
        .bind(
          section,
          type,
          row.code,
          row.title,
          parentId,
          level,
          levelName,
          6,
          JSON.stringify({ imported_from: "excel" }),
          idx,
          nowShamsi,
          nowShamsi,
        )
        .run();

      codeToId.set(row.code, result.meta.last_row_id);
      insertedCount++;
    }

    return new Response(
      JSON.stringify({ success: true, count: insertedCount }),
      { status: 200, headers },
    );
  } catch (error) {
    console.error("Import error:", error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers,
    });
  }
}

      // ============================================
      // POST: ایمپورت اکسل عملیاتی (۳ شیت: تملک سرمایه‌ای + تملک مالی + خدمت)
      // ============================================
      if (
        url.pathname === "/api/base-data/import-operational-excel" &&
        request.method === "POST"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              { status: 401, headers },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const formData = await request.formData();
          const file = formData.get("file");

          if (!file) {
            return new Response(
              JSON.stringify({ error: "فایلی ارسال نشده است" }),
              { status: 400, headers },
            );
          }

          const arrayBuffer = await file.arrayBuffer();
          const workbook = XLSX.read(arrayBuffer, { type: "array" });

          if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
            return new Response(
              JSON.stringify({ error: "فایل اکسل خالی است یا معتبر نیست." }),
              { status: 400, headers },
            );
          }

          // ============================================
          // تشخیص ۳ شیت اصلی (فقط شیت‌های «عملیاتی»)
          // ============================================
          const findSheet = (mainKeyword, subKeyword) => {
            return workbook.SheetNames.find(
              (n) => n.includes(mainKeyword) && n.includes(subKeyword),
            );
          };

          // فقط شیت‌هایی که «عملیاتی» دارن
          const sheetCapital =
            findSheet("عملیاتی", "تملک سرمایه") ||
            findSheet("عملیاتی", "سرمایه ای") ||
            findSheet("عملیاتی", "سرمایه‌ای");

          const sheetFinancial =
            findSheet("عملیاتی", "تملک مالی") || findSheet("عملیاتی", "مالی");

          const sheetService = findSheet("عملیاتی", "خدمت");

          if (!sheetCapital && !sheetFinancial && !sheetService) {
            return new Response(
              JSON.stringify({
                error:
                  "هیچ شیت عملیاتی معتبری یافت نشد. شیت‌ها باید شامل «عملیاتی» و یکی از «تملک سرمایه ای»، «تملک مالی» یا «خدمت» باشند.",
              }),
              { status: 400, headers },
            );
          }

          console.log("✅ Sheets found:", {
            capital: sheetCapital,
            financial: sheetFinancial,
            service: sheetService,
          });

          // ============================================
          // استخراج داده از یک شیت
          // ============================================
          const extractSheet = (sheetName) => {
            if (!sheetName) return [];
            const ws = workbook.Sheets[sheetName];
            const rows = XLSX.utils.sheet_to_json(ws, { header: 1 });
            const items = [];

            for (let i = 1; i < rows.length; i++) {
              const row = rows[i];
              if (!row || row.length < 2) continue;

              let code = row[0] ? row[0].toString().trim() : "";
              let title = row[1] ? row[1].toString().trim() : "";

              if (!code || !title) continue;
              if (code.includes("جمع") || title.includes("جمع")) continue;

              code = toEnglishNumbers(code);

              if (!/^\d+$/.test(code)) continue;

              items.push({ code, title });
            }

            return items;
          };

          const capitalItems = extractSheet(sheetCapital);
          const financialItems = extractSheet(sheetFinancial);
          const serviceItems = extractSheet(sheetService);

          console.log("=== IMPORT DEBUG ===");
          console.log("Sheet names:", workbook.SheetNames);
          console.log(
            "Capital sheet:",
            sheetCapital,
            "→ items:",
            capitalItems.length,
          );
          console.log(
            "Financial sheet:",
            sheetFinancial,
            "→ items:",
            financialItems.length,
          );
          console.log(
            "Service sheet:",
            sheetService,
            "→ items:",
            serviceItems.length,
          );
          console.log("Capital items (first 10):", capitalItems.slice(0, 10));
          console.log(
            "Financial items (first 10):",
            financialItems.slice(0, 10),
          );
          console.log("Service items (first 10):", serviceItems.slice(0, 10));

          if (
            capitalItems.length === 0 &&
            financialItems.length === 0 &&
            serviceItems.length === 0
          ) {
            return new Response(
              JSON.stringify({ error: "هیچ داده معتبری در شیت‌ها یافت نشد" }),
              { status: 400, headers },
            );
          }

          const nowShamsi = toShamsi(new Date());

          // پاک کردن داده‌های قبلی
          await env.DB.prepare(
            "DELETE FROM base_data WHERE section = 'operational'",
          ).run();

          // map: excelCode → { id, code, level, type }
          const insertedNodes = {};
          let totalCount = 0;

          // ============================================
          // ساخت statement برای درج نود (بدون اجرا)
          // ============================================
          const buildNodeStatement = (
            normalizedCode,
            title,
            type,
            level,
            levelName,
            parentId,
            rawCode,
            nextCode,
          ) => {
            const stmt = env.DB.prepare(
              `
              INSERT INTO base_data 
              (section, type, code, title, parent_id, level, level_name, digit_count, extra_data, created_at_shamsi, updated_at_shamsi)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `,
            ).bind(
              "operational",
              type,
              nextCode,
              title,
              parentId,
              level,
              levelName,
              3,
              JSON.stringify({
                original_excel_code: rawCode || normalizedCode,
              }),
              nowShamsi,
              nowShamsi,
            );

            return {
              stmt,
              key: `${type}:${normalizedCode}`,
              nextCode,
              level,
              type,
            };
          };

          const processSheet = async (items, leafType) => {
            if (items.length === 0) return;

            const _sheetStart = Object.keys(insertedNodes).length;

            const normalizedItems = items.map((item) => {
              const normalized = item.code.replace(/^0+/, "") || "0";
              return {
                ...item,
                normalizedCode: normalized,
                normalizedLen: normalized.length,
              };
            });

            normalizedItems.sort((a, b) => a.normalizedLen - b.normalizedLen);

            // شمارنده‌های کد بعدی (in-memory)
            const codeCounters = {};
            let missionCounter = 0;

            // کش برای آخرین کد والد (برای محاسبه کد بعدی)
            const getNextCode = async (type, parentId, parent) => {
              if (!parentId) {
                missionCounter++;
                return String(missionCounter).padStart(3, "0");
              }

              const key = `${type}:${parentId}`;
              if (codeCounters[key] === undefined) {
                const last = await env.DB.prepare(
                  `SELECT code FROM base_data WHERE parent_id = ? AND type = ? ORDER BY code DESC LIMIT 1`,
                )
                  .bind(parentId, type)
                  .first();

                if (last) {
                  const suffix = last.code.substring(parent.code.length);
                  codeCounters[key] = parseInt(suffix, 10) || 0;
                } else {
                  codeCounters[key] = type === "plan" ? 49999 : 0;
                }
              }

              codeCounters[key]++;

              let padLen = 3;
              if (type === "service" || type === "plan") padLen = 5;

              return (
                parent.code + String(codeCounters[key]).padStart(padLen, "0")
              );
            };

            // ============================================
            // اجرای یک سطح به‌صورت batch
            // ============================================
            const runLevel = async (
              levelItems,
              type,
              level,
              levelName,
              parentResolver,
            ) => {
              const stmts = [];

              for (const item of levelItems) {
                const parent = parentResolver(item);
                if (parent === null) continue;

                const key = `${type}:${item.normalizedCode}`;

                // اگه قبلاً (از شیت قبلی) ساخته شده و id داره، skip
                if (insertedNodes[key] && insertedNodes[key].id) continue;

                const nextCode = await getNextCode(
                  type,
                  parent ? parent.id : null,
                  parent,
                );

                const stmt = env.DB.prepare(
                  `INSERT INTO base_data 
                   (section, type, code, title, parent_id, level, level_name, digit_count, extra_data, created_at_shamsi, updated_at_shamsi)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                ).bind(
                  "operational",
                  type,
                  nextCode,
                  item.title,
                  parent ? parent.id : null,
                  level,
                  levelName,
                  3,
                  JSON.stringify({ original_excel_code: item.code }),
                  nowShamsi,
                  nowShamsi,
                );

                stmts.push({ stmt, key, nextCode, type, level });
              }

              // اجرای batch
              const BATCH_SIZE = 50;
              for (let i = 0; i < stmts.length; i += BATCH_SIZE) {
                const chunk = stmts.slice(i, i + BATCH_SIZE);
                const results = await env.DB.batch(chunk.map((c) => c.stmt));

                chunk.forEach((b, idx) => {
                  const result = results[idx];
                  const id =
                    result && result.meta ? result.meta.last_row_id : null;

                  if (id) {
                    insertedNodes[b.key] = {
                      id: id,
                      code: b.nextCode,
                      level: b.level,
                      type: b.type,
                    };
                    totalCount++;
                  } else {
                    console.warn(
                      `[INSERT FAILED] ${b.key} (code: ${b.nextCode})`,
                    );
                  }
                });
              }
            };

            // ============================================
            // سطح ۰: مأموریت
            // ============================================
            const missions = normalizedItems.filter(
              (i) => i.normalizedLen === 1,
            );
            await runLevel(missions, "mission", 0, "مأموریت", (item) => {
              const key = `mission:${item.normalizedCode}`;
              if (insertedNodes[key]) return null; // قبلاً ساخته شده
              return { id: null, code: null }; // والد نداره
            });

            // ============================================
            // سطح ۱: برنامه
            // ============================================
            const programs = normalizedItems.filter(
              (i) => i.normalizedLen === 3,
            );
            await runLevel(programs, "program", 1, "برنامه", (item) => {
              const parentCode = item.normalizedCode.substring(0, 1);
              return insertedNodes[`mission:${parentCode}`] || null;
            });

            // ============================================
            // سطح ۲: طرح یا خدمت
            // ============================================
            const level2Type = leafType === "activity" ? "service" : "plan";
            const level2Name = leafType === "activity" ? "خدمت" : "طرح";
            const level2Items = normalizedItems.filter(
              (i) => i.normalizedLen === 5,
            );

            await runLevel(level2Items, level2Type, 2, level2Name, (item) => {
              const parentCode = item.normalizedCode.substring(0, 3);
              return insertedNodes[`program:${parentCode}`] || null;
            });

            // ============================================
            // سطح ۳: پروژه یا فعالیت
            // ============================================
            const leafName =
              leafType === "project_capital"
                ? "پروژه (تملک سرمایه‌ای)"
                : leafType === "project_financial"
                  ? "پروژه (تملک مالی)"
                  : "فعالیت";

            const parent2Type = leafType === "activity" ? "service" : "plan";
            const leafItems = normalizedItems.filter(
              (i) => i.normalizedLen > 5,
            );

            await runLevel(leafItems, leafType, 3, leafName, (item) => {
              const parentCode = item.normalizedCode.substring(0, 5);
              return insertedNodes[`${parent2Type}:${parentCode}`] || null;
            });

            const _sheetEnd = Object.keys(insertedNodes).length;
            console.log(
              `[SHEET ${leafType}] items=${items.length
              } | before=${_sheetStart} | after=${_sheetEnd} | new=${_sheetEnd - _sheetStart
              }`,
            );
          };
          // ============================================
          // پردازش به ترتیب
          // ============================================
          // ۱. تملک سرمایه‌ای (اول چون مأموریت/برنامه/طرح رو می‌سازه)
          await processSheet(capitalItems, "project_capital");

          // ۲. تملک مالی (فقط پروژه‌های جدید؛ مأموریت/برنامه/طرح موجود رو استفاده می‌کنه)
          await processSheet(financialItems, "project_financial");

          // ۳. خدمت (فقط خدمت/فعالیت جدید؛ مأموریت/برنامه موجود رو استفاده می‌کنه)
          await processSheet(serviceItems, "activity");

          return new Response(
            JSON.stringify({
              success: true,
              count: totalCount,
              sheets: {
                capital: { name: sheetCapital, found: capitalItems.length },
                financial: {
                  name: sheetFinancial,
                  found: financialItems.length,
                },
                service: { name: sheetService, found: serviceItems.length },
              },
            }),
            { status: 200, headers },
          );
        } catch (error) {
          console.error("Operational import error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

// ============================================
      // POST: ایمپورت اکسل فعالیت‌ها (بر اساس تطبیق ۵ رقم اول کد)
      // ============================================
      if (url.pathname === "/api/base-data/import-activities-excel" && request.method === "POST") {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), { status: 401, headers });
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), { status: 403, headers });
          }

          const formData = await request.formData();
          const file = formData.get("file");

          if (!file) {
            return new Response(JSON.stringify({ error: "فایلی ارسال نشده است" }), { status: 400, headers });
          }

          const arrayBuffer = await file.arrayBuffer();
          const workbook = XLSX.read(arrayBuffer, { type: "array" });

          if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
            return new Response(JSON.stringify({ error: "فایل اکسل خالی است" }), { status: 400, headers });
          }

          const ws = workbook.Sheets[workbook.SheetNames[0]];
          const rows = XLSX.utils.sheet_to_json(ws, { header: 1 });

          if (!rows || rows.length < 2) {
            return new Response(JSON.stringify({ error: "شیت خالی است" }), { status: 400, headers });
          }

          const activityItems = [];

  let currentServiceCode = null;

for (let i = 0; i < rows.length; i++) {
  const row = rows[i];
  if (!row || row.length < 1) continue;

  const codeRaw = row[0];
  if (!codeRaw) continue;

  let code = toEnglishNumbers(codeRaw.toString().trim());
  if (!/^\d+$/.test(code)) continue;

  // ردیف خدمت (۵ رقمی): ذخیره کن
  if (code.length === 5) {
    currentServiceCode = code;
    continue;
  }

  // ردیف فعالیت (۷ یا ۸ رقمی)
  if (code.length >= 7) {
    const activityTitle = row[4] ? row[4].toString().trim() : "";
    let title = activityTitle;
    if (!title && row[1]) title = row[1].toString().trim();

    if (!title) continue;
    if (title.includes("جمع")) continue;
    if (!currentServiceCode) continue;

    activityItems.push({
      code,
      title,
      excelServiceCode: currentServiceCode,
    });
  }
}


console.log("activityItems.length:", activityItems.length);
console.log("currentServiceCode final:", currentServiceCode);
console.log("first 3 activityItems:", JSON.stringify(activityItems.slice(0, 3)));

 if (activityItems.length === 0) {
  return new Response(JSON.stringify({
    error: "هیچ فعالیتی یافت نشد",
    debug: {
      rowsCount: rows.length,
      first15Rows: rows.slice(0, 15),
      col0: rows.slice(0, 30).map(r => r && r[0]),
      col4: rows.slice(0, 30).map(r => r && r[4]),
      currentServiceCode,
      activityItemsCount: activityItems.length,
    }
  }, null, 2), { status: 400, headers });
}

          const nowShamsi = toShamsi(new Date());
          const pendingStmts = [];
          let totalCount = 0;
          let notFoundCount = 0;
          const notFoundCodes = [];

          const serviceCache = {};

for (const item of activityItems) {
  const cacheKey = item.excelServiceCode;

  let parentService = serviceCache[cacheKey];

  if (parentService === undefined) {
    parentService = null;
    const candidates = findParentServiceCandidates(item.excelServiceCode);

    for (const cand of candidates) {
      const found = await env.DB.prepare(
        `SELECT id, code FROM base_data 
         WHERE section = 'operational' 
           AND type = 'service'
           AND code = ?
         LIMIT 1`
      ).bind(cand).first();

      if (found) {
        parentService = found;
        break;
      }
    }

    serviceCache[cacheKey] = parentService;
  }

  if (!parentService) {
    notFoundCount++;
    if (notFoundCodes.length < 10) {
      notFoundCodes.push(item.code);
    }
    continue;
  }

  const stmt = env.DB.prepare(
    `INSERT INTO base_data 
     (section, type, code, title, parent_id, level, level_name, digit_count, extra_data, created_at_shamsi, updated_at_shamsi)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    "operational",
    "activity",
    item.code,
    item.title,
    parentService.id,
    3,
    "فعالیت",
    item.code.length,
    JSON.stringify({ original_excel_code: item.code }),
    nowShamsi,
    nowShamsi
  );

  pendingStmts.push(stmt);
}

          // اجرای batch برای سرعت بالا
          const BATCH_SIZE = 50;
          for (let i = 0; i < pendingStmts.length; i += BATCH_SIZE) {
            const chunk = pendingStmts.slice(i, i + BATCH_SIZE);
            await env.DB.batch(chunk);
            totalCount += chunk.length;
          }

          return new Response(JSON.stringify({
            success: true,
            count: totalCount,
            not_found: notFoundCount,
            not_found_samples: notFoundCodes,
            total_found: activityItems.length,
          }), { status: 200, headers });

        } catch (error) {
          console.error("Activities import error:", error);
          return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
        }
      }

      // POST: افزودن ردیف جدید
      if (url.pathname === "/api/base-data" && request.method === "POST") {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              { status: 401, headers },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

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
            return new Response(
              JSON.stringify({ error: "section و title الزامی است" }),
              { status: 400, headers },
            );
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
              "SELECT level FROM base_data WHERE id = ?",
            )
              .bind(parent_id)
              .first();

            if (!parent) {
              return new Response(JSON.stringify({ error: "والد یافت نشد" }), {
                status: 404,
                headers,
              });
            }

            level = parent.level + 1;
          }

          const nowShamsi = toShamsi(new Date());

          const result = await env.DB.prepare(
            `
            INSERT INTO base_data 
            (fiscal_year_id, section, type, prefix, code, digit_count, level, level_name, title, parent_id, description, extra_data, sort_order, created_at_shamsi, updated_at_shamsi)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `,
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
              nowShamsi,
            )
            .run();

          ctx.waitUntil(
            logBaseDataAction(
              env,
              request,
              userData,
              "base_data_created",
              result.meta.last_row_id,
              { section, type, code, title },
            ),
          );

          return new Response(
            JSON.stringify({
              success: true,
              id: result.meta.last_row_id,
              code: code,
              level: level,
            }),
            { status: 201, headers },
          );
        } catch (error) {
          console.error("Base data POST error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // PUT: ویرایش
      if (
        url.pathname.match(/^\/api\/base-data\/\d+$/) &&
        request.method === "PUT"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              { status: 401, headers },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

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
            return new Response(JSON.stringify({ error: "title الزامی است" }), {
              status: 400,
              headers,
            });
          }

          const nowShamsi = toShamsi(new Date());

          const currentRow = await env.DB.prepare("SELECT sort_order FROM base_data WHERE id = ?").bind(id).first();
          const finalSortOrder = (sort_order !== undefined && sort_order !== null) ? sort_order : (currentRow?.sort_order || 0);

          const result = await env.DB.prepare(
            `
            UPDATE base_data SET
                title = ?,
                description = ?,
                extra_data = ?,
                sort_order = ?,
                is_active = ?,
                level_name = ?,
                updated_at = CURRENT_TIMESTAMP,
                updated_at_shamsi = ?
            WHERE id = ?
          `,
          )
            .bind(
              title,
              description || null,
              extra_data ? JSON.stringify(extra_data) : null,
              finalSortOrder,
              is_active !== undefined ? (is_active ? 1 : 0) : 1,
              level_name || null,
              nowShamsi,
              id,
            )
            .run();

          if (result.meta.changes === 0) {
            return new Response(JSON.stringify({ error: "ردیف یافت نشد" }), {
              status: 404,
              headers,
            });
          }

          ctx.waitUntil(
            logBaseDataAction(
              env,
              request,
              userData,
              "base_data_updated",
              parseInt(id),
              {
                title,
              },
            ),
          );

          return new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Base data PUT error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }

      // DELETE: حذف
      if (
        url.pathname.match(/^\/api\/base-data\/\d+$/) &&
        request.method === "DELETE"
      ) {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(
              JSON.stringify({ error: "احراز هویت لازم است" }),
              { status: 401, headers },
            );
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
              status: 403,
              headers,
            });
          }

          const id = url.pathname.split("/").pop();

          const children = await env.DB.prepare(
            "SELECT COUNT(*) as count FROM base_data WHERE parent_id = ?",
          )
            .bind(id)
            .first();

          if (children.count > 0) {
            return new Response(
              JSON.stringify({
                error: `این ردیف ${children.count} زیرشاخه دارد. ابتدا زیرشاخه‌ها را حذف کنید.`,
                children_count: children.count,
              }),
              { status: 400, headers },
            );
          }

          const result = await env.DB.prepare(
            "DELETE FROM base_data WHERE id = ?",
          )
            .bind(id)
            .run();

          if (result.meta.changes === 0) {
            return new Response(JSON.stringify({ error: "ردیف یافت نشد" }), {
              status: 404,
              headers,
            });
          }

          ctx.waitUntil(
            logBaseDataAction(
              env,
              request,
              userData,
              "base_data_deleted",
              parseInt(id),
              {},
            ),
          );

          return new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers,
          });
        } catch (error) {
          console.error("Base data DELETE error:", error);
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers,
          });
        }
      }




      // ============================================
      // PUT: جابجایی ردیف‌ها (فقط sort_order)
      // ============================================
      if (url.pathname === "/api/base-data/reorder" && request.method === "PUT") {
        try {
          const authHeader = request.headers.get("Authorization");
          if (!authHeader) {
            return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), { status: 401, headers });
          }

          const token = authHeader.replace("Bearer ", "");
          const userData = await verifyToken(token, env.JWT_SECRET);

          if (!userData || !["admin", "manager"].includes(userData.role)) {
            return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), { status: 403, headers });
          }

          const body = await request.json();
          const { items } = body;

          if (!Array.isArray(items) || items.length === 0) {
            return new Response(JSON.stringify({ error: "لیست ردیف‌ها الزامی است" }), { status: 400, headers });
          }

          const nowShamsi = toShamsi(new Date());
          
          const stmts = [];

          for (const item of items) {
            if (!item.id || item.sort_order === undefined) continue;

            stmts.push(
              env.DB.prepare(
                `UPDATE base_data SET sort_order = ?, updated_at = CURRENT_TIMESTAMP, updated_at_shamsi = ? WHERE id = ?`
              ).bind(item.sort_order, nowShamsi, item.id)
            );
          }

          if (stmts.length === 0) {
            return new Response(JSON.stringify({ error: "هیچ ردیف معتبری یافت نشد" }), { status: 400, headers });
          }

          // اجرای batch
          const BATCH_SIZE = 50;
          for (let i = 0; i < stmts.length; i += BATCH_SIZE) {
            const chunk = stmts.slice(i, i + BATCH_SIZE);
            await env.DB.batch(chunk);
          }

          return new Response(JSON.stringify({ success: true, count: stmts.length }), { status: 200, headers });
        } catch (error) {
          console.error("Reorder error:", error);
          return new Response(JSON.stringify({ error: error.message }), { status: 500, headers });
        }
      }


// ============================================
// PUT: مرتب‌سازی + بازتولید خودکار کدها (goods)
// ============================================
if (
  url.pathname === "/api/base-data/reorder-with-codes" &&
  request.method === "PUT"
) {
  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), {
        status: 401,
        headers,
      });
    }
    const token = authHeader.replace("Bearer ", "");
    const userData = await verifyToken(token, env.JWT_SECRET);
    if (!userData || !["admin", "manager"].includes(userData.role)) {
      return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
        status: 403,
        headers,
      });
    }

    const body = await request.json();
    const { items, section, parent_id } = body;

    if (!Array.isArray(items) || items.length === 0) {
      return new Response(JSON.stringify({ error: "داده نامعتبر" }), {
        status: 400,
        headers,
      });
    }

    // ============================================
    // ۱. ذخیره sort_order
    // ============================================
    const sortStmts = items.map((item) =>
      env.DB.prepare(`UPDATE base_data SET sort_order = ? WHERE id = ?`).bind(
        item.sort_order,
        item.id
      )
    );
    await env.DB.batch(sortStmts);

    // ============================================
    // ۲. بازتولید کدها (فقط برای goods)
    // ============================================
    let codesUpdated = 0;

    if (section === "goods") {
      // والد رو بگیر (اگه parent_id داده شده)
      let parentCode = "";
      let parentLevel = 0;

      if (parent_id) {
        const parent = await env.DB.prepare(
          `SELECT code, level FROM base_data WHERE id = ?`
        )
          .bind(parent_id)
          .first();

        if (!parent) {
          return new Response(JSON.stringify({ error: "والد یافت نشد" }), {
            status: 404,
            headers,
          });
        }

        parentCode = parent.code;
        parentLevel = parent.level;
      }

      // تعداد رقم برای سطح جدید
      const childDigitCount = parentLevel === 0 ? 1 : parentLevel === 1 ? 2 : 3;

      // آیتم‌ها رو به ترتیب sort_order مرتب کن
      const sortedItems = [...items].sort(
        (a, b) => (a.sort_order || 0) - (b.sort_order || 0)
      );

      // ============================================
      // ✅ مرحله ۱: همه کدها → مقدار موقت
      // ============================================
      const tempStmts = sortedItems.map((item) =>
        env.DB.prepare(
          `UPDATE base_data SET code = ? WHERE id = ?`
        ).bind(`tmp_reorder_${item.id}_${Date.now()}`, item.id)
      );
      if (tempStmts.length > 0) {
        await env.DB.batch(tempStmts);
      }

      // ============================================
      // ✅ مرحله ۲: کدهای موقت → کد نهایی
      // ============================================
      const codeStmts = [];
      for (let i = 0; i < sortedItems.length; i++) {
        const item = sortedItems[i];
        const newNum = i + 1;
        const newCode =
          parentCode + newNum.toString().padStart(childDigitCount, "0");

        codeStmts.push(
          env.DB.prepare(`UPDATE base_data SET code = ? WHERE id = ?`).bind(
            newCode,
            item.id
          )
        );
        codesUpdated++;
      }
      if (codeStmts.length > 0) {
        await env.DB.batch(codeStmts);
      }

      // ============================================
      // ✅ آپدیت economic_links برای آیتم‌های Drag شده
      // ============================================
      if (sortedItems.length > 0) {
        const ids = sortedItems.map((i) => i.id);
        const placeholders = ids.map(() => "?").join(",");

        await env.DB.prepare(
          `UPDATE economic_links 
           SET target_code = (
             SELECT code FROM base_data WHERE id = economic_links.target_id
           )
           WHERE link_type = 'goods' 
             AND target_id IN (${placeholders})`
        )
          .bind(...ids)
          .run();
      }

      // ============================================
      // ۳. بازتولید کدهای زیرمجموعه‌ها
      // ============================================
      const regenerateDescendants = async (parentId, parentCode, parentLevel) => {
        const children = await env.DB.prepare(
          `SELECT id, code FROM base_data 
           WHERE parent_id = ? AND section = 'goods' AND is_active = 1
           ORDER BY sort_order ASC, id ASC`
        )
          .bind(parentId)
          .all();

        if (!children.results || children.results.length === 0) return 0;

        const childDigitCount =
          parentLevel === 1 ? 2 : parentLevel === 2 ? 3 : 3;

        // ✅ مرحله ۱: کدهای موقت
        const tempStmts = children.results.map((child) =>
          env.DB.prepare(
            `UPDATE base_data SET code = ? WHERE id = ?`
          ).bind(`tmp_reorder_${child.id}_${Date.now()}`, child.id)
        );
        if (tempStmts.length > 0) {
          await env.DB.batch(tempStmts);
        }

        // ✅ مرحله ۲: کدهای نهایی
        const stmts = [];
        let count = 0;

        for (let i = 0; i < children.results.length; i++) {
          const child = children.results[i];
          const newNum = i + 1;
          const newCode =
            parentCode + newNum.toString().padStart(childDigitCount, "0");

          stmts.push(
            env.DB.prepare(`UPDATE base_data SET code = ? WHERE id = ?`).bind(
              newCode,
              child.id
            )
          );
          count++;

          // بازگشتی برای زیرمجموعه‌ها
          const subCount = await regenerateDescendants(
            child.id,
            newCode,
            parentLevel + 1
          );
          count += subCount;
        }

        if (stmts.length > 0) {
          await env.DB.batch(stmts);
        }

        return count;
      };

      // برای هر آیتم، زیرمجموعه‌هاش رو بازتولید کن
      for (let i = 0; i < sortedItems.length; i++) {
        const item = sortedItems[i];
        const newNum = i + 1;
        const newCode =
          parentCode + newNum.toString().padStart(childDigitCount, "0");

        const itemLevel = parentLevel + 1;
        const subCount = await regenerateDescendants(
          item.id,
          newCode,
          itemLevel
        );
        codesUpdated += subCount;
      }

      // ============================================
      // ✅ آپدیت economic_links برای همه goods (شامل زیرمجموعه‌ها)
      // ============================================
      await env.DB.prepare(
        `UPDATE economic_links 
         SET target_code = (
           SELECT code FROM base_data WHERE id = economic_links.target_id
         )
         WHERE link_type = 'goods'`
      ).run();
    }

    return new Response(
      JSON.stringify({
        success: true,
        codes_updated: codesUpdated,
        message: `ترتیب ذخیره شد${codesUpdated > 0 ? ` و ${codesUpdated} کد بازتولید شد` : ""}`,
      }),
      { status: 200, headers }
    );
  } catch (error) {
    console.error("reorder-with-codes error:", error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers,
    });
  }
}




// ============================================
// PUT: انتقال کالا به شاخه دیگر (تغییر parent_id)
// ============================================
if (
  url.pathname === "/api/base-data/move" &&
  request.method === "PUT"
) {
  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "احراز هویت لازم است" }), {
        status: 401,
        headers,
      });
    }
    const token = authHeader.replace("Bearer ", "");
    const userData = await verifyToken(token, env.JWT_SECRET);
    if (!userData || !["admin", "manager"].includes(userData.role)) {
      return new Response(JSON.stringify({ error: "دسترسی غیرمجاز" }), {
        status: 403,
        headers,
      });
    }

    const body = await request.json();
    const { node_id, new_parent_id } = body;

    if (!node_id) {
      return new Response(JSON.stringify({ error: "شناسه کالا الزامی است" }), {
        status: 400,
        headers,
      });
    }

    // ============================================
    // ۱. اطلاعات کالای مورد نظر
    // ============================================
    const node = await env.DB.prepare(
      `SELECT * FROM base_data WHERE id = ? AND section = 'goods'`
    )
      .bind(node_id)
      .first();

    if (!node) {
      return new Response(JSON.stringify({ error: "کالا یافت نشد" }), {
        status: 404,
        headers,
      });
    }

    // ============================================
    // ۲. چک: والد جدید نمی‌تونه خودش یا زیرمجموعه‌اش باشه
    // ============================================
    if (new_parent_id === node_id) {
      return new Response(
        JSON.stringify({ error: "نمی‌توانید کالا را زیر خودش قرار دهید" }),
        { status: 400, headers }
      );
    }

    // چک: آیا new_parent_id از زیرمجموعه‌های node هست؟
    const isDescendant = await env.DB.prepare(
      `WITH RECURSIVE subtree(id) AS (
        SELECT id FROM base_data WHERE id = ?
        UNION ALL
        SELECT b.id FROM base_data b
        INNER JOIN subtree s ON b.parent_id = s.id
      )
      SELECT id FROM subtree WHERE id = ?`
    )
      .bind(node_id, new_parent_id || -1)
      .first();

    if (isDescendant) {
      return new Response(
        JSON.stringify({
          error: "نمی‌توانید کالا را زیر یکی از زیرمجموعه‌های خودش قرار دهید",
        }),
        { status: 400, headers }
      );
    }

    // ============================================
    // ۳. والد جدید (اگه داده شده)
    // ============================================
    let newParentCode = "";
    let newParentLevel = 0;

    if (new_parent_id) {
      const newParent = await env.DB.prepare(
        `SELECT code, level FROM base_data WHERE id = ? AND section = 'goods'`
      )
        .bind(new_parent_id)
        .first();

      if (!newParent) {
        return new Response(JSON.stringify({ error: "والد جدید یافت نشد" }), {
          status: 404,
          headers,
        });
      }

      newParentCode = newParent.code;
      newParentLevel = newParent.level;
    }

    // ============================================
    // ۴. کد جدید برای کالا
    // ============================================
    // تعداد رقم برای سطح جدید
    const childDigitCount = newParentLevel === 0 ? 1 : newParentLevel === 1 ? 2 : 3;

    // آخرین فرزند والد جدید (برای شماره‌گذاری)
    const lastChild = await env.DB.prepare(
      `SELECT code FROM base_data 
       WHERE parent_id = ? AND section = 'goods' AND is_active = 1
       ORDER BY sort_order DESC, id DESC LIMIT 1`
    )
      .bind(new_parent_id || -1)
      .first();

    // شماره جدید = آخرین شماره + 1
    let nextNum = 1;
    if (lastChild) {
      const suffix = lastChild.code.substring(newParentCode.length);
      nextNum = parseInt(suffix, 10) + 1;
    }

    const newCode = newParentCode + nextNum.toString().padStart(childDigitCount, "0");

    // ============================================
    // ۵. محاسبه sort_order جدید (آخرین فرزند والد جدید)
    // ============================================
    const maxSort = await env.DB.prepare(
      `SELECT COALESCE(MAX(sort_order), 0) as max_sort 
       FROM base_data WHERE parent_id = ? AND section = 'goods'`
    )
      .bind(new_parent_id || -1)
      .first();

    const newSortOrder = (maxSort?.max_sort || 0) + 1;

    // ============================================
    // ۶. ذخیره تغییرات (دو مرحله‌ای برای جلوگیری از UNIQUE)
    // ============================================
    // مرحله ۱: کد موقت
    await env.DB.prepare(
      `UPDATE base_data SET code = ? WHERE id = ?`
    )
      .bind(`tmp_move_${node_id}_${Date.now()}`, node_id)
      .run();

    // مرحله ۲: آپدیت parent_id, code, level, sort_order
    const newLevel = newParentLevel + 1;
    await env.DB.prepare(
      `UPDATE base_data 
       SET parent_id = ?, code = ?, level = ?, sort_order = ?
       WHERE id = ?`
    )
      .bind(
        new_parent_id || null,
        newCode,
        newLevel,
        newSortOrder,
        node_id
      )
      .run();

    // ============================================
    // ۷. بازتولید کدهای زیرمجموعه‌ها
    // ============================================
    const regenerateDescendants = async (parentId, parentCode, parentLevel) => {
      const children = await env.DB.prepare(
        `SELECT id, code FROM base_data 
         WHERE parent_id = ? AND section = 'goods' AND is_active = 1
         ORDER BY sort_order ASC, id ASC`
      )
        .bind(parentId)
        .all();

      if (!children.results || children.results.length === 0) return 0;

      const childDigitCount =
        parentLevel === 1 ? 2 : parentLevel === 2 ? 3 : 3;

      // مرحله ۱: کدهای موقت
      const tempStmts = children.results.map((child) =>
        env.DB.prepare(`UPDATE base_data SET code = ? WHERE id = ?`).bind(
          `tmp_move_${child.id}_${Date.now()}`,
          child.id
        )
      );
      if (tempStmts.length > 0) {
        await env.DB.batch(tempStmts);
      }

      // مرحله ۲: کدهای نهایی
      const stmts = [];
      let count = 0;

      for (let i = 0; i < children.results.length; i++) {
        const child = children.results[i];
        const newNum = i + 1;
        const newCode =
          parentCode + newNum.toString().padStart(childDigitCount, "0");

        stmts.push(
          env.DB.prepare(`UPDATE base_data SET code = ? WHERE id = ?`).bind(
            newCode,
            child.id
          )
        );
        count++;

        const subCount = await regenerateDescendants(
          child.id,
          newCode,
          parentLevel + 1
        );
        count += subCount;
      }

      if (stmts.length > 0) {
        await env.DB.batch(stmts);
      }

      return count;
    };

    const descendantsCount = await regenerateDescendants(
      node_id,
      newCode,
      newLevel
    );

    // ============================================
    // ۸. آپدیت economic_links (target_code)
    // ============================================
    await env.DB.prepare(
      `UPDATE economic_links 
       SET target_code = (
         SELECT code FROM base_data WHERE id = economic_links.target_id
       )
       WHERE link_type = 'goods'`
    ).run();

    // ============================================
    // ۹. لاگ
    // ============================================
    ctx.waitUntil(
      logAction(
        env,
        request,
        { userId: userData.userId, username: userData.username },
        "goods_move",
        "base_data",
        node_id,
        {
          old_parent_id: node.parent_id,
          new_parent_id: new_parent_id || null,
          old_code: node.code,
          new_code: newCode,
          descendants_updated: descendantsCount,
        }
      )
    );

    return new Response(
      JSON.stringify({
        success: true,
        new_code: newCode,
        new_parent_id: new_parent_id || null,
        descendants_updated: descendantsCount,
        message: `کالا منتقل شد (کد جدید: ${newCode})${descendantsCount > 0 ? ` و ${descendantsCount} زیرمجموعه بازتولید شد` : ""}`,
      }),
      { status: 200, headers }
    );
  } catch (error) {
    console.error("base-data move error:", error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers,
    });
  }
}

      // Serve static files
      const staticPaths = [
        "/",
        "/login.html",
        "/dashboard.html",
        "/fiscal-years.html",
        "/economic-classifications.html",
        "/organizations.html",
        "/budget-proposals.html",
        "/reports.html",
        "/allocations.html",
        "/executions.html",
        "/users.html",
        "/revisions.html",
        "/advanced-reports.html",
        "/tafriq.html",
        "/audit-log.html",
        "/municipality-info.html",
        "/base-info.html",
        "/common.js",
        "/sidebar.js",
        "/sidebar.css",
        "/footer.js",
        "/Logo.png",
        "/strategic-plan.html",
        "/operational-classifications.html",
        "/accounting.html",
        "/budget-types.html",
        "/goods.html",
        "/persons.html",
        "/permissions.html",
        "/employee-profile.html",
        "/payroll-settings.html",
        "/payroll-calculate.html",
        "/employee-deductions.html",
        "/attendance.html",
  "/base-data-search.js",     
  "/base-data-search.css",    
  "/save-shortcut.js",
  "/d3.min.js",            // 👈 این را تغییر دهید
  "/d3-org-chart@3.js",    // 👈 این را تغییر دهید
  "/d3-flextree.js",



      ];

      if (staticPaths.includes(url.pathname)) {
        return await env.ASSETS.fetch(request);
      }

      return new Response(JSON.stringify({ error: "مسیر پیدا نشد" }), {
        status: 404,
        headers,
      });
    } catch (error) {
      console.error("Error:", error);
      return new Response(JSON.stringify({ error: "خطای داخلی سرور" }), {
        status: 500,
        headers,
      });
    }
  },
};
