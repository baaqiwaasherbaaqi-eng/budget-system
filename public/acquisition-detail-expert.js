// ============================================
// مرحله ۲: انتخاب کارشناس رسمی دادگستری
// ============================================

let allExperts = [];
let selectedExpertId = null;

async function openExpertModal() {
    selectedExpertId = null;
    document.getElementById('expert-modal').classList.add('open');
    document.getElementById('experts-list').innerHTML = '<div style="text-align:center; padding:20px; color:#999;">در حال بارگذاری...</div>';

    try {
        const res = await fetch('/api/official-experts', {
            headers: { 'Authorization': `Bearer ${token}` }
        });

        if (!res.ok) throw new Error('خطا در دریافت کارشناسان');

        allExperts = await res.json();
        renderExpertsList(allExperts);

    } catch (error) {
        console.error('Experts load error:', error);
        document.getElementById('experts-list').innerHTML = `<div style="text-align:center; padding:20px; color:#dc3545;">خطا: ${error.message}</div>`;
    }
}

function filterExperts() {
    const q = document.getElementById('expert-search').value.trim().toLowerCase();
    if (!q) {
        renderExpertsList(allExperts);
        return;
    }
    const filtered = allExperts.filter(e => {
        const haystack = `${e.full_name || ''} ${e.national_id || ''} ${e.license_number || ''} ${e.specialty || ''}`.toLowerCase();
        return haystack.includes(q);
    });
    renderExpertsList(filtered);
}

function renderExpertsList(experts) {
    const container = document.getElementById('experts-list');

    if (experts.length === 0) {
        container.innerHTML = '<div style="text-align:center; padding:20px; color:#999;">کارشناسی یافت نشد</div>';
        return;
    }

    container.innerHTML = experts.map(e => `
        <div class="expert-item" onclick="selectExpert(${e.id})" style="padding:12px; border:2px solid #e9ecef; border-radius:8px; margin-bottom:8px; cursor:pointer; transition:all 0.2s;" onmouseover="this.style.borderColor='#667eea'; this.style.background='#f8f9fa';" onmouseout="this.style.borderColor='#e9ecef'; this.style.background='white';">
            <div style="display:flex; justify-content:space-between; align-items:center;">
                <div>
                    <div style="font-weight:bold; font-size:14px; color:#333;">${e.full_name || '—'}</div>
                    <div style="font-size:12px; color:#666; margin-top:4px;">
                        ${e.specialty ? `🔹 ${e.specialty}` : ''}
                        ${e.license_number ? ` | 📜 ${e.license_number}` : ''}
                        ${e.national_id ? ` | 🆔 ${e.national_id}` : ''}
                    </div>
                    <div style="font-size:11px; color:#999; margin-top:4px;">
                        ${e.mobile ? `📱 ${e.mobile}` : ''} ${e.phone ? `| ☎️ ${e.phone}` : ''}
                    </div>
                </div>
                <div>
                    ${e.is_active ? '<span style="background:#d4edda; color:#155724; padding:3px 10px; border-radius:12px; font-size:11px; font-weight:bold;">✅ فعال</span>' : '<span style="background:#f8d7da; color:#721c24; padding:3px 10px; border-radius:12px; font-size:11px; font-weight:bold;">❌ غیرفعال</span>'}
                </div>
            </div>
        </div>
    `).join('');
}

async function selectExpert(expertId) {
    if (!confirm('آیا این کارشناس انتخاب شود؟')) return;

    try {
        const res = await fetch(`/api/acquisition/${caseId}/expert`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ expert_id: expertId })
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'خطا');

        showToast(`کارشناس «${data.expert_name}» انتخاب شد`);
        closeExpertModal();
        await loadData();

    } catch (error) {
        showToast(error.message, 'error');
    }
}

function closeExpertModal() {
    document.getElementById('expert-modal').classList.remove('open');
}

document.getElementById('expert-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'expert-modal') closeExpertModal();
});