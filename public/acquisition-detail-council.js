// ============================================
// Acquisition Detail — مرحله ۶: دبیرخانه شورا
// ============================================

// ============================================
// ارسال به اعضای شورا
// ============================================
async function sendToCouncil() {
    if (!confirm('آیا پرونده به اعضای شورای شهر ارسال شود؟')) return;

    try {
        const res = await fetch(`/api/acquisition/${caseId}/send-to-council`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'خطا');

        showToast('پرونده به اعضای شورا ارسال شد');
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