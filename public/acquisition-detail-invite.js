// ============================================
// مرحله ۳: دعوت مالک به جلسه توافق
// ============================================

function openInviteModal() {
    // پر کردن شماره موبایل از پرونده
    const mobile = caseData?.previous_owner_phone || '';
    document.getElementById('invite-mobile').value = mobile;
    document.getElementById('invite-date').value = '';
    document.getElementById('invite-time').value = '';
    document.getElementById('invite-location').value = '';
    document.getElementById('invite-message').value = '';
    document.getElementById('invite-modal').classList.add('open');
}

function closeInviteModal() {
    document.getElementById('invite-modal').classList.remove('open');
}

async function sendInvitation() {
    const mobile = document.getElementById('invite-mobile').value.trim();
    const meeting_date_shamsi = document.getElementById('invite-date').value.trim();
    const meeting_time = document.getElementById('invite-time').value.trim();
    const meeting_location = document.getElementById('invite-location').value.trim();
    const message = document.getElementById('invite-message').value.trim();

    if (!mobile) {
        showToast('شماره موبایل مالک الزامی است', 'error');
        return;
    }
    if (!meeting_date_shamsi) {
        showToast('تاریخ جلسه الزامی است', 'error');
        return;
    }

    const btn = document.getElementById('btn-invite-save');
    btn.disabled = true;
    btn.textContent = 'در حال ارسال...';

    try {
        const res = await fetch(`/api/acquisition/${caseId}/invite-owner`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({
                mobile,
                meeting_date_shamsi,
                meeting_time,
                meeting_location,
                message,
            })
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'خطا');

        showToast('دعوت‌نامه ارسال شد (Mock SMS)');
        closeInviteModal();
        await loadData();

    } catch (error) {
        showToast(error.message, 'error');
    } finally {
        btn.disabled = false;
        btn.textContent = '📱 ارسال دعوت';
    }
}

document.getElementById('invite-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'invite-modal') closeInviteModal();
});