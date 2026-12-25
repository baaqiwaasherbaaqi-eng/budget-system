// ============================================
// Base Data: Import Excel (منابع/مصارف اقتصادی)
// ============================================

import * as XLSX from "xlsx";
import { toShamsi } from "../../date.js";
import { toEnglishNumbers } from "../../utils/numbers.js";
import { requireAuth, jsonOk, jsonError } from "../../utils/auth-guard.js";

export async function handleBaseDataImportExcel(request, env, ctx, url) {
  if (
    url.pathname === "/api/base-data/import-excel" &&
    request.method === "POST"
  ) {
    try {
      const auth = await requireAuth(request, env, ["admin", "manager"]);
      if (!auth.ok) return auth.response;

      const formData = await request.formData();
      const file = formData.get("file");
      const section = formData.get("section");
      const type = formData.get("type");

      if (!file || !section || !type) {
        return jsonError("فایل یا اطلاعات ناقص است", 400);
      }

      const arrayBuffer = await file.arrayBuffer();
      const workbook = XLSX.read(arrayBuffer, { type: "array" });

      if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
        return jsonError("فایل اکسل خالی است یا معتبر نیست.", 400);
      }

      const keyword = type === "resource" ? "منابع" : "مصارف";
      const sheetsToRead = workbook.SheetNames.filter((n) =>
        n.includes(keyword)
      );

      if (sheetsToRead.length === 0) {
        return jsonError(
          `هیچ شیتی با کلمه «${keyword}» در فایل پیدا نشد. لطفاً از فایل نمونه استفاده کنید.`,
          400
        );
      }

      for (const sheetName of sheetsToRead) {
        const ws = workbook.Sheets[sheetName];
        const testRows = XLSX.utils.sheet_to_json(ws, { header: 1 });
        if (
          !testRows ||
          testRows.length < 2 ||
          !testRows[0] ||
          testRows[0].length < 2
        ) {
          return jsonError(
            `ساختار شیت «${sheetName}» نامعتبر است. ستون‌ها باید شامل «کد طبقه‌بندی» و «عنوان» باشند.`,
            400
          );
        }
      }

      const rawItems = [];
      for (const sheetName of sheetsToRead) {
        const ws = workbook.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1 });

        for (let i = 1; i < rows.length; i++) {
          const row = rows[i];
          if (
            !row ||
            row.length < 2 ||
            row[0] === undefined ||
            row[0] === null ||
            !row[1]
          ) {
            continue;
          }

          const rawCodeStr = toEnglishNumbers(row[0].toString()).trim();
          const title = row[1].toString().trim();

          if (
            !rawCodeStr ||
            rawCodeStr.includes("جمع") ||
            title.startsWith("جمع") ||
            !/^\d+$/.test(rawCodeStr) ||
            !title
          ) {
            continue;
          }

          rawItems.push({
            code: rawCodeStr.padStart(6, "0"),
            title,
          });
        }
      }

      if (rawItems.length === 0) {
        return jsonError("هیچ داده معتبری در فایل یافت نشد", 400);
      }

      // الگوی ۴ سطحی
      const getLevel = (code) => {
        const c = String(code).trim().padStart(6, "0");
        if (c.endsWith("00000")) return 1;
        if (c.endsWith("0000")) return 2;
        if (c.endsWith("00")) return 3;
        return 4;
      };

      const getParentCode = (code) => {
        const c = String(code).trim().padStart(6, "0");
        const lvl = getLevel(c);
        if (lvl === 1) return null;
        if (lvl === 2) return c[0] + "00000";
        if (lvl === 3) return c.slice(0, 2) + "0000";
        if (lvl === 4) return c.slice(0, 4) + "00";
        return null;
      };

      const LEVEL_NAMES = {
        1: "گروه",
        2: "سرفصل",
        3: "بند",
        4: "جزء",
      };

      const uniqueByCode = new Map();
      for (const item of rawItems) {
        if (/^\d{6}$/.test(item.code) && !uniqueByCode.has(item.code)) {
          uniqueByCode.set(item.code, item);
        }
      }

      const sortedRows = Array.from(uniqueByCode.values()).sort((a, b) =>
        a.code.localeCompare(b.code)
      );

      const nowShamsi = toShamsi(new Date());

      await env.DB.prepare(
        "DELETE FROM base_data WHERE section = ? AND type = ?"
      )
        .bind(section, type)
        .run();

      const codeToId = new Map();
      let insertedCount = 0;

      for (let idx = 0; idx < sortedRows.length; idx++) {
        const row = sortedRows[idx];
        const level = getLevel(row.code);
        const parentCode = getParentCode(row.code);
        const parentId = parentCode
          ? codeToId.get(parentCode) ?? null
          : null;
        const levelName = LEVEL_NAMES[level] || null;

        const result = await env.DB.prepare(
          `INSERT INTO base_data
           (section, type, code, title, parent_id, level, level_name, digit_count, extra_data, is_active, sort_order, created_at_shamsi, updated_at_shamsi)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
        )
          .bind(
            section,
            type,
            row.code,
            row.title,
            parentId,
            level,
            levelName,
            6,
            JSON.stringify({ imported_from: "excel" }),
            idx,
            nowShamsi,
            nowShamsi
          )
          .run();

        codeToId.set(row.code, result.meta.last_row_id);
        insertedCount++;
      }

      return jsonOk({ success: true, count: insertedCount });
    } catch (error) {
      console.error("Import error:", error);
      return jsonError(error.message, 500);
    }
  }

  return null;
}