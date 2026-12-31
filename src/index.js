// ============================================
// Entry Point — Router اصلی
// ============================================

import { corsHeaders, handleOptions } from "./middleware/cors.js";
import { toShamsi } from "./date.js";

// Routes
import { handleAuth } from "./routes/auth.js";
import { handleFiscalYears } from "./routes/fiscal-years.js";
import { handlePersons } from "./routes/persons.js";
import { handlePersonImport } from "./routes/person-import.js";
import { handlePersonTypes } from "./routes/person-types.js";
import { handlePersonOrganizations } from "./routes/person-organizations.js";
import { handlePersonUsers } from "./routes/person-users.js";
import { handleBudgetLines } from "./routes/budget-lines.js";
import { handleEconomic } from "./routes/economic.js";
import { handleOrganizations } from "./routes/organizations.js";
import { handleBudgetProposals } from "./routes/budget-proposals.js";
import { handleAllocations } from "./routes/allocations.js";
import { handleReports } from "./routes/reports.js";
import { handleNeighborhoods } from "./routes/neighborhoods.js";
import { handleGoods } from "./routes/goods.js";
import { handlePermissions } from "./routes/permissions.js";
import { handleEmployees } from "./routes/employees.js";
import { handleDependents } from "./routes/dependents.js";
import { handleDecrees } from "./routes/decrees.js";
import { handleSignatures } from "./routes/signatures.js";
import { handlePayroll } from "./routes/payroll/index.js";
import { handleCouncilMembers } from "./routes/council-members.js";
import { handleUsers } from "./routes/users.js";
import { handleRevisions } from "./routes/revisions.js";
import { handleAuditLog } from "./routes/audit-log.js";
import { handleBaseData } from "./routes/base-data/index.js";
import { handleOperational } from "./routes/operational.js";
import { handleLoans } from "./routes/payroll/loans.js";
import { handleDeductions } from "./routes/payroll/deductions.js";
import { handleRealEstate } from "./routes/real-estate.js";
import { handleAcquisition } from "./routes/acquisition.js";
import { handleOfficialExperts } from "./routes/official-experts.js";

// ============================================
// ترتیب مهمه! route های خاص‌تر اول
// ============================================
const routes = [
  // Auth + Test
  { prefix: "/api/login", handler: handleAuth },
  { prefix: "/api/hello", handler: handleAuth },
  { prefix: "/api/test-db", handler: handleAuth },

  // Fiscal Years
  { prefix: "/api/fiscal-years", handler: handleFiscalYears },

  // Persons — خاص‌تر اول
  { prefix: "/api/persons/import", handler: handlePersonImport },
  { prefix: "/api/persons", handler: handlePersonUsers },
  { prefix: "/api/persons", handler: handlePersonOrganizations },
  { prefix: "/api/persons", handler: handlePersons },

  // Person Types
  { prefix: "/api/person-types", handler: handlePersonTypes },

  // Person Organizations
  { prefix: "/api/person-organizations", handler: handlePersonOrganizations },

  // Budget Lines
  { prefix: "/api/budget-lines", handler: handleBudgetLines },

  // Economic
  { prefix: "/api/economic", handler: handleEconomic },

  // Organizations
  { prefix: "/api/organizations", handler: handleOrganizations },
  { prefix: "/api/org-positions", handler: handleOrganizations },

  // Budget Proposals
  { prefix: "/api/budget-proposals", handler: handleBudgetProposals },
  { prefix: "/api/approval-history", handler: handleBudgetProposals },

  // Allocations
  { prefix: "/api/allocations", handler: handleAllocations },
  { prefix: "/api/executions", handler: handleAllocations },

  // Reports
  { prefix: "/api/reports", handler: handleReports },

  // Neighborhoods
  { prefix: "/api/neighborhoods", handler: handleNeighborhoods },

  // Goods
  { prefix: "/api/goods", handler: handleGoods },

  // Permissions
  { prefix: "/api/permissions", handler: handlePermissions },
  { prefix: "/api/me", handler: handlePermissions },

  // Employees — خاص‌تر اول
  { prefix: "/api/employees", handler: handleDecrees },
  { prefix: "/api/employees", handler: handleDependents },
  { prefix: "/api/employees", handler: handleEmployees },

  // Dependents
  { prefix: "/api/dependents", handler: handleDependents },

  // Decrees
  { prefix: "/api/decrees", handler: handleDecrees },
  { prefix: "/api/decree-items", handler: handleDecrees },

  // Signatures
  { prefix: "/api/signatures", handler: handleSignatures },

  // Payroll — خاص‌تر اول
  { prefix: "/api/employees", handler: handleLoans },
  { prefix: "/api/employees", handler: handleDeductions },
  { prefix: "/api/payroll", handler: handlePayroll },

  // Council Members
  { prefix: "/api/council-members", handler: handleCouncilMembers },

  // Users
  { prefix: "/api/users", handler: handleUsers },

  // Revisions
  { prefix: "/api/revisions", handler: handleRevisions },

  // Audit Log + Municipality Info
  { prefix: "/api/audit-log", handler: handleAuditLog },
  { prefix: "/api/municipality-info", handler: handleAuditLog },

  // Operational
  { prefix: "/api/operational", handler: handleOperational },

  // Real Estate
  { prefix: "/api/real-estate", handler: handleRealEstate },

  // Acquisition
  { prefix: "/api/acquisition", handler: handleAcquisition },

  // Official Experts
  { prefix: "/api/official-experts", handler: handleOfficialExperts },

  // Base Data (آخر — چون prefix عمومی)
  { prefix: "/api/base-data", handler: handleBaseData },
];

