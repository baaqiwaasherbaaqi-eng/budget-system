// ============================================
// Routes: Allocations + Executions (تخصیص + تامین اعتبار)
// ============================================

import { logAction } from "../middleware/logger.js";
import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handleAllocations(request, env, ctx, url) {
  // ============================================
  // GET: لیست تخصیص‌ها
  // ============================================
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

    const items = await env.DB.prepare(query).bind(...params).all();
    return jsonOk(items.results);
  }

  // ============================================
  // POST: ثبت تخصیص جدید
  // ============================================
  if (url.pathname === "/api/allocations" && request.method === "POST") {
    const {
      approved_budget_id,
      organization_id,
      amount,
      percentage,
      allocation_date,
    } = await request.json();

    if (!approved_budget_id || !organization_id || !amount) {
      return jsonError("همه فیلدهای الزامی را پر کنید", 400);
    }

    // بررسی سقف بودجه
    const budget = await env.DB.prepare(
      "SELECT amount FROM budget_proposals WHERE id = ?"
    )
      .bind(approved_budget_id)
      .first();

    if (!budget) {
      return jsonError("بودجه یافت نشد", 404);
    }

    // جمع تخصیص‌های قبلی
    const previousAllocations = await env.DB.prepare(
      "SELECT SUM(amount) as total FROM budget_allocations WHERE approved_budget_id = ?"
    )
      .bind(approved_budget_id)
      .first();

    const totalAllocated =
      (previousAllocations.total || 0) + parseFloat(amount);

    if (totalAllocated > budget.amount) {
      return jsonError(
        `مجموع تخصیص (${totalAllocated}) از سقف بودجه (${budget.amount}) بیشتر است`,
        400
      );
    }

    try {
      const result = await env.DB.prepare(
        `INSERT INTO budget_allocations 
        (approved_budget_id, organization_id, amount, percentage, allocation_date)
        VALUES (?, ?, ?, ?, ?)`
      )
        .bind(
          approved_budget_id,
          organization_id,
          amount,
          percentage || null,
          allocation_date || null
        )
        .run();

      ctx.waitUntil(
        logAction(
          env,
          request,
          null,
          "allocation_created",
          "budget_allocation",
          result.meta.last_row_id,
          { amount: amount, organization_id: organization_id }
        )
      );

      return jsonOk({ success: true, id: result.meta.last_row_id }, 201);
    } catch (error) {
      return jsonError("خطا در ثبت: " + error.message, 400);
    }
  }

  // ============================================
  // DELETE: حذف تخصیص
  // ============================================
  if (
    url.pathname.startsWith("/api/allocations/") &&
    request.method === "DELETE" &&
    !url.pathname.includes("/balance/")
  ) {
    const id = url.pathname.split("/").pop();

    await env.DB.prepare("DELETE FROM budget_allocations WHERE id = ?")
      .bind(id)
      .run();

    return jsonOk({ success: true });
  }

  // ============================================
  // GET: مانده تخصیص
  // ============================================
  if (
    url.pathname.startsWith("/api/allocations/balance/") &&
    request.method === "GET"
  ) {
    const allocationId = url.pathname.split("/").pop();

    const allocation = await env.DB.prepare(
      "SELECT amount FROM budget_allocations WHERE id = ?"
    )
      .bind(allocationId)
      .first();

    if (!allocation) {
      return jsonError("تخصیص یافت نشد", 404);
    }

    const executed = await env.DB.prepare(
      "SELECT SUM(amount) as total FROM budget_executions WHERE allocation_id = ?"
    )
      .bind(allocationId)
      .first();

    const totalExecuted = executed.total || 0;
    const remaining = allocation.amount - totalExecuted;

    return jsonOk({
      total: allocation.amount,
      executed: totalExecuted,
      remaining: remaining,
    });
  }

  // ============================================
  // GET: لیست اجراها
  // ============================================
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

    const items = await env.DB.prepare(query).bind(...params).all();
    return jsonOk(items.results);
  }

  // ============================================
  // POST: ثبت تامین اعتبار جدید
  // ============================================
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
      return jsonError("همه فیلدهای الزامی را پر کنید", 400);
    }

    const allocation = await env.DB.prepare(
      "SELECT amount FROM budget_allocations WHERE id = ?"
    )
      .bind(allocation_id)
      .first();

    if (!allocation) {
      return jsonError("تخصیص یافت نشد", 404);
    }

    const previousExecutions = await env.DB.prepare(
      "SELECT SUM(amount) as total FROM budget_executions WHERE allocation_id = ?"
    )
      .bind(allocation_id)
      .first();

    const totalExecuted =
      (previousExecutions.total || 0) + parseFloat(amount);

    if (totalExecuted > allocation.amount) {
      const remaining = allocation.amount - (previousExecutions.total || 0);
      return jsonError(
        `مبلغ درخواستی از مانده تخصیص بیشتر است. مانده: ${remaining} ریال`,
        400
      );
    }

    const auth = await requireAuth(request, env);
    if (!auth.ok) return auth.response;

    try {
      const result = await env.DB.prepare(
        `INSERT INTO budget_executions 
        (allocation_id, technical_code, amount, description, execution_date, accounting_doc_no)
        VALUES (?, ?, ?, ?, ?, ?)`
      )
        .bind(
          allocation_id,
          technical_code,
          amount,
          description || null,
          execution_date || null,
          accounting_doc_no || null
        )
        .run();

      return jsonOk({ success: true, id: result.meta.last_row_id }, 201);
    } catch (error) {
      return jsonError("خطا در ثبت: " + error.message, 400);
    }
  }

  // ============================================
  // DELETE: حذف اجرا
  // ============================================
  if (
    url.pathname.startsWith("/api/executions/") &&
    request.method === "DELETE"
  ) {
    const id = url.pathname.split("/").pop();

    await env.DB.prepare("DELETE FROM budget_executions WHERE id = ?")
      .bind(id)
      .run();

    return jsonOk({ success: true });
  }

  return null;
}