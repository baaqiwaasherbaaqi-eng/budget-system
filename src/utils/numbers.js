// ============================================
// تبدیل اعداد فارسی ↔ انگلیسی
// ============================================

export function toEnglishNumbers(str) {
  if (!str) return str;
  return str.toString().replace(/[۰-۹]/g, function (d) {
    return "۰۱۲۳۴۵۶۷۸۹".indexOf(d);
  });
}

export function toPersianNumbers(str) {
  if (!str) return str;
  return str.toString().replace(/\d/g, function (d) {
    return "۰۱۲۳۴۵۶۷۸۹"[parseInt(d)];
  });
}