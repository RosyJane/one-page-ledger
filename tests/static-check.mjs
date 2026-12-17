import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const root = path.resolve(import.meta.dirname, '..');
const baseUrl = process.env.APP_URL || 'http://127.0.0.1:8765/';

const checks = [];
function check(condition, message) {
  if (!condition) throw new Error(`检查失败：${message}`);
  checks.push(message);
}

async function exists(relativePath) {
  try {
    await access(path.join(root, relativePath));
    return true;
  } catch {
    return false;
  }
}

function pngSize(buffer) {
  const signature = buffer.subarray(0, 8).toString('hex');
  if (signature !== '89504e470d0a1a0a') return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

const index = await readFile(path.join(root, 'index.html'), 'utf8');
const app = await readFile(path.join(root, 'app.js'), 'utf8');
const sw = await readFile(path.join(root, 'sw.js'), 'utf8');
const manifest = JSON.parse(await readFile(path.join(root, 'manifest.webmanifest'), 'utf8'));

check(index.includes('<link rel="manifest" href="manifest.webmanifest">'), '页面已关联 Web App Manifest');
check(index.includes('apple-mobile-web-app-capable'), '页面包含 iOS 桌面应用元信息');
check(index.includes('id="installAppBtn"') && index.includes('id="installModal"'), '页面包含安装入口与安装指引');
check(app.includes("navigator.serviceWorker.register('./sw.js')"), '应用会注册离线 Service Worker');
check(app.includes('beforeinstallprompt') && app.includes('appinstalled'), '应用支持浏览器原生安装流程');

check(manifest.name === '一页账 · 个人收支记账' && manifest.short_name === '一页账', '应用名称配置正确');
check(manifest.display === 'standalone', '桌面启动时使用独立窗口');
check(manifest.start_url && manifest.scope, '启动地址与作用域已配置');
check(Array.isArray(manifest.icons) && manifest.icons.length >= 3, 'Manifest 包含常规与自适应图标');

for (const item of manifest.icons) {
  const filePath = path.join(root, item.src);
  check(await exists(item.src), `图标存在：${item.src}`);
  const size = pngSize(await readFile(filePath));
  const [expectedWidth, expectedHeight] = item.sizes.split('x').map(Number);
  check(size && size.width === expectedWidth && size.height === expectedHeight, `图标尺寸正确：${item.src}`);
}

const shellMatch = sw.match(/const APP_SHELL = \[([\s\S]*?)\];/);
check(Boolean(shellMatch), 'Service Worker 包含应用外壳缓存清单');
const shellEntries = Array.from(shellMatch[1].matchAll(/'([^']+)'/g), (match) => match[1]);
check(shellEntries.length >= 9, '应用外壳包含页面、脚本、样式和图标');
for (const entry of shellEntries) {
  if (entry === './') continue;
  check(await exists(entry.replace(/^\.\//, '')), `离线缓存文件存在：${entry}`);
}

for (const asset of ['', 'index.html', 'styles.css', 'app.js', 'manifest.webmanifest', 'sw.js', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/icon-180.png']) {
  const response = await fetch(`${baseUrl}${asset}`);
  check(response.ok, `本地服务可访问：/${asset}`);
  if (asset === 'manifest.webmanifest') {
    check(response.headers.get('content-type').includes('manifest+json'), 'Manifest 使用正确的 MIME 类型');
  }
  if (asset === 'sw.js') {
    check(response.headers.get('content-type').includes('javascript'), 'Service Worker 使用正确的 MIME 类型');
  }
}

console.log(`静态与 PWA 检查通过（${checks.length} 项）：`);
checks.forEach((message) => console.log(`  ✓ ${message}`));
