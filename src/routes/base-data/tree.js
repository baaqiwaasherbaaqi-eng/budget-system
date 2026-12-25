// ============================================
// Base Data: Tree
// ============================================

import { buildTree } from "../../base-data.js";
import { jsonOk, jsonError } from "../../utils/auth-guard.js";

export async function handleBaseDataTree(request, env, ctx, url) {
  if (url.pathname === "/api/base-data/tree" && request.method === "GET") {
    const section = url.searchParams.get("section");
    const type = url.searchParams.get("type");
    const fiscalYearId = url.searchParams.get("fiscal_year_id");

    let query = "SELECT * FROM base_data WHERE is_active = 1";
    const params = [];

    if (section) {
      query += " AND section = ?";
      params.push(section);
    }
    if (type) {
      query += " AND type = ?";
      params.push(type);
    }
    if (fiscalYearId) {
      query += " AND (fiscal_year_id = ? OR fiscal_year_id IS NULL)";
      params.push(fiscalYearId);
    }

    query += " ORDER BY code";

    const items = await env.DB.prepare(query).bind(...params).all();
    const tree = buildTree(items.results);

    return jsonOk(tree);
  }

  return null;
}