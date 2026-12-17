import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const CDP_PORT = process.env.CDP_PORT || '9222';
const BASE_URL = process.env.APP_URL || 'http://127.0.0.1:8765/';
const PROJECT_DIR = path.resolve(import.meta.dirname, '..');
const DOWNLOAD_DIR = path.join(PROJECT_DIR, '.test-downloads');
const SCREENSHOT_DIR = path.join(PROJECT_DIR, 'screenshots');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class CdpClient {
  constructor(url) {
    this.url = url;
    this.socket = null;
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
    this.errors = [];
  }

  async connect() {
    this.socket = new WebSocket(this.url);
    await new Promise((resolve, reject) => {
      this.socket.addEventListener('open', resolve, { once: true });
      this.socket.addEventListener('error', reject, { once: true });
    });
    this.socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(`${pending.method}: ${message.error.message}`));
        else pending.resolve(message.result);
        return;
      }
      this.events.push(message);
      const fromExtension = (message.params?.stackTrace?.callFrames || []).some((frame) => String(frame.url).startsWith('chrome-extension://'))
        || String(message.params?.entry?.url || '').startsWith('chrome-extension://');
      if (message.method === 'Runtime.exceptionThrown' && !fromExtension) {
        const detail = message.params.exceptionDetails;
        this.errors.push(`Runtime exception: ${detail.text} ${detail.exception?.description || ''}`);
      }
      if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error' && !fromExtension) {
        this.errors.push(`Browser log: ${message.params.entry.text}`);
      }
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error' && !fromExtension) {
        this.errors.push(`Console error: ${message.params.args.map((arg) => arg.value || arg.description).join(' ')}`);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    this.socket?.close();
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(`断言失败：${message}`);
  console.log(`  ✓ ${message}`);
}

