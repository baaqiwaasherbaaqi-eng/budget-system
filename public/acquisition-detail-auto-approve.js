// ============================================
// Acquisition Detail — مرحله ۹: تصویب خودکار
// ============================================

// ============================================
// نمایش بنر «تصویب خودکار»
// ============================================
function renderAutoApprovedBanner() {
    if (!caseData) return;
    if (caseData.current_status !== 'auto_approved') return;

    const container = document.getElementById('auto-approved-banner');
    if (!container) return;

    container.innerHTML = `
        <div style="background:#d4edda; border-right:4px solid #28a745; padding:15px; border-radius:8px; margin-bottom:15px;">
            <div style="display:flex; align-items:center; gap:10px;">
                <span style="font-size:24px;">✅</span>
                <div>
                    <div style="font-weight:bold; color:#155724; font-size:14px;">تصویب خودکار</div>
                    <div style="color:#155724; font-size:12px; margin-top:3px;">
                        این پرونده به دلیل گذشت مهلت ۱۵ روزه هیئت تطبیق، به صورت خودکار تصویب شد.
                    </div>
                </div>
            </div>
        </div>
    `;
    container.style.display = 'block';
}

// ============================================
// شروع
// ============================================
document.addEventListener('DOMContentLoaded', () => {
    // بعد از loadData، بنر رو نشون بده
    if (typeof window.loadData === 'function') {
        const originalLoadData = window.loadData;
        window.loadData = async function() {
            await originalLoadData();
            renderAutoApprovedBanner();
        };
    }
});