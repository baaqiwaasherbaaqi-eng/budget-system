// ============================================
// Acquisition Detail — مرحله ۱۰: اجرا
// ============================================

// ============================================
// باز کردن مدال اجرا
// ============================================
function openExecutionModal() {
    if (!caseData) {
        showToast('پرونده لود نشده', 'error');
        return;
    }

    const todayShamsi = getTodayShamsi();

    // پر کردن تاریخ‌ها با امروز
    document.getElementById('exec-handover-date').value = todayShamsi;
    document.getElementById('exec-notary-date').value = todayShamsi;
    document.getElementById('exec-registry-date').value = todayShamsi;
    document.getElementById('exec-finance-date').value = todayShamsi;

    // پاک کردن بقیه
    document.getElementById('exec-handover-no').value = '';
    document.getElementById('exec-notary-name').value = '';
    document.getElementById('exec-notary-no').value = '';
    document.getElementById('exec-registry-no').value = '';
    document.getElementById('exec-finance-doc-no').value = '';
    document.getElementById('exec-finance-amount').value = caseData.final_price || caseData.agreed_price || '';
    document.getElementById('exec-notes').value = '';

    document.getElementById('execution-modal').classList.add('open');
}

function closeExecutionModal() {
    document.getElementById('execution-modal').classList.remove('open');
}

// ============================================
// ثبت اجرا
// ============================================
async function saveExecution() {
    const handoverDate = document.getElementById('exec-handover-date').value.trim();
    const handoverNo = document.getElementById('exec-handover-no').value.trim();
    const notaryDate = document.getElementById('exec-notary-date').value.trim();
    const notaryName = document.getElementById('exec-notary-name').value.trim();
    const notaryNo = document.getElementById('exec-notary-no').value.trim();
    const registryDate = document.getElementById('exec-registry-date').value.trim();
    const registryNo = document.getElementById('exec-registry-no').value.trim();
    const financeDate = document.getElementById('exec-finance-date').value.trim();
    const financeDocNo = document.getElementById('exec-finance-doc-no').value.trim();
    const financeAmount = parseFloat(document.getElementById('exec-finance-amount').value) || 0;
    const notes = document.getElementById('exec-notes').value.trim();

    if (!handoverDate) {
        showToast('تاریخ صورتجلسه تحویل الزامی است', 'error');
        return;
    }

    if (!confirm('آیا مطمئن هستید که اجرای مصوبه شروع شود؟')) return;

    const btn = document.getElementById('btn-exec-save');
    btn.disabled = true;
    btn.textContent = 'در حال ثبت...';

    try {
        const res = await fetch(`/api/acquisition/${caseId}/execution`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({
                handover_date_shamsi: handoverDate,
                handover_minutes_no: handoverNo || null,
                notary_referral_date_shamsi: notaryDate || null,
                notary_name: notaryName || null,
                notary_referral_no: notaryNo || null,
                registry_referral_date_shamsi: registryDate || null,
                registry_referral_no: registryNo || null,
                finance_referral_date_shamsi: financeDate || null,
                finance_doc_no: financeDocNo || null,
                finance_amount: financeAmount || null,
                notes: notes || null,
            })
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'خطا');

        showToast('اجرای مصوبه ثبت شد');
        closeExecutionModal();
        await loadData();

    } catch (error) {
        showToast(error.message, 'error');
    } finally {
        btn.disabled = false;
        btn.textContent = '🏗️ شروع اجرا';
    }
}

// ============================================
// تکمیل پرونده
// ============================================
async function completeCase() {
    const notes = prompt('توضیحات (اختیاری):', '');
    if (notes === null) return;

    if (!confirm('آیا مطمئن هستید که پرونده تکمیل شود؟')) return;

    try {
        const res = await fetch(`/api/acquisition/${caseId}/complete`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ notes: notes || null })
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'خطا');

        showToast('پرونده تکمیل شد ✅');
        await loadData();

    } catch (error) {
        showToast(error.message, 'error');
    }
}

// ============================================
// شروع
// ============================================
document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('execution-modal')?.addEventListener('click', (e) => {
        if (e.target.id === 'execution-modal') closeExecutionModal();
    });
});