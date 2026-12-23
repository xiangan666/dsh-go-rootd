#!/usr/bin/env node
// Repository checks that run without an Android device.
// Usage: node tests/verify.mjs
// Requires Node.js 18+ and POSIX sh (GitHub Actions runs this in the `checks` job).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let total = 0;
let failed = 0;

function check(name, ok, detail = '') {
  total += 1;
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function exists(rel) {
  return fs.existsSync(path.join(ROOT, rel));
}

function sh(args, options = {}) {
  return spawnSync('sh', args, { cwd: ROOT, encoding: 'utf8', timeout: 20000, ...options });
}

// ---------------------------------------------------------------- files/metadata
const requiredFiles = [
  'module.prop', 'customize.sh', 'post-fs-data.sh', 'service.sh', 'action.sh', 'uninstall.sh',
  'build.sh', 'bin/rootd', 'bin/rootdcli', 'bin/ctl', 'bin/aroot', 'client/aroot',
  'mcp/rootd-mcp.mjs', 'webroot/index.html', 'webroot/styles.css', 'webroot/app.js',
  'skills/aroot/SKILL.md', 'skills/mcp/SKILL.md', 'src/rootd.c', 'src/rootdcli.c',
  'README.md', 'LICENSE', 'AGENTS.md', 'CONTRIBUTING.md', 'SECURITY.md', 'CHANGELOG.md',
  'tests/verify.mjs', '.github/workflows/build.yml', '.github/PULL_REQUEST_TEMPLATE.md',
  '.github/ISSUE_TEMPLATE/bug_report.yml', '.github/ISSUE_TEMPLATE/feature_request.yml',
  '.github/ISSUE_TEMPLATE/question.yml', '.github/ISSUE_TEMPLATE/config.yml', '.github/CODEOWNERS',
  'CODE_OF_CONDUCT.md', 'VISION.md', 'LABELS.md', 'CLAUDE.md', 'THIRD_PARTY_NOTICES.md', 'docs/ARCHITECTURE.md',
];
const missingFiles = requiredFiles.filter((f) => !exists(f));
check('必需文件齐全', missingFiles.length === 0, missingFiles.join(', '));

const prop = {};
for (const line of read('module.prop').split('\n')) {
  const i = line.indexOf('=');
  if (i > 0) prop[line.slice(0, i).trim()] = line.slice(i + 1).trim();
}
check('module.prop id 为 dsh-go-rootd', prop.id === 'dsh-go-rootd', prop.id || '(空)');
check('module.prop version 为 vX.Y.Z', /^v\d+\.\d+\.\d+$/.test(prop.version || ''), prop.version || '(空)');
check('module.prop versionCode 为正整数', /^\d+$/.test(prop.versionCode || ''), prop.versionCode || '(空)');
check('module.prop 作者含相安', (prop.author || '').includes('相安'), prop.author || '(空)');

// Issue forms must reference one of the repository's type labels.
for (const form of ['bug_report.yml', 'feature_request.yml', 'question.yml']) {
  const src = read(`.github/ISSUE_TEMPLATE/${form}`);
  check(`Issue 表单 ${form} 设置 labels`, /^labels:\s*\[/m.test(src));
}
const placeholderFiles = [
  'README.md', 'CONTRIBUTING.md', 'SECURITY.md', '.github/ISSUE_TEMPLATE/config.yml',
  '.github/CODEOWNERS', 'CLAUDE.md', 'VISION.md', 'CHANGELOG.md',
];
const placeholderHits = placeholderFiles.filter((f) => /OWNER\/REPO|OWNER_USERNAME|PROJECT_NAME|YYYY-MM-DD/.test(read(f)));
check('仓库文档未残留模板占位符', placeholderHits.length === 0, placeholderHits.join(', '));

// ---------------------------------------------------------------- syntax
const shellFiles = fs.readdirSync(ROOT).filter((f) => f.endsWith('.sh')).concat(['bin/ctl']);
const badShell = shellFiles.filter((f) => sh(['-n', f]).status !== 0);
check('Shell 脚本语法检查 (sh -n)', badShell.length === 0, badShell.join(', '));

for (const js of ['webroot/app.js', 'mcp/rootd-mcp.mjs', 'tests/verify.mjs']) {
  const r = spawnSync(process.execPath, ['--check', js], { cwd: ROOT, encoding: 'utf8', timeout: 20000 });
  check(`JS 语法检查 ${js}`, r.status === 0, (r.stderr || '').split('\n')[0]);
}

// ---------------------------------------------------------------- skills
const NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
function parseFrontmatter(src) {
  const m = src.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return null;
  const data = {};
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) data[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return data;
}
for (const [dir, expectedName] of [['aroot', 'dsh-go-rootd-aroot'], ['mcp', 'dsh-go-rootd-mcp']]) {
  const fm = parseFrontmatter(read(`skills/${dir}/SKILL.md`));
  check(`技能 ${expectedName} frontmatter 合法`, !!fm && fm.name === expectedName && NAME_RE.test(fm.name) && !!fm.description, fm ? fm.name : 'missing frontmatter');
}

// ---------------------------------------------------------------- WebUI element ids
const appJs = read('webroot/app.js');
const indexHtml = read('webroot/index.html');
const htmlIds = new Set([...indexHtml.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
const jsIds = new Set([...appJs.matchAll(/'#([A-Za-z0-9_-]+)'/g)].map((m) => m[1]));
const missingIds = [...jsIds].filter((id) => !htmlIds.has(id));
check('app.js 引用的元素 id 都存在于 index.html', missingIds.length === 0, missingIds.join(', '));

// ---------------------------------------------------------------- MCP tool inventory
const mcpSrc = read('mcp/rootd-mcp.mjs');
const toolNames = [...mcpSrc.matchAll(/^    name: '([a-z0-9_]+)',$/gm)].map((m) => m[1]);
const expectedTools = [
  'android_shell', 'rootd_status', 'rootd_start', 'rootd_stop', 'rootd_restart',
  'rootd_config_get', 'rootd_config_set', 'rootd_rotate_token', 'rootd_logs',
  'rootd_clear_logs', 'rootd_selftest', 'rootd_export_mcp', 'rootd_install_client',
  'rootd_export_skills', 'rootd_install_skills', 'rootd_ctl',
];
check('MCP 源码声明 16 个工具且名称齐全', toolNames.length === 16 && expectedTools.every((n) => toolNames.includes(n)), `${toolNames.length}: ${toolNames.join(', ')}`);

// ---------------------------------------------------------------- ctl skill commands (isolated temp env)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-rootd-verify-'));
try {
  const env = {
    ...process.env,
    DSH_GO_ROOTD_DATA: path.join(tmp, 'data'),
    DSH_GO_CLIENT_DIR: path.join(tmp, 'client'),
    DSH_GO_ROOTFS: path.join(tmp, 'rootfs'),
  };
  fs.mkdirSync(path.join(tmp, 'data'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'client'), { recursive: true });
  const rootSkills = path.join(tmp, 'rootfs/root/.dsh/skills');
  fs.mkdirSync(rootSkills, { recursive: true });

  const ex = sh(['bin/ctl', 'export-skills'], { env });
  let exJson = null;
  try { exJson = JSON.parse(ex.stdout); } catch {}
  check(
    'ctl export-skills 导出 aroot/mcp 版 SKILL.md',
    ex.status === 0 && exJson?.ok === true && fs.existsSync(exJson.aroot_skill) && fs.existsSync(exJson.mcp_skill),
    exJson ? `${exJson.aroot_skill}, ${exJson.mcp_skill}` : (ex.stdout + ex.stderr).slice(0, 160),
  );

  const inst = sh(['bin/ctl', 'install-skills'], { env });
  let instJson = null;
  try { instJson = JSON.parse(inst.stdout); } catch {}
  check(
    'ctl install-skills 默认只安装 aroot 版',
    inst.status === 0 && instJson?.ok === true && instJson.edition === 'aroot' &&
      fs.existsSync(path.join(rootSkills, 'dsh-go-rootd-aroot/SKILL.md')) &&
      !fs.existsSync(path.join(rootSkills, 'dsh-go-rootd-mcp')),
    instJson ? JSON.stringify({ installed: instJson.installed, edition: instJson.edition }) : (inst.stdout + inst.stderr).slice(0, 160),
  );

  const instM = sh(['bin/ctl', 'install-skills', 'mcp'], { env });
  let instMJson = null;
  try { instMJson = JSON.parse(instM.stdout); } catch {}
  check(
    'ctl install-skills mcp 按需安装 MCP 版',
    instM.status === 0 && instMJson?.edition === 'mcp' && fs.existsSync(path.join(rootSkills, 'dsh-go-rootd-mcp/SKILL.md')),
    instMJson ? JSON.stringify({ installed: instMJson.installed, edition: instMJson.edition }) : (instM.stdout + instM.stderr).slice(0, 160),
  );

  const bad = sh(['bin/ctl', 'install-skills', 'nope'], { env });
  let badJson = null;
  try { badJson = JSON.parse(bad.stdout); } catch {}
  check('ctl install-skills 拒绝未知版本并返回非零', bad.status === 2 && badJson?.ok === false, `exit=${bad.status}`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ---------------------------------------------------------------- MCP protocol handshake (no device needed)
async function mcpHandshake() {
  const child = spawn(process.execPath, ['mcp/rootd-mcp.mjs'], { cwd: ROOT, stdio: ['pipe', 'pipe', 'ignore'] });
  const messages = [];
  let buffer = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let idx;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 1);
      try { messages.push(JSON.parse(line)); } catch { /* ignore non-JSON lines */ }
    }
  });
  const send = (obj) => child.stdin.write(JSON.stringify(obj) + '\n');
  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'verify', version: '1' } } });
  send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline && !(messages.some((m) => m.id === 1) && messages.some((m) => m.id === 2))) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  child.kill('SIGKILL');
  const init = messages.find((m) => m.id === 1)?.result;
  const list = messages.find((m) => m.id === 2)?.result;
  return { init, list };
}
const { init, list } = await mcpHandshake();
check('MCP initialize 握手成功', init?.protocolVersion === '2025-06-18' && init?.serverInfo?.name === 'dsh-go-rootd');
const advertised = (list?.tools || []).map((t) => t.name);
check('MCP tools/list 返回 16 个工具', advertised.length === 16 && expectedTools.every((n) => advertised.includes(n)), `${advertised.length}`);

// ---------------------------------------------------------------- README relative links
const readme = read('README.md');
const links = [...readme.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1])
  .filter((href) => !/^(https?:|mailto:|#)/.test(href));
const deadLinks = links.filter((href) => !fs.existsSync(path.join(ROOT, href.split('#')[0])));
check('README 相对链接指向存在的文件', deadLinks.length === 0, deadLinks.join(', '));

console.log(`\n${total - failed}/${total} checks passed`);
if (failed > 0) process.exitCode = 1;
