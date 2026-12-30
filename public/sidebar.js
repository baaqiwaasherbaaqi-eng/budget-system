// ============================================
// Sidebar مشترک سامانه بودجه
// ============================================
// بررسی اعتبار توکن (اگه توی common.js نبود)
if (typeof isTokenValid === 'undefined') {
  window.isTokenValid = function () {
    const token = localStorage.getItem('token');
    if (!token) return false;

    try {
      const parts = token.split('.');
      if (parts.length < 2) return false;

      const payload = JSON.parse(atob(parts[0]));

      if (payload.exp && payload.exp < Date.now()) {
        return false;
      }

      return true;
    } catch {
      return false;
    }
  };
}

// ============================================
// لود Permission های کاربر
// ============================================
let userPermissions = null;

async function loadUserPermissions() {
    if (userPermissions !== null) return userPermissions;
    
    try {
        const token = localStorage.getItem('token');
        const res = await fetch('/api/me/permissions', {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        if (!res.ok) {
            userPermissions = {};
            return {};
        }
        
        const data = await res.json();
        userPermissions = data.permissions || {};
        return userPermissions;
    } catch (error) {
        console.error('Permission load error:', error);
        userPermissions = {};
        return {};
    }
}

function hasPermission(key) {
    if (!userPermissions) return false;
    return userPermissions[key] === true;
}



async function renderSidebar() {
  const user = JSON.parse(localStorage.getItem("user") || "{}");
  const currentPath = window.location.pathname;

  if (!isTokenValid()) {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    window.location.href = "/login.html";
    return;
  }

  await loadUserPermissions();

  const allMenus = [
    {
      icon: "🏠",
      title: "داشبورد",
      url: "/dashboard.html",
      permission: null,
    },
    {
      icon: "📂",
      title: "اطلاعات پایه",
      url: "/base-info.html",
      permission: "base_info.view",
    },
     {
      icon: "🏠",
      title: "سامانه املاک",
      permission: "real_estate.view",
      children: [
        { icon: "📋", title: "لیست املاک", url: "/real-estate.html", permission: "real_estate.view" },
        { icon: "🏗️", title: "فرآیند تملک", url: "/acquisition.html", permission: "acquisition.view" },
        { icon: "⚖️", title: "کارشناسان رسمی", url: "/official-experts.html", permission: "acquisition.view" },
        { icon: "📥", title: "کارتابل من", url: "/inbox.html", permission: null },
      ],
    },

    {
      icon: "👥",
      title: hasPermission('persons.view') ? "اشخاص" : "پرونده من",
      url: hasPermission('persons.view') ? "/persons.html" : "/employee-profile.html?my=1",
      permission: null,
    },
    {
      icon: "💼",
      title: "حقوق و دستمزد",
      permission: "budget.view",
      children: [
        { icon: "🧮", title: "محاسبه حقوق", url: "/payroll-calculate.html", permission: "budget.view" },
        { icon: "💰", title: "کسورات و وام‌ها", url: "/employee-deductions.html", permission: "budget.view" },
        { icon: "📅", title: "حضور و غیاب", url: "/attendance.html", permission: "budget.view" },
      ],
    },

    // ============================================
    // گروه جدید: بودجه
    // ============================================
    {
      icon: "💰",
      title: "بودجه",
      permission: "budget.view",
      children: [
        { icon: "💰", title: "بودجه پیشنهادی", url: "/budget-proposals.html", permission: "budget.view"},
        { icon: "💳", title: "تخصیص اعتبار", url: "/allocations.html", permission: "allocations.view", isDisabled: true },
        { icon: "💸", title: "تامین اعتبار", url: "/executions.html", permission: "executions.view", isDisabled: true },
        { icon: "🔄", title: "اصلاح بودجه", url: "/revisions.html", permission: "budget.view", isDisabled: true },
        { icon: "📋", title: "تفریغ بودجه", url: "/tafriq.html", permission: "reports.view", isDisabled: true },
        { icon: "📈", title: "گزارشات", url: "/reports.html", permission: "reports.view", isDisabled: true },
        { icon: "📊", title: "گزارش پیشرفته", url: "/advanced-reports.html", permission: "reports.view", isDisabled: true },
      ],
    },

    {
      icon: "📅",
      title: "سال مالی",
      url: "/fiscal-years.html",
      permission: "fiscal_years.view",
    },
    {
      icon: "👥",
      title: "مدیریت کاربران",
      url: "/users.html",
      permission: "users.view",
    },
    {
      icon: "📜",
      title: "لاگ سیستم",
      url: "/audit-log.html",
      permission: "audit_log.view",
    },
    {
      icon: "⚙️",
      title: "تنظیمات محاسبات",
      url: "/payroll-settings.html",
      permission: "base_info.view",
    },
  ];

  let visibleMenus = allMenus.filter((m) => {
    if (!m.permission) return true;
    return hasPermission(m.permission);
  });

  const sidebarHTML = `
        <button class="sidebar-toggle" onclick="toggleSidebar()" id="sidebar-toggle">☰</button>
        <div class="sidebar" id="sidebar">
            <div class="sidebar-header">
                <h3>💰 سامانه بودجه</h3>
                <button class="sidebar-close" onclick="toggleSidebar()">✕</button>
            </div>
            <div class="sidebar-user">
                <div class="user-name">${user.full_name || ""}</div>
                <div class="user-role">${getRoleLabel(user.role)}</div>
            </div>
            <nav class="sidebar-nav">
                ${visibleMenus
                  .map((menu) => {
                    // ============================================
                    // گروه با Submenu
                    // ============================================
                    if (menu.children && menu.children.length > 0) {
                      const childrenVisible = menu.children.filter((child) => {
                        if (!child.permission) return true;
                        return hasPermission(child.permission);
                      });

                      if (childrenVisible.length === 0) return "";

                      const hasActiveChild = childrenVisible.some(
                        (child) => currentPath === child.url
                      );

                      return `
            <div class="sidebar-group ${hasActiveChild ? "active" : ""}">
              <button class="sidebar-link sidebar-group-toggle" onclick="toggleSidebarGroup(this)">
                <span class="sidebar-icon">${menu.icon}</span>
                <span class="sidebar-text">${menu.title}</span>
                <span class="sidebar-arrow">▼</span>
              </button>
              <div class="sidebar-submenu ${hasActiveChild ? "open" : ""}">
                ${childrenVisible
                  .map((child) => {
                    // 👇 اگه فرزند isDisabled بود
                    if (child.isDisabled) {
                      return `
                        <a href="#" class="sidebar-link sidebar-sublink disabled-link" onclick="event.preventDefault(); showDisabledMessage();" title="به‌زودی فعال می‌شود">
                          <span class="sidebar-icon">${child.icon}</span>
                          <span class="sidebar-text">${child.title}</span>
                          <span style="margin-right: auto; font-size: 11px; color: #999;">🔒</span>
                        </a>
                      `;
                    }
                    return `
                      <a href="${child.url}" class="sidebar-link sidebar-sublink ${
                        currentPath === child.url ? "active" : ""
                      }">
                        <span class="sidebar-icon">${child.icon}</span>
                        <span class="sidebar-text">${child.title}</span>
                      </a>
                    `;
                  })
                  .join("")}
              </div>
            </div>
          `;
                    }

                    // ============================================
                    // آیتم معمولی (بدون فرزند)
                    // ============================================
                    if (menu.isDisabled) {
                      return `
          <a href="#" class="sidebar-link disabled-link" onclick="event.preventDefault(); showDisabledMessage();" title="به‌زودی فعال می‌شود">
            <span class="sidebar-icon">${menu.icon}</span>
            <span class="sidebar-text">${menu.title}</span>
            <span style="margin-right: auto; font-size: 12px; color: #999;">🔒</span>
          </a>
        `;
                    }

                    return `
          <a href="${menu.url}" class="sidebar-link ${
                      currentPath === menu.url ? "active" : ""
                    }">
            <span class="sidebar-icon">${menu.icon}</span>
            <span class="sidebar-text">${menu.title}</span>
          </a>
        `;
                  })
                  .join("")}
            </nav>
            <div class="sidebar-footer">
                <button class="sidebar-logout" onclick="sidebarLogout()">
                    🚪 خروج
                </button>
            </div>
        </div>
        <div class="sidebar-overlay" onclick="toggleSidebar()" id="sidebar-overlay"></div>
    `;

  document.body.insertAdjacentHTML("afterbegin", sidebarHTML);
}
function getRoleLabel(role) {
  const labels = {
    admin: "مدیر سیستم",
    manager: "مدیر",
    expert: "کارشناس",
    viewer: "بازدیدکننده",
    province: "استانداری",
    ministry: "وزارت کشور",
  };
  return labels[role] || role;
}

// ============================================
// باز/بسته کردن Submenu
// ============================================
function toggleSidebarGroup(btn) {
  const group = btn.closest('.sidebar-group');
  const submenu = group.querySelector('.sidebar-submenu');
  
  group.classList.toggle('open');
  submenu.classList.toggle('open');
}

function toggleSidebar() {
  const sidebar = document.getElementById("sidebar");
  const overlay = document.getElementById("sidebar-overlay");
  const toggleBtn = document.getElementById("sidebar-toggle");

  sidebar.classList.toggle("open");
  overlay.classList.toggle("open");

  if (sidebar.classList.contains("open")) {
    toggleBtn.style.display = "none";
  } else {
    toggleBtn.style.display = "block";
  }
}

function sidebarLogout() {
  if (confirm("مطمئن هستید خارج می‌شوید؟")) {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    window.location.href = "/login.html";
  }
}

// ============================================
// تغییر تم (Dark Mode)
// ============================================
function toggleDarkMode() {
    document.body.classList.toggle("dark");
    const isDark = document.body.classList.contains("dark");
    localStorage.setItem("theme", isDark ? "dark" : "light");
    
    const themeBtn = document.getElementById("theme-btn");
    if (themeBtn) {
        themeBtn.textContent = isDark ? "☀️" : "🌙";
    }
}

// راه‌اندازی موقع لود
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", async () => {
    await renderSidebar();
    renderTopBar();
  });
} else {
  (async () => {
    await renderSidebar();
    renderTopBar();
  })();
}

