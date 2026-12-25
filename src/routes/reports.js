// ============================================
// Routes: Reports (گزارشات)
// ============================================

import { requireAuth, jsonOk, jsonError } from "../utils/auth-guard.js";

export async function handleReports(request, env, ctx, url) {
  // ============================================
  // GET: گزارش خلاصه بودجه
  // ============================================
  if (url.pathname === "/api/reports/summary" && request.method === "GET") {
    const fiscalYearId = url.searchParams.get("fiscal_year_id");

    if (!fiscalYearId) {
      return jsonError("سال مالی الزامی است", 400);
    }

    const byStatus = await env.DB.prepare(
      `SELECT status, COUNT(*) as count, SUM(amount) as total
       FROM budget_proposals
       WHERE fiscal_year_id = ?
       GROUP BY status`
    )
      .bind(fiscalYearId)
      .all();

    const byOrganization = await env.DB.prepare(
      `SELECT o.name as organization_name, COUNT(*) as count, SUM(bp.amount) as total
       FROM budget_proposals bp
       LEFT JOIN organizations o ON bp.organization_id = o.id
       WHERE bp.fiscal_year_id = ?
       GROUP BY bp.organization_id
       ORDER BY total DESC`
    )
      .bind(fiscalYearId)
      .all();

    const byType = await env.DB.prepare(
      `SELECT ec.type, COUNT(*) as count, SUM(bp.amount) as total
       FROM budget_proposals bp
       LEFT JOIN economic_classifications ec ON bp.economic_class_id = ec.id
       WHERE bp.fiscal_year_id = ?
       GROUP BY ec.type`
    )
      .bind(fiscalYearId)
      .all();

    const total = await env.DB.prepare(
      `SELECT SUM(amount) as total_amount, COUNT(*) as total_count
       FROM budget_proposals
       WHERE fiscal_year_id = ?`
    )
      .bind(fiscalYearId)
      .first();

    return jsonOk({
      total: total,
      byStatus: byStatus.results,
      byOrganization: byOrganization.results,
      byType: byType.results,
    });
  }

  // ============================================
  // GET: گزارش تفصیلی
  // ============================================
  if (url.pathname === "/api/reports/detailed" && request.method === "GET") {
    const fiscalYearId = url.searchParams.get("fiscal_year_id");

    if (!fiscalYearId) {
      return jsonError("سال مالی الزامی است", 400);
    }

    const items = await env.DB.prepare(
      `SELECT bp.*, 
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
      ORDER BY bp.created_at DESC`
    )
      .bind(fiscalYearId)
      .all();

    return jsonOk(items.results);
  }

  // ============================================
  // GET: گزارش مبسوط
  // ============================================
  if (
    url.pathname === "/api/reports/detailed-form" &&
    request.method === "GET"
  ) {
    const fiscalYearId = url.searchParams.get("fiscal_year_id");

    if (!fiscalYearId) {
      return jsonError("سال مالی الزامی است", 400);
    }

    const fiscalYear = await env.DB.prepare(
      "SELECT * FROM fiscal_years WHERE id = ?"
    )
      .bind(fiscalYearId)
      .first();

    const byType = await env.DB.prepare(
      `SELECT ec.type, SUM(bp.amount) as total
       FROM budget_proposals bp
       LEFT JOIN economic_classifications ec ON bp.economic_class_id = ec.id
       WHERE bp.fiscal_year_id = ? AND bp.status = 'approved'
       GROUP BY ec.type`
    )
      .bind(fiscalYearId)
      .all();

    const byMainCode = await env.DB.prepare(
      `SELECT ec.main_code, ec.chapter_code, ec.sub_code, ec.title, 
              ec.type, SUM(bp.amount) as total
       FROM budget_proposals bp
       LEFT JOIN economic_classifications ec ON bp.economic_class_id = ec.id
       WHERE bp.fiscal_year_id = ? AND bp.status = 'approved'
       GROUP BY ec.sub_code
       ORDER BY ec.main_code, ec.chapter_code, ec.sub_code`
    )
      .bind(fiscalYearId)
      .all();

    const byOrganization = await env.DB.prepare(
      `SELECT o.name as organization_name, 
              SUM(bp.amount) as total,
              COUNT(*) as count
       FROM budget_proposals bp
       LEFT JOIN organizations o ON bp.organization_id = o.id
       WHERE bp.fiscal_year_id = ? AND bp.status = 'approved'
       GROUP BY bp.organization_id
       ORDER BY total DESC`
    )
      .bind(fiscalYearId)
      .all();

    const grandTotal = await env.DB.prepare(
      `SELECT SUM(amount) as total, COUNT(*) as count
       FROM budget_proposals
       WHERE fiscal_year_id = ? AND status = 'approved'`
    )
      .bind(fiscalYearId)
      .first();

    return jsonOk({
      fiscalYear,
      byType: byType.results,
      byMainCode: byMainCode.results,
      byOrganization: byOrganization.results,
      grandTotal,
    });
  }

  // ============================================
  // GET: گزارش پروژه‌ها
  // ============================================
  if (url.pathname === "/api/reports/projects" && request.method === "GET") {
    const fiscalYearId = url.searchParams.get("fiscal_year_id");

    if (!fiscalYearId) {
      return jsonError("سال مالی الزامی است", 400);
    }

    const projects = await env.DB.prepare(
      `SELECT bp.*, 
             o.name as organization_name,
             ec.title as economic_title,
             ec.sub_code as economic_sub_code,
             ec.type as economic_type
      FROM budget_proposals bp
      LEFT JOIN organizations o ON bp.organization_id = o.id
      LEFT JOIN economic_classifications ec ON bp.economic_class_id = ec.id
      WHERE bp.fiscal_year_id = ? AND bp.status = 'approved'
      ORDER BY bp.amount DESC`
    )
      .bind(fiscalYearId)
      .all();

    return jsonOk(projects.results);
  }

  // ============================================
  // GET: گزارش مقایسه‌ای
  // ============================================
  if (
    url.pathname === "/api/reports/comparison" &&
    request.method === "GET"
  ) {
    const fiscalYear1 = url.searchParams.get("year1");
    const fiscalYear2 = url.searchParams.get("year2");

    if (!fiscalYear1 || !fiscalYear2) {
      return jsonError("دو سال مالی الزامی است", 400);
    }

    const year1Total = await env.DB.prepare(
      `SELECT SUM(amount) as total, COUNT(*) as count
       FROM budget_proposals
       WHERE fiscal_year_id = ? AND status = 'approved'`
    )
      .bind(fiscalYear1)
      .first();

    const year2Total = await env.DB.prepare(
      `SELECT SUM(amount) as total, COUNT(*) as count
       FROM budget_proposals
       WHERE fiscal_year_id = ? AND status = 'approved'`
    )
      .bind(fiscalYear2)
      .first();

    const year1Details = await env.DB.prepare(
      `SELECT ec.sub_code, ec.title, SUM(bp.amount) as total
       FROM budget_proposals bp
       LEFT JOIN economic_classifications ec ON bp.economic_class_id = ec.id
       WHERE bp.fiscal_year_id = ? AND bp.status = 'approved'
       GROUP BY ec.sub_code
       ORDER BY ec.sub_code`
    )
      .bind(fiscalYear1)
      .all();

    const year2Details = await env.DB.prepare(
      `SELECT ec.sub_code, ec.title, SUM(bp.amount) as total
       FROM budget_proposals bp
       LEFT JOIN economic_classifications ec ON bp.economic_class_id = ec.id
       WHERE bp.fiscal_year_id = ? AND bp.status = 'approved'
       GROUP BY ec.sub_code
       ORDER BY ec.sub_code`
    )
      .bind(fiscalYear2)
      .all();

    return jsonOk({
      year1: { total: year1Total, details: year1Details.results },
      year2: { total: year2Total, details: year2Details.results },
    });
  }

  // ============================================
  // GET: گزارش تفریغ بودجه
  // ============================================
  if (url.pathname === "/api/reports/tafriq" && request.method === "GET") {
    const fiscalYearId = url.searchParams.get("fiscal_year_id");

    if (!fiscalYearId) {
      return jsonError("سال مالی الزامی است", 400);
    }

    const budgets = await env.DB.prepare(
      `SELECT bp.id, bp.title, bp.amount as approved_amount,
             o.name as organization_name,
             ec.sub_code, ec.title as economic_title, ec.type as economic_type
      FROM budget_proposals bp
      LEFT JOIN organizations o ON bp.organization_id = o.id
      LEFT JOIN economic_classifications ec ON bp.economic_class_id = ec.id
      WHERE bp.fiscal_year_id = ? AND bp.status = 'approved'
      ORDER BY bp.id`
    )
      .bind(fiscalYearId)
      .all();

    const details = [];
    let totalApproved = 0;
    let totalAllocated = 0;
    let totalExecuted = 0;

    for (const budget of budgets.results) {
      const allocation = await env.DB.prepare(
        `SELECT SUM(amount) as total FROM budget_allocations
         WHERE approved_budget_id = ?`
      )
        .bind(budget.id)
        .first();

      const allocatedAmount = allocation.total || 0;

      const execution = await env.DB.prepare(
        `SELECT SUM(be.amount) as total 
         FROM budget_executions be
         LEFT JOIN budget_allocations ba ON be.allocation_id = ba.id
         WHERE ba.approved_budget_id = ?`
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

    return jsonOk({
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
    });
  }

  return null;
}