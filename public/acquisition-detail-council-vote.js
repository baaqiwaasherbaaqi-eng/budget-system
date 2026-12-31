// ============================================
// Acquisition Detail — مرحله ۷: رأی‌گیری شورا
// ============================================

let councilVoteData = null;

// ============================================
// باز کردن مدال رأی‌گیری
// ============================================
async function openCouncilVoteModal() {
    try {
        const res = await fetch(`/api/acquisition/${caseId}/council-members`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });

        if (!res.ok) {
            const err = await res.json();
            throw new Error(err.error || 'خطا در دریافت اعضای شورا');
        }

        councilVoteData = await res.json();
        renderCouncilVoteModal();
        document.getElementById('council-vote-modal').classList.add('open');

    } catch (error) {
        showToast(error.message, 'error');
    }
}

function closeCouncilVoteModal() {
    document.getElementById('council-vote-modal').classList.remove('open');
    councilVoteData = null;
}

// ============================================
// رندر مدال
// ============================================
function renderCouncilVoteModal() {
    if (!councilVoteData) return;

    const { members, total_members, required_votes } = councilVoteData;

    // شمارش رأی‌ها
    let approveCount = 0, rejectCount = 0, abstainCount = 0;
    for (const m of members) {
        if (m.current_vote) {
            if (m.current_vote.vote === 'approve') approveCount++;
            else if (m.current_vote.vote === 'reject') rejectCount++;
            else if (m.current_vote.vote === 'abstain') abstainCount++;
        }
    }

    // هدر — خلاصه
    const summaryHtml = `
        <div style="background:#f8f9fa; border-radius:8px; padding:15px; margin-bottom:15px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                <div style="font-size:13px; color:#333;">
                    <b>تعداد اعضای شورا:</b> ${toPersianNumbers(total_members)}
                </div>
                <div style="font-size:13px; color:#333;">
                    <b>حد نصاب (نصف + ۱):</b> <span style="color:#17a2b8; font-weight:bold;">${toPersianNumbers(required_votes)}</span>
                </div>
            </div>
            <div style="display:flex; gap:15px; font-size:13px;">
                <div style="color:#28a745;"><b>موافق:</b> <span id="vote-approve-count">${toPersianNumbers(approveCount)}</span></div>
                <div style="color:#dc3545;"><b>مخالف:</b> <span id="vote-reject-count">${toPersianNumbers(rejectCount)}</span></div>
                <div style="color:#6c757d;"><b>ممتنع:</b> <span id="vote-abstain-count">${toPersianNumbers(abstainCount)}</span></div>
            </div>
        </div>
    `;

    // لیست اعضا
    const membersHtml = members.map(m => {
        const currentVote = m.current_vote ? m.current_vote.vote : '';
        const currentComment = m.current_vote ? (m.current_vote.comment || '') : '';

        return `
            <div style="padding:12px; border:1px solid #e9ecef; border-radius:8px; margin-bottom:8px; background:white;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                    <div>
                        <div style="font-weight:bold; font-size:13px; color:#333;">${m.full_name || '—'}</div>
                        <div style="font-size:11px; color:#666;">${m.position || 'عضو شورا'}</div>
                    </div>
                </div>
                <div style="display:flex; gap:8px; margin-bottom:6px;">
                    <label style="display:flex; align-items:center; gap:5px; cursor:pointer; padding:5px 10px; border-radius:4px; font-size:12px; ${currentVote === 'approve' ? 'background:#d4edda; color:#155724; font-weight:bold;' : 'background:#f8f9fa; color:#666;'}">
                        <input type="radio" name="vote-${m.id}" value="approve" ${currentVote === 'approve' ? 'checked' : ''} onchange="updateCouncilVote(${m.id}, 'approve')" style="width:auto; margin:0;"/>
                        ✅ موافق
                    </label>
                    <label style="display:flex; align-items:center; gap:5px; cursor:pointer; padding:5px 10px; border-radius:4px; font-size:12px; ${currentVote === 'reject' ? 'background:#f8d7da; color:#721c24; font-weight:bold;' : 'background:#f8f9fa; color:#666;'}">
                        <input type="radio" name="vote-${m.id}" value="reject" ${currentVote === 'reject' ? 'checked' : ''} onchange="updateCouncilVote(${m.id}, 'reject')" style="width:auto; margin:0;"/>
                        ❌ مخالف
                    </label>
                    <label style="display:flex; align-items:center; gap:5px; cursor:pointer; padding:5px 10px; border-radius:4px; font-size:12px; ${currentVote === 'abstain' ? 'background:#e9ecef; color:#6c757d; font-weight:bold;' : 'background:#f8f9fa; color:#666;'}">
                        <input type="radio" name="vote-${m.id}" value="abstain" ${currentVote === 'abstain' ? 'checked' : ''} onchange="updateCouncilVote(${m.id}, 'abstain')" style="width:auto; margin:0;"/>
                        ⏸️ ممتنع
                    </label>
                </div>
                <input type="text" placeholder="توضیح (اختیاری)" value="${currentComment}" oninput="updateCouncilComment(${m.id}, this.value)" style="width:100%; padding:6px 10px; border:1px solid #ddd; border-radius:4px; font-family:'Vazirmatn',Tahoma,sans-serif; font-size:11px;"/>
            </div>
        `;
    }).join('');

    document.getElementById('council-vote-summary').innerHTML = summaryHtml;
    document.getElementById('council-vote-members').innerHTML = membersHtml;
}

// ============================================
// آپدیت رأی
// ============================================
function updateCouncilVote(memberId, vote) {
    const member = councilVoteData.members.find(m => m.id === memberId);
    if (!member) return;

    if (!member.current_vote) {
        member.current_vote = { vote, comment: '' };
    } else {
        member.current_vote.vote = vote;
    }

    renderCouncilVoteModal();
}

function updateCouncilComment(memberId, comment) {
    const member = councilVoteData.members.find(m => m.id === memberId);
    if (!member) return;

    if (!member.current_vote) {
        member.current_vote = { vote: '', comment };
    } else {
        member.current_vote.comment = comment;
    }
}

// ============================================================
// ذخیره رأی‌ها
// ============================================================
async function submitCouncilVote() {
    if (!councilVoteData) return;

    // جمع‌آوری رأی‌ها
    const votes = councilVoteData.members
        .filter(m => m.current_vote && m.current_vote.vote)
        .map(m => ({
            council_member_id: m.id,
            vote: m.current_vote.vote,
            comment: m.current_vote.comment || null,
        }));

    if (votes.length === 0) {
        showToast('حداقل یک رأی باید ثبت شود', 'error');
        return;
    }

    if (!confirm(`آیا ${toPersianNumbers(votes.length)} رأی ثبت شود؟`)) return;

    const btn = document.getElementById('btn-council-vote-save');
    btn.disabled = true;
    btn.textContent = 'در حال ثبت...';

    try {
        const res = await fetch(`/api/acquisition/${caseId}/council-vote`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ votes })
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'خطا');

        showToast(data.message || 'رأی‌ها ثبت شد');
        closeCouncilVoteModal();
        await loadData();

    } catch (error) {
        showToast(error.message, 'error');
    } finally {
        btn.disabled = false;
        btn.textContent = '🗳️ ثبت رأی‌ها';
    }
}

// ============================================
// شروع
// ============================================
document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('council-vote-modal')?.addEventListener('click', (e) => {
        if (e.target.id === 'council-vote-modal') closeCouncilVoteModal();
    });
});