// ============================================
// Acquisition Detail — مرحله ۴: توافق و صورتجلسه
// ============================================

// ============================================
// مدال توافق و صورتجلسه
// ============================================
function openNegotiationModal() {
    if (!caseData) {
        showToast('پرونده لود نشده', 'error');
        return;
    }

    // پر کردن قیمت کارشناس از پرونده
    const expertPrice = caseData.expert_price || 0;
    document.getElementById('neg-expert-price').value = expertPrice;
    document.getElementById('neg-agreed-price').value = '';
    document.getElementById('neg-price-difference').value = '';

    // تاریخ امروز شمسی (اگه تابع موجود باشه)
    const todayShamsi = getTodayShamsi();
    document.getElementById('neg-meeting-date').value = todayShamsi;
    document.getElementById('neg-meeting-location').value = '';
    document.getElementById('neg-minutes-text').value = '';

    // لیست اعضای کمیته — خالی
    committeeMembers = [];
    renderCommitteeMembersList();

    document.getElementById('negotiation-modal').classList.add('open');
}

function closeNegotiationModal() {
    document.getElementById('negotiation-modal').classList.remove('open');
}

// ============================================
// اعضای کمیته — مدیریت
// ============================================
let committeeMembers = [];

function addCommitteeMember() {
    committeeMembers.push({
        name: '',
        position: '',
        signed: false,
    });
    renderCommitteeMembersList();
}

function removeCommitteeMember(index) {
    committeeMembers.splice(index, 1);
    renderCommitteeMembersList();
}

function updateCommitteeMember(index, field, value) {
    if (!committeeMembers[index]) return;
    committeeMembers[index][field] = value;
}

function toggleCommitteeMemberSigned(index) {
    if (!committeeMembers[index]) return;
    committeeMembers[index].signed = !committeeMembers[index].signed;
    renderCommitteeMembersList();
}

function renderCommitteeMembersList() {
    const container = document.getElementById('committee-members-list');
    if (!container) return;

    if (committeeMembers.length === 0) {
        container.innerHTML = '<div style="text-align:center; padding:15px; color:#999; font-size:12px;">هنوز عضوی اضافه نشده</div>';
        return;
    }

    container.innerHTML = committeeMembers.map((m, idx) => `
        <div style="display:flex; gap:8px; align-items:center; margin-bottom:8px; padding:10px; background:#f8f9fa; border-radius:6px;">
            <input type="text" placeholder="نام و نام خانوادگی" value="${m.name || ''}" oninput="updateCommitteeMember(${idx}, 'name', this.value)" style="flex:1; padding:8px; border:1px solid #ddd; border-radius:4px; font-family:'Vazirmatn',Tahoma,sans-serif; font-size:12px;"/>
            <input type="text" placeholder="سمت" value="${m.position || ''}" oninput="updateCommitteeMember(${idx}, 'position', this.value)" style="flex:1; padding:8px; border:1px solid #ddd; border-radius:4px; font-family:'Vazirmatn',Tahoma,sans-serif; font-size:12px;"/>
            <label style="display:flex; align-items:center; gap:5px; font-size:12px; cursor:pointer; white-space:nowrap;">
                <input type="checkbox" ${m.signed ? 'checked' : ''} onchange="toggleCommitteeMemberSigned(${idx})" style="width:auto; margin:0;"/>
                <span>امضا</span>
            </label>
            <button type="button" onclick="removeCommitteeMember(${idx})" style="background:#e74c3c; color:white; border:none; padding:6px 10px; border-radius:4px; cursor:pointer; font-size:12px;">✕</button>
        </div>
    `).join('');
}

// ============================================
// محاسبه خودکار تفاوت قیمت
// ============================================
function calcNegotiationPriceDifference() {
    const expert = parseFloat(document.getElementById('neg-expert-price').value) || 0;
    const agreed = parseFloat(document.getElementById('neg-agreed-price').value) || 0;
    const diff = agreed - expert;
    document.getElementById('neg-price-difference').value = diff;
}

// ============================================
// ذخیره توافق
// ============================================
async function saveNegotiation() {
    const agreedPrice = parseFloat(document.getElementById('neg-agreed-price').value) || 0;
    const meetingDate = document.getElementById('neg-meeting-date').value.trim();
    const meetingLocation = document.getElementById('neg-meeting-location').value.trim();
    const minutesText = document.getElementById('neg-minutes-text').value.trim();

    if (agreedPrice <= 0) {
        showToast('قیمت توافقی الزامی است', 'error');
        return;
    }

    if (meetingDate === '') {
        showToast('تاریخ جلسه الزامی است', 'error');
        return;
    }

    // اعضای کمیته — فقط اون‌هایی که نام دارن
    const validMembers = committeeMembers.filter(m => m.name && m.name.trim());

    if (validMembers.length === 0) {
        showToast('حداقل یک عضو کمیته الزامی است', 'error');
        return;
    }

    const btn = document.getElementById('btn-neg-save');
    btn.disabled = true;
    btn.textContent = 'در حال ذخیره...';

    try {
        const res = await fetch(`/api/acquisition/${caseId}/negotiation`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({
                agreed_price: agreedPrice,
                meeting_date_shamsi: meetingDate,
                meeting_location: meetingLocation || null,
                committee_members: validMembers,
                minutes_text: minutesText || null,
            })
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'خطا');

        showToast('توافق و صورتجلسه ثبت شد');
        closeNegotiationModal();
        await loadData();

    } catch (error) {
        showToast(error.message, 'error');
    } finally {
        btn.disabled = false;
        btn.textContent = '📝 ذخیره توافق';
    }
}

// ============================================
// شروع
// ============================================
document.addEventListener('DOMContentLoaded', () => {
    // محاسبه تفاوت قیمت — oninput
    const expertInput = document.getElementById('neg-expert-price');
    const agreedInput = document.getElementById('neg-agreed-price');

    if (expertInput) expertInput.addEventListener('input', calcNegotiationPriceDifference);
    if (agreedInput) agreedInput.addEventListener('input', calcNegotiationPriceDifference);

    // بستن مدال با کلیک بیرون
    document.getElementById('negotiation-modal')?.addEventListener('click', (e) => {
        if (e.target.id === 'negotiation-modal') closeNegotiationModal();
    });
});