// ============================================
// Breadcrumb - نمایش مسیر
// ============================================

function renderBreadcrumb() {
  const currentPath = window.location.pathname;
  
  // نقشه مسیرها
  const pathMap = {
    "/dashboard.html": { icon: "🏠", title: "داشبورد", parent: null },
    "/base-info.html": {
      icon: "📂",
      title: "اطلاعات پایه",
      parent: "/dashboard.html",
    },
    "/municipality-info.html": {
      icon: "🏛️",
      title: "مشخصات شهرداری",
      parent: "/base-info.html",
    },
    "/payroll-calculate.html": {
      icon: "🧮",
      title: "محاسبه حقوق",
      parent: "/dashboard.html",
    },
    "/employee-deductions.html": {
      icon: "💰",
      title: "کسورات و وام‌ها",
      parent: "/dashboard.html",
    },
    "/attendance.html": {
      icon: "📅",
      title: "حضور و غیاب",
      parent: "/dashboard.html",
    },

    "/fiscal-years.html": {
      icon: "📅",
      title: "سال مالی",
      parent: "/dashboard.html",
    },
    "/economic-classifications.html": {
      icon: "💰",
      title: "طبقه‌بندی اقتصادی",
      parent: "/base-info.html",
    },
    "/organizations.html": {
      icon: "🏢",
      title: "ساختار سازمانی",
      parent: "/base-info.html",
    },
    "/strategic-plan.html": {
      icon: "🎯",
      title: "برنامه راهبردی",
      parent: "/base-info.html",
    },
    "/budget-proposals.html": {
      icon: "💰",
      title: "بودجه پیشنهادی",
      parent: "/dashboard.html",
    },
    "/reports.html": {
      icon: "📈",
      title: "گزارشات",
      parent: "/dashboard.html",
    },
    "/allocations.html": {
      icon: "💳",
      title: "تخصیص اعتبار",
      parent: "/dashboard.html",
    },
    "/executions.html": {
      icon: "💸",
      title: "تامین اعتبار",
      parent: "/dashboard.html",
    },
    "/users.html": {
      icon: "👥",
      title: "مدیریت کاربران",
      parent: "/dashboard.html",
    },
    "/revisions.html": {
      icon: "🔄",
      title: "اصلاح بودجه",
      parent: "/dashboard.html",
    },
    "/advanced-reports.html": {
      icon: "📊",
      title: "گزارش پیشرفته",
      parent: "/dashboard.html",
    },
    "/tafriq.html": {
      icon: "📋",
      title: "تفریغ بودجه",
      parent: "/dashboard.html",
    },
    "/goods.html": {
      icon: "📦",
      title: "کالا و خدمات",
      parent: "/base-info.html",
    },
        "/real-estate.html": {
      icon: "🏠",
      title: "سامانه املاک",
      parent: "/base-info.html",
    },
    "/persons.html": {
      icon: "👥",
      title: "اشخاص",
      parent: "/base-info.html",
    },
    "/neighborhoods.html": {
  icon: "📍",
  title: "محله‌ها",
  parent: "/base-info.html",
},
    "/employee-profile.html": {
      icon: "📁",
      title: "پرونده پرسنلی",
      parent: "/persons.html",
    },
    "/economic-rates.html": {
    icon: "📊",
    title: "نرخ‌های اقتصادی",
    parent: "/base-info.html",
},


    "/real-estate.html": {
      icon: "🏠",
      title: "سامانه املاک",
      parent: "/base-info.html",
    },
    "/acquisition.html": {
      icon: "🏗️",
      title: "فرآیند تملک",
      parent: "/real-estate.html",
    },
    "/acquisition-detail.html": {
      icon: "📋",
      title: "جزئیات پرونده تملک",
      parent: "/acquisition.html",
    },
       "/inbox.html": {
      icon: "📥",
      title: "کارتابل من",
      parent: "/real-estate.html",
    },
    "/official-experts.html": {
      icon: "⚖️",
      title: "کارشناسان رسمی",
      parent: "/real-estate.html",
    },
  };
  
  const current = pathMap[currentPath];
  
  // اگه صفحه داشبورد یا ناشناخته بود، breadcrumb نشون نده
  if (!current || currentPath === '/dashboard.html') {
      return;
  }
  
  // ساخت مسیر از ریشه تا صفحه فعلی
  const breadcrumbs = [];
  let path = currentPath;
  
  while (path) {
      const item = pathMap[path];
      if (!item) break;
      breadcrumbs.unshift({ path, ...item });
      path = item.parent;
  }
  
  // ساخت HTML
  const breadcrumbHTML = `
      <div class="breadcrumb">
          ${breadcrumbs.map((item, index) => {
              const isLast = index === breadcrumbs.length - 1;
              
              if (isLast) {
                  return `<span class="breadcrumb-item current">
                      <span>${item.icon}</span>
                      <span>${item.title}</span>
                  </span>`;
              } else {
                  return `<a href="${item.path}" class="breadcrumb-item">
                      <span>${item.icon}</span>
                      <span>${item.title}</span>
                  </a>
                  <span class="breadcrumb-separator">◄</span>`;
              }
          }).join('')}
      </div>
  `;
  
  // اضافه کردن به صفحه
  const container = document.querySelector('.container');
  if (container) {
      // چک کن که قبلاً اضافه نشده باشه
      const existing = container.querySelector('.breadcrumb');
      if (existing) existing.remove();
      
      container.insertAdjacentHTML('afterbegin', breadcrumbHTML);
  }
}

