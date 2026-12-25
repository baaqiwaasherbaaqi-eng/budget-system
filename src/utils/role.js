// ============================================
// تعیین نقش کاربر بر اساس پست سازمانی
// ============================================

export function getRoleFromPosition(position) {
  if (!position) return "viewer";

  const pos = position.trim();

  // نقش‌های manager
  const managerKeywords = ["شهردار", "معاون", "مدیر", "رئیس", "سرپرست"];
  for (const kw of managerKeywords) {
    if (pos.includes(kw)) return "manager";
  }

  // نقش‌های expert
  const expertKeywords = ["کارشناس", "مسئول", "کارشناس ارشد", "مشاور"];
  for (const kw of expertKeywords) {
    if (pos.includes(kw)) return "expert";
  }

  // سایر → viewer
  return "viewer";
}