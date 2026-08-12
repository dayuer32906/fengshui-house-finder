/**
 * V3.5.2 高德安全密钥修复测试
 * 验证安全密钥（securityJsCode）正确配置
 *
 * 用例1（正常路径）：index.html 中的安全密钥与用户提供的一致
 * 用例2（边界情况）：_AMapSecurityConfig 全局对象正确设置
 * 用例3（异常处理）：loadAMapAPI 函数接收 securityCode 参数
 */

const fs = require('fs');
const path = require('path');

const APP_JS = path.join(__dirname, '..', 'src', 'js', 'app.js');
const INDEX_HTML = path.join(__dirname, '..', 'index.html');
const CHANGELOG = path.join(__dirname, '..', 'CHANGELOG.md');

let pass = 0;
let fail = 0;
const results = [];

function assert(name, cond, detail) {
  if (cond) {
    pass++;
    results.push('  ✅ ' + name + (detail ? ' — ' + detail : ''));
  } else {
    fail++;
    results.push('  ❌ ' + name + (detail ? ' — ' + detail : ''));
  }
}

console.log('========== V3.5.2 高德安全密钥测试 ==========');

const appJs = fs.readFileSync(APP_JS, 'utf-8');
const html = fs.readFileSync(INDEX_HTML, 'utf-8');

// ========== 用例1：正常路径 ==========
console.log('\n[用例1] 正常路径 — 安全密钥正确配置');

// 验证安全密钥（用户提供的）
const correctScode = /b852494ed009e36a5f919cc8588af584/.test(html);
assert('安全密钥 = b852494ed009e36a5f919cc8588af584', correctScode);

// 验证旧的安全密钥（49c515654fe3a5cbeb642a16740093bb）已移除
const oldScode = /49c515654fe3a5cbeb642a16740093bb/.test(html);
assert('旧安全密钥已移除', !oldScode);

// 验证 API Key 仍然正确（API Key 在 app.js 中，security code 在 index.html 中）
const correctKey = /48b24d29aae5e3a097296f8ebfbf1f68/.test(appJs);
assert('API Key = 48b24d29aae5e3a097296f8ebfbf1f68', correctKey);

// 版本号
const verMatch = appJs.match(/MY_VERSION\s*=\s*(\d+)/);
const myVer = verMatch ? verMatch[1] : 'none';
const htmlVerMatch = html.match(/app\.js\?v=(\d+)/);
const htmlVer = htmlVerMatch ? htmlVerMatch[1] : 'none';
assert('app.js MY_VERSION >= 52', parseInt(myVer) >= 52, '当前=' + myVer);
assert('index.html 脚本 v>=52', parseInt(htmlVer) >= 52, '当前=' + htmlVer);

// ========== 用例2：边界情况 ==========
console.log('\n[用例2] 边界情况 — _AMapSecurityConfig 全局对象设置');

// _AMapSecurityConfig 对象存在
const hasSecurityConfig = /window\._AMapSecurityConfig\s*=\s*\{[\s\S]*?securityJsCode/.test(html);
assert('_AMapSecurityConfig.securityJsCode 设置', hasSecurityConfig);

// securityJsCode 字段名正确
const hasSecurityJsCode = /securityJsCode:\s*scode/.test(html);
assert('securityJsCode 字段名正确', hasSecurityJsCode);

// ========== 用例3：异常处理 ==========
console.log('\n[用例3] 异常处理 — loadAMapAPI 支持安全密钥参数');

// loadAMapAPI 函数签名
const hasScodeParam = /function\s+loadAMapAPI\s*\(\s*key\s*,\s*securityCode\s*\)/.test(html);
assert('loadAMapAPI 接受 securityCode 参数', hasScodeParam);

// loadAMapAPI 在 app.js 中调用
const callsLoadAMap = /loadAMapAPI\s*\(\s*key/.test(appJs);
assert('app.js 调用 loadAMapAPI 传入 key', callsLoadAMap);

// CHANGELOG 记录
const changelog = fs.readFileSync(CHANGELOG, 'utf-8');
const hasV352 = /\[V3\.5\.2\]/.test(changelog);
assert('CHANGELOG.md 包含 V3.5.2 记录', hasV352);

const hasV352Content = /安全密钥|securityJsCode|b852494ed009e36a5f919cc8588af584/.test(changelog);
assert('CHANGELOG V3.5.2 描述安全密钥修复', hasV352Content);

console.log('\n========== 测试结果 ==========');
results.forEach(r => console.log(r));
console.log('\n通过: ' + pass + ' / ' + (pass + fail));
console.log('失败: ' + fail);

process.exit(fail === 0 ? 0 : 1);