// ============================================
// مسیرهای استاتیک
// ============================================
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
  "/d3.min.js",
  "/d3-org-chart@3.js",
  "/d3-flextree.js",
  "/real-estate.html",
  "/acquisition.html",
  "/acquisition-detail.html",
  "/inbox.html",
  "/official-experts.html",
  "/acquisition-detail-negotiation.js",
  "/acquisition-detail-mayor.js",
  "/acquisition-detail-council.js",
  "/acquisition-detail-council-vote.js",
  "/acquisition-detail-governor.js",
  "/acquisition-detail-auto-approve.js",
  "/acquisition-detail-execution.js",
  "/acquisition-detail-expert.js",
  "/acquisition-detail-invite.js",
  "/acquisition-detail-sms.js",
];

// ============================================
// Export default
// ============================================
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    console.log("REQ:", request.method, url.pathname);

    // هدایت ریشه به صفحه لاگین
    if (url.pathname === "/" || url.pathname === "") {
      return Response.redirect(url.origin + "/login", 302);
    }

    // CORS preflight
    if (request.method === "OPTIONS") {
      return handleOptions();
    }

    try {
      // ============================================
      // ۱. Route handlers (به ترتیب اولویت)
      // ============================================
      for (const r of routes) {
        if (url.pathname.startsWith(r.prefix)) {
          const res = await r.handler(request, env, ctx, url);
          if (res) return res;
        }
      }

      // ============================================
      // ۲. Static files
      // ============================================
      if (staticPaths.includes(url.pathname)) {
        return await env.ASSETS.fetch(request);
      }

      // ============================================
      // ۳. 404
      // ============================================
      return new Response(JSON.stringify({ error: "مسیر پیدا نشد" }), {
        status: 404,
        headers: corsHeaders,
      });
    } catch (error) {
      console.error("Error:", error);
      return new Response(JSON.stringify({ error: "خطای داخلی سرور" }), {
        status: 500,
        headers: corsHeaders,
      });
    }
  },

  // ============================================
  // ✅ جدید: Cron Trigger — تصویب خودکار (مرحله ۹)
  // ============================================
  async scheduled(event, env, ctx) {
    console.log("⏰ Cron Trigger started:", event.cron);

    try {
      const todayShamsi = toShamsi(new Date());

      // پیدا کردن پرونده‌های مرحله ۸ که مهلتشون گذشته
      const expiredCases = await env.DB.prepare(
        `SELECT id, property_title, deadline_shamsi 
         FROM acquisition_cases 
         WHERE current_stage = 8 
           AND current_status = 'pending'
           AND deadline_shamsi IS NOT NULL
           AND deadline_shamsi < ?`
      )
        .bind(todayShamsi)
        .all();

      console.log(`📋 Found ${expiredCases.results.length} expired cases`);

      for (const caseData of expiredCases.results) {
        try {
          const nowShamsi = toShamsi(new Date());

          // ۱. به‌روزرسانی → مرحله ۹ (تصویب خودکار)
          await env.DB.prepare(
            `UPDATE acquisition_cases SET
              current_stage = 9,
              current_status = 'auto_approved',
              current_assignee_role = 'mayor',
              updated_at_shamsi = ?
             WHERE id = ?`
          )
            .bind(nowShamsi, caseData.id)
            .run();

          // ۲. ثبت امضای خودکار
          await env.DB.prepare(
            `INSERT INTO acquisition_signatures
             (case_id, stage, signer_type, signer_name, is_approved, signed_at_shamsi)
             VALUES (?, 8, 'governor_auto', 'تصویب خودکار (مهلت ۱۵ روز)', 1, ?)`
          )
            .bind(caseData.id, nowShamsi)
            .run();

          // ۳. ثبت در گردش کار
          await env.DB.prepare(
            `INSERT INTO acquisition_workflow
             (case_id, stage, action, actor_user_id, actor_role, actor_name, details, created_at_shamsi)
             VALUES (?, 8, 'auto_approved', NULL, 'system', 'سیستم', ?, ?)`
          )
            .bind(
              caseData.id,
              JSON.stringify({
                property_title: caseData.property_title,
                deadline_shamsi: caseData.deadline_shamsi,
                auto_approved_at: nowShamsi,
                reason: "مهلت ۱۵ روزه هیئت تطبیق بدون تصمیم سپری شد",
              }),
              nowShamsi
            )
            .run();

          console.log(`✅ Auto-approved case #${caseData.id} (${caseData.property_title})`);
        } catch (caseError) {
          console.error(`❌ Error auto-approving case #${caseData.id}:`, caseError);
        }
      }

      console.log("⏰ Cron Trigger completed");
    } catch (error) {
      console.error("⏰ Cron Trigger error:", error);
    }
  },
};