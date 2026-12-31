// ============================================
// Acquisition Detail — مرحله ۵: امضای شهردار
// ============================================

// ============================================
// ارسال به شهردار
// ============================================
async function sendToMayor() {
    if (!confirm('آیا پرونده به شهردار ارسال شود؟')) return;

    try {
        const res = await fetch(`/api/acquisition/${caseId}/send-to-mayor`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'خطا');

        showToast('پرونده به شهردار ارسال شد');
        await loadData();

    } catch (error) {
        showToast(error.message, 'error');
    }
}

// ============================================
// امضای شهردار
// ============================================
async function mayorApprove() {
    if (!confirm('آیا مطمئن هستید که این پرونده را امضا می‌کنید؟')) return;

    const comment = prompt('توضیح (اختیاری):', '');
    if (comment === null) return;

    try {
        const res = await fetch(`/api/acquisition/${caseId}/mayor-approve`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ comment: comment || null })
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'خطا');

        showToast('امضای شهردار ثبت شد ✅');
        await loadData();

    } catch (error) {
        showToast(error.message, 'error');
    }
}

// ============================================
// شروع
// ============================================
document.addEventListener('DOMContentLoaded', () => {
    // مدال امضای شهردار — اگه لازم بود
});