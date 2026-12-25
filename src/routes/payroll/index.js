// ============================================
// Router داخلی Payroll
// ============================================

import { handlePayrollSettings } from "./settings.js";
import { handlePayrollItems } from "./items.js";
import { handlePayrollCalculations } from "./calculations.js";
import { handleLoans } from "./loans.js";
import { handleDeductions } from "./deductions.js";
import { handleAttendance } from "./attendance.js";

export async function handlePayroll(request, env, ctx, url) {
  // Settings
  if (url.pathname.startsWith("/api/payroll-settings")) {
    return handlePayrollSettings(request, env, ctx, url);
  }

  // Items
  if (url.pathname.startsWith("/api/payroll-items")) {
    return handlePayrollItems(request, env, ctx, url);
  }

  // Calculations
  if (url.pathname.startsWith("/api/payroll-calculations")) {
    return handlePayrollCalculations(request, env, ctx, url);
  }

  // Loans
  if (
    url.pathname.startsWith("/api/loans") ||
    url.pathname.match(/^\/api\/employees\/\d+\/loans/)
  ) {
    return handleLoans(request, env, ctx, url);
  }

  // Deductions
  if (
    url.pathname === "/api/deduction-types" ||
    url.pathname.match(/^\/api\/employees\/\d+\/deductions/) ||
    url.pathname.match(/^\/api\/employee-deductions\/\d+/)
  ) {
    return handleDeductions(request, env, ctx, url);
  }

  // Attendance
  if (url.pathname.startsWith("/api/attendance")) {
    return handleAttendance(request, env, ctx, url);
  }

  return null;
}