// ============================================
// Breadcrumb - نمایش مسیر
// ============================================

function renderBreadcrumb() {
  let currentPath = window.location.pathname;
  
  // اگه بدون .html بود، اضافه کن
  if (!currentPath.endsWith('.html') && currentPath !== '/') {
      currentPath = currentPath + '.html';
  }
  
  // نقشه مسیرها
  const pathMap = {
    "/dashboard.html": { icon: "🏠", title: "داشبورد", parent: null },
    "/base-info.html": {
      icon: "📂",
      title: "اطلاعات پایه",
      parent: "/dashboard.html",
    },
    "/municipality-info.html": {
      icon: "🏛️",
      title: "مشخصات شهرداری",
      parent: "/base-info.html",
    },
    "/fiscal-years.html": {
      icon: "📅",
      title: "سال مالی",
      parent: "/dashboard.html",
    },
    "/economic-classifications.html": {
      icon: "💰",
      title: "طبقه‌بندی اقتصادی",
      parent: "/base-info.html",
    },
    "/organizations.html": {
      icon: "🏢",
      title: "ساختار سازمانی",
      parent: "/base-info.html",
    },
    "/strategic-plan.html": {
      icon: "🎯",
      title: "برنامه راهبردی",
      parent: "/base-info.html",
    },
    "/budget-proposals.html": {
      icon: "💰",
      title: "بودجه پیشنهادی",
      parent: "/dashboard.html",
    },
    "/reports.html": {
      icon: "📈",
      title: "گزارشات",
      parent: "/dashboard.html",
    },
    "/allocations.html": {
      icon: "💳",
      title: "تخصیص اعتبار",
      parent: "/dashboard.html",
    },
    "/executions.html": {
      icon: "💸",
      title: "تامین اعتبار",
      parent: "/dashboard.html",
    },
    "/users.html": {
      icon: "👥",
      title: "مدیریت کاربران",
      parent: "/dashboard.html",
    },
    "/revisions.html": {
      icon: "🔄",
      title: "اصلاح بودجه",
      parent: "/dashboard.html",
    },
    "/advanced-reports.html": {
      icon: "📊",
      title: "گزارش پیشرفته",
      parent: "/dashboard.html",
    },
    "/tafriq.html": {
      icon: "📋",
      title: "تفریغ بودجه",
      parent: "/dashboard.html",
    },
    "/audit-log.html": {
      icon: "📜",
      title: "لاگ سیستم",
      parent: "/dashboard.html",
    },
    "/accounting.html": {
      icon: "📒",
      title: "حسابداری",
      parent: "/base-info.html",
    },
    "/operational-classifications.html": {
      icon: "📊",
      title: "طبقه‌بندی عملیاتی",
      parent: "/base-info.html",
    },
    "/budget-types.html": {
      icon: "🏷️",
      title: "نوع اعتبار و مصرف",
      parent: "/base-info.html",
    },
    "/goods.html": {
      icon: "📦",
      title: "کالا و خدمات",
      parent: "/base-info.html",
    },
        "/real-estate.html": {
      icon: "🏠",
      title: "سامانه املاک",
      parent: "/base-info.html",
    },
    "/persons.html": {
      icon: "👥",
      title: "اشخاص",
      parent: "/base-info.html",
    },
    "/employee-profile.html": {
      icon: "📁",
      title: "پرونده پرسنلی",
      parent: "/persons.html",
    },
    "/payroll-settings.html": {
      icon: "⚙️",
      title: "تنظیمات محاسبات",
      parent: "/base-info.html",
    },
"/neighborhoods.html": {
  icon: "📍",
  title: "محله‌ها",
  parent: "/base-info.html",
},

    "/payroll-calculate.html": {
      icon: "🧮",
      title: "محاسبه حقوق",
      parent: "/dashboard.html",
    },
    "/employee-deductions.html": {
      icon: "💰",
      title: "کسورات و وام‌ها",
      parent: "/dashboard.html",
    },
    "/attendance.html": {
      icon: "📅",
      title: "حضور و غیاب",
      parent: "/dashboard.html",
    },

    "/economic-rates.html": {
    icon: "📊",
    title: "نرخ‌های اقتصادی",
    parent: "/base-info.html",
},

    "/real-estate.html": {
      icon: "🏠",
      title: "سامانه املاک",
      parent: "/base-info.html",
    },
    "/acquisition.html": {
      icon: "🏗️",
      title: "فرآیند تملک",
      parent: "/real-estate.html",
    },
    "/acquisition-detail.html": {
      icon: "📋",
      title: "جزئیات پرونده تملک",
      parent: "/acquisition.html",
    },
      "/inbox.html": {
      icon: "📥",
      title: "کارتابل من",
      parent: "/real-estate.html",
    },
    "/official-experts.html": {
      icon: "⚖️",
      title: "کارشناسان رسمی",
      parent: "/real-estate.html",
    },
  };
  
  const current = pathMap[currentPath];
  
  // اگه صفحه داشبورد یا ناشناخته بود، breadcrumb نشون نده
  if (!current || currentPath === '/dashboard.html') {
      return;
  }
  
  // ساخت مسیر از ریشه تا صفحه فعلی
  const breadcrumbs = [];
  let path = currentPath;
  
  while (path) {
      const item = pathMap[path];
      if (!item) break;
      breadcrumbs.unshift({ path, ...item });
      path = item.parent;
  }
  
  // ساخت HTML
  const breadcrumbHTML = `
      <div class="breadcrumb">
          ${breadcrumbs.map((item, index) => {
              const isLast = index === breadcrumbs.length - 1;
              
              if (isLast) {
                  return `<span class="breadcrumb-item current">
                      <span>${item.icon}</span>
                      <span>${item.title}</span>
                  </span>`;
              } else {
                  return `<a href="${item.path}" class="breadcrumb-item">
                      <span>${item.icon}</span>
                      <span>${item.title}</span>
                  </a>
                  <span class="breadcrumb-separator">◄</span>`;
              }
          }).join('')}
      </div>
  `;
  

    // اضافه کردن به صفحه
    const header = document.querySelector('.header');
    const container = document.querySelector('.container');
    
    // چک کن که قبلاً اضافه نشده باشه
    const existing = document.querySelector('.breadcrumb');
    if (existing) existing.remove();
    
    if (header) {
        // بعد از هدر اضافه کن
        header.insertAdjacentHTML('afterend', breadcrumbHTML);
    } else if (container) {
        // اگه هدر نبود، اول container
        container.insertAdjacentHTML('afterbegin', breadcrumbHTML);
    }
}

