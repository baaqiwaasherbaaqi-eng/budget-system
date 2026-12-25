// ============================================
// Helper های Excel
// ============================================

// همه ترکیب‌های ممکن کد ۵ رقمی اکسل به کد ۱۱ رقمی DB
export function findParentServiceCandidates(excelServiceCode) {
  const padded = excelServiceCode.padStart(5, "0");
  const candidates = [];

  for (let missionLen = 1; missionLen <= 3; missionLen++) {
    for (let programLen = 1; programLen <= 3; programLen++) {
      const serviceLen = 5 - missionLen - programLen;
      if (serviceLen < 1) continue;

      const mission = padded.substring(0, missionLen).padStart(3, "0");
      const program = padded
        .substring(missionLen, missionLen + programLen)
        .padStart(3, "0");
      const service = padded
        .substring(missionLen + programLen)
        .padStart(5, "0");

      candidates.push(mission + program + service);
    }
  }

  return candidates;
}

export function excelServiceCodeToDbCode(excelCode) {
  const padded = excelCode.padStart(5, "0");
  const mission = padded.substring(0, 1).padStart(3, "0");
  const program = padded.substring(1, 3).padStart(3, "0");
  const service = padded.substring(3, 5).padStart(5, "0");
  return mission + program + service;
}