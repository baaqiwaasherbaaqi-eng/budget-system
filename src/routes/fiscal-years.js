// ============================================
// Routes: Fiscal Years
// ============================================

import { toEnglishNumbers } from "../utils/numbers.js";
import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handleFiscalYears(request, env, ctx, url) {
  // GET: لیست سال‌های مالی
  if (url.pathname === "/api/fiscal-years" && request.method === "GET") {
    const years = await env.DB.prepare(
      "SELECT * FROM fiscal_years ORDER BY year DESC"
    ).all();
    return jsonOk(years.results);
  }

  // POST: ساخت سال مالی جدید
  if (url.pathname === "/api/fiscal-years" && request.method === "POST") {
    const body = await request.json();
    const year = parseInt(toEnglishNumbers(body.year.toString()));
    const start_date = toEnglishNumbers(body.start_date);
    const end_date = toEnglishNumbers(body.end_date);

    if (!year || !start_date || !end_date) {
      return jsonError("همه فیلدها الزامی است", 400);
    }

    try {
      const result = await env.DB.prepare(
        "INSERT INTO fiscal_years (year, start_date, end_date) VALUES (?, ?, ?)"
      )
        .bind(year, start_date, end_date)
        .run();

      return jsonOk({ success: true, id: result.meta.last_row_id }, 201);
    } catch (error) {
      return jsonError("این سال قبلاً ثبت شده", 400);
    }
  }

  // PUT: فعال کردن سال مالی
  if (
    url.pathname === "/api/fiscal-years/activate" &&
    request.method === "PUT"
  ) {
    const body = await request.json();
    const year = parseInt(toEnglishNumbers(body.year.toString()));

    console.log("Activating year:", year);

    await env.DB.prepare("UPDATE fiscal_years SET is_active = 0").run();

    await env.DB.prepare(
      "UPDATE fiscal_years SET is_active = 1, status = ? WHERE year = ?"
    )
      .bind("active", year)
      .run();

    return jsonOk({ success: true });
  }

  // PUT: ویرایش سال مالی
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
        return jsonError("تاریخ‌ها الزامی است", 400);
      }

      const result = await env.DB.prepare(
        "UPDATE fiscal_years SET start_date = ?, end_date = ? WHERE year = ?"
      )
        .bind(start_date, end_date, year)
        .run();

      console.log("Update result:", JSON.stringify(result));

      return jsonOk({ success: true, changes: result.meta.changes });
    } catch (error) {
      console.error("Edit year error:", error.message);
      return jsonError(error.message, 500);
    }
  }

  // PUT: بستن سال مالی
  if (url.pathname === "/api/fiscal-years/close" && request.method === "PUT") {
    const auth = await requireAuth(request, env, ["admin"]);
    if (!auth.ok) return auth.response;

    const { year } = await request.json();

    await env.DB.prepare(
      `UPDATE fiscal_years SET status = 'closed' WHERE year = ?`
    )
      .bind(year)
      .run();

    return jsonOk({ success: true });
  }

  // DELETE: حذف سال مالی
  if (
    url.pathname.startsWith("/api/fiscal-years/") &&
    request.method === "DELETE"
  ) {
    const rawYear = decodeURIComponent(url.pathname.split("/").pop());
    const year = parseInt(toEnglishNumbers(rawYear));

    await env.DB.prepare("DELETE FROM fiscal_years WHERE year = ?")
      .bind(year)
      .run();

    return jsonOk({ success: true });
  }

  return null;
}