// راه‌اندازی breadcrumb بعد از sidebar
window.addEventListener('load', function() {
  setTimeout(renderBreadcrumb, 200);
});


// ============================================
// لود footer
// ============================================
(function() {
    if (!document.getElementById('footer-script')) {
        const script = document.createElement('script');
        script.id = 'footer-script';
        script.src = '/footer.js';
        document.head.appendChild(script);
    }
})();

// ============================================
// لود کلید میانبر Ctrl+S
// ============================================
(function() {
    if (!document.getElementById('save-shortcut-script')) {
        const script = document.createElement('script');
        script.id = 'save-shortcut-script';
        script.src = '/save-shortcut.js';
        document.head.appendChild(script);
    }
})();

// ============================================
// اعمال فونت Vazirmatn روی همه فیلدهای ورودی
// ============================================
(function applyInputFont() {
  function apply() {
      // اضافه کردن style
      if (!document.getElementById('input-font-style')) {
          const style = document.createElement('style');
          style.id = 'input-font-style';
          style.textContent = `
              input, select, textarea, button,
              input[type="text"], input[type="number"], 
              input[type="email"], input[type="tel"],
              .amount-input, .number-input, .percent-input {
                  font-family: 'Vazirmatn', 'Tahoma', sans-serif !important;
              }
          `;
          document.head.appendChild(style);
      }

      // اعمال مستقیم با JS (برای اطمینان)
      const applyToAll = () => {
          document.querySelectorAll('input, select, textarea, button').forEach(el => {
              el.style.setProperty('font-family', "'Vazirmatn', Tahoma, sans-serif", 'important');
          });
      };

      applyToAll();

      // هر ۱ ثانیه دوباره چک کن (برای فیلدهای داینامیک)
      setInterval(applyToAll, 1000);
  }

  if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', apply);
  } else {
      apply();
  }
})();

