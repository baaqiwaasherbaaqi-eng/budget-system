// ============================================
// Loans (وام‌ها)
// ============================================

import { toShamsi } from "../../date.js";
import { requireAuth, jsonOk, jsonError } from "../../utils/auth-guard.js";

export async function handleLoans(request, env, ctx, url) {
  // GET: لیست وام‌های یک کارمند
  if (
    url.pathname.match(/^\/api\/employees\/\d+\/loans$/) &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const personId = url.pathname.split("/")[3];

      const loans = await env.DB.prepare(
        `SELECT * FROM loans WHERE employee_person_id = ? ORDER BY id DESC`
      )
        .bind(personId)
        .all();

      return jsonOk(loans.results);
    } catch (error) {
      console.error("Loans GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // GET: یک وام خاص
  if (
    url.pathname.match(/^\/api\/loans\/\d+$/) &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const loanId = url.pathname.split("/").pop();

      const loan = await env.DB.prepare(`SELECT * FROM loans WHERE id = ?`)
        .bind(loanId)
        .first();

      if (!loan) {
        return jsonError("وام یافت نشد", 404);
      }

      const payments = await env.DB.prepare(
        `SELECT * FROM loan_payments WHERE loan_id = ? ORDER BY installment_number`
      )
        .bind(loanId)
        .all();

      return jsonOk({
        loan: loan,
        payments: payments.results,
      });
    } catch (error) {
      console.error("Loan GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // POST: افزودن/ویرایش وام
  if (
    url.pathname.match(/^\/api\/employees\/\d+\/loans$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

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
        return jsonError("مبلغ کل و تعداد اقساط الزامی است", 400);
      }

      const nowShamsi = toShamsi(new Date());
      const installmentAmt =
        installment_amount || Math.round(total_amount / installments_count);
      const remaining = total_amount;

      if (id) {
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
          WHERE id = ? AND employee_person_id = ?`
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
            personId
          )
          .run();

        return jsonOk({ success: true, id: id });
      } else {
        const result = await env.DB.prepare(
          `INSERT INTO loans 
           (employee_person_id, loan_type, lender_name, loan_number,
            total_amount, paid_amount, remaining_amount,
            installments_count, installment_amount, paid_installments,
            start_date_shamsi, end_date_shamsi, first_installment_shamsi,
            status, notes, created_at_shamsi, updated_at_shamsi)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, 0, ?, ?, ?, 'active', ?, ?, ?)`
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
            nowShamsi
          )
          .run();

        return jsonOk({ success: true, id: result.meta.last_row_id }, 201);
      }
    } catch (error) {
      console.error("Loan POST error:", error);
      return jsonError(error.message, 500);
    }
  }

  // DELETE: حذف وام
  if (
    url.pathname.match(/^\/api\/loans\/\d+$/) &&
    request.method === "DELETE"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const loanId = url.pathname.split("/").pop();

      await env.DB.prepare("DELETE FROM loans WHERE id = ?")
        .bind(loanId)
        .run();

      return jsonOk({ success: true });
    } catch (error) {
      console.error("Loan DELETE error:", error);
      return jsonError(error.message, 500);
    }
  }

  // GET: پرداخت‌های وام
  if (
    url.pathname.match(/^\/api\/loans\/\d+\/payments$/) &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const loanId = url.pathname.split("/")[3];

      const payments = await env.DB.prepare(
        `SELECT * FROM loan_payments WHERE loan_id = ? ORDER BY installment_number`
      )
        .bind(loanId)
        .all();

      return jsonOk(payments.results);
    } catch (error) {
      console.error("Loan payments GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}