// ============================================
// Acquisition Detail — مرحله ۸: هیئت تطبیق
// ============================================

// ============================================
// تأیید فرماندار
// ============================================
async function governorApprove() {
    if (!confirm('آیا مطمئن هستید که این پرونده را تأیید می‌کنید؟')) return;

    const comment = prompt('توضیح (اختیاری):', '');
    if (comment === null) return;

    try {
        const res = await fetch(`/api/acquisition/${caseId}/governor-approve`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ comment: comment || null })
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'خطا');

        showToast('امضای فرماندار ثبت شد ✅ — پرونده تصویب شد');
        await loadData();

    } catch (error) {
        showToast(error.message, 'error');
    }
}

// ============================================
// ایراد هیئت تطبیق
// ============================================
async function governorObjection() {
    const reason = prompt('دلیل ایراد هیئت تطبیق:', '');
    if (reason === null) return;

    if (!reason || !reason.trim()) {
        showToast('دلیل ایراد الزامی است', 'error');
        return;
    }

    if (!confirm('آیا مطمئن هستید که ایراد ثبت شود؟\nپرونده به دبیرخانه شورا برمی‌گردد.')) return;

    try {
        const res = await fetch(`/api/acquisition/${caseId}/governor-objection`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ reason: reason.trim() })
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'خطا');

        showToast('ایراد هیئت تطبیق ثبت شد — پرونده به دبیرخانه شورا برگشت');
        await loadData();

    } catch (error) {
        showToast(error.message, 'error');
    }
}

// ============================================
// شروع
// ============================================
document.addEventListener('DOMContentLoaded', () => {
    // ...
});