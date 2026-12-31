// ============================================
// لیست پیامک‌های ارسال‌شده
// ============================================

async function renderSmsList() {
    const container = document.getElementById('sms-list');
    if (!container) return;

    try {
        const res = await fetch(`/api/sms-log?case_id=${caseId}`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });

        if (!res.ok) {
            container.innerHTML = '<div style="text-align:center; padding:20px; color:#999;">خطا در دریافت پیامک‌ها</div>';
            return;
        }

        const smsList = await res.json();

        if (smsList.length === 0) {
            container.innerHTML = '<div style="text-align:center; padding:20px; color:#999;">هنوز پیامکی ارسال نشده</div>';
            return;
        }

        container.innerHTML = smsList.map(s => `
            <div style="padding:12px; border:1px solid #e9ecef; border-radius:8px; margin-bottom:8px; background:#f8f9fa;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                    <div style="font-weight:bold; font-size:13px; color:#333;">📱 ${s.mobile || '—'}</div>
                    <div style="font-size:11px; color:#999;">${s.sent_at_shamsi ? toPersianNumbers(s.sent_at_shamsi) : '—'}</div>
                </div>
                <div style="font-size:12px; color:#555; line-height:1.6;">${s.message || '—'}</div>
                <div style="margin-top:6px;">
                    <span style="background:#d4edda; color:#155724; padding:2px 8px; border-radius:10px; font-size:10px; font-weight:bold;">${s.status || 'sent'}</span>
                    <span style="background:#e7f3ff; color:#0066cc; padding:2px 8px; border-radius:10px; font-size:10px; font-weight:bold;">${s.template_key || 'sms'}</span>
                </div>
            </div>
        `).join('');

    } catch (error) {
        console.error('SMS list error:', error);
        container.innerHTML = '<div style="text-align:center; padding:20px; color:#dc3545;">خطا در دریافت پیامک‌ها</div>';
    }
}