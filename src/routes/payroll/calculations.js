// ============================================
// Payroll Calculations (محاسبات حقوق)
// ============================================

import { toShamsi } from "../../date.js";
import { toPersianNumbers } from "../../utils/numbers.js";
import { requireAuth, jsonOk, jsonError } from "../../utils/auth-guard.js";

export async function handlePayrollCalculations(request, env, ctx, url) {
  // GET: لیست محاسبات
  if (
    url.pathname === "/api/payroll-calculations" &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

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

      const items = await env.DB.prepare(query).bind(...params).all();
      return jsonOk(items.results);
    } catch (error) {
      console.error("Payroll calc GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // GET: یک محاسبه خاص
  if (
    url.pathname.match(/^\/api\/payroll-calculations\/\d+$/) &&
    request.method === "GET"
  ) {
    try {
      const auth = await requireAuth(request, env);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/").pop();

      const calc = await env.DB.prepare(
        `SELECT pc.*, p.full_name, p.national_id, p.code as person_code, p.mobile
         FROM payroll_calculations pc
         LEFT JOIN persons p ON pc.employee_person_id = p.id
         WHERE pc.id = ?`
      )
        .bind(id)
        .first();

      if (!calc) {
        return jsonError("محاسبه یافت نشد", 404);
      }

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

      return jsonOk(calc);
    } catch (error) {
      console.error("Payroll calc GET error:", error);
      return jsonError(error.message, 500);
    }
  }

  // POST: محاسبه و ذخیره حقوق
  if (
    url.pathname === "/api/payroll-calculations/calculate" &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const body = await request.json();
      const {
        employee_person_id,
        period_year,
        period_month,
        fiscal_year_id,
        decree_id,
      } = body;

      if (!employee_person_id || !period_year || !period_month) {
        return jsonError("اطلاعات ناقص", 400);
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
           ORDER BY id DESC LIMIT 1`
        )
          .bind(employee_person_id)
          .first();
      }

      if (!decree) {
        return jsonError("حکم فعالی برای این کارمند یافت نشد", 404);
      }

      // Parse آیتم‌های حکم
      let decreeItems = [];
      try {
        decreeItems = JSON.parse(decree.items || "[]");
      } catch (e) {
        decreeItems = [];
      }

      // لود payroll_items
      const payrollItemsData = await env.DB.prepare(
        "SELECT * FROM payroll_items WHERE is_active = 1"
      ).all();

      const payrollItemsMap = {};
      payrollItemsData.results.forEach((p) => {
        payrollItemsMap[p.title] = p;
      });

      // لود تنظیمات
      const settingsData = await env.DB.prepare(
        "SELECT setting_key, setting_value FROM payroll_settings WHERE fiscal_year_id IS NULL"
      ).all();

      const settings = {};
      settingsData.results.forEach((s) => {
        settings[s.setting_key] = s.setting_value;
      });

      // لود حضور و غیاب
      const attendance = await env.DB.prepare(
        `SELECT * FROM attendance 
         WHERE employee_person_id = ? 
           AND period_year = ? 
           AND period_month = ?
           AND status IN ('draft', 'submitted', 'manager_approved', 'mayor_approved')`
      )
        .bind(employee_person_id, period_year, period_month)
        .first();

      const baseSalaryItem = decreeItems.find(
        (i) => i.title === "حقوق مبنا" || i.title === "مزد شغل"
      );
      const baseSalary = baseSalaryItem
        ? parseFloat(baseSalaryItem.amount)
        : 0;
      const hourlyRate = baseSalary > 0 ? baseSalary / 220 : 0;

      // آیتم‌های اضافه‌کاری
      if (attendance) {
        const overtimeRate =
          parseFloat(settings.overtime_rate || "140") / 100;
        const holidayRate = parseFloat(settings.holiday_rate || "140") / 100;
        const nightshiftRate =
          parseFloat(settings.nightshift_rate || "35") / 100;
        const missionRate = parseFloat(settings.mission_rate || "100") / 100;

        if (attendance.overtime_hours > 0 && hourlyRate > 0) {
          const overtimeAmount = Math.round(
            attendance.overtime_hours * hourlyRate * overtimeRate
          );
          decreeItems.push({
            code: "ض",
            title: "اضافه کاری",
            amount: overtimeAmount,
            is_insurance_subject: true,
            is_tax_subject: true,
          });
        }

        if (attendance.holiday_hours > 0 && hourlyRate > 0) {
          const holidayAmount = Math.round(
            attendance.holiday_hours * hourlyRate * holidayRate
          );
          decreeItems.push({
            code: "ط",
            title: "تعطیل کاری",
            amount: holidayAmount,
            is_insurance_subject: true,
            is_tax_subject: true,
          });
        }

        if (attendance.nightshift_hours > 0 && hourlyRate > 0) {
          const nightshiftAmount = Math.round(
            attendance.nightshift_hours * hourlyRate * nightshiftRate
          );
          decreeItems.push({
            code: "ظ",
            title: "فوق العاده نوبت کاری",
            amount: nightshiftAmount,
            is_insurance_subject: true,
            is_tax_subject: true,
          });
        }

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
              totalMissionDays * dailyRate * missionRate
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

      // بیمه
      const insuranceRateEmployee =
        parseFloat(settings.insurance_rate_employee || "7") / 100;
      const insuranceRateEmployer =
        parseFloat(settings.insurance_rate_employer || "23") / 100;
      const insuranceEmployee = Math.round(
        totalInsuranceSubject * insuranceRateEmployee
      );
      const insuranceEmployer = Math.round(
        totalInsuranceSubject * insuranceRateEmployer
      );

      // مالیات
      const taxExemption = parseFloat(
        settings.tax_exemption_monthly || "120000000"
      );
      const taxBase = Math.max(0, totalTaxSubject - taxExemption);

      const rates = [
        parseFloat(settings.tax_rate_1 || "10") / 100,
        parseFloat(settings.tax_rate_2 || "15") / 100,
        parseFloat(settings.tax_rate_3 || "20") / 100,
        parseFloat(settings.tax_rate_4 || "25") / 100,
      ];

      const taxAmount = Math.round(taxBase * rates[0]);

      // کسورات
      let loanInstallments = 0;
      let otherDeductions = 0;
      const appliedDeductions = [];

      const activeLoans = await env.DB.prepare(
        `SELECT * FROM loans 
         WHERE employee_person_id = ? 
           AND status = 'active' 
           AND is_active = 1
           AND paid_installments < installments_count
         ORDER BY id`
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
            title: `${loan.lender_name || "وام"} - قسط ${
              loan.paid_installments + 1
            }`,
            amount: installmentAmt,
          });
        }
      }

      // کسور غیبت
      if (attendance && attendance.absence_days > 0 && baseSalary > 0) {
        const dailyRate = baseSalary / 30;
        const absenceAmount = Math.round(
          attendance.absence_days * dailyRate
        );

        if (absenceAmount > 0) {
          otherDeductions += absenceAmount;
          appliedDeductions.push({
            type: "absence",
            title: `کسر غیبت (${toPersianNumbers(
              attendance.absence_days
            )} روز)`,
            amount: absenceAmount,
          });
        }
      }

      // سایر کسورات
      const activeDeductions = await env.DB.prepare(
        `SELECT ed.*, dt.title as type_title
         FROM employee_deductions ed
         LEFT JOIN deduction_types dt ON ed.deduction_type_id = dt.id
         WHERE ed.employee_person_id = ? 
           AND ed.status = 'active' 
           AND ed.is_active = 1`
      )
        .bind(employee_person_id)
        .all();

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

      const totalDeductions =
        insuranceEmployee + taxAmount + loanInstallments + otherDeductions;
      const netPay = totalGross - totalDeductions;

      const extendedSettings = {
        ...settings,
        applied_deductions: appliedDeductions,
        loan_installments: loanInstallments,
        other_deductions: otherDeductions,
      };

      const nowShamsi = toShamsi(new Date());

      const result = await env.DB.prepare(
        `INSERT INTO payroll_calculations 
         (employee_person_id, fiscal_year_id, period_year, period_month,
          decree_id, items, total_gross, total_insurance_subject, total_tax_subject,
          insurance_employee, insurance_employer, tax_amount, other_deductions,
          total_deductions, net_pay, settings_snapshot, status,
          calculated_by, calculated_at_shamsi, created_at_shamsi, updated_at_shamsi)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'calculated', ?, ?, ?, ?)`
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
          otherDeductions + loanInstallments,
          totalDeductions,
          netPay,
          JSON.stringify(extendedSettings),
          auth.userData.userId,
          nowShamsi,
          nowShamsi,
          nowShamsi
        )
        .run();

      const calculationId = result.meta.last_row_id;

      // ثبت پرداخت اقساط وام
      for (const loan of activeLoans.results) {
        const installmentAmt = parseFloat(loan.installment_amount) || 0;
        if (installmentAmt <= 0) continue;

        const nextInstallmentNumber = (loan.paid_installments || 0) + 1;

        await env.DB.prepare(
          `INSERT INTO loan_payments 
           (loan_id, employee_person_id, installment_number, amount,
            period_year, period_month, payroll_calculation_id,
            status, created_at_shamsi)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'paid', ?)`
        )
          .bind(
            loan.id,
            employee_person_id,
            nextInstallmentNumber,
            installmentAmt,
            period_year,
            period_month,
            calculationId,
            nowShamsi
          )
          .run();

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
          WHERE id = ?`
        )
          .bind(
            newPaidInstallments,
            newPaidAmount,
            newRemaining,
            newStatus,
            nowShamsi,
            loan.id
          )
          .run();
      }

      return jsonOk(
        {
          success: true,
          id: result.meta.last_row_id,
          calculation: {
            total_gross: totalGross,
            total_insurance_subject: totalInsuranceSubject,
            total_tax_subject: totalTaxSubject,
            insurance_employee: insuranceEmployee,
            insurance_employer: insuranceEmployer,
            tax_amount: taxAmount,
            loan_installments: loanInstallments,
            other_deductions: otherDeductions,
            total_deductions: totalDeductions,
            net_pay: netPay,
            items: calculatedItems,
            applied_deductions: appliedDeductions,
          },
        },
        201
      );
    } catch (error) {
      console.error("Payroll calculate error:", error);
      return jsonError(error.message, 500);
    }
  }

  // POST: لغو محاسبه
  if (
    url.pathname.match(/^\/api\/payroll-calculations\/\d+\/cancel$/) &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/")[3];
      const body = await request.json();
      const { reason } = body;

      const calc = await env.DB.prepare(
        `SELECT * FROM payroll_calculations WHERE id = ?`
      )
        .bind(id)
        .first();

      if (!calc) {
        return jsonError("محاسبه یافت نشد", 404);
      }

      if (calc.status === "cancelled") {
        return jsonError("این محاسبه قبلاً لغو شده", 400);
      }

      const nowShamsi = toShamsi(new Date());

      // بازگرداندن اقساط وام
      const loanPayments = await env.DB.prepare(
        `SELECT * FROM loan_payments 
         WHERE payroll_calculation_id = ? AND status = 'paid'`
      )
        .bind(id)
        .all();

      for (const payment of loanPayments.results) {
        const loan = await env.DB.prepare(`SELECT * FROM loans WHERE id = ?`)
          .bind(payment.loan_id)
          .first();

        if (loan) {
          const newPaidInstallments = Math.max(
            0,
            (loan.paid_installments || 0) - 1
          );
          const newPaidAmount = Math.max(
            0,
            (loan.paid_amount || 0) - payment.amount
          );
          const newRemaining = (loan.total_amount || 0) - newPaidAmount;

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
            WHERE id = ?`
          )
            .bind(
              newPaidInstallments,
              newPaidAmount,
              newRemaining,
              newStatus,
              nowShamsi,
              loan.id
            )
            .run();
        }
      }

      await env.DB.prepare(
        `UPDATE loan_payments SET status = 'cancelled' 
         WHERE payroll_calculation_id = ?`
      )
        .bind(id)
        .run();

      await env.DB.prepare(
        `UPDATE payroll_calculations SET
          status = 'cancelled',
          cancelled_at = CURRENT_TIMESTAMP,
          cancelled_by = ?,
          cancelled_reason = ?,
          updated_at = CURRENT_TIMESTAMP,
          updated_at_shamsi = ?
        WHERE id = ?`
      )
        .bind(auth.userData.userId, reason || null, nowShamsi, id)
        .run();

      return jsonOk({
        success: true,
        message: "محاسبه لغو شد و اقساط وام بازگردانده شدند",
      });
    } catch (error) {
      console.error("Payroll cancel error:", error);
      return jsonError(error.message, 500);
    }
  }

  // DELETE: حذف کامل (فقط admin و cancelled)
  if (
    url.pathname.match(/^\/api\/payroll-calculations\/\d+$/) &&
    request.method === "DELETE"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin"]);
      if (!auth.ok) return auth.response;

      const id = url.pathname.split("/").pop();

      const calc = await env.DB.prepare(
        `SELECT status FROM payroll_calculations WHERE id = ?`
      )
        .bind(id)
        .first();

      if (!calc) {
        return jsonError("محاسبه یافت نشد", 404);
      }

      if (calc.status !== "cancelled") {
        return jsonError("فقط محاسبات لغو شده قابل حذف کامل هستند", 400);
      }

      await env.DB.prepare(
        "DELETE FROM loan_payments WHERE payroll_calculation_id = ?"
      )
        .bind(id)
        .run();

      await env.DB.prepare("DELETE FROM payroll_calculations WHERE id = ?")
        .bind(id)
        .run();

      return jsonOk({ success: true });
    } catch (error) {
      console.error("Payroll calc DELETE error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}