// ============================================
// لود CSS مشترک
// ============================================
(function() {
    // Tree CSS
    if (!document.getElementById('tree-styles')) {
        const link = document.createElement('link');
        link.id = 'tree-styles';
        link.rel = 'stylesheet';
        link.href = '/tree.css';
        document.head.appendChild(link);
    }
    
    // Dark Mode CSS
    if (!document.getElementById('dark-styles')) {
        const link = document.createElement('link');
        link.id = 'dark-styles';
        link.rel = 'stylesheet';
        link.href = '/dark.css';
        document.head.appendChild(link);
    }
})();

// ============================================
// لود CSS مشترک جدول
// ============================================
(function() {
    if (!document.getElementById('table-styles')) {
        const link = document.createElement('link');
        link.id = 'table-styles';
        link.rel = 'stylesheet';
        link.href = '/table.css';
        document.head.appendChild(link);
    }
})();

// ============================================
// Top Bar مشترک
// ============================================
function renderTopBar() {
  const user = JSON.parse(localStorage.getItem("user") || "{}");
  const currentPath = window.location.pathname;

  // توی صفحه لاگین نمایش نده
  if (currentPath === "/login.html" || currentPath === "/") return;

  const initial = user.full_name ? user.full_name.charAt(0) : "?";

  // عنوان صفحه بر اساس مسیر
  const pageTitles = {
    "/dashboard.html": { icon: "🏠", title: "داشبورد" },
    "/base-info.html": { icon: "📂", title: "اطلاعات پایه" },
    "/persons.html": { icon: "👥", title: "اشخاص" },
    "/neighborhoods.html": { icon: "📍", title: "محله‌ها" },
    "/budget-proposals.html": { icon: "💰", title: "بودجه پیشنهادی" },
    "/allocations.html": { icon: "💳", title: "تخصیص اعتبار" },
    "/executions.html": { icon: "💸", title: "تامین اعتبار" },
    "/revisions.html": { icon: "🔄", title: "اصلاح بودجه" },
    "/reports.html": { icon: "📈", title: "گزارشات" },
    "/advanced-reports.html": { icon: "📊", title: "گزارش پیشرفته" },
    "/tafriq.html": { icon: "📋", title: "تفریغ بودجه" },
    "/fiscal-years.html": { icon: "📅", title: "سال مالی" },
    "/users.html": { icon: "👥", title: "مدیریت کاربران" },
    "/permissions.html": { icon: "🔐", title: "مدیریت دسترسی‌ها" },
    "/audit-log.html": { icon: "📜", title: "لاگ سیستم" },
    "/municipality-info.html": { icon: "🏛️", title: "مشخصات شهرداری" },
    "/organizations.html": { icon: "🏢", title: "ساختار سازمانی" },
    "/economic-classifications.html": {
      icon: "💰",
      title: "طبقه‌بندی اقتصادی",
    },
    "/strategic-plan.html": { icon: "🎯", title: "برنامه راهبردی" },
    "/operational-classifications.html": {
      icon: "📊",
      title: "طبقه‌بندی عملیاتی",
    },
    "/accounting.html": { icon: "📒", title: "حسابداری" },
    "/budget-types.html": { icon: "🏷️", title: "نوع اعتبار و مصرف" },
    "/goods.html": { icon: "📦", title: "کالا و خدمات" },
        "/real-estate.html": { icon: "🏠", title: "سامانه املاک" },
    "/economic-rates.html": { icon: "📊", title: "نرخ‌های اقتصادی" },
        "/real-estate.html": { icon: "🏠", title: "سامانه املاک" },
    "/acquisition.html": { icon: "🏗️", title: "فرآیند تملک" },
    "/acquisition-detail.html": { icon: "📋", title: "جزئیات پرونده" },
    "/inbox.html": { icon: "📥", title: "کارتابل من" },
    "/official-experts.html": { icon: "⚖️", title: "کارشناسان رسمی" },
  };

  const pageInfo = pageTitles[currentPath] || {
    icon: "📄",
    title: "سامانه بودجه",
  };

  const topBarHTML = `
        <div class="top-bar" id="top-bar">
            <div class="top-bar-user">
                <div class="top-bar-avatar">${initial}</div>
                <div class="top-bar-info">
                    <div class="top-bar-name">${user.full_name || "کاربر"}</div>
                    <div class="top-bar-role">${getRoleLabel(user.role)}</div>
                </div>
            </div>
            
            <div class="top-bar-title">
                <span class="top-bar-title-icon">${pageInfo.icon}</span>
                <span class="top-bar-title-text">${pageInfo.title}</span>
            </div>
            
            <div class="top-bar-actions">
                ${
                  currentPath !== "/dashboard.html"
                    ? `
                    <button class="top-bar-back" onclick="history.back()" title="بازگشت">
                        ↩️
                    </button>
                `
                    : ""
                }
                <button class="top-bar-theme" onclick="toggleDarkMode()" id="theme-btn" title="تغییر تم">
                    ${localStorage.getItem("theme") === "dark" ? "☀️" : "🌙"}
                </button>
                <button class="top-bar-logout" onclick="sidebarLogout()">
                    🚪 خروج
                </button>
            </div>
        </div>
    `;

  // لود تم ذخیره‌شده
  if (localStorage.getItem("theme") === "dark") {
    document.body.classList.add("dark");
  }

  // اضافه کردن به بالای body
  document.body.insertAdjacentHTML("afterbegin", topBarHTML);

  // مخفی کردن header قدیمی
  const oldHeader = document.querySelector(".header");
  if (oldHeader) {
    oldHeader.style.display = "none";
  }
}




// ============================================
// پیام برای بخش‌های غیرفعال
// ============================================
function showDisabledMessage() {
    // ایجاد یک Toast موقت
    const toast = document.createElement('div');
    toast.style.cssText = 'position: fixed; bottom: 30px; left: 50%; transform: translateX(-50%); background: #ffc107; color: #333; padding: 12px 24px; border-radius: 8px; font-size: 14px; box-shadow: 0 4px 15px rgba(0,0,0,0.2); z-index: 10002; font-family: "Vazirmatn", Tahoma, sans-serif; transition: opacity 0.3s;';
    toast.textContent = '⚠️ این بخش در حال توسعه است و به‌زودی فعال می‌شود.';
    document.body.appendChild(toast);
    
    setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}