async function main() {
  await mkdir(DOWNLOAD_DIR, { recursive: true });
  await mkdir(SCREENSHOT_DIR, { recursive: true });
  await rm(DOWNLOAD_DIR, { recursive: true, force: true });
  await mkdir(DOWNLOAD_DIR, { recursive: true });

  const targets = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`).then((response) => response.json());
  const target = targets.find((item) => item.type === 'page');
  if (!target) throw new Error('没有找到可用的 Edge 页面目标。');

  const cdp = new CdpClient(target.webSocketDebuggerUrl);
  await cdp.connect();
  await Promise.all([
    cdp.send('Page.enable'),
    cdp.send('Runtime.enable'),
    cdp.send('Log.enable'),
    cdp.send('DOM.enable'),
    cdp.send('Network.enable')
  ]);
  await cdp.send('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: DOWNLOAD_DIR,
    eventsEnabled: true
  });

  const evaluate = async (expression) => {
    const result = await cdp.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true
    });
    if (result.exceptionDetails) {
      throw new Error(`页面脚本错误：${result.exceptionDetails.exception?.description || result.exceptionDetails.text}\n${expression.slice(0, 220)}`);
    }
    return result.result.value;
  };

  const waitFor = async (expression, message, timeout = 5000) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (await evaluate(`Boolean(${expression})`)) return;
      await sleep(80);
    }
    throw new Error(`等待超时：${message}`);
  };

  const click = async (selector) => {
    await evaluate(`(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      if (!element) throw new Error('找不到元素：' + ${JSON.stringify(selector)});
      element.click();
      return true;
    })()`);
    await sleep(90);
  };

  const setInput = async (selector, value, eventName = 'input') => {
    await evaluate(`(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      if (!element) throw new Error('找不到输入框：' + ${JSON.stringify(selector)});
      const prototype = element.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(prototype, 'value').set;
      setter.call(element, ${JSON.stringify(value)});
      element.dispatchEvent(new Event(${JSON.stringify(eventName)}, { bubbles: true }));
      return element.value;
    })()`);
    await sleep(90);
  };

  const setViewport = async (width, height, mobile = false) => {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile,
      screenWidth: width,
      screenHeight: height
    });
    await sleep(120);
  };

  const screenshot = async (filename) => {
    const result = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    await writeFile(path.join(SCREENSHOT_DIR, filename), Buffer.from(result.data, 'base64'));
  };

  const navigate = async (url) => {
    await cdp.send('Page.navigate', { url });
    await waitFor(`document.readyState === 'complete' && document.getElementById('app') && document.getElementById('app').children.length > 0`, '页面加载');
    await sleep(180);
  };

  const addTransaction = async ({ type = 'expense', amount, category, date, note, account = '微信' }) => {
    await click('[data-action="add-transaction"]');
    await waitFor(`!document.getElementById('txModal').hidden`, '记账弹窗打开');
    if (type === 'income') await click('#txTypeIncome');
    if (category) await click(`[data-action="tx-category"][data-category="${category}"]`);
    if (account !== '微信') await click(`[data-action="tx-account"][data-account="${account}"]`);
    await setInput('#txAmount', String(amount));
    await setInput('#txDate', date);
    await setInput('#txNote', note);
    await evaluate(`document.getElementById('txForm').requestSubmit()`);
    await waitFor(`document.getElementById('txModal').hidden`, '记账弹窗关闭');
    await sleep(120);
  };

  try {
    console.log('1. 桌面端概览与初始状态');
    await setViewport(1440, 1000, false);
    await navigate(`${BASE_URL}?e2e=1#overview`);
    await evaluate(`localStorage.removeItem('onepage-ledger.v1')`);
    await navigate(`${BASE_URL}?e2e=2#overview`);

    assert(await evaluate(`document.querySelector('h1').textContent.trim()`) === '收支概览', '默认打开收支概览');
    assert(await evaluate(`document.querySelectorAll('.summary-item').length`) === 4, '概览显示四项摘要');
    assert(await evaluate(`document.getElementById('navCount').textContent`) === '87', '示例账本载入 87 笔记录');
    assert(await evaluate(`document.querySelector('.demo-banner') !== null`), '示例数据提示可见');
    const trendLabels = await evaluate(`Array.from(document.querySelectorAll('.trend-panel .axis-label')).map(el => el.textContent.trim()).filter(text => text.endsWith('月'))`);
    assert(trendLabels.length === 6 && trendLabels[0] === '7月' && trendLabels[5] === '12月', `近 6 个月顺序正确（${trendLabels.join('、')}）`);
    assert(await evaluate(`document.querySelectorAll('.composition-panel .donut-seg').length >= 8`), '概览饼图已绘制多个分类扇区');
    assert(await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`), '桌面概览无横向溢出');
    await screenshot('01-overview-desktop.png');

    console.log('2. 明细筛选与分页');
    await click('[data-action="nav"][data-view="ledger"]');
    await waitFor(`document.querySelector('h1')?.textContent.trim() === '收支明细'`, '进入收支明细');
    assert(await evaluate(`document.querySelectorAll('.ledger-table tbody tr').length`) === 8, '第一页显示 8 笔记录');
    assert(await evaluate(`document.querySelectorAll('.pagination-buttons button').length >= 4`), '分页按钮已生成');
    await setInput('#ledgerSearch', '房租');
    await waitFor(`document.querySelector('.filter-meta')?.textContent.includes('筛选结果 6 笔')`, '搜索“房租”得到 6 笔');
    assert(await evaluate(`document.querySelectorAll('.ledger-table tbody tr').length`) === 6, '搜索结果行数正确');
    await click('[data-action="clear-filters"]');
    await setInput('#ledgerCategory', 'income:salary', 'change');
    assert(await evaluate(`document.getElementById('ledgerType').value === 'income' && document.querySelector('.filter-meta')?.textContent.includes('筛选结果 6 笔')`), '选择收入分类时自动匹配收入类型并筛出 6 笔');
    await click('[data-action="clear-filters"]');
    await setInput('#ledgerType', 'income', 'change');
    assert(await evaluate(`document.querySelector('.filter-meta')?.textContent.includes('筛选结果 11 笔')`), '筛选收入得到 11 笔');
    await setInput('#ledgerType', 'all', 'change');
    await screenshot('02-ledger-desktop.png');

    console.log('3. 新增、编辑、删除及本地保存');
    await addTransaction({ type: 'expense', amount: 25.5, category: 'food', date: '2026-12-16', note: '测试午餐' });
    let saved = await evaluate(`JSON.parse(localStorage.getItem('onepage-ledger.v1'))`);
    assert(saved.isDemo === false && saved.transactions.length === 1, '新增首笔时自动清空示例并保存为个人账本');
    assert(saved.transactions[0].amount === 25.5 && saved.transactions[0].note === '测试午餐', '新记录金额与备注保存正确');
    assert(await evaluate(`document.querySelector('.demo-banner') === null`), '切换个人账本后示例提示消失');

    await click('[data-action="edit-tx"]');
    await waitFor(`!document.getElementById('txModal').hidden`, '编辑弹窗打开');
    await click('#txTypeIncome');
    await click('[data-action="tx-category"][data-category="bonus"]');
    await setInput('#txAmount', '30');
    await setInput('#txNote', '测试奖金');
    await evaluate(`document.getElementById('txForm').requestSubmit()`);
    await waitFor(`document.getElementById('txModal').hidden`, '编辑保存关闭弹窗');
    saved = await evaluate(`JSON.parse(localStorage.getItem('onepage-ledger.v1'))`);
    assert(saved.transactions.length === 1 && saved.transactions[0].type === 'income' && saved.transactions[0].category === 'bonus' && saved.transactions[0].amount === 30, '编辑后类型、分类和金额同步更新');

    await addTransaction({ type: 'income', amount: 500, category: 'salary', date: '2026-12-16', note: '测试工资', account: '银行卡' });
    await addTransaction({ type: 'expense', amount: 100, category: 'food', date: '2026-12-16', note: '测试聚餐' });
    await addTransaction({ type: 'expense', amount: 80, category: 'shopping', date: '2026-11-10', note: '上月购物' });
    saved = await evaluate(`JSON.parse(localStorage.getItem('onepage-ledger.v1'))`);
    assert(saved.transactions.length === 4, '连续新增后共 4 笔记录');

    const targetDeleteId = saved.transactions.find((tx) => tx.note === '测试奖金').id;
    await click(`[data-action="delete-tx"][data-id="${targetDeleteId}"]`);
    await waitFor(`!document.getElementById('confirmModal').hidden`, '删除确认弹窗打开');
    await click('#confirmOk');
    await waitFor(`document.getElementById('confirmModal').hidden`, '删除确认弹窗关闭');
    saved = await evaluate(`JSON.parse(localStorage.getItem('onepage-ledger.v1'))`);
    assert(saved.transactions.length === 3 && !saved.transactions.some((tx) => tx.note === '测试奖金'), '确认删除后记录移除');
    await addTransaction({ type: 'income', amount: 30, category: 'bonus', date: '2026-12-16', note: '测试奖金' });
    saved = await evaluate(`JSON.parse(localStorage.getItem('onepage-ledger.v1'))`);
    assert(saved.transactions.length === 4, '删除后可继续新增记录');

    console.log('4. 统计分析：日、月、年、自选日期与饼图');
    await click('[data-action="nav"][data-view="analytics"]');
    await waitFor(`document.querySelector('h1')?.textContent.trim() === '统计分析'`, '进入统计分析');
    assert(await evaluate(`document.querySelectorAll('.donut-panel .donut-seg').length`) === 1, '本月支出饼图显示餐饮一个分类');
    await click('[data-action="analytics-type"][data-type="income"]');
    assert(await evaluate(`document.querySelectorAll('.donut-panel .donut-seg').length`) === 2, '切换收入后饼图显示奖金与工资两个分类');
    assert(await evaluate(`document.querySelectorAll('.rank-row').length`) === 2, '分类明细同步列出两类收入');
    await screenshot('03-analytics-desktop.png');

    await click('[data-action="analytics-mode"][data-mode="day"]');
    await waitFor(`document.getElementById('analyticsDay') !== null`, '日模式日期控件出现');
    await setInput('#analyticsDay', '2026-12-16', 'change');
    assert(await evaluate(`document.querySelectorAll('.summary-value')[3].textContent.trim()`) === '3 笔', '按日统计 12 月 16 日共 3 笔');

    await click('[data-action="analytics-mode"][data-mode="month"]');
    await setInput('#analyticsMonth', '2026-11', 'change');
    assert(await evaluate(`document.querySelectorAll('.summary-value')[1].textContent.trim()`) === '¥80.00', '按月统计 11 月支出为 ¥80.00');
    assert(await evaluate(`document.querySelectorAll('.summary-value')[3].textContent.trim()`) === '1 笔', '按月统计 11 月仅 1 笔');

    await click('[data-action="analytics-mode"][data-mode="year"]');
    await setInput('#analyticsYear', '2026', 'change');
    assert(await evaluate(`document.querySelectorAll('.summary-value')[3].textContent.trim()`) === '4 笔', '按年统计 2026 年共 4 笔');
    const yearBars = await evaluate(`document.querySelectorAll('.detail-trend-panel .bar-group').length`);
    assert(yearBars === 12, '按年走势图生成 12 个月份分组');

    await click('[data-action="analytics-mode"][data-mode="custom"]');
    await setInput('#analyticsStart', '2026-11-01', 'change');
    await setInput('#analyticsEnd', '2026-12-15', 'change');
    assert(await evaluate(`document.querySelectorAll('.summary-value')[3].textContent.trim()`) === '1 笔', '自选范围 11 月 1 日至 12 月 15 日筛选出 1 笔');
    assert(await evaluate(`document.querySelector('.analytics-filter-info')?.textContent.includes('2026年11月1日 - 12月15日')`), '自选范围说明文字正确');
    await setInput('#analyticsStart', '2026-12-20', 'change');
    assert(await evaluate(`document.getElementById('analyticsEnd').value`) === '2026-12-20', '开始日期晚于结束日期时自动校正区间');
    await click('[data-action="analytics-today"]');
    const todayValues = await evaluate(`({ day: document.getElementById('analyticsDay')?.value, month: document.getElementById('analyticsMonth')?.value, start: document.getElementById('analyticsStart')?.value, end: document.getElementById('analyticsEnd')?.value })`);
    assert(todayValues.start === '2026-12-01' && todayValues.end === '2026-12-16', '“回到当前”恢复本月起止日期');

    console.log('5. 备份导出、导入与恢复');
    await click('[data-action="open-data"]');
    await waitFor(`!document.getElementById('dataModal').hidden`, '数据弹窗打开');
    assert(await evaluate(`document.querySelectorAll('.data-option').length`) === 6, '数据弹窗提供 6 项管理操作');
    await screenshot('03b-data-modal-desktop.png');
    await click('[data-action="export-json"]');
    let files = await readdir(DOWNLOAD_DIR);
    for (let i = 0; i < 30 && !files.some((file) => file.endsWith('.json')); i += 1) {
      await sleep(100);
      files = await readdir(DOWNLOAD_DIR);
    }
    const jsonName = files.find((file) => file.endsWith('.json'));
    assert(Boolean(jsonName), '完整 JSON 备份已下载');
    const jsonPath = path.join(DOWNLOAD_DIR, jsonName);
    const backup = JSON.parse(await readFile(jsonPath, 'utf8'));
    assert(backup.app === 'one-page-ledger' && backup.transactions.length === 4, 'JSON 备份包含应用标识和 4 笔记录');

    await click('[data-action="export-csv"]');
    for (let i = 0; i < 30 && !files.some((file) => file.endsWith('.csv')); i += 1) {
      await sleep(100);
      files = await readdir(DOWNLOAD_DIR);
    }
    const csvName = files.find((file) => file.endsWith('.csv'));
    assert(Boolean(csvName), 'CSV 明细已下载');
    const csvText = await readFile(path.join(DOWNLOAD_DIR, csvName), 'utf8');
    assert(csvText.charCodeAt(0) === 0xFEFF && csvText.includes('日期') && csvText.split('\r\n').length === 5, 'CSV 带 BOM 且包含表头与 4 笔明细');

    await click('[data-action="restore-demo"]');
    await waitFor(`!document.getElementById('confirmModal').hidden`, '恢复示例确认弹窗打开');
    await click('#confirmOk');
    await waitFor(`document.getElementById('dataModal').hidden`, '恢复示例后数据弹窗关闭');
    saved = await evaluate(`JSON.parse(localStorage.getItem('onepage-ledger.v1'))`);
    assert(saved.isDemo === true && saved.transactions.length === 87, '恢复示例账本成功');

    await click('[data-action="open-data"]');
    const root = await cdp.send('DOM.getDocument', { depth: -1 });
    const inputNode = await cdp.send('DOM.querySelector', { nodeId: root.root.nodeId, selector: '#importFile' });
    await cdp.send('DOM.setFileInputFiles', { nodeId: inputNode.nodeId, files: [jsonPath] });
    await waitFor(`!document.getElementById('confirmModal').hidden`, '导入确认弹窗打开');
    assert(await evaluate(`document.getElementById('confirmMessage').textContent.includes('4 笔记录')`), '导入前显示备份记录数量');
    await click('#confirmOk');
    await waitFor(`document.getElementById('dataModal').hidden`, '导入完成后关闭弹窗');
    saved = await evaluate(`JSON.parse(localStorage.getItem('onepage-ledger.v1'))`);
    assert(saved.isDemo === false && saved.transactions.length === 4, '备份导入后替换为 4 笔个人记录');

    await click('[data-action="open-data"]');
    await click('[data-action="clear-all"]');
    await waitFor(`!document.getElementById('confirmModal').hidden`, '清空确认弹窗打开');
    await click('#confirmOk');
    await waitFor(`document.getElementById('dataModal').hidden`, '清空完成后关闭弹窗');
    saved = await evaluate(`JSON.parse(localStorage.getItem('onepage-ledger.v1'))`);
    assert(saved.transactions.length === 0 && saved.isDemo === false, '清空全部后账本为空');
    await click('[data-action="nav"][data-view="overview"]');
    await waitFor(`document.querySelector('h1')?.textContent.trim() === '收支概览'`, '空账本返回概览');
    assert(await evaluate(`document.querySelector('.empty-state') !== null`), '空账本显示空状态');
    await evaluate(`location.reload()`);
    await waitFor(`document.readyState === 'complete' && document.getElementById('app')?.children.length > 0`, '刷新页面');
    assert(await evaluate(`document.getElementById('navCount').textContent`) === '0', '刷新后仍保持空账本，本地持久化生效');

    await click('[data-action="open-data"]');
    await click('[data-action="restore-demo"]');
    await waitFor(`!document.getElementById('confirmModal').hidden`, '再次恢复示例确认');
    await click('#confirmOk');
    await waitFor(`document.getElementById('dataModal').hidden`, '再次恢复完成');

    console.log('6. 手机端布局与截图');
    await setViewport(390, 844, true);
    await navigate(`${BASE_URL}?e2e=mobile#overview`);
    assert(await evaluate(`getComputedStyle(document.querySelector('.mobile-nav')).display === 'grid'`), '手机端底部导航显示');
    assert(await evaluate(`getComputedStyle(document.querySelector('.sidebar')).display === 'none'`), '手机端隐藏桌面侧栏');
    assert(await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`), '手机概览无横向溢出');
    await screenshot('04-overview-mobile.png');
    await evaluate(`document.querySelector('.composition-panel').scrollIntoView({ block: 'start' })`);
    await sleep(180);
    await screenshot('07-overview-mobile-chart.png');
    await evaluate(`document.querySelector('.trend-panel').scrollIntoView({ block: 'start' })`);
    await sleep(180);
    await screenshot('08-overview-mobile-trend.png');
    await evaluate(`window.scrollTo(0, 0)`);

    await click('[data-action="nav"][data-view="analytics"]');
    await waitFor(`document.querySelector('h1')?.textContent.trim() === '统计分析'`, '手机端进入统计');
    assert(await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`), '手机统计页无横向溢出');
    await screenshot('05-analytics-mobile.png');
    await evaluate(`document.querySelector('.donut-panel').scrollIntoView({ block: 'start' })`);
    await sleep(180);
    await screenshot('09-analytics-mobile-pie.png');
    await evaluate(`document.querySelector('.rank-panel').scrollIntoView({ block: 'start' })`);
    await sleep(180);
    await screenshot('10-analytics-mobile-rank.png');
    await evaluate(`window.scrollTo(0, 0)`);

    await click('[data-action="add-transaction"]');
    await waitFor(`!document.getElementById('txModal').hidden`, '手机端记账弹窗打开');
    assert(await evaluate(`document.getElementById('txModal').getBoundingClientRect().width <= window.innerWidth + 1`), '手机端记账弹窗宽度适配屏幕');
    await screenshot('06-add-transaction-mobile.png');
    await click('[data-action="close-tx"]');

    await click('[data-action="nav"][data-view="ledger"]');
    await waitFor(`document.querySelector('h1')?.textContent.trim() === '收支明细'`, '手机端进入明细');
    assert(await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`), '手机明细页无横向溢出');
    await screenshot('11-ledger-mobile.png');

    await setViewport(360, 780, true);
    await navigate(`${BASE_URL}?e2e=small#analytics`);
    assert(await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`), '360px 小屏统计页无横向溢出');
    await navigate(`${BASE_URL}?e2e=small2#ledger`);
    assert(await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`), '360px 小屏明细页无横向溢出');

    for (const width of [412, 768, 900, 960, 961, 1190, 1280]) {
      await setViewport(width, 900, width <= 768);
      for (const view of ['overview', 'ledger', 'analytics']) {
        await navigate(`${BASE_URL}?e2e=${width}-${view}#${view}`);
        assert(await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`), `${width}px 宽度下 ${view} 页面无横向溢出`);
        if (view === 'overview') {
          assert(await evaluate(`Array.from(document.querySelectorAll('.summary-value')).every(el => el.scrollWidth <= el.clientWidth + 1)`), `${width}px 宽度下概览摘要金额完整显示`);
        }
      }
    }

    const unlabeledButtons = await evaluate(`Array.from(document.querySelectorAll('button')).filter(button => !button.textContent.trim() && !button.getAttribute('aria-label') && !button.getAttribute('title')).length`);
    assert(unlabeledButtons === 0, '图标按钮均带有可访问名称');
    assert(cdp.errors.length === 0, `浏览器无运行时错误${cdp.errors.length ? `：${cdp.errors.join(' | ')}` : ''}`);

    console.log('\n全部冒烟测试通过。');
  } finally {
    cdp.close();
  }
}

main().catch((error) => {
  console.error(`\n测试失败：${error.stack || error.message}`);
  process.exitCode = 1;
});
