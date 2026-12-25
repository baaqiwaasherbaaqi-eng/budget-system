// ============================================
// Router داخلی Base Data
// ============================================

import { handleBaseDataCrud } from "./crud.js";
import { handleBaseDataTree } from "./tree.js";
import { handleBaseDataNextCode } from "./next-code.js";
import { handleBaseDataImportExcel } from "./import-excel.js";
import { handleBaseDataImportOperational } from "./import-operational.js";
import { handleBaseDataImportActivities } from "./import-activities.js";
import { handleBaseDataReorder } from "./reorder.js";
import { handleBaseDataMove } from "./move.js";

export async function handleBaseData(request, env, ctx, url) {
  // Import routes (خاص‌تر اول)
  if (
    url.pathname === "/api/base-data/import-excel" &&
    request.method === "POST"
  ) {
    return handleBaseDataImportExcel(request, env, ctx, url);
  }

  if (
    url.pathname === "/api/base-data/import-operational-excel" &&
    request.method === "POST"
  ) {
    return handleBaseDataImportOperational(request, env, ctx, url);
  }

  if (
    url.pathname === "/api/base-data/import-activities-excel" &&
    request.method === "POST"
  ) {
    return handleBaseDataImportActivities(request, env, ctx, url);
  }

  // Reorder / Move
  if (
    url.pathname === "/api/base-data/reorder" ||
    url.pathname === "/api/base-data/reorder-with-codes"
  ) {
    return handleBaseDataReorder(request, env, ctx, url);
  }

  if (url.pathname === "/api/base-data/move") {
    return handleBaseDataMove(request, env, ctx, url);
  }

  // Tree
  if (url.pathname === "/api/base-data/tree") {
    return handleBaseDataTree(request, env, ctx, url);
  }

  // Next code
  if (url.pathname === "/api/base-data/next-code") {
    return handleBaseDataNextCode(request, env, ctx, url);
  }

  // CRUD (GET/POST/PUT/DELETE)
  if (url.pathname.startsWith("/api/base-data")) {
    return handleBaseDataCrud(request, env, ctx, url);
  }

  return null;
}