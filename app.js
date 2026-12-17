(() => {
  'use strict';

  const STORAGE_KEY = 'onepage-ledger.v1';
  const APP_ID = 'one-page-ledger';
  const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const PAGE_SIZE = 8;
  const ACCOUNTS = ['微信', '支付宝', '银行卡', '信用卡', '现金', '其他'];

  const CATEGORIES = {
    expense: [
      { key: 'food', name: '餐饮', color: '#E06A50', icon: 'utensils' },
      { key: 'transport', name: '交通', color: '#3D78C5', icon: 'bus' },
      { key: 'shopping', name: '购物', color: '#D99A28', icon: 'shopping-bag' },
      { key: 'housing', name: '住房', color: '#2D9692', icon: 'house' },
      { key: 'entertainment', name: '休闲娱乐', color: '#8069B5', icon: 'gamepad' },
      { key: 'health', name: '医疗健康', color: '#D15B8A', icon: 'heart-pulse' },
      { key: 'study', name: '学习提升', color: '#80954E', icon: 'graduation' },
      { key: 'travel', name: '旅行', color: '#B87344', icon: 'plane' },
      { key: 'social', name: '人情往来', color: '#BE7B9E', icon: 'gift' },
      { key: 'bills', name: '日用缴费', color: '#508473', icon: 'receipt' },
      { key: 'other_expense', name: '其他支出', color: '#6D7C86', icon: 'ellipsis' }
    ],
    income: [
      { key: 'salary', name: '工资', color: '#177557', icon: 'briefcase' },
      { key: 'bonus', name: '奖金', color: '#D99A28', icon: 'award' },
      { key: 'freelance', name: '副业兼职', color: '#3D78C5', icon: 'laptop' },
      { key: 'investment', name: '投资理财', color: '#8069B5', icon: 'trending-up' },
      { key: 'gift_income', name: '红包礼金', color: '#D15B8A', icon: 'gift' },
      { key: 'other_income', name: '其他收入', color: '#2D9692', icon: 'dollar' }
    ]
  };

  const CATEGORY_MAP = {};
  Object.keys(CATEGORIES).forEach((type) => {
    CATEGORIES[type].forEach((cat) => {
      CATEGORY_MAP[`${type}:${cat.key}`] = { ...cat, type };
    });
  });

  const now = new Date();
  const TODAY_STR = toISO(now);
  const CURRENT_YEAR = now.getFullYear();
  const CURRENT_MONTH_KEY = TODAY_STR.slice(0, 7);

  const ui = {
    view: 'overview',
    overviewPeriod: 'month',
    overviewType: 'expense',
    ledger: {
      search: '',
      type: 'all',
      category: 'all',
      start: '',
      end: '',
      page: 1
    },
    analytics: {
      mode: 'month',
      type: 'expense',
      day: TODAY_STR,
      month: CURRENT_MONTH_KEY,
      year: String(CURRENT_YEAR),
      start: `${CURRENT_MONTH_KEY}-01`,
      end: TODAY_STR
    }
  };

  const txDraft = {
    type: 'expense',
    category: 'food',
    account: '微信',
    editingId: null
  };

  let state = loadState();
  let layerStack = [];
  let confirmResolver = null;
  let storageAvailable = true;
  let deferredInstallPrompt = null;

  init();

  function init() {
    const hashView = window.location.hash.replace('#', '');
    if (['overview', 'ledger', 'analytics'].includes(hashView)) {
      ui.view = hashView;
    }

    const savedMonth = ui.analytics.month;
    if (savedMonth && savedMonth !== CURRENT_MONTH_KEY) {
      ui.analytics.start = `${savedMonth}-01`;
    }

    initPwa();
    bindEvents();
    renderApp();
  }

  function initPwa() {
    window.addEventListener('beforeinstallprompt', (event) => {
      if (typeof event.prompt !== 'function') return;
      event.preventDefault();
      deferredInstallPrompt = event;
      syncInstallUi();
      if (!document.getElementById('installModal').hidden) renderInstallModal();
    });

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      closeLayer('installModal');
      syncInstallUi();
      showToast('一页账已安装到桌面，可以随时点开使用。');
    });

    const secureContext = window.location.protocol === 'https:'
      || ['localhost', '127.0.0.1'].includes(window.location.hostname);
    if ('serviceWorker' in navigator && secureContext) {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // 离线缓存不可用时，网页本身与本地账本仍可正常使用。
      });
    }
  }

  function isStandaloneApp() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  }

  function syncInstallUi() {
    const standalone = isStandaloneApp();
    const topButton = document.getElementById('installAppBtn');
    const dataGroup = document.getElementById('installDataGroup');
    if (topButton) topButton.hidden = standalone;
    if (dataGroup) dataGroup.hidden = standalone;
  }

  function getInstallPlatform() {
    const userAgent = navigator.userAgent || '';
    const isIOS = /iPad|iPhone|iPod/i.test(userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(userAgent);
    if (isIOS) return 'ios';
    if (isAndroid) return 'android';
    return 'desktop';
  }

  function renderInstallModal() {
    const platform = getInstallPlatform();
    const hasNativePrompt = Boolean(deferredInstallPrompt);
    const title = document.getElementById('installModalTitle');
    const intro = document.getElementById('installIntro');
    const steps = document.getElementById('installSteps');
    const nativeButton = document.getElementById('installNativeBtn');
    nativeButton.hidden = !hasNativePrompt;
    title.textContent = platform === 'desktop' ? '安装到电脑桌面' : '添加到手机桌面';

    let stepItems;
    if (hasNativePrompt) {
      intro.textContent = '点击“立即安装”，在系统弹窗中确认，就能从桌面图标直接打开一页账。';
      stepItems = [
        { title: '点击“立即安装”', text: '浏览器会弹出系统安装确认窗口。' },
        { title: '确认添加', text: '安装后从桌面或应用列表点开“一页账”，离线也能使用。' }
      ];
    } else if (platform === 'ios') {
      intro.textContent = '在 iPhone 或 iPad 的 Safari 中，按下面两步添加桌面图标。';
      stepItems = [
        { title: '点击 Safari 的“共享”按钮', iconName: 'share', text: '通常位于屏幕底部工具栏；iPad 可能在右上角。' },
        { title: '选择“添加到主屏幕”', iconName: 'plus', text: '如果没看到，可在弹出的菜单中向下查找。' },
        { title: '点击右上角“添加”', text: '之后从手机桌面点击“一页账”图标即可打开。' }
      ];
    } else if (platform === 'android') {
      intro.textContent = '在手机浏览器的菜单中选择安装，或直接添加到主屏幕。';
      stepItems = [
        { title: '点击浏览器右上角的菜单', iconName: 'more', text: 'Edge、Chrome 等浏览器的位置可能略有不同。' },
        { title: '选择“安装应用”或“添加到主屏幕”', iconName: 'download', text: '不同浏览器的按钮名称会略有差异。' },
        { title: '确认安装', text: '之后从手机桌面点击“一页账”图标即可打开。' }
      ];
    } else {
      intro.textContent = '在 Edge 或 Chrome 中安装后，可像桌面软件一样直接打开。';
      stepItems = [
        { title: '点击地址栏右侧的安装图标', iconName: 'download', text: '也可以打开浏览器菜单，选择“安装一页账”或“应用”。' },
        { title: '确认安装', text: '之后从桌面、开始菜单或应用列表搜索“一页账”即可打开。' }
      ];
    }

    steps.innerHTML = stepItems.map((item, index) => `
      <li class="install-step">
        <span class="step-number">${index + 1}</span>
        <span>
          <strong>${item.iconName ? icon(item.iconName) : ''}${esc(item.title)}</strong>
          <small>${esc(item.text)}</small>
        </span>
      </li>
    `).join('');
  }

  function openInstallModal() {
    if (isStandaloneApp()) {
      showToast('一页账已经安装，可以直接从桌面图标打开。');
      return;
    }
    renderInstallModal();
    openLayer('installModal');
  }

  async function installNativeApp() {
    if (!deferredInstallPrompt) {
      renderInstallModal();
      return;
    }
    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice && choice.outcome === 'accepted') {
        closeLayer('installModal');
      } else {
        showToast('已取消安装，也可以按照页面上的步骤手动添加到桌面。');
        renderInstallModal();
      }
    } catch (error) {
      showToast('系统安装窗口未能打开，请按照页面步骤手动添加。', { tone: 'error' });
      renderInstallModal();
    }
  }

  /* ---------- 日期与数字工具 ---------- */

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  function toISO(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  function parseISO(iso) {
    const [year, month, day] = String(iso).split('-').map(Number);
    return new Date(year, month - 1, day);
  }

  function isValidISO(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso))) return false;
    const date = parseISO(iso);
    return !Number.isNaN(date.getTime()) && toISO(date) === iso;
  }

  function addDaysISO(iso, amount) {
    const date = parseISO(iso);
    date.setDate(date.getDate() + amount);
    return toISO(date);
  }

  function diffDays(start, end) {
    const a = parseISO(start);
    const b = parseISO(end);
    const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((utcB - utcA) / 86400000);
  }

  function lastDayOfMonth(year, monthIndex) {
    return toISO(new Date(year, monthIndex + 1, 0));
  }

  function dateInMonth(year, monthIndex, day) {
    const last = new Date(year, monthIndex + 1, 0).getDate();
    return `${year}-${pad2(monthIndex + 1)}-${pad2(Math.min(Math.max(1, day), last))}`;
  }

  function previousMonthKey(monthKey) {
    const [year, month] = monthKey.split('-').map(Number);
    const date = new Date(year, month - 2, 1);
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
  }

  function roundMoney(value) {
    return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  }

  function money(value, decimals = 2) {
    const number = Number(value) || 0;
    const sign = number < 0 ? '-' : '';
    return `${sign}¥${Math.abs(number).toLocaleString('zh-CN', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    })}`;
  }

  function moneyShort(value) {
    const number = Number(value) || 0;
    const abs = Math.abs(number);
    const sign = number < 0 ? '-' : '';
    if (abs >= 100000000) {
      return `${sign}¥${(abs / 100000000).toFixed(2).replace(/\.?0+$/, '')}亿`;
    }
    if (abs >= 10000) {
      const digits = abs >= 100000 ? 1 : 2;
      return `${sign}¥${(abs / 10000).toFixed(digits).replace(/\.?0+$/, '')}万`;
    }
    return `${sign}¥${Math.round(abs).toLocaleString('zh-CN')}`;
  }

  function axisMoney(value) {
    const abs = Math.abs(value);
    if (abs >= 10000) {
      return `${(value / 10000).toFixed(abs >= 100000 ? 0 : 1).replace(/\.0$/, '')}万`;
    }
    if (abs >= 1000) {
      return `${(value / 1000).toFixed(value % 1000 === 0 ? 0 : 1).replace(/\.0$/, '')}k`;
    }
    const rounded = Math.round(value * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  }

  function formatFullDate(iso) {
    const date = parseISO(iso);
    return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 · ${WEEKDAYS[date.getDay()]}`;
  }

  function formatRangeLabel(start, end) {
    const a = parseISO(start);
    const b = parseISO(end);
    if (start === end) return formatFullDate(start);
    if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) {
      return `${a.getFullYear()}年${a.getMonth() + 1}月${a.getDate()}日 - ${b.getDate()}日`;
    }
    if (a.getFullYear() === b.getFullYear()) {
      return `${a.getFullYear()}年${a.getMonth() + 1}月${a.getDate()}日 - ${b.getMonth() + 1}月${b.getDate()}日`;
    }
    return `${a.getFullYear()}年${a.getMonth() + 1}月${a.getDate()}日 - ${b.getFullYear()}年${b.getMonth() + 1}月${b.getDate()}日`;
  }

  function tableDateParts(iso) {
    const date = parseISO(iso);
    return {
      main: `${date.getMonth() + 1}月${date.getDate()}日`,
      sub: `${WEEKDAYS[date.getDay()]}${date.getFullYear() !== CURRENT_YEAR ? ` · ${date.getFullYear()}年` : ''}`
    };
  }

  /* ---------- 数据、示例与存储 ---------- */

  function demoDate(monthOffset, day) {
    const anchor = new Date(CURRENT_YEAR, now.getMonth() + monthOffset, 1);
    let actualDay = day;
    if (monthOffset === 0) {
      actualDay = Math.min(day, now.getDate());
    }
    return dateInMonth(anchor.getFullYear(), anchor.getMonth(), actualDay);
  }

  function buildDemoTransactions() {
    const list = [];
    let sequence = 0;

    const add = (offset, day, type, category, amount, account, note) => {
      const date = demoDate(offset, day);
      const hour = 8 + (sequence % 11);
      const minute = (sequence * 7) % 60;
      list.push({
        id: `demo-${offset}-${sequence}`,
        type,
        category,
        amount: roundMoney(amount),
        account,
        note,
        date,
        createdAt: `${date}T${pad2(hour)}:${pad2(minute)}:00`
      });
      sequence += 1;
    };

    add(0, 2, 'expense', 'housing', 2800, '银行卡', '本月房租');
    add(0, 4, 'expense', 'health', 45, '微信', '常备药品');
    add(0, 5, 'expense', 'shopping', 356.8, '支付宝', '超市采购');
    add(0, 6, 'expense', 'transport', 24, '微信', '地铁通勤');
    add(0, 7, 'expense', 'food', 32, '微信', '工作日午餐');
    add(0, 8, 'income', 'salary', 12800, '银行卡', '本月工资');
    add(0, 9, 'expense', 'bills', 59, '支付宝', '手机话费');
    add(0, 10, 'expense', 'food', 29, '微信', '咖啡');
    add(0, 11, 'income', 'freelance', 1500, '支付宝', '设计小单尾款');
    add(0, 11, 'expense', 'social', 168, '微信', '朋友生日礼物');
    add(0, 12, 'expense', 'entertainment', 76, '支付宝', '周末电影票');
    add(0, 13, 'expense', 'food', 86.4, '微信', '买菜');
    add(0, 14, 'expense', 'transport', 38.5, '支付宝', '晚间打车');
    add(0, 15, 'income', 'investment', 86.4, '支付宝', '货币基金收益');
    add(0, 15, 'expense', 'study', 199, '支付宝', '在线课程');
    add(0, 16, 'expense', 'food', 228, '微信', '周末聚餐');
    add(0, 16, 'expense', 'shopping', 78.4, '微信', '日用品补货');
    add(0, 16, 'expense', 'food', 145.3, '支付宝', '水果与早餐');

    const baseExpenses = [
      [2, 'housing', 2800, '银行卡', '房租'],
      [4, 'shopping', 520, '支付宝', '超市采购'],
      [6, 'food', 41, '微信', '工作日午餐'],
      [8, 'bills', 186, '支付宝', '水电燃气'],
      [10, 'transport', 228, '支付宝', '通勤与打车'],
      [12, 'food', 168, '微信', '周末聚餐'],
      [14, 'entertainment', 138, '微信', '电影与会员'],
      [16, 'food', 486, '支付宝', '买菜与日常'],
      [18, 'health', 92, '微信', '常备药品'],
      [20, 'study', 149, '支付宝', '读书与课程'],
      [22, 'shopping', 236, '微信', '日用品'],
      [24, 'food', 95, '微信', '咖啡与早餐']
    ];

    const profiles = [
      { offset: -1, scale: 1.06, salary: 12200, extras: [[11, 'travel', 860, '信用卡', '短途旅行车票与住宿']] },
      { offset: -2, scale: 0.92, salary: 12200, extraIncome: [[15, 'freelance', 900, '支付宝', '翻译项目']] },
      { offset: -3, scale: 0.78, salary: 12200, extraIncome: [] },
      { offset: -4, scale: 1.12, salary: 12200, extraIncome: [[10, 'bonus', 1500, '银行卡', '季度奖金']] },
      { offset: -5, scale: 0.84, salary: 12200, extraIncome: [[20, 'investment', 148.4, '支付宝', '理财收益']] }
    ];

    profiles.forEach((profile, index) => {
      const dayShift = index % 2;
      add(profile.offset, 8, 'income', 'salary', profile.salary, '银行卡', '月度工资');
      (profile.extraIncome || []).forEach((item) => {
        add(profile.offset, item[0], 'income', item[1], item[2], item[3], item[4]);
      });
      baseExpenses.forEach((item) => {
        add(profile.offset, item[0] + dayShift, 'expense', item[1], roundMoney(item[2] * profile.scale), item[3], item[4]);
      });
      (profile.extras || []).forEach((item) => {
        add(profile.offset, item[0], 'expense', item[1], item[2], item[3], item[4]);
      });
    });

    return list;
  }

  function createDemoState() {
    return {
      app: APP_ID,
      version: 1,
      isDemo: true,
      transactions: buildDemoTransactions(),
      updatedAt: new Date().toISOString()
    };
  }

  function normalizeTransaction(raw, idPrefix = 'tx') {
    if (!raw || typeof raw !== 'object') return null;
    const type = raw.type === 'income' || raw.type === 'expense' ? raw.type : null;
    if (!type) return null;
    const amount = roundMoney(Number(raw.amount));
    if (!Number.isFinite(amount) || amount <= 0 || amount > 999999999) return null;
    if (!isValidISO(raw.date)) return null;
    const category = CATEGORY_MAP[`${type}:${raw.category}`]
      ? raw.category
      : (type === 'expense' ? 'other_expense' : 'other_income');
    const account = ACCOUNTS.includes(raw.account) ? raw.account : '其他';
    const note = typeof raw.note === 'string' ? raw.note.trim().slice(0, 40) : '';
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : makeId(idPrefix),
      type,
      category,
      amount,
      account,
      note,
      date: raw.date,
      createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : new Date().toISOString()
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDemoState();
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.transactions)) return createDemoState();
      return {
        app: APP_ID,
        version: 1,
        isDemo: Boolean(parsed.isDemo),
        transactions: parsed.transactions.map((item) => normalizeTransaction(item)).filter(Boolean),
        updatedAt: parsed.updatedAt || new Date().toISOString()
      };
    } catch (error) {
      storageAvailable = false;
      return createDemoState();
    }
  }

  function persist() {
    state.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      storageAvailable = true;
    } catch (error) {
      if (storageAvailable) {
        storageAvailable = false;
        showToast('浏览器未允许本地保存，请及时导出备份。', { tone: 'error', duration: 5200 });
      }
    }
  }

  function makeId(prefix = 'tx') {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function getCategory(type, key) {
    return CATEGORY_MAP[`${type}:${key}`] || CATEGORIES[type][CATEGORIES[type].length - 1];
  }

  function hexToRgba(hex, alpha) {
    const value = hex.replace('#', '');
    const r = parseInt(value.slice(0, 2), 16);
    const g = parseInt(value.slice(2, 4), 16);
    const b = parseInt(value.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function categoryStyle(category) {
    return `--cat-color:${category.color};--cat-soft:${hexToRgba(category.color, 0.13)};`;
  }

  /* ---------- 通用渲染工具 ---------- */

  function esc(value) {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return String(value ?? '').replace(/[&<>"']/g, (char) => map[char]);
  }

  function icon(name, className = '') {
    return `<svg class="icon ${className}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  }

  function sortedTransactions() {
    return state.transactions.slice().sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return String(b.createdAt).localeCompare(String(a.createdAt));
    });
  }

  function inRange(list, start, end) {
    return list.filter((tx) => tx.date >= start && tx.date <= end);
  }

  function summarize(list) {
    let income = 0;
    let expense = 0;
    list.forEach((tx) => {
      if (tx.type === 'income') income += tx.amount;
      else expense += tx.amount;
    });
    income = roundMoney(income);
    expense = roundMoney(expense);
    const balance = roundMoney(income - expense);
    const savingsRate = income > 0 ? (balance / income) * 100 : null;
    return {
      income,
      expense,
      balance,
      savingsRate,
      count: list.length,
      incomeCount: list.filter((tx) => tx.type === 'income').length,
      expenseCount: list.filter((tx) => tx.type === 'expense').length
    };
  }

  function groupByCategory(list, type) {
    const map = new Map();
    let total = 0;
    list.forEach((tx) => {
      if (tx.type !== type) return;
      const current = map.get(tx.category) || { value: 0, count: 0 };
      current.value = roundMoney(current.value + tx.amount);
      current.count += 1;
      map.set(tx.category, current);
      total = roundMoney(total + tx.amount);
    });

    const items = Array.from(map.entries()).map(([key, info]) => {
      const category = getCategory(type, key);
      return {
        key,
        name: category.name,
        color: category.color,
        icon: category.icon,
        value: info.value,
        count: info.count,
        pct: total > 0 ? (info.value / total) * 100 : 0
      };
    });

    items.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'zh-CN'));
    return { items, total, count: items.reduce((sum, item) => sum + item.count, 0) };
  }

  function demoBanner() {
    if (!state.isDemo) return '';
    return `
      <div class="demo-banner" role="status">
        ${icon('info')}
        <span><strong>正在预览示例账本</strong>，这里的数据仅用于演示。新记一笔时会自动切换为你的个人账本。</span>
        <button class="btn" type="button" data-action="clear-demo">清空示例，开始记账</button>
      </div>
    `;
  }

  function pageHead(eyebrow, title, subtitle, meta = '') {
    return `
      <div class="page-head">
        <div>
          <p class="page-eyebrow">${esc(eyebrow)}</p>
          <h1>${esc(title)}</h1>
          <p>${esc(subtitle)}</p>
        </div>
        ${meta ? `<div class="page-head-meta">${icon('shield')}<span>${esc(meta)}</span></div>` : ''}
      </div>
    `;
  }

  function summaryBand(items) {
    return `
      <section class="summary-band" aria-label="收支摘要">
        ${items.map((item) => `
          <div class="summary-item">
            <div class="summary-label ${item.tone ? `is-${item.tone}` : ''}">
              ${item.icon ? icon(item.icon) : ''}
              <span>${esc(item.label)}</span>
            </div>
            <strong class="summary-value ${item.tone && item.colorValue ? `is-${item.tone}` : ''}">${esc(item.value)}</strong>
            <div class="summary-foot">${item.foot || ''}</div>
          </div>
        `).join('')}
      </section>
    `;
  }

  function deltaMarkup(current, previous, options = {}) {
    const { label = '较上期', inverse = false, suffix = '', isPoint = false } = options;
    const diff = roundMoney(current - previous);
    if (Math.abs(diff) < 0.005) {
      return `<span class="delta is-neutral">持平</span><span>${esc(label)}</span>`;
    }

    let direction = diff > 0 ? 'up' : 'down';
    let text;
    if (isPoint) {
      text = `${diff > 0 ? '+' : '-'}${Math.abs(diff).toFixed(1)}${suffix}`;
    } else if (previous === 0) {
      text = diff > 0 ? '新增' : '减少';
    } else {
      const pct = Math.abs((diff / previous) * 100);
      const value = pct >= 999 ? '999+' : pct.toFixed(1);
      text = `${diff > 0 ? '+' : '-'}${value}%`;
    }

    const good = inverse ? diff < 0 : diff > 0;
    const arrow = direction === 'up' ? 'arrow-up-right' : 'arrow-down-right';
    return `<span class="delta ${good ? 'is-good' : 'is-bad'}">${icon(arrow)}${esc(text)}</span><span>${esc(label)}</span>`;
  }

  /* ---------- 图表 ---------- */

  function buildDonutSVG(items, total, size = 230, label = '分类占比') {
    const center = size / 2;
    const radius = size * 0.345;
    const stroke = size * 0.112;
    const circumference = 2 * Math.PI * radius;
    const startTag = `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="${esc(label)}饼图">`;

    if (!items.length || total <= 0) {
      return `${startTag}<circle cx="${center}" cy="${center}" r="${radius}" fill="none" stroke="#e8ede8" stroke-width="${stroke}"/></svg>`;
    }

    let markup = startTag;
    if (items.length === 1) {
      const item = items[0];
      markup += `
        <circle class="donut-seg" cx="${center}" cy="${center}" r="${radius}" fill="none"
          stroke="${item.color}" stroke-width="${stroke}" transform="rotate(-90 ${center} ${center})"
          data-label="${esc(item.name)}" data-value="${esc(money(item.value))}"
          data-pct="100%" data-count="${item.count}" data-color="${item.color}">
          <title>${esc(item.name)}：${esc(money(item.value))}，占比 100%</title>
        </circle>
      `;
    } else {
      let offset = 0;
      items.forEach((item) => {
        const fullLength = (item.value / total) * circumference;
        const gap = Math.min(2.8, fullLength * 0.24);
        const visibleLength = Math.max(0.7, fullLength - gap);
        const dashOffset = -(offset + gap / 2);
        const pctText = `${item.pct.toFixed(1)}%`;
        markup += `
          <circle class="donut-seg" cx="${center}" cy="${center}" r="${radius}" fill="none"
            stroke="${item.color}" stroke-width="${stroke}"
            stroke-dasharray="${visibleLength.toFixed(2)} ${(circumference - visibleLength).toFixed(2)}"
            stroke-dashoffset="${dashOffset.toFixed(2)}"
            transform="rotate(-90 ${center} ${center})"
            data-label="${esc(item.name)}" data-value="${esc(money(item.value))}"
            data-pct="${pctText}" data-count="${item.count}" data-color="${item.color}">
            <title>${esc(item.name)}：${esc(money(item.value))}，占比 ${pctText}</title>
          </circle>
        `;
        offset += fullLength;
      });
    }
    return `${markup}</svg>`;
  }

  function niceCeil(value) {
    if (!Number.isFinite(value) || value <= 0) return 10;
    const power = Math.pow(10, Math.floor(Math.log10(value)));
    const fraction = value / power;
    let nice;
    if (fraction <= 1) nice = 1;
    else if (fraction <= 2) nice = 2;
    else if (fraction <= 2.5) nice = 2.5;
    else if (fraction <= 5) nice = 5;
    else nice = 10;
    return nice * power;
  }

  function buildBarsSVG(groups, options = {}) {
    const width = options.width || 560;
    const height = options.height || 248;
    const left = 44;
    const right = 14;
    const top = 14;
    const bottom = 31;
    const plotWidth = width - left - right;
    const plotHeight = height - top - bottom;
    const maxValue = Math.max(1, ...groups.map((group) => Math.max(group.income, group.expense)));
    const axisMax = niceCeil(maxValue * 1.04);
    const baseY = top + plotHeight;
    const groupWidth = plotWidth / Math.max(1, groups.length);
    const barWidth = Math.min(18, Math.max(2.2, groupWidth * 0.235));
    const barGap = Math.max(1.3, barWidth * 0.32);
    const gridSteps = 4;
    const aria = esc(options.ariaLabel || '收支柱状图');

    let markup = `<svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${aria}">`;

    for (let i = 0; i <= gridSteps; i += 1) {
      const ratio = i / gridSteps;
      const y = baseY - plotHeight * ratio;
      const value = axisMax * ratio;
      markup += `
        <line x1="${left}" y1="${y.toFixed(2)}" x2="${width - right}" y2="${y.toFixed(2)}"
          stroke="${i === 0 ? '#d6dfd8' : '#e9eee9'}" stroke-width="1" ${i > 0 ? 'stroke-dasharray="3 5"' : ''}/>
        <text x="${left - 8}" y="${(y + 3.5).toFixed(2)}" text-anchor="end" class="axis-label">${esc(axisMoney(value))}</text>
      `;
    }

    const step = options.labelEvery || Math.max(1, Math.ceil(groups.length / 10));
    const labelIndexes = new Set();
    for (let index = 0; index < groups.length; index += step) {
      labelIndexes.add(index);
    }
    if (groups.length) {
      const lastIndex = groups.length - 1;
      const existing = Array.from(labelIndexes);
      const previous = existing[existing.length - 1];
      if (previous === undefined || lastIndex - previous >= Math.max(1, Math.floor(step / 2))) {
        labelIndexes.add(lastIndex);
      }
    }

    groups.forEach((group, index) => {
      const centerX = left + groupWidth * (index + 0.5);
      const incomeHeight = group.income > 0 ? Math.max(2.2, (group.income / axisMax) * plotHeight) : 0;
      const expenseHeight = group.expense > 0 ? Math.max(2.2, (group.expense / axisMax) * plotHeight) : 0;
      const xIncome = centerX - barGap / 2 - barWidth;
      const xExpense = centerX + barGap / 2;
      const radius = Math.min(2.6, barWidth / 2.4);
      const tooltipText = `${group.fullLabel || group.label}｜收入 ${money(group.income)}｜支出 ${money(group.expense)}`;

      markup += `<g class="bar-group" data-bar-tip="${esc(tooltipText)}">`;
      if (incomeHeight) {
        markup += `<rect class="bar-income" x="${xIncome.toFixed(2)}" y="${(baseY - incomeHeight).toFixed(2)}" width="${barWidth.toFixed(2)}" height="${incomeHeight.toFixed(2)}" rx="${radius.toFixed(2)}"/>`;
      }
      if (expenseHeight) {
        markup += `<rect class="bar-expense" x="${xExpense.toFixed(2)}" y="${(baseY - expenseHeight).toFixed(2)}" width="${barWidth.toFixed(2)}" height="${expenseHeight.toFixed(2)}" rx="${radius.toFixed(2)}"/>`;
      }
      markup += `<title>${esc(tooltipText)}</title></g>`;

      if (labelIndexes.has(index)) {
        markup += `<text x="${centerX.toFixed(2)}" y="${height - 10}" text-anchor="middle" class="axis-label">${esc(group.label)}</text>`;
      }
    });

    markup += '</svg>';
    return markup;
  }

  function getLastSixMonths() {
    const groups = [];
    for (let offset = -5; offset <= 0; offset += 1) {
      const anchor = new Date(CURRENT_YEAR, now.getMonth() + offset, 1);
      const year = anchor.getFullYear();
      const monthIndex = anchor.getMonth();
      const start = `${year}-${pad2(monthIndex + 1)}-01`;
      const end = lastDayOfMonth(year, monthIndex);
      const summary = summarize(inRange(state.transactions, start, end));
      groups.push({
        label: `${monthIndex + 1}月`,
        fullLabel: `${year}年${monthIndex + 1}月`,
        income: summary.income,
        expense: summary.expense
      });
    }
    return groups;
  }

  function buildRangeBuckets(list, start, end) {
    const totalDays = diffDays(start, end) + 1;
    const groups = [];
    if (totalDays <= 45) {
      const sums = {};
      list.forEach((tx) => {
        if (!sums[tx.date]) sums[tx.date] = { income: 0, expense: 0 };
        sums[tx.date][tx.type] = roundMoney(sums[tx.date][tx.type] + tx.amount);
      });
      for (let i = 0; i < totalDays; i += 1) {
        const date = addDaysISO(start, i);
        const dateObj = parseISO(date);
        const sumsForDay = sums[date] || { income: 0, expense: 0 };
        groups.push({
          label: `${dateObj.getDate()}日`,
          fullLabel: `${dateObj.getMonth() + 1}月${dateObj.getDate()}日`,
          income: sumsForDay.income,
          expense: sumsForDay.expense
        });
      }
      return { groups, unit: 'day', bucketCount: totalDays };
    }

    const sumsByMonth = {};
    list.forEach((tx) => {
      const key = tx.date.slice(0, 7);
      if (!sumsByMonth[key]) sumsByMonth[key] = { income: 0, expense: 0 };
      sumsByMonth[key][tx.type] = roundMoney(sumsByMonth[key][tx.type] + tx.amount);
    });

    const startDate = parseISO(start);
    const endDate = parseISO(end);
    let year = startDate.getFullYear();
    let monthIndex = startDate.getMonth();
    const lastYear = endDate.getFullYear();
    const lastMonth = endDate.getMonth();
    const spansYears = year !== lastYear;

    while (year < lastYear || (year === lastYear && monthIndex <= lastMonth)) {
      const key = `${year}-${pad2(monthIndex + 1)}`;
      const sumsForMonth = sumsByMonth[key] || { income: 0, expense: 0 };
      groups.push({
        label: spansYears ? `${String(year).slice(2)}年${monthIndex + 1}月` : `${monthIndex + 1}月`,
        fullLabel: `${year}年${monthIndex + 1}月`,
        income: sumsForMonth.income,
        expense: sumsForMonth.expense
      });
      monthIndex += 1;
      if (monthIndex > 11) {
        monthIndex = 0;
        year += 1;
      }
    }
    return { groups, unit: 'month', bucketCount: groups.length };
  }

  /* ---------- 概览 ---------- */

  function getOverviewData(period) {
    const year = CURRENT_YEAR;
    const month = now.getMonth();

    if (period === 'lastMonth') {
      const lastAnchor = new Date(year, month - 1, 1);
      const prevAnchor = new Date(year, month - 2, 1);
      const lastYear = lastAnchor.getFullYear();
      const lastMonthIndex = lastAnchor.getMonth();
      const prevYear = prevAnchor.getFullYear();
      const prevMonthIndex = prevAnchor.getMonth();
      const curStart = `${lastYear}-${pad2(lastMonthIndex + 1)}-01`;
      const curEnd = lastDayOfMonth(lastYear, lastMonthIndex);
      const prevStart = `${prevYear}-${pad2(prevMonthIndex + 1)}-01`;
      const prevEnd = lastDayOfMonth(prevYear, prevMonthIndex);
      const base = {
        start: curStart,
        end: curEnd,
        prevStart,
        prevEnd,
        title: '上月',
        compareLabel: '较前月',
        periodKey: `${lastYear}-${pad2(lastMonthIndex + 1)}`,
        analyticsMode: 'month'
      };
      return base;
    }

    if (period === 'year') {
      const currentStart = `${year}-01-01`;
      const currentEnd = TODAY_STR;
      const prevYear = year - 1;
      const prevEndDay = Math.min(now.getDate(), new Date(prevYear, month + 1, 0).getDate());
      const prevStart = `${prevYear}-01-01`;
      const prevEnd = `${prevYear}-${pad2(month + 1)}-${pad2(prevEndDay)}`;
      return {
        start: currentStart,
        end: currentEnd,
        prevStart,
        prevEnd,
        title: '今年以来',
        compareLabel: '较上年同期',
        analyticsMode: 'year'
      };
    }

    const currentStart = `${year}-${pad2(month + 1)}-01`;
    const currentEnd = TODAY_STR;
    const lastAnchor = new Date(year, month - 1, 1);
    const prevYear = lastAnchor.getFullYear();
    const prevMonth = lastAnchor.getMonth();
    const prevEndDay = Math.min(now.getDate(), new Date(prevYear, prevMonth + 1, 0).getDate());
    const prevStart = `${prevYear}-${pad2(prevMonth + 1)}-01`;
    const prevEnd = `${prevYear}-${pad2(prevMonth + 1)}-${pad2(prevEndDay)}`;
    return {
      start: currentStart,
      end: currentEnd,
      prevStart,
      prevEnd,
      title: '本月',
      compareLabel: '较上月同期',
      analyticsMode: 'month'
    };
  }

  function legendMarkup(items, total, limit = 5) {
    if (!items.length) return `<div class="empty-chart-note">这个时间段还没有记录</div>`;
    const visible = items.slice(0, limit);
    const rest = items.slice(limit);
    const restValue = roundMoney(rest.reduce((sum, item) => sum + item.value, 0));
    let markup = `<div class="donut-legend">`;
    visible.forEach((item) => {
      markup += `
        <div class="legend-item">
          <span class="legend-swatch" style="--swatch:${item.color}"></span>
          <span class="legend-name"><strong>${esc(item.name)}</strong><small>${item.pct.toFixed(1)}%</small></span>
          <span class="legend-amount">${esc(money(item.value))}</span>
        </div>
      `;
    });
    if (rest.length) {
      markup += `
        <div class="legend-more">
          <span>其余 ${rest.length} 个分类</span>
          <strong>${esc(money(restValue))}</strong>
        </div>
      `;
    }
    markup += '</div>';
    return markup;
  }

  function renderTransactionRows(list) {
    return list.map((tx) => {
      const category = getCategory(tx.type, tx.category);
      const date = tableDateParts(tx.date);
      const sign = tx.type === 'income' ? '+' : '-';
      return `
        <tr>
          <td class="col-date">
            <span class="date-main">${esc(date.main)}</span>
            <span class="date-sub">${esc(date.sub)}</span>
          </td>
          <td>
            <div class="category-cell">
              <span class="category-icon" style="${categoryStyle(category)}">${icon(category.icon)}</span>
              <span class="category-copy">
                <strong>${esc(category.name)}</strong>
                <small>${esc(tx.note || '无备注')}</small>
              </span>
            </div>
          </td>
          <td class="col-account"><span class="account-cell">${icon('card')}<span>${esc(tx.account)}</span></span></td>
          <td class="col-type"><span class="type-chip ${tx.type}">${icon(tx.type === 'income' ? 'arrow-down-right' : 'arrow-up-right')}${tx.type === 'income' ? '收入' : '支出'}</span></td>
          <td class="col-amount"><span class="amount-cell ${tx.type}">${sign}${esc(money(tx.amount))}</span></td>
          <td class="col-actions">
            <div class="row-actions">
              <button class="icon-btn" type="button" data-action="edit-tx" data-id="${esc(tx.id)}" aria-label="编辑这笔${tx.type === 'income' ? '收入' : '支出'}" title="编辑">
                ${icon('pencil')}
              </button>
              <button class="icon-btn is-delete" type="button" data-action="delete-tx" data-id="${esc(tx.id)}" aria-label="删除这笔${tx.type === 'income' ? '收入' : '支出'}" title="删除">
                ${icon('trash')}
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  function renderOverview() {
    const periodMeta = getOverviewData(ui.overviewPeriod);
    const currentList = inRange(state.transactions, periodMeta.start, periodMeta.end);
    const previousList = inRange(state.transactions, periodMeta.prevStart, periodMeta.prevEnd);
    const summary = summarize(currentList);
    const previous = summarize(previousList);
    const composition = groupByCategory(currentList, ui.overviewType);
    const periodLabels = { month: '本月', lastMonth: '上月', year: '今年' };
    const currentRate = summary.savingsRate;
    const previousRate = previous.savingsRate;
    const rateFoot = currentRate === null
      ? '<span>暂无收入，暂不计算</span>'
      : previousRate === null
        ? '<span>没有可对比的上期收入</span>'
        : deltaMarkup(currentRate, previousRate, { label: periodMeta.compareLabel, isPoint: true, suffix: ' 个百分点' });

    const summaryHtml = summaryBand([
      {
        label: '收支结余',
        icon: 'dollar',
        value: money(summary.balance),
        tone: summary.balance < 0 ? 'expense' : '',
        colorValue: summary.balance < 0,
        foot: deltaMarkup(summary.balance, previous.balance, { label: periodMeta.compareLabel })
      },
      {
        label: '总收入',
        icon: 'arrow-down-right',
        value: money(summary.income),
        tone: 'income',
        colorValue: true,
        foot: deltaMarkup(summary.income, previous.income, { label: periodMeta.compareLabel })
      },
      {
        label: '总支出',
        icon: 'arrow-up-right',
        value: money(summary.expense),
        tone: 'expense',
        colorValue: true,
        foot: deltaMarkup(summary.expense, previous.expense, { label: periodMeta.compareLabel, inverse: true })
      },
      {
        label: '储蓄率',
        icon: 'trending-up',
        value: currentRate === null ? '—' : `${currentRate.toFixed(1)}%`,
        foot: rateFoot
      }
    ]);

    const compositionLabel = ui.overviewType === 'expense' ? '支出' : '收入';
    const trendGroups = getLastSixMonths();
    const recent = sortedTransactions().slice(0, 6);
    const recentContent = recent.length
      ? `
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th class="col-date">日期</th>
                <th>分类与备注</th>
                <th class="col-account">账户</th>
                <th class="col-type">类型</th>
                <th class="col-amount">金额</th>
                <th class="col-actions">操作</th>
              </tr>
            </thead>
            <tbody>${renderTransactionRows(recent)}</tbody>
          </table>
        </div>
      `
      : `
        <div class="empty-state">
          <span class="empty-icon">${icon('receipt')}</span>
          <h3>账本还是空的</h3>
          <p>记下第一笔收入或支出，这里会自动汇总你的最新记录和分类占比。</p>
          <button class="btn btn-primary" type="button" data-action="add-transaction">${icon('plus')}记下第一笔</button>
        </div>
      `;

    return `
      ${demoBanner()}
      ${pageHead(formatFullDate(TODAY_STR), '收支概览', `${periodMeta.title}共 ${summary.count} 笔记录 · ${formatRangeLabel(periodMeta.start, periodMeta.end)}`, '本地自动保存')}
      <div class="overview-period-row">
        <div class="segmented" role="group" aria-label="概览时间范围">
          ${Object.keys(periodLabels).map((key) => `
            <button type="button" class="${ui.overviewPeriod === key ? 'is-active' : ''}" data-action="overview-period" data-period="${key}">${periodLabels[key]}</button>
          `).join('')}
        </div>
      </div>
      ${summaryHtml}
      <div class="overview-grid">
        <section class="panel composition-panel" aria-labelledby="compositionTitle">
          <div class="panel-head">
            <div>
              <h2 class="panel-title" id="compositionTitle">${compositionLabel}构成</h2>
              <p class="panel-subtitle">${esc(periodMeta.title)} · 按分类查看钱主要去了哪里</p>
            </div>
            <div class="segmented" role="group" aria-label="构成类型">
              <button type="button" class="${ui.overviewType === 'expense' ? 'is-active' : ''}" data-action="overview-type" data-type="expense"><span class="dot"></span>支出</button>
              <button type="button" class="${ui.overviewType === 'income' ? 'is-active' : ''}" data-action="overview-type" data-type="income"><span class="dot"></span>收入</button>
            </div>
          </div>
          <div class="donut-layout">
            <div class="donut-wrap" style="width:230px;height:230px;">
              ${buildDonutSVG(composition.items, composition.total, 230, `${periodMeta.title}${compositionLabel}分类占比`)}
              <div class="donut-center">
                <small>${compositionLabel}合计</small>
                <strong title="${esc(money(composition.total))}">${esc(moneyShort(composition.total))}</strong>
                <span>${composition.count} 笔记录</span>
              </div>
            </div>
            ${legendMarkup(composition.items, composition.total, 5)}
          </div>
        </section>

        <section class="panel trend-panel" aria-labelledby="trendTitle">
          <div class="panel-head">
            <div>
              <h2 class="panel-title" id="trendTitle">近 6 个月收支</h2>
              <p class="panel-subtitle">把每个月的收入和支出放在一起看</p>
            </div>
            <div class="chart-legend">
              <span><i style="--legend-color:#218363"></i>收入</span>
              <span><i style="--legend-color:#df6d55"></i>支出</span>
            </div>
          </div>
          <div class="trend-body">
            ${buildBarsSVG(trendGroups, { width: 480, height: 245, ariaLabel: '近六个月收入与支出柱状图' })}
          </div>
          <div class="trend-foot">
            <span>单位：人民币元 · 悬停柱形可查看具体金额</span>
            <button class="text-link" type="button" data-action="open-analytics" data-scope="trend">查看趋势统计${icon('arrow-right')}</button>
          </div>
        </section>
      </div>

      <section class="panel recent-panel" aria-labelledby="recentTitle">
        <div class="panel-head">
          <div>
            <h2 class="panel-title" id="recentTitle">最近记录</h2>
            <p class="panel-subtitle">${recent.length ? `最近更新的 ${recent.length} 笔收支` : '新增记录后会显示在这里'}</p>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            ${recent.length ? `<button class="text-link" type="button" data-action="view-ledger">查看全部${icon('arrow-right')}</button>` : ''}
            <button class="btn btn-secondary" type="button" data-action="add-transaction">${icon('plus')}<span>记一笔</span></button>
          </div>
        </div>
        ${recentContent}
      </section>
    `;
  }

  /* ---------- 明细 ---------- */

  function resetLedgerFilters() {
    ui.ledger.search = '';
    ui.ledger.type = 'all';
    ui.ledger.category = 'all';
    ui.ledger.start = '';
    ui.ledger.end = '';
    ui.ledger.page = 1;
  }

  function getFilteredLedger() {
    const query = ui.ledger.search.trim().toLowerCase();
    return sortedTransactions().filter((tx) => {
      if (ui.ledger.type !== 'all' && tx.type !== ui.ledger.type) return false;
      if (ui.ledger.category !== 'all') {
        const [type, key] = ui.ledger.category.split(':');
        if (tx.type !== type || tx.category !== key) return false;
      }
      if (ui.ledger.start && tx.date < ui.ledger.start) return false;
      if (ui.ledger.end && tx.date > ui.ledger.end) return false;
      if (query) {
        const category = getCategory(tx.type, tx.category);
        const haystack = `${tx.note} ${category.name} ${tx.account} ${tx.type === 'income' ? '收入' : '支出'} ${tx.amount}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }

  function buildPaginationItems(current, total) {
    if (total <= 5) return Array.from({ length: total }, (_, index) => index + 1);
    const pages = new Set([1, total, current - 1, current, current + 1]);
    if (current <= 3) {
      pages.add(2);
      pages.add(3);
      pages.add(4);
    }
    if (current >= total - 2) {
      pages.add(total - 1);
      pages.add(total - 2);
      pages.add(total - 3);
    }
    const sorted = Array.from(pages).filter((page) => page >= 1 && page <= total).sort((a, b) => a - b);
    const result = [];
    sorted.forEach((page, index) => {
      if (index > 0 && page - sorted[index - 1] > 1) result.push('ellipsis');
      result.push(page);
    });
    return result;
  }

  function renderLedger() {
    const filtered = getFilteredLedger();
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (ui.ledger.page > totalPages) ui.ledger.page = totalPages;
    const page = Math.max(1, ui.ledger.page);
    const pageList = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const summary = summarize(filtered);
    const hasFilters = Boolean(
      ui.ledger.search || ui.ledger.type !== 'all' || ui.ledger.category !== 'all' || ui.ledger.start || ui.ledger.end
    );

    const categoryOptions = [];
    ['expense', 'income'].forEach((type) => {
      CATEGORIES[type].forEach((category) => {
        categoryOptions.push(`<option value="${type}:${category.key}" ${ui.ledger.category === `${type}:${category.key}` ? 'selected' : ''}>${category.name}</option>`);
      });
    });

    let tableContent;
    if (pageList.length) {
      tableContent = `
        <div class="table-wrap ledger-table">
          <table class="table">
            <thead>
              <tr>
                <th class="col-date">日期</th>
                <th>分类与备注</th>
                <th class="col-account">账户</th>
                <th class="col-type">类型</th>
                <th class="col-amount">金额</th>
                <th class="col-actions">操作</th>
              </tr>
            </thead>
            <tbody>${renderTransactionRows(pageList)}</tbody>
          </table>
        </div>
      `;
    } else {
      const noDataAtAll = state.transactions.length === 0;
      tableContent = `
        <div class="empty-state">
          <span class="empty-icon">${icon(noDataAtAll ? 'receipt' : 'search')}</span>
          <h3>${noDataAtAll ? '还没有收支记录' : '没有找到符合条件的记录'}</h3>
          <p>${noDataAtAll ? '记下第一笔，明细、概览和统计图会自动更新。' : '可以换一个关键词，或放宽日期与分类条件再找找。'}</p>
          <button class="btn ${noDataAtAll ? 'btn-primary' : 'btn-secondary'}" type="button" data-action="${noDataAtAll ? 'add-transaction' : 'clear-filters'}">
            ${icon(noDataAtAll ? 'plus' : 'rotate')}${noDataAtAll ? '记下第一笔' : '清除全部筛选'}
          </button>
        </div>
      `;
    }

    const paginationMarkup = filtered.length > PAGE_SIZE
      ? `
        <div class="pagination">
          <span class="pagination-info">第 ${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, filtered.length)} 条，共 ${filtered.length} 条</span>
          <div class="pagination-buttons">
            <button class="icon-btn" type="button" data-action="page" data-page="${page - 1}" ${page === 1 ? 'disabled' : ''} aria-label="上一页">${icon('chevron-left')}</button>
            ${buildPaginationItems(page, totalPages).map((item) => item === 'ellipsis'
              ? '<span style="color:#8d9a92;padding:0 4px;">…</span>'
              : `<button class="icon-btn ${item === page ? 'is-current' : ''}" type="button" data-action="page" data-page="${item}" aria-label="第 ${item} 页" ${item === page ? 'aria-current="page"' : ''}>${item}</button>`
            ).join('')}
            <button class="icon-btn" type="button" data-action="page" data-page="${page + 1}" ${page === totalPages ? 'disabled' : ''} aria-label="下一页">${icon('chevron-right')}</button>
          </div>
        </div>
      `
      : '';

    return `
      ${demoBanner()}
      ${pageHead(
        state.isDemo ? '示例数据 · 可随时修改' : '个人账本',
        '收支明细',
        state.transactions.length ? '所有记录都在这里，可搜索、筛选、修改或删除。' : '从第一笔开始，慢慢看清自己的收支节奏。',
        '修改后自动保存'
      )}
      <section class="panel ledger-panel" aria-label="收支明细列表">
        <div class="ledger-tools">
          <div class="filter-grid">
            <label class="search-box" for="ledgerSearch">
              ${icon('search')}
              <input id="ledgerSearch" type="search" value="${esc(ui.ledger.search)}" placeholder="搜索备注、分类、账户或金额" autocomplete="off">
            </label>
            <label class="select-wrap" aria-label="按收支类型筛选">
              <select id="ledgerType" aria-label="按收支类型筛选">
                <option value="all" ${ui.ledger.type === 'all' ? 'selected' : ''}>全部类型</option>
                <option value="expense" ${ui.ledger.type === 'expense' ? 'selected' : ''}>仅支出</option>
                <option value="income" ${ui.ledger.type === 'income' ? 'selected' : ''}>仅收入</option>
              </select>
              ${icon('chevron-down', 'chevron')}
            </label>
            <label class="select-wrap" aria-label="按分类筛选">
              <select id="ledgerCategory" aria-label="按分类筛选">
                <option value="all" ${ui.ledger.category === 'all' ? 'selected' : ''}>全部分类</option>
                ${categoryOptions.join('')}
              </select>
              ${icon('chevron-down', 'chevron')}
            </label>
            <label class="date-box" for="ledgerStart">
              ${icon('calendar')}
              <input id="ledgerStart" type="date" value="${esc(ui.ledger.start)}" aria-label="开始日期">
            </label>
            <label class="date-box" for="ledgerEnd">
              ${icon('calendar')}
              <input id="ledgerEnd" type="date" value="${esc(ui.ledger.end)}" aria-label="结束日期">
            </label>
          </div>
          <div class="filter-meta">
            <span>筛选结果 <strong>${filtered.length}</strong> 笔 · 收入 <strong class="num">${esc(money(summary.income))}</strong> · 支出 <strong class="num">${esc(money(summary.expense))}</strong> · 结余 <strong class="num">${esc(money(summary.balance))}</strong></span>
            ${hasFilters ? `<button class="text-link" type="button" data-action="clear-filters">${icon('rotate')}清除筛选</button>` : ''}
          </div>
        </div>
        ${tableContent}
        ${paginationMarkup}
      </section>
    `;
  }

  /* ---------- 统计 ---------- */

  function getAnalyticsRange() {
    const analytics = ui.analytics;
    if (analytics.mode === 'day') {
      const day = isValidISO(analytics.day) ? analytics.day : TODAY_STR;
      return { start: day, end: day, label: '按日统计' };
    }
    if (analytics.mode === 'year') {
      const year = Number(analytics.year) || CURRENT_YEAR;
      return { start: `${year}-01-01`, end: `${year}-12-31`, label: '按年统计' };
    }
    if (analytics.mode === 'custom') {
      let start = isValidISO(analytics.start) ? analytics.start : `${CURRENT_MONTH_KEY}-01`;
      let end = isValidISO(analytics.end) ? analytics.end : TODAY_STR;
      if (start > end) [start, end] = [end, start];
      return { start, end, label: '自选日期范围' };
    }
    const monthKey = /^\d{4}-\d{2}$/.test(analytics.month) ? analytics.month : CURRENT_MONTH_KEY;
    const [year, month] = monthKey.split('-').map(Number);
    return {
      start: `${monthKey}-01`,
      end: lastDayOfMonth(year, month - 1),
      label: '按月统计'
    };
  }

  function availableYears() {
    const years = new Set([CURRENT_YEAR, Number(ui.analytics.year) || CURRENT_YEAR]);
    state.transactions.forEach((tx) => years.add(Number(tx.date.slice(0, 4))));
    return Array.from(years).filter((year) => year >= 1970 && year <= 2100).sort((a, b) => b - a);
  }

  function analyticsDateControls() {
    const analytics = ui.analytics;
    if (analytics.mode === 'day') {
      return `
        <label class="control-field" for="analyticsDay">
          ${icon('calendar')}
          <input id="analyticsDay" type="date" value="${esc(analytics.day)}" aria-label="选择统计日期">
        </label>
      `;
    }
    if (analytics.mode === 'year') {
      return `
        <label class="control-field" for="analyticsYear">
          ${icon('calendar')}
          <select id="analyticsYear" aria-label="选择统计年份">
            ${availableYears().map((year) => `<option value="${year}" ${String(year) === String(analytics.year) ? 'selected' : ''}>${year} 年</option>`).join('')}
          </select>
          ${icon('chevron-down', 'chevron')}
        </label>
      `;
    }
    if (analytics.mode === 'custom') {
      return `
        <label class="control-field" for="analyticsStart">
          ${icon('calendar')}
          <input id="analyticsStart" type="date" value="${esc(analytics.start)}" aria-label="自选开始日期">
        </label>
        <span class="range-separator">至</span>
        <label class="control-field" for="analyticsEnd">
          ${icon('calendar')}
          <input id="analyticsEnd" type="date" value="${esc(analytics.end)}" aria-label="自选结束日期">
        </label>
      `;
    }
    return `
      <label class="control-field" for="analyticsMonth">
        ${icon('calendar')}
        <input id="analyticsMonth" type="month" value="${esc(analytics.month)}" aria-label="选择统计月份">
      </label>
    `;
  }

  function renderAnalytics() {
    const range = getAnalyticsRange();
    const list = inRange(state.transactions, range.start, range.end);
    const summary = summarize(list);
    const composition = groupByCategory(list, ui.analytics.type);
    const typeName = ui.analytics.type === 'expense' ? '支出' : '收入';
    const modeLabels = { day: '按日', month: '按月', year: '按年', custom: '自选范围' };
    const bucketData = buildRangeBuckets(list, range.start, range.end);
    const totalDays = diffDays(range.start, range.end) + 1;
    const dailyAverage = totalDays > 0 ? summary.count / totalDays : 0;
    const labelEvery = bucketData.unit === 'day' ? Math.max(1, Math.ceil(bucketData.bucketCount / 8)) : 1;
    const trendAria = `${formatRangeLabel(range.start, range.end)}收支走势柱状图`;

    const summaryHtml = summaryBand([
      {
        label: '总收入',
        icon: 'arrow-down-right',
        value: money(summary.income),
        tone: 'income',
        colorValue: true,
        foot: `<span>${summary.incomeCount} 笔收入</span>`
      },
      {
        label: '总支出',
        icon: 'arrow-up-right',
        value: money(summary.expense),
        tone: 'expense',
        colorValue: true,
        foot: `<span>${summary.expenseCount} 笔支出</span>`
      },
      {
        label: '收支结余',
        icon: 'dollar',
        value: money(summary.balance),
        tone: summary.balance < 0 ? 'expense' : '',
        colorValue: summary.balance < 0,
        foot: '<span>总收入减去总支出</span>'
      },
      {
        label: '记账笔数',
        icon: 'receipt',
        value: `${summary.count} 笔`,
        foot: `<span>所选区间日均 ${dailyAverage.toFixed(1)} 笔</span>`
      }
    ]);

    const rankingRows = composition.items.map((item, index) => `
      <div class="rank-row">
        <span class="category-icon" style="${categoryStyle(item)}">${icon(item.icon)}</span>
        <div class="rank-main">
          <div class="rank-title">
            <strong>${index + 1}. ${esc(item.name)}</strong>
            <small>${item.count} 笔</small>
          </div>
          <div class="rank-bar"><i style="--bar-width:${Math.max(2, item.pct).toFixed(1)}%;--cat-color:${item.color}"></i></div>
        </div>
        <div class="rank-value">
          <strong>${esc(money(item.value))}</strong>
          <small>${item.pct.toFixed(1)}%</small>
        </div>
      </div>
    `).join('');

    return `
      ${demoBanner()}
      ${pageHead('日期自定义 · 分类看得清', '统计分析', '按日、按月、按年或自选日期，查看钱花在哪里、从何而来。', `${formatRangeLabel(range.start, range.end)}`)}

      <section class="panel analytics-filter" aria-label="统计时间范围">
        <div class="analytics-filter-row">
          <div class="segmented mode-tabs" role="group" aria-label="统计方式">
            ${Object.keys(modeLabels).map((mode) => `
              <button type="button" class="${ui.analytics.mode === mode ? 'is-active' : ''}" data-action="analytics-mode" data-mode="${mode}">${modeLabels[mode]}</button>
            `).join('')}
          </div>
          <div class="analytics-date-controls">
            ${analyticsDateControls()}
          </div>
          <button class="btn btn-ghost analytics-today" type="button" data-action="analytics-today">
            ${icon('rotate')}回到当前
          </button>
        </div>
        <div class="analytics-filter-info">
          ${icon('info')}
          <span>${esc(range.label)}：<strong>${esc(formatRangeLabel(range.start, range.end))}</strong>，共 ${summary.count} 笔记录。${ui.analytics.mode === 'month' || ui.analytics.mode === 'year' ? '未来日期暂无记录，不影响当前统计。' : ''}</span>
        </div>
      </section>

      ${summaryHtml}

      <div class="analytics-grid">
        <section class="panel donut-panel" aria-labelledby="analyticsPieTitle">
          <div class="panel-head">
            <div>
              <h2 class="panel-title" id="analyticsPieTitle">${typeName}分类占比</h2>
              <p class="panel-subtitle">${esc(formatRangeLabel(range.start, range.end))} · 悬停扇区可查看金额</p>
            </div>
            <div class="segmented" role="group" aria-label="饼图统计类型">
              <button type="button" class="${ui.analytics.type === 'expense' ? 'is-active' : ''}" data-action="analytics-type" data-type="expense"><span class="dot"></span>支出</button>
              <button type="button" class="${ui.analytics.type === 'income' ? 'is-active' : ''}" data-action="analytics-type" data-type="income"><span class="dot"></span>收入</button>
            </div>
          </div>
          <div class="donut-layout">
            <div class="donut-wrap" style="width:260px;height:260px;">
              ${buildDonutSVG(composition.items, composition.total, 260, `${typeName}分类占比`)}
              <div class="donut-center">
                <small>${typeName}合计</small>
                <strong title="${esc(money(composition.total))}">${esc(moneyShort(composition.total))}</strong>
                <span>${composition.count} 笔记录</span>
              </div>
            </div>
            ${legendMarkup(composition.items, composition.total, 6)}
          </div>
        </section>

        <section class="panel rank-panel" aria-labelledby="rankTitle">
          <div class="panel-head">
            <div>
              <h2 class="panel-title" id="rankTitle">分类明细</h2>
              <p class="panel-subtitle">按${typeName}金额从高到低排列</p>
            </div>
            <span class="rank-count">${composition.items.length} 个分类</span>
          </div>
          ${composition.items.length
            ? `<div class="rank-list">${rankingRows}</div>`
            : `<div class="rank-empty">这个日期范围内还没有${typeName}记录。<br>换一个范围，或先记一笔。</div>`
          }
        </section>
      </div>

      <section class="panel detail-trend-panel" aria-labelledby="detailTrendTitle">
        <div class="panel-head">
          <div>
            <h2 class="panel-title" id="detailTrendTitle">收支走势</h2>
            <p class="panel-subtitle">${bucketData.unit === 'day' ? `按日汇总，共 ${bucketData.bucketCount} 天` : `按月汇总，共 ${bucketData.bucketCount} 个月`}</p>
          </div>
          <div class="chart-legend">
            <span><i style="--legend-color:#218363"></i>收入</span>
            <span><i style="--legend-color:#df6d55"></i>支出</span>
          </div>
        </div>
        <div class="detail-trend-body">
          ${buildBarsSVG(bucketData.groups, { width: 1000, height: 286, labelEvery, ariaLabel: trendAria })}
        </div>
        <div class="detail-trend-note">
          <span>柱形高度代表当日或当月金额，悬停可查看收入与支出明细。</span>
          <strong>区间结余 ${esc(money(summary.balance))}</strong>
        </div>
      </section>
    `;
  }

  /* ---------- 应用渲染与导航 ---------- */

  function syncChrome() {
    const pageNames = { overview: '收支概览', ledger: '收支明细', analytics: '统计分析' };
    const currentName = pageNames[ui.view] || '收支概览';
    document.getElementById('topbarPage').textContent = currentName;
    document.getElementById('navCount').textContent = String(state.transactions.length);
    document.title = `${currentName} · 一页账`;
    const saveState = document.querySelector('.save-state');
    if (saveState) {
      saveState.classList.toggle('is-error', !storageAvailable);
      if (saveState.lastChild) {
        saveState.lastChild.textContent = storageAvailable ? ' 已自动保存到本机' : ' 本地保存受限制';
      }
    }
    syncInstallUi();

    document.querySelectorAll('[data-action="nav"][data-view]').forEach((button) => {
      button.classList.toggle('is-active', button.dataset.view === ui.view);
    });
  }

  function renderApp(focusId = '') {
    hideChartTooltip();
    syncChrome();
    const app = document.getElementById('app');
    if (ui.view === 'ledger') app.innerHTML = renderLedger();
    else if (ui.view === 'analytics') app.innerHTML = renderAnalytics();
    else app.innerHTML = renderOverview();

    if (focusId) {
      const target = document.getElementById(focusId);
      if (target) {
        target.focus({ preventScroll: true });
        if (typeof target.setSelectionRange === 'function' && target.tagName === 'INPUT') {
          const length = target.value.length;
          try {
            target.setSelectionRange(length, length);
          } catch (error) {
            // 部分输入类型不支持设置光标位置。
          }
        }
      }
    }
  }

  function navigate(view) {
    if (!['overview', 'ledger', 'analytics'].includes(view)) return;
    if (ui.view === view) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    ui.view = view;
    if (window.location.hash !== `#${view}`) window.location.hash = view;
    renderApp();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openAnalyticsFrom(scope) {
    const analytics = ui.analytics;
    if (scope === 'trend') {
      analytics.mode = 'custom';
      const startAnchor = new Date(CURRENT_YEAR, now.getMonth() - 5, 1);
      analytics.start = `${startAnchor.getFullYear()}-${pad2(startAnchor.getMonth() + 1)}-01`;
      analytics.end = TODAY_STR;
      analytics.type = 'expense';
    } else if (scope === 'month') {
      analytics.mode = 'month';
      analytics.month = CURRENT_MONTH_KEY;
    } else if (scope === 'lastMonth') {
      analytics.mode = 'month';
      analytics.month = previousMonthKey(CURRENT_MONTH_KEY);
    } else if (scope === 'year') {
      analytics.mode = 'year';
      analytics.year = String(CURRENT_YEAR);
    }
    navigate('analytics');
  }

  /* ---------- 记一笔弹窗 ---------- */

  function hideTxError() {
    const error = document.getElementById('txError');
    error.hidden = true;
    error.textContent = '';
  }

  function showTxError(message) {
    const error = document.getElementById('txError');
    error.textContent = message;
    error.hidden = false;
  }

  function renderTxTypeSwitch() {
    const expense = document.getElementById('txTypeExpense');
    const income = document.getElementById('txTypeIncome');
    expense.classList.toggle('is-active', txDraft.type === 'expense');
    expense.classList.toggle('is-expense', txDraft.type === 'expense');
    income.classList.toggle('is-active', txDraft.type === 'income');
    income.classList.toggle('is-income', txDraft.type === 'income');
  }

  function renderTxCategories() {
    const container = document.getElementById('txCategories');
    container.innerHTML = CATEGORIES[txDraft.type].map((category) => `
      <button class="category-choice ${txDraft.category === category.key ? 'is-selected' : ''}" type="button"
        style="${categoryStyle(category)}" data-action="tx-category" data-category="${category.key}"
        aria-pressed="${txDraft.category === category.key ? 'true' : 'false'}">
        <span class="mini-icon">${icon(category.icon)}</span>
        <span>${esc(category.name)}</span>
      </button>
    `).join('');
    document.getElementById('txCategoryHint').textContent = txDraft.type === 'expense' ? '这笔钱花在了哪里' : '这笔钱从哪里来';
  }

  function renderTxAccounts() {
    const container = document.getElementById('txAccounts');
    container.innerHTML = ACCOUNTS.map((account) => `
      <button class="account-choice ${txDraft.account === account ? 'is-selected' : ''}" type="button"
        data-action="tx-account" data-account="${esc(account)}" aria-pressed="${txDraft.account === account ? 'true' : 'false'}">
        ${esc(account)}
      </button>
    `).join('');
  }

  function openTransactionModal(id = null) {
    const editing = id ? state.transactions.find((tx) => tx.id === id) : null;
    if (id && !editing) {
      showToast('没有找到这笔记录，可能已经被删除。', { tone: 'error' });
      return;
    }

    txDraft.editingId = editing ? editing.id : null;
    txDraft.type = editing ? editing.type : 'expense';
    txDraft.category = editing ? editing.category : CATEGORIES.expense[0].key;
    txDraft.account = editing ? editing.account : '微信';

    document.getElementById('txModalKicker').textContent = editing ? '修改记录' : '新建记录';
    document.getElementById('txModalTitle').textContent = editing ? '编辑这一笔' : '记一笔';
    document.getElementById('txSaveText').textContent = editing ? '保存修改' : '保存记录';
    document.getElementById('txDeleteInModal').hidden = !editing;
    document.getElementById('txDeleteInModal').classList.toggle('is-visible', Boolean(editing));
    document.getElementById('txAmount').value = editing ? editing.amount : '';
    document.getElementById('txDate').value = editing ? editing.date : TODAY_STR;
    document.getElementById('txNote').value = editing ? editing.note : '';
    document.getElementById('txNoteCount').textContent = String(editing ? editing.note.length : 0);
    hideTxError();
    renderTxTypeSwitch();
    renderTxCategories();
    renderTxAccounts();
    openLayer('txModal');
    window.setTimeout(() => {
      if (editing) document.getElementById('txAmount').focus();
      else document.getElementById('txAmount').focus();
    }, 40);
  }

  function saveTransaction(event) {
    event.preventDefault();
    const amountInput = document.getElementById('txAmount');
    const dateInput = document.getElementById('txDate');
    const noteInput = document.getElementById('txNote');
    const amount = roundMoney(amountInput.valueAsNumber);
    const date = dateInput.value;

    if (!Number.isFinite(amount) || amount <= 0) {
      showTxError('请输入大于 0 的金额，最多保留两位小数。');
      amountInput.focus();
      return;
    }
    if (amount > 999999999) {
      showTxError('单笔金额过大，请检查后再保存。');
      amountInput.focus();
      return;
    }
    if (!isValidISO(date)) {
      showTxError('请选择一个有效的日期。');
      dateInput.focus();
      return;
    }
    if (!CATEGORY_MAP[`${txDraft.type}:${txDraft.category}`]) {
      showTxError('请选择一个分类。');
      return;
    }
    if (!ACCOUNTS.includes(txDraft.account)) txDraft.account = '其他';

    const payload = {
      type: txDraft.type,
      category: txDraft.category,
      amount,
      date,
      account: txDraft.account,
      note: noteInput.value.trim().slice(0, 40)
    };

    if (txDraft.editingId) {
      const index = state.transactions.findIndex((tx) => tx.id === txDraft.editingId);
      if (index === -1) {
        showTxError('这笔记录已经不存在，请关闭窗口后重试。');
        return;
      }
      state.transactions[index] = { ...state.transactions[index], ...payload };
      persist();
      closeLayer('txModal');
      renderApp();
      showToast('这笔记录已更新。');
      return;
    }

    const switchedFromDemo = state.isDemo;
    if (switchedFromDemo) {
      state.transactions = [];
      state.isDemo = false;
      resetLedgerFilters();
    }
    state.transactions.push({
      id: makeId(),
      ...payload,
      createdAt: new Date().toISOString()
    });
    persist();
    closeLayer('txModal');
    renderApp();
    showToast(switchedFromDemo ? '已切换为你的个人账本，并保存第一笔记录。' : '已记下这一笔。');
  }

  async function deleteTransaction(id) {
    const tx = state.transactions.find((item) => item.id === id);
    if (!tx) return false;
    const category = getCategory(tx.type, tx.category);
    const confirmed = await askConfirm({
      title: '删除这笔记录？',
      message: `${tx.date} · ${category.name} · ${money(tx.amount)}${tx.note ? `（${tx.note}）` : ''}。删除后无法恢复。`,
      confirmText: '删除记录',
      tone: 'danger'
    });
    if (!confirmed) return false;
    state.transactions = state.transactions.filter((item) => item.id !== id);
    persist();
    if (txDraft.editingId === id) closeLayer('txModal');
    renderApp();
    showToast('记录已删除。');
    return true;
  }

  /* ---------- 遮罩层与确认弹窗 ---------- */

  function openLayer(id) {
    const layer = document.getElementById(id);
    if (!layer.hidden) return;
    layerStack.push({ id, previous: document.activeElement });
    layer.hidden = false;
    document.body.classList.add('modal-open');
    window.setTimeout(() => {
      const focusable = layer.querySelector('input:not([type="hidden"]):not([disabled]), button:not([disabled]), select:not([disabled])');
      if (focusable) focusable.focus({ preventScroll: true });
    }, 30);
  }

  function closeLayer(id) {
    const layer = document.getElementById(id);
    if (!layer || layer.hidden) return;
    const index = layerStack.findIndex((item) => item.id === id);
    let previous = null;
    if (index >= 0) {
      previous = layerStack[index].previous;
      layerStack.splice(index, 1);
    }
    layer.hidden = true;
    if (!layerStack.length) document.body.classList.remove('modal-open');
    if (previous && typeof previous.focus === 'function' && document.body.contains(previous)) {
      window.setTimeout(() => previous.focus({ preventScroll: true }), 0);
    }
  }

  function askConfirm(options = {}) {
    if (confirmResolver) settleConfirm(false);
    return new Promise((resolve) => {
      confirmResolver = resolve;
      const isInfo = options.tone === 'primary' || options.icon === 'info';
      const confirmIcon = document.getElementById('confirmIcon');
      const iconUse = document.getElementById('confirmIconUse');
      confirmIcon.classList.toggle('is-info', isInfo);
      iconUse.setAttribute('href', `#i-${options.icon || (isInfo ? 'info' : 'alert')}`);
      document.getElementById('confirmTitle').textContent = options.title || '确认操作';
      document.getElementById('confirmMessage').textContent = options.message || '';
      const okButton = document.getElementById('confirmOk');
      okButton.textContent = options.confirmText || '确认';
      okButton.className = `btn ${isInfo ? 'btn-primary' : 'btn-danger'}`;
      document.getElementById('confirmCancel').textContent = options.cancelText || '取消';
      openLayer('confirmModal');
      window.setTimeout(() => document.getElementById('confirmCancel').focus(), 35);
    });
  }

  function settleConfirm(result) {
    if (!confirmResolver) return;
    const resolve = confirmResolver;
    confirmResolver = null;
    closeLayer('confirmModal');
    resolve(result);
  }

  /* ---------- 数据备份与恢复 ---------- */

  function updateDataSummary() {
    let bytes = 0;
    try {
      bytes = new Blob([JSON.stringify(state)]).size;
    } catch (error) {
      bytes = JSON.stringify(state).length * 2;
    }
    const size = bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${bytes} B`;
    document.getElementById('dataSummary').textContent = `${state.isDemo ? '示例账本' : '个人账本'} · ${state.transactions.length} 笔记录 · 约 ${size}`;
  }

  function openDataModal() {
    updateDataSummary();
    openLayer('dataModal');
  }

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1200);
  }

  function exportJSON() {
    const payload = {
      app: APP_ID,
      version: 1,
      exportedAt: new Date().toISOString(),
      isDemo: state.isDemo,
      transactions: sortedTransactions()
    };
    downloadFile(`一页账-完整备份-${TODAY_STR}.json`, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
    showToast(`已导出 ${state.transactions.length} 笔记录。`);
  }

  function csvCell(value) {
    let text = String(value ?? '');
    if (/^[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }

  function exportCSV() {
    const rows = [['日期', '类型', '分类', '金额', '账户', '备注']];
    sortedTransactions().forEach((tx) => {
      rows.push([
        tx.date,
        tx.type === 'income' ? '收入' : '支出',
        getCategory(tx.type, tx.category).name,
        tx.amount.toFixed(2),
        tx.account,
        tx.note
      ]);
    });
    const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
    downloadFile(`一页账-收支明细-${TODAY_STR}.csv`, csv, 'text/csv;charset=utf-8');
    showToast(`已导出 ${state.transactions.length} 笔明细，可用 Excel 或 WPS 打开。`);
  }

  function validateImportedBackup(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('备份文件内容为空或格式不正确。');
    if (raw.app !== APP_ID) throw new Error('这不是一页账导出的备份文件。');
    if (raw.version !== 1) throw new Error('备份文件版本暂不支持。');
    if (!Array.isArray(raw.transactions)) throw new Error('备份文件里没有可用的收支记录。');
    if (raw.transactions.length > 100000) throw new Error('备份记录数量过多，无法导入。');

    return raw.transactions.map((item, index) => {
      if (!item || typeof item !== 'object') throw new Error(`第 ${index + 1} 条记录格式不正确。`);
      const typeValid = item.type === 'income' || item.type === 'expense';
      const amount = roundMoney(Number(item.amount));
      const amountValid = Number.isFinite(amount) && amount > 0 && amount <= 999999999;
      if (!typeValid || !amountValid || !isValidISO(item.date)) {
        throw new Error(`第 ${index + 1} 条记录的日期、类型或金额不正确。`);
      }
      return normalizeTransaction({ ...item, id: makeId('import') });
    });
  }

  async function importBackupFile(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      showToast('备份文件超过 5 MB，无法导入。', { tone: 'error' });
      return;
    }
    try {
      const text = await file.text();
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch (error) {
        throw new Error('文件不是有效的 JSON 备份。');
      }
      const imported = validateImportedBackup(parsed);
      const confirmed = await askConfirm({
        title: '导入这份备份？',
        message: `备份中共有 ${imported.length} 笔记录，将替换当前账本里的 ${state.transactions.length} 笔记录。`,
        confirmText: '确认导入',
        tone: 'primary',
        icon: 'info'
      });
      if (!confirmed) return;
      state = {
        app: APP_ID,
        version: 1,
        isDemo: false,
        transactions: imported,
        updatedAt: new Date().toISOString()
      };
      resetLedgerFilters();
      persist();
      closeLayer('dataModal');
      renderApp();
      showToast(`已导入 ${imported.length} 笔记录并切换为个人账本。`);
    } catch (error) {
      showToast(error.message || '导入失败，请检查备份文件。', { tone: 'error', duration: 5200 });
    }
  }

  /* ---------- 提示 ---------- */

  function showToast(message, options = {}) {
    const stack = document.getElementById('toastStack');
    if (!stack) return;
    while (stack.children.length >= 3) stack.firstElementChild.remove();
    const isError = options.tone === 'error';
    const toast = document.createElement('div');
    toast.className = `toast ${isError ? 'is-error' : ''}`;
    toast.setAttribute('role', isError ? 'alert' : 'status');
    toast.innerHTML = `${icon(isError ? 'alert' : 'check')}<span>${esc(message)}</span>${options.actionLabel ? `<button type="button">${esc(options.actionLabel)}</button>` : ''}`;
    stack.appendChild(toast);
    if (options.actionLabel && typeof options.onAction === 'function') {
      toast.querySelector('button').addEventListener('click', () => {
        options.onAction();
        toast.remove();
      });
    }
    window.requestAnimationFrame(() => toast.classList.add('is-visible'));
    const duration = options.duration || 3300;
    window.setTimeout(() => {
      toast.classList.remove('is-visible');
      window.setTimeout(() => toast.remove(), 220);
    }, duration);
  }

  function hideChartTooltip() {
    const tooltip = document.getElementById('chartTooltip');
    if (tooltip) tooltip.hidden = true;
  }

  function updateDonutTooltip(event) {
    const tooltip = document.getElementById('chartTooltip');
    const target = event.target instanceof Element ? event.target.closest('.donut-seg') : null;
    if (!target) {
      tooltip.hidden = true;
      return;
    }
    const label = target.dataset.label || '';
    const value = target.dataset.value || '';
    const pct = target.dataset.pct || '';
    const count = target.dataset.count || '';
    const color = target.dataset.color || '#edb94d';
    document.getElementById('tooltipTitle').textContent = `${label} · ${pct}`;
    document.getElementById('tooltipText').textContent = `${value} · ${count} 笔`;
    document.getElementById('tooltipDot').style.setProperty('--tooltip-color', color);

    const clientX = event.clientX || 0;
    const clientY = event.clientY || 0;
    tooltip.hidden = false;
    const rect = tooltip.getBoundingClientRect();
    let left = clientX + 14;
    let top = clientY + 14;
    if (left + rect.width > window.innerWidth - 8) left = clientX - rect.width - 12;
    if (top + rect.height > window.innerHeight - 8) top = clientY - rect.height - 12;
    tooltip.style.left = `${Math.max(8, left)}px`;
    tooltip.style.top = `${Math.max(8, top)}px`;
  }

  /* ---------- 事件绑定 ---------- */

  function bindEvents() {
    document.addEventListener('click', handleDocumentClick);
    document.addEventListener('change', handleDocumentChange);
    document.addEventListener('input', handleDocumentInput);
    document.addEventListener('compositionend', handleCompositionEnd);
    document.addEventListener('pointermove', updateDonutTooltip);
    document.addEventListener('pointerdown', updateDonutTooltip);
    document.addEventListener('pointerleave', hideChartTooltip);
    window.addEventListener('scroll', hideChartTooltip, true);
    window.addEventListener('blur', hideChartTooltip);
    window.addEventListener('hashchange', handleHashChange);
    window.addEventListener('keydown', handleKeydown);

    document.getElementById('txForm').addEventListener('submit', saveTransaction);

    ['txModal', 'dataModal'].forEach((id) => {
      const backdrop = document.getElementById(id);
      backdrop.addEventListener('mousedown', (event) => {
        if (event.target === backdrop) closeLayer(id);
      });
    });

    const confirmBackdrop = document.getElementById('confirmModal');
    confirmBackdrop.addEventListener('mousedown', (event) => {
      if (event.target === confirmBackdrop) settleConfirm(false);
    });

    document.getElementById('importFile').addEventListener('change', async (event) => {
      const file = event.target.files && event.target.files[0];
      event.target.value = '';
      await importBackupFile(file);
    });
  }

  function handleHashChange() {
    const view = window.location.hash.replace('#', '');
    if (['overview', 'ledger', 'analytics'].includes(view) && view !== ui.view) {
      ui.view = view;
      renderApp();
      window.scrollTo({ top: 0 });
    }
  }

  async function handleDocumentClick(event) {
    const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
    if (!target) return;
    const action = target.dataset.action;

    if (action === 'nav') {
      navigate(target.dataset.view);
      return;
    }
    if (action === 'add-transaction') {
      openTransactionModal();
      return;
    }
    if (action === 'open-data') {
      openDataModal();
      return;
    }
    if (action === 'close-data') {
      closeLayer('dataModal');
      return;
    }
    if (action === 'install-app') {
      openInstallModal();
      return;
    }
    if (action === 'close-install') {
      closeLayer('installModal');
      return;
    }
    if (action === 'install-native') {
      await installNativeApp();
      return;
    }
    if (action === 'export-json') {
      exportJSON();
      return;
    }
    if (action === 'export-csv') {
      exportCSV();
      return;
    }
    if (action === 'import-json') {
      document.getElementById('importFile').click();
      return;
    }
    if (action === 'restore-demo') {
      const confirmed = await askConfirm({
        title: '恢复示例账本？',
        message: `当前账本里的 ${state.transactions.length} 笔记录会被一组示例数据替换。建议先导出备份。`,
        confirmText: '恢复示例',
        tone: 'primary',
        icon: 'rotate'
      });
      if (!confirmed) return;
      state = createDemoState();
      resetLedgerFilters();
      persist();
      closeLayer('dataModal');
      renderApp();
      showToast('示例账本已恢复。');
      return;
    }
    if (action === 'clear-all') {
      const confirmed = await askConfirm({
        title: '清空全部账目？',
        message: `将永久删除当前浏览器里的 ${state.transactions.length} 笔记录，且无法撤销。建议先导出备份。`,
        confirmText: '永久清空',
        tone: 'danger'
      });
      if (!confirmed) return;
      state = {
        app: APP_ID,
        version: 1,
        isDemo: false,
        transactions: [],
        updatedAt: new Date().toISOString()
      };
      resetLedgerFilters();
      persist();
      closeLayer('dataModal');
      renderApp();
      showToast('账本已清空，可以从第一笔重新开始。');
      return;
    }
    if (action === 'clear-demo') {
      state.transactions = [];
      state.isDemo = false;
      resetLedgerFilters();
      persist();
      renderApp();
      showToast('示例数据已清空，现在可以开始记自己的账了。');
      return;
    }
    if (action === 'overview-period') {
      ui.overviewPeriod = target.dataset.period;
      renderApp();
      return;
    }
    if (action === 'overview-type') {
      ui.overviewType = target.dataset.type === 'income' ? 'income' : 'expense';
      renderApp();
      return;
    }
    if (action === 'open-analytics') {
      if (target.dataset.scope === 'trend') openAnalyticsFrom('trend');
      else openAnalyticsFrom(ui.overviewPeriod);
      return;
    }
    if (action === 'view-ledger') {
      navigate('ledger');
      return;
    }
    if (action === 'clear-filters') {
      resetLedgerFilters();
      renderApp();
      return;
    }
    if (action === 'page') {
      const nextPage = Number(target.dataset.page);
      const totalPages = Math.max(1, Math.ceil(getFilteredLedger().length / PAGE_SIZE));
      if (Number.isFinite(nextPage) && nextPage >= 1 && nextPage <= totalPages) {
        ui.ledger.page = nextPage;
        renderApp();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }
    if (action === 'edit-tx') {
      openTransactionModal(target.dataset.id);
      return;
    }
    if (action === 'delete-tx') {
      await deleteTransaction(target.dataset.id);
      return;
    }
    if (action === 'analytics-mode') {
      ui.analytics.mode = target.dataset.mode;
      if (ui.analytics.mode === 'custom') {
        const range = getAnalyticsRange();
        if (!ui.analytics.start || !ui.analytics.end) {
          ui.analytics.start = `${CURRENT_MONTH_KEY}-01`;
          ui.analytics.end = TODAY_STR;
        } else if (range.start > range.end) {
          ui.analytics.start = range.start;
          ui.analytics.end = range.end;
        }
      }
      renderApp();
      return;
    }
    if (action === 'analytics-type') {
      ui.analytics.type = target.dataset.type === 'income' ? 'income' : 'expense';
      renderApp();
      return;
    }
    if (action === 'analytics-today') {
      const analytics = ui.analytics;
      analytics.day = TODAY_STR;
      analytics.month = CURRENT_MONTH_KEY;
      analytics.year = String(CURRENT_YEAR);
      analytics.start = `${CURRENT_MONTH_KEY}-01`;
      analytics.end = TODAY_STR;
      renderApp();
      showToast('已把日期切换回当前时间。');
      return;
    }
    if (action === 'close-tx') {
      closeLayer('txModal');
      return;
    }
    if (action === 'tx-type') {
      const nextType = target.dataset.type === 'income' ? 'income' : 'expense';
      if (txDraft.type === nextType) return;
      txDraft.type = nextType;
      txDraft.category = CATEGORIES[nextType][0].key;
      hideTxError();
      renderTxTypeSwitch();
      renderTxCategories();
      return;
    }
    if (action === 'tx-category') {
      txDraft.category = target.dataset.category;
      hideTxError();
      renderTxCategories();
      return;
    }
    if (action === 'tx-account') {
      txDraft.account = target.dataset.account;
      renderTxAccounts();
      return;
    }
    if (action === 'delete-current-tx') {
      if (txDraft.editingId) await deleteTransaction(txDraft.editingId);
      return;
    }
    if (action === 'confirm-cancel') {
      settleConfirm(false);
      return;
    }
    if (action === 'confirm-ok') {
      settleConfirm(true);
    }
  }

  function handleDocumentChange(event) {
    const target = event.target;
    if (!target || !target.id) return;
    const id = target.id;

    if (id === 'ledgerType') {
      ui.ledger.type = target.value;
      if (ui.ledger.type !== 'all' && ui.ledger.category !== 'all' && !ui.ledger.category.startsWith(`${ui.ledger.type}:`)) {
        ui.ledger.category = 'all';
      }
      ui.ledger.page = 1;
      renderApp();
      return;
    }
    if (id === 'ledgerCategory') {
      ui.ledger.category = target.value;
      if (ui.ledger.category !== 'all') {
        ui.ledger.type = ui.ledger.category.split(':')[0];
      }
      ui.ledger.page = 1;
      renderApp();
      return;
    }
    if (id === 'ledgerStart') {
      ui.ledger.start = target.value;
      if (ui.ledger.start && ui.ledger.end && ui.ledger.start > ui.ledger.end) ui.ledger.end = ui.ledger.start;
      ui.ledger.page = 1;
      renderApp();
      return;
    }
    if (id === 'ledgerEnd') {
      ui.ledger.end = target.value;
      if (ui.ledger.start && ui.ledger.end && ui.ledger.end < ui.ledger.start) ui.ledger.start = ui.ledger.end;
      ui.ledger.page = 1;
      renderApp();
      return;
    }
    if (id === 'analyticsDay') {
      if (isValidISO(target.value)) ui.analytics.day = target.value;
      renderApp();
      return;
    }
    if (id === 'analyticsMonth') {
      if (/^\d{4}-\d{2}$/.test(target.value)) ui.analytics.month = target.value;
      renderApp();
      return;
    }
    if (id === 'analyticsYear') {
      ui.analytics.year = target.value;
      renderApp();
      return;
    }
    if (id === 'analyticsStart') {
      if (!isValidISO(target.value)) return;
      ui.analytics.start = target.value;
      if (ui.analytics.end && ui.analytics.start > ui.analytics.end) ui.analytics.end = ui.analytics.start;
      renderApp();
      return;
    }
    if (id === 'analyticsEnd') {
      if (!isValidISO(target.value)) return;
      ui.analytics.end = target.value;
      if (ui.analytics.start && ui.analytics.end < ui.analytics.start) ui.analytics.start = ui.analytics.end;
      renderApp();
    }
  }

  function updateLedgerSearch(value) {
    ui.ledger.search = value;
    ui.ledger.page = 1;
    renderApp('ledgerSearch');
  }

  function handleDocumentInput(event) {
    const target = event.target;
    if (!target || !target.id) return;
    if (target.id === 'txNote') {
      document.getElementById('txNoteCount').textContent = String(target.value.length);
      return;
    }
    if (target.id === 'txAmount') {
      hideTxError();
      return;
    }
    if (target.id === 'ledgerSearch' && !event.isComposing) {
      updateLedgerSearch(target.value);
    }
  }

  function handleCompositionEnd(event) {
    if (event.target && event.target.id === 'ledgerSearch') {
      updateLedgerSearch(event.target.value);
    }
  }

  function handleKeydown(event) {
    if (event.key === 'Escape' && layerStack.length) {
      const top = layerStack[layerStack.length - 1].id;
      if (top === 'confirmModal') settleConfirm(false);
      else closeLayer(top);
      return;
    }
    if (event.key !== 'Tab' || !layerStack.length) return;
    const topId = layerStack[layerStack.length - 1].id;
    const layer = document.getElementById(topId);
    const focusable = Array.from(layer.querySelectorAll('button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'))
      .filter((element) => element.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
})();
