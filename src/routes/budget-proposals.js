// ============================================
// Routes: Budget Proposals + Approval History
// ============================================

import { toShamsi } from "../date.js";
import { logAction } from "../middleware/logger.js";
import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handleBudgetProposals(request, env, ctx, url) {
  // ============================================
  // GET: لیست بودجه‌ها
  // ============================================
  if (url.pathname === "/api/budget-proposals" && request.method === "GET") {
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

    const items = await env.DB.prepare(query).bind(...params).all();
    return jsonOk(items.results);
  }

  // ============================================
  // POST: ثبت بودجه جدید
  // ============================================
  if (url.pathname === "/api/budget-proposals" && request.method === "POST") {
    const auth = await requireAuth(request, env);
    if (!auth.ok) return auth.response;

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
      return jsonError("همه فیلدهای الزامی را پر کنید", 400);
    }

    // اعتبارسنجی
    const org = await env.DB.prepare(
      "SELECT id FROM base_data WHERE id = ? AND section = 'organization'"
    )
      .bind(organization_id)
      .first();

    if (!org) {
      return jsonError("سازمان انتخاب شده معتبر نیست", 400);
    }

    const econ = await env.DB.prepare(
      "SELECT id FROM base_data WHERE id = ? AND section = 'economic'"
    )
      .bind(economic_class_id)
      .first();

    if (!econ) {
      return jsonError("طبقه‌بندی اقتصادی انتخاب شده معتبر نیست", 400);
    }

    try {
      const nowShamsi = toShamsi(new Date());

      const result = await env.DB.prepare(
        `INSERT INTO budget_proposals 
        (fiscal_year_id, organization_id, economic_class_id, title, amount, description, proposed_by, created_at_shamsi)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          fiscal_year_id,
          organization_id,
          economic_class_id,
          title,
          amount,
          description || null,
          auth.userData.userId,
          nowShamsi
        )
        .run();

      return jsonOk({ success: true, id: result.meta.last_row_id }, 201);
    } catch (error) {
      console.error("Budget proposal POST error:", error);
      return jsonError("خطا در ثبت: " + error.message, 400);
    }
  }

  // ============================================
  // PUT: تغییر وضعیت بودجه
  // ============================================
  if (
    url.pathname === "/api/budget-proposals/change-status" &&
    request.method === "PUT"
  ) {
    const auth = await requireAuth(request, env);
    if (!auth.ok) return auth.response;

    const { id, new_status, comment } = await request.json();

    if (!id || !new_status) {
      return jsonError("اطلاعات ناقص", 400);
    }

    const current = await env.DB.prepare(
      "SELECT status FROM budget_proposals WHERE id = ?"
    )
      .bind(id)
      .first();

    if (!current) {
      return jsonError("بودجه یافت نشد", 404);
    }

    // BUG FIX: تکرار کد حذف شد
    if (current.status === new_status) {
      return jsonError("این بودجه در حال حاضر در این وضعیت است", 400);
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

    if (auth.userData.role !== "admin") {
      const allowedRoles = statusPermissions[new_status] || [];
      if (!allowedRoles.includes(auth.userData.role)) {
        return jsonError("شما دسترسی این تغییر وضعیت را ندارید", 403);
      }
    }

    // ثبت در تاریخچه
    try {
      await env.DB.prepare(
        `INSERT INTO approval_history 
        (budget_proposal_id, from_status, to_status, action_by, comment)
        VALUES (?, ?, ?, ?, ?)`
      )
        .bind(
          id,
          current.status,
          new_status,
          auth.userData.userId,
          comment || null
        )
        .run();
    } catch (historyError) {
      return jsonError("خطا در ثبت تاریخچه: " + historyError.message, 500);
    }

    // آپدیت وضعیت
    await env.DB.prepare(
      "UPDATE budget_proposals SET status = ? WHERE id = ?"
    )
      .bind(new_status, id)
      .run();

    ctx.waitUntil(
      logAction(
        env,
        request,
        auth.userData,
        "budget_status_changed",
        "budget_proposal",
        id,
        { from: current.status, to: new_status, comment: comment }
      )
    );

    return jsonOk({ success: true });
  }

  // ============================================
  // DELETE: حذف بودجه
  // ============================================
  if (
    url.pathname.startsWith("/api/budget-proposals/") &&
    request.method === "DELETE" &&
    !url.pathname.includes("/change-status")
  ) {
    const id = url.pathname.split("/").pop();

    await env.DB.prepare("DELETE FROM budget_proposals WHERE id = ?")
      .bind(id)
      .run();

    return jsonOk({ success: true });
  }

  // ============================================
  // GET: تاریخچه تأیید یک بودجه
  // ============================================
  if (
    url.pathname.startsWith("/api/approval-history/") &&
    request.method === "GET"
  ) {
    const budgetId = url.pathname.split("/").pop();

    const history = await env.DB.prepare(
      `SELECT ah.*, u.full_name as action_by_name
       FROM approval_history ah
       LEFT JOIN users u ON ah.action_by = u.id
       WHERE ah.budget_proposal_id = ?
       ORDER BY ah.action_at DESC`
    )
      .bind(budgetId)
      .all();

    return jsonOk(history.results);
  }

  return null;
}