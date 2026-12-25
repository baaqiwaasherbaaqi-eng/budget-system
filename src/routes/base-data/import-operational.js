// ============================================
// Base Data: Import Operational Excel (۳ شیت)
// ============================================

import * as XLSX from "xlsx";
import { toShamsi } from "../../date.js";
import { toEnglishNumbers } from "../../utils/numbers.js";
import { requireAuth, jsonOk, jsonError } from "../../utils/auth-guard.js";

export async function handleBaseDataImportOperational(request, env, ctx, url) {
  if (
    url.pathname === "/api/base-data/import-operational-excel" &&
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
        return jsonError("فایل اکسل خالی است یا معتبر نیست.", 400);
      }

      const findSheet = (mainKeyword, subKeyword) => {
        return workbook.SheetNames.find(
          (n) => n.includes(mainKeyword) && n.includes(subKeyword)
        );
      };

      const sheetCapital =
        findSheet("عملیاتی", "تملک سرمایه") ||
        findSheet("عملیاتی", "سرمایه ای") ||
        findSheet("عملیاتی", "سرمایه‌ای");

      const sheetFinancial =
        findSheet("عملیاتی", "تملک مالی") ||
        findSheet("عملیاتی", "مالی");

      const sheetService = findSheet("عملیاتی", "خدمت");

      if (!sheetCapital && !sheetFinancial && !sheetService) {
        return jsonError(
          "هیچ شیت عملیاتی معتبری یافت نشد. شیت‌ها باید شامل «عملیاتی» و یکی از «تملک سرمایه ای»، «تملک مالی» یا «خدمت» باشند.",
          400
        );
      }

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

      if (
        capitalItems.length === 0 &&
        financialItems.length === 0 &&
        serviceItems.length === 0
      ) {
        return jsonError("هیچ داده معتبری در شیت‌ها یافت نشد", 400);
      }

      const nowShamsi = toShamsi(new Date());

      await env.DB.prepare(
        "DELETE FROM base_data WHERE section = 'operational'"
      ).run();

      const insertedNodes = {};
      let totalCount = 0;

      const processSheet = async (items, leafType) => {
        if (items.length === 0) return;

        const normalizedItems = items.map((item) => {
          const normalized = item.code.replace(/^0+/, "") || "0";
          return {
            ...item,
            normalizedCode: normalized,
            normalizedLen: normalized.length,
          };
        });

        normalizedItems.sort((a, b) => a.normalizedLen - b.normalizedLen);

        const codeCounters = {};
        let missionCounter = 0;

        const getNextCode = async (type, parentId, parent) => {
          if (!parentId) {
            missionCounter++;
            return String(missionCounter).padStart(3, "0");
          }

          const key = `${type}:${parentId}`;
          if (codeCounters[key] === undefined) {
            const last = await env.DB.prepare(
              `SELECT code FROM base_data WHERE parent_id = ? AND type = ? ORDER BY code DESC LIMIT 1`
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

        const runLevel = async (
          levelItems,
          type,
          level,
          levelName,
          parentResolver
        ) => {
          const stmts = [];

          for (const item of levelItems) {
            const parent = parentResolver(item);
            if (parent === null) continue;

            const key = `${type}:${item.normalizedCode}`;

            if (insertedNodes[key] && insertedNodes[key].id) continue;

            const nextCode = await getNextCode(
              type,
              parent ? parent.id : null,
              parent
            );

            const stmt = env.DB.prepare(
              `INSERT INTO base_data 
               (section, type, code, title, parent_id, level, level_name, digit_count, extra_data, created_at_shamsi, updated_at_shamsi)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
              nowShamsi
            );

            stmts.push({ stmt, key, nextCode, type, level });
          }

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
                  `[INSERT FAILED] ${b.key} (code: ${b.nextCode})`
                );
              }
            });
          }
        };

        // سطح ۰: مأموریت
        const missions = normalizedItems.filter(
          (i) => i.normalizedLen === 1
        );
        await runLevel(missions, "mission", 0, "مأموریت", (item) => {
          const key = `mission:${item.normalizedCode}`;
          if (insertedNodes[key]) return null;
          return { id: null, code: null };
        });

        // سطح ۱: برنامه
        const programs = normalizedItems.filter(
          (i) => i.normalizedLen === 3
        );
        await runLevel(programs, "program", 1, "برنامه", (item) => {
          const parentCode = item.normalizedCode.substring(0, 1);
          return insertedNodes[`mission:${parentCode}`] || null;
        });

        // سطح ۲: طرح یا خدمت
        const level2Type = leafType === "activity" ? "service" : "plan";
        const level2Name = leafType === "activity" ? "خدمت" : "طرح";
        const level2Items = normalizedItems.filter(
          (i) => i.normalizedLen === 5
        );

        await runLevel(level2Items, level2Type, 2, level2Name, (item) => {
          const parentCode = item.normalizedCode.substring(0, 3);
          return insertedNodes[`program:${parentCode}`] || null;
        });

        // سطح ۳: پروژه یا فعالیت
        const leafName =
          leafType === "project_capital"
            ? "پروژه (تملک سرمایه‌ای)"
            : leafType === "project_financial"
              ? "پروژه (تملک مالی)"
              : "فعالیت";

        const parent2Type = leafType === "activity" ? "service" : "plan";
        const leafItems = normalizedItems.filter((i) => i.normalizedLen > 5);

        await runLevel(leafItems, leafType, 3, leafName, (item) => {
          const parentCode = item.normalizedCode.substring(0, 5);
          return insertedNodes[`${parent2Type}:${parentCode}`] || null;
        });
      };

      // پردازش
      await processSheet(capitalItems, "project_capital");
      await processSheet(financialItems, "project_financial");
      await processSheet(serviceItems, "activity");

      return jsonOk({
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
      });
    } catch (error) {
      console.error("Operational import error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}