// ============================================
// توابع کار با تاریخ شمسی
// ============================================

export function toShamsi(date = new Date()) {
  try {
    const d = typeof date === "string" ? new Date(date) : date;

    // تبدیل به وقت تهران (UTC+3:30)
    const tehranTime = new Date(d.getTime() + 3.5 * 60 * 60 * 1000);

    const formatter = new Intl.DateTimeFormat("en-US-u-ca-persian", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: "UTC",
    });

    const parts = formatter.formatToParts(tehranTime);

    const year = parts.find((p) => p.type === "year")?.value;
    const month = parts.find((p) => p.type === "month")?.value;
    const day = parts.find((p) => p.type === "day")?.value;

    const pad = (n) => n.toString().padStart(2, "0");

    return `${year}/${pad(month)}/${pad(day)}`;
  } catch (error) {
    console.error("toShamsi error:", error);
    return null;
  }
}

// ============================================
// ✅ جدید: addDaysToShamsi
// ============================================
export function addDaysToShamsi(shamsiDate, days) {
  if (!shamsiDate) return null;

  try {
    // نرمال‌سازی
    const normalized = String(shamsiDate).replace(/[۰-۹]/g, (d) =>
      "۰۱۲۳۴۵۶۷۸۹".indexOf(d)
    );
    const parts = normalized.split("/");
    if (parts.length !== 3) return shamsiDate;

    const [jy, jm, jd] = parts.map(Number);
    if (!jy || !jm || !jd) return shamsiDate;

    // شمسی → میلادی
    function jalaliToGregorian(jy, jm, jd) {
      let jy2 = jy + 1595;
      let days = -355668 + 365 * jy2 + Math.floor(jy2 / 33) * 8 +
        Math.floor(((jy2 % 33) + 3) / 4) + jd +
        (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
      let gy = 400 * Math.floor(days / 146097);
      days %= 146097;
      if (days > 36524) {
        gy += 100 * Math.floor(--days / 36524);
        days %= 36524;
        if (days >= 365) days++;
      }
      gy += 4 * Math.floor(days / 1461);
      days %= 1461;
      if (days > 365) {
        gy += Math.floor((days - 1) / 365);
        days = (days - 1) % 365;
      }
      let gd = days + 1;
      const sal_a = [
        0, 31,
        (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0 ? 29 : 28,
        31, 30, 31, 30, 31, 31, 30, 31, 30, 31,
      ];
      let gm = 0;
      for (gm = 0; gm < 13; gm++) {
        const v = sal_a[gm];
        if (gd <= v) break;
        gd -= v;
      }
      return [gy, gm, gd];
    }

    const [gy, gm, gd] = jalaliToGregorian(jy, jm, jd);

    // + days
    const date = new Date(gy, gm - 1, gd);
    date.setDate(date.getDate() + days);

    // میلادی → شمسی
    function gregorianToJalali(gy, gm, gd) {
      const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
      let jy = gy <= 1600 ? 0 : 979;
      gy -= gy <= 1600 ? 621 : 1600;
      const gy2 = gm > 2 ? gy + 1 : gy;
      let days = 365 * gy + Math.floor((gy2 + 3) / 4) -
        Math.floor((gy2 + 99) / 100) + Math.floor((gy2 + 399) / 400) -
        80 + gd + g_d_m[gm - 1];
      jy += 33 * Math.floor(days / 12053);
      days %= 12053;
      jy += 4 * Math.floor(days / 1461);
      days %= 1461;
      if (days > 365) {
        jy += Math.floor((days - 1) / 365);
        days = (days - 1) % 365;
      }
      const jm = days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
      const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);
      return [jy, jm, jd];
    }

    const [njy, njm, njd] = gregorianToJalali(
      date.getFullYear(),
      date.getMonth() + 1,
      date.getDate()
    );

    return `${njy}/${String(njm).padStart(2, "0")}/${String(njd).padStart(2, "0")}`;
  } catch (error) {
    console.error("addDaysToShamsi error:", error);
    return shamsiDate;
  }
}