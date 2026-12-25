// ============================================
// Base Data: Import Activities Excel
// ============================================

import * as XLSX from "xlsx";
import { toShamsi } from "../../date.js";
import { toEnglishNumbers } from "../../utils/numbers.js";
import { findParentServiceCandidates } from "../../utils/excel.js";
import { requireAuth, jsonOk, jsonError } from "../../utils/auth-guard.js";

export async function handleBaseDataImportActivities(
  request,
  env,
  ctx,
  url
) {
  if (
    url.pathname === "/api/base-data/import-activities-excel" &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const formData = await request.formData();
      const file = formData.get("file");

      if (!file) {
        return jsonError("فایلی ارسال نشده است", 400);
      }

      const arrayBuffer = await file.arrayBuffer();
      const workbook = XLSX.read(arrayBuffer, { type: "array" });

      if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
        return jsonError("فایل اکسل خالی است", 400);
      }

      const ws = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1 });

      if (!rows || rows.length < 2) {
        return jsonError("شیت خالی است", 400);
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

        // ردیف خدمت (۵ رقمی)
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

      if (activityItems.length === 0) {
        return jsonError("هیچ فعالیتی یافت نشد", 400);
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
          const candidates = findParentServiceCandidates(
            item.excelServiceCode
          );

          for (const cand of candidates) {
            const found = await env.DB.prepare(
              `SELECT id, code FROM base_data 
               WHERE section = 'operational' 
                 AND type = 'service'
                 AND code = ?
               LIMIT 1`
            )
              .bind(cand)
              .first();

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

      const BATCH_SIZE = 50;
      for (let i = 0; i < pendingStmts.length; i += BATCH_SIZE) {
        const chunk = pendingStmts.slice(i, i + BATCH_SIZE);
        await env.DB.batch(chunk);
        totalCount += chunk.length;
      }

      return jsonOk({
        success: true,
        count: totalCount,
        not_found: notFoundCount,
        not_found_samples: notFoundCodes,
        total_found: activityItems.length,
      });
    } catch (error) {
      console.error("Activities import error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}