/* DSH Go Root 通道 — WebUI logic */
'use strict';

var CTL = '/data/adb/modules/dsh-go-rootd/bin/ctl';
var HIST_KEY = 'dsh-rootd-history-v1';
var THEME_KEY = 'dsh-rootd-theme';
var QUICK_CMDS = [
  'id',
  'getprop ro.product.model',
  'pm list packages | grep -i kernelsu',
  'settings get global adb_wifi_enabled',
  'df -h /data',
  'uptime',
  'pm list users',
  'ls /data/adb/modules',
];
var PLACEHOLDER_HTML = '<div class="term-empty">$ 在这里输入 Android 命令，经 rootd 以 UID 0 免确认执行</div>';

var state = {
  status: null,
  busy: false,
  termRunning: false,
  view: 'home',
  formDirty: false,
  cbSeq: 0,
  histIndex: -1,
};

function $(sel, root) { return (root || document).querySelector(sel); }
function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

function hasKsu() {
  return !!(window.ksu && typeof window.ksu.exec === 'function');
}

function ksuExec(command, options) {
  return new Promise(function (resolve, reject) {
    if (!hasKsu()) { reject(new Error('KernelSU WebUI 接口不可用')); return; }
    var cb = '__dshRootdCb' + Date.now() + '_' + (state.cbSeq++);
    var settled = false;
    window[cb] = function (errno, stdout, stderr) {
      if (settled) return;
      settled = true;
      try { delete window[cb]; } catch (e) { window[cb] = undefined; }
      var code = Number(errno);
      resolve({
        errno: isFinite(code) ? code : 1,
        stdout: stdout == null ? '' : String(stdout),
        stderr: stderr == null ? '' : String(stderr),
      });
    };
    try {
      window.ksu.exec(command, JSON.stringify(options || {}), cb);
    } catch (e) {
      if (!settled) {
        settled = true;
        try { delete window[cb]; } catch (_) { window[cb] = undefined; }
        reject(e);
      }
    }
  });
}

function shellQuote(value) {
  return "'" + String(value).replace(/'/g, "'\\''") + "'";
}

function ctl(args) {
  var cmd = '/system/bin/sh ' + shellQuote(CTL) + ' ' + args.map(shellQuote).join(' ');
  return ksuExec(cmd);
}

async function ctlJson(args) {
  var res = await ctl(args);
  var data = null;
  try { data = JSON.parse((res.stdout || '').trim()); } catch (e) {}
  if (data && data.ok === false) {
    throw new Error(data.error || res.stderr.trim() || '操作失败');
  }
  if (res.errno !== 0) {
    throw new Error((data && data.error) || res.stderr.trim() || (res.stdout || '').trim() || ('ctl 退出码 ' + res.errno));
  }
  if (!data) throw new Error('ctl 返回格式异常：' + (res.stdout || '').slice(0, 120));
  return data;
}

/* ------------------------------- UI utils ------------------------------- */

function toast(message, kind, ms) {
  var root = $('#toast-root');
  if (!root) return;
  var el = document.createElement('div');
  el.className = 'toast ' + (kind || 'info');
  el.textContent = String(message);
  root.appendChild(el);
  setTimeout(function () {
    el.classList.add('out');
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 220);
  }, ms || 2600);
}

var modalResolver = null;
function showModal(title, text, okLabel) {
  return new Promise(function (resolve) {
    $('#modal-title').textContent = title;
    $('#modal-text').textContent = text;
    $('#modal-ok').textContent = okLabel || '确认';
    $('#modal').classList.remove('hidden');
    modalResolver = resolve;
  });
}
function closeModal(result) {
  $('#modal').classList.add('hidden');
  var r = modalResolver;
  modalResolver = null;
  if (r) r(!!result);
}

function formatUptime(sec) {
  sec = Math.max(0, Math.floor(Number(sec) || 0));
  if (sec < 60) return sec + 's';
  var d = Math.floor(sec / 86400);
  var h = Math.floor((sec % 86400) / 3600);
  var m = Math.floor((sec % 3600) / 60);
  var s = sec % 60;
  if (d > 0) return d + 'd ' + h + 'h';
  if (h > 0) return h + 'h ' + m + 'm';
  return m + 'm ' + s + 's';
}

function setText(sel, text) {
  var el = $(sel);
  if (el) el.textContent = text == null ? '—' : String(text);
}

async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
  } catch (e) {}
  var ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '0';
  ta.style.left = '0';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  var ok = false;
  try { ok = document.execCommand('copy'); } catch (e) {}
  document.body.removeChild(ta);
  if (!ok) throw new Error('复制失败，请手动复制');
}

/* ----------------------------- status render ---------------------------- */

function renderConfig(st) {
  if (!st) return;
  var port = $('#cfg-port');
  var token = $('#cfg-token');
  var auto = $('#cfg-autostart');
  if (port) port.value = st.port;
  if (token) token.value = st.token_file;
  if (auto) auto.checked = !!st.auto_start;
}

function renderStatus(st) {
  state.status = st;
  var running = !!st.running;

  var pill = $('#status-pill');
  pill.className = 'status-pill ' + (running ? 'running' : 'stopped');
  setText('#status-text', running ? '运行中' : '已停止');
  var hero = $('#hero');
  if (hero) hero.classList.toggle('is-running', running);

  setText('#hero-port', '127.0.0.1:' + st.port);
  setText('#m-pid', running && st.pid ? st.pid : '—');
  setText('#m-port', st.port);
  setText('#m-uptime', running ? formatUptime(st.uptime_s) : '—');
  setText('#header-meta', 'KernelSU 模块 · ' + (st.version || 'unknown') + ' · UID 0');

  setText('#tag-version', st.version || 'unknown');
  setText('#d-listen', '127.0.0.1:' + st.port);
  setText('#d-token', st.token_file || '—');
  setText('#d-token-state', st.token_exists
    ? ('已生成 · ' + st.token_size + ' 字节')
    : '尚未生成（启动时自动创建）');
  setText('#d-data', st.data_dir || '—');
  setText('#d-binary', st.binary || '—');
  setText('#d-conf', st.client_conf || '—');

  var toggleLabel = $('#btn-toggle-label');
  if (toggleLabel) toggleLabel.textContent = running ? '重启 rootd' : '启动 rootd';
  $('#btn-stop').disabled = !running;
  $('#btn-selftest').disabled = !running;
  $('#btn-rotate').disabled = !running;

  var tagMcp = $('#tag-mcp');
  tagMcp.textContent = st.mcp_exists ? '已导出' : '未导出';
  tagMcp.className = 'tag ' + (st.mcp_exists ? 'ok' : 'warn');
  setText('#d-mcp', st.mcp_server || '—');

  var tagUb = $('#tag-ubuntu');
  tagUb.textContent = st.ubuntu_client ? '已安装' : '未安装';
  tagUb.className = 'tag ' + (st.ubuntu_client ? 'ok' : 'warn');

  var tagSkills = $('#tag-skills');
  if (tagSkills) {
    tagSkills.textContent = st.skills_exported ? '已导出' : '未导出';
    tagSkills.className = 'tag ' + (st.skills_exported ? 'ok' : 'warn');
  }
  setText('#d-skills', st.skills_dir || '—');

  setText('#about-version', st.version || 'unknown');

  if (!state.formDirty && state.view !== 'settings') {
    renderConfig(st);
  }
  if (!state.formDirty && state.view === 'settings' && !document.activeElement) {
    renderConfig(st);
  }
}

async function pollStatus(manual) {
  if (!hasKsu()) return;
  try {
    var st = await ctlJson(['status']);
    renderStatus(st);
  } catch (e) {
    var pill = $('#status-pill');
    if (pill) pill.className = 'status-pill';
    setText('#status-text', '状态不可用');
    if (manual) toast('状态获取失败：' + (e.message || e), 'error', 3600);
  }
}

async function withBusy(btn, fn) {
  if (state.busy) return;
  state.busy = true;
  if (btn) {
    btn.classList.add('busy');
    btn.disabled = true;
  }
  try {
    await fn();
  } catch (e) {
    toast(e && e.message ? e.message : String(e), 'error', 3600);
  } finally {
    state.busy = false;
    if (btn) {
      btn.classList.remove('busy');
      btn.disabled = false;
    }
    await pollStatus(false);
  }
}

/* ------------------------------- actions -------------------------------- */

async function onToggle(ev) {
  var btn = ev.currentTarget;
  await withBusy(btn, async function () {
    var running = !!(state.status && state.status.running);
    await ctlJson([running ? 'restart' : 'start']);
    toast(running ? 'rootd 已重启' : 'rootd 已启动', 'success');
  });
}

async function onStop(ev) {
  var btn = ev.currentTarget;
  await withBusy(btn, async function () {
    await ctlJson(['stop']);
    toast('rootd 已停止', 'success');
  });
}

async function onSelftest(ev) {
  var btn = ev.currentTarget;
  await withBusy(btn, async function () {
    var res = await ctlJson(['selftest']);
    toast('自检通过：' + (res.output || 'rootd-ok'), 'success');
  });
}

async function onExportMcp(ev) {
  var btn = ev.currentTarget;
  await withBusy(btn, async function () {
    var res = await ctlJson(['export-mcp']);
    toast('MCP 文件已导出：' + res.mcp_server, 'success', 3200);
  });
}

async function onCopyConfig() {
  if (!state.status) { toast('状态尚未加载', 'error'); return; }
  var cfg = JSON.stringify({
    mcpServers: {
      'dsh-go-rootd': {
        command: 'node',
        args: [state.status.mcp_server],
      },
    },
  }, null, 2);
  try {
    await copyText(cfg);
    toast('MCP 客户端配置已复制', 'success');
  } catch (e) {
    toast(e.message || String(e), 'error', 3600);
  }
}

async function onInstallClient(ev) {
  var btn = ev.currentTarget;
  await withBusy(btn, async function () {
    var res = await ctlJson(['install-client']);
    if (res.installed) toast('Ubuntu 客户端与 MCP 已安装', 'success', 3200);
    else toast('已导出到 sdcard（未找到 DSH Go 的 Ubuntu 环境）', 'info', 3600);
  });
}

async function onExportSkill(ev, version) {
  var btn = ev.currentTarget;
  await withBusy(btn, async function () {
    var res = await ctlJson(['export-skills', version]);
    var path = version === 'mcp' ? res.mcp_skill : res.aroot_skill;
    toast((version === 'mcp' ? 'MCP 版' : 'aroot 版') + '技能已导出：' + path, 'success', 3600);
  });
}

async function onInstallSkills(ev) {
  var btn = ev.currentTarget;
  await withBusy(btn, async function () {
    var res = await ctlJson(['install-skills']);
    if (res.installed) toast('aroot 版技能已安装到 DSH 技能目录', 'success', 3200);
    else toast('已导出到 sdcard（未找到 DSH 技能目录）', 'info', 3600);
  });
}

async function onRefresh(ev) {
  var btn = ev.currentTarget;
  btn.classList.add('spinning');
  await pollStatus(true);
  setTimeout(function () { btn.classList.remove('spinning'); }, 500);
}

async function onRotate(ev) {
  var btn = ev.currentTarget;
  if (!state.status || !state.status.running) { toast('rootd 未运行', 'error'); return; }
  var ok = await showModal('轮换令牌', '轮换后旧令牌立即失效，aroot 与 MCP 客户端会自动读取新令牌。继续？', '轮换');
  if (!ok) return;
  await withBusy(btn, async function () {
    await ctlJson(['rotate-token']);
    toast('令牌已轮换', 'success');
  });
}

async function onConfigSubmit(ev) {
  ev.preventDefault();
  var btn = $('#btn-save');
  var port = Number($('#cfg-port').value);
  var token = $('#cfg-token').value.trim();
  var auto = $('#cfg-autostart').checked;
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    toast('端口必须是 1024-65535 的整数', 'error');
    return;
  }
  if (!/^\/[A-Za-z0-9._/-]+$/.test(token) || token.charAt(token.length - 1) === '/') {
    toast('令牌路径格式无效（绝对路径，仅字母数字 . _ / -，不能以 / 结尾）', 'error', 3600);
    return;
  }
  await withBusy(btn, async function () {
    var res = await ctlJson(['apply', String(port), token, auto ? '1' : '0']);
    state.formDirty = false;
    toast('配置已保存' + (res.restarted ? '，rootd 已重启' : ''), 'success');
  });
  if (state.status) renderConfig(state.status);
}

/* ------------------------------- terminal ------------------------------- */

function b64utf8(str) {
  var bytes = new TextEncoder().encode(str);
  var binary = '';
  var chunk = 0x8000;
  for (var i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function getHistory() {
  try {
    var raw = localStorage.getItem(HIST_KEY);
    var arr = raw ? JSON.parse(raw) : [];
    if (Array.isArray(arr)) return arr.filter(function (x) { return typeof x === 'string'; });
  } catch (e) {}
  return [];
}

function pushHistory(cmd) {
  var arr = getHistory().filter(function (x) { return x !== cmd; });
  arr.unshift(cmd);
  try { localStorage.setItem(HIST_KEY, JSON.stringify(arr.slice(0, 30))); } catch (e) {}
  state.histIndex = -1;
  renderHistory();
}

function renderHistory() {
  var root = $('#term-history');
  if (!root) return;
  root.textContent = '';
  var arr = getHistory();
  if (!arr.length) {
    var span = document.createElement('span');
    span.className = 'muted small';
    span.textContent = '还没有历史命令';
    root.appendChild(span);
    return;
  }
  arr.forEach(function (cmd) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = cmd;
    b.title = cmd;
    b.addEventListener('click', function () {
      var inp = $('#term-input');
      inp.value = cmd;
      inp.focus();
    });
    root.appendChild(b);
  });
}

function renderQuick() {
  var root = $('#term-quick');
  if (!root) return;
  root.textContent = '';
  QUICK_CMDS.forEach(function (cmd) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = cmd;
    b.title = '执行：' + cmd;
    b.addEventListener('click', function () { runTermCommand(cmd); });
    root.appendChild(b);
  });
}

function scrollTerm() {
  var out = $('#term-out');
  if (out) out.scrollTop = out.scrollHeight;
}

function makeEntry(cmd) {
  var out = $('#term-out');
  var empty = out.querySelector('.term-empty');
  if (empty) empty.parentNode.removeChild(empty);
  var entry = document.createElement('div');
  entry.className = 'entry pending';

  var cmdLine = document.createElement('div');
  cmdLine.className = 'entry-cmd';
  var prompt = document.createElement('span');
  prompt.className = 'prompt';
  prompt.textContent = '$';
  var cmdText = document.createElement('span');
  cmdText.className = 'entry-cmd-text';
  cmdText.textContent = cmd;
  cmdLine.appendChild(prompt);
  cmdLine.appendChild(cmdText);

  var pre = document.createElement('pre');
  pre.className = 'entry-out';
  var err = document.createElement('div');
  err.className = 'entry-err';
  var meta = document.createElement('div');
  meta.className = 'entry-meta';
  meta.textContent = '执行中…';

  entry.appendChild(cmdLine);
  entry.appendChild(pre);
  entry.appendChild(err);
  entry.appendChild(meta);
  out.appendChild(entry);

  var entries = out.querySelectorAll('.entry');
  while (entries.length > 60) {
    entries[0].parentNode.removeChild(entries[0]);
    entries = out.querySelectorAll('.entry');
  }
  scrollTerm();
  return { entry: entry, pre: pre, err: err, meta: meta };
}

function finishEntry(refs, res, ms, timeoutMs) {
  refs.entry.classList.remove('pending');
  refs.pre.textContent = res.stdout ? res.stdout.replace(/\n+$/, '') : '';
  refs.err.textContent = res.stderr ? res.stderr.replace(/\n+$/, '') : '';
  var code = Number(res.errno);
  var ok = code === 0;
  var timedOut = code === 124;
  refs.meta.className = 'entry-meta ' + (ok ? 'ok' : 'bad');
  refs.meta.textContent = (timedOut ? '超时（' + Math.round(timeoutMs / 1000) + 's）' : '退出码 ' + code) + ' · ' + ms + ' ms';
  scrollTerm();
}

async function runTermCommand(raw) {
  var command = String(raw || '').trim();
  if (!command) return;
  if (!hasKsu()) { toast('KernelSU WebUI 接口不可用', 'error'); return; }
  if (state.termRunning) return;
  if (!state.status || !state.status.running) {
    toast('rootd 未运行，请先在概览页启动', 'error');
    return;
  }
  var timeoutMs = Number($('#term-timeout').value) || 30000;
  var refs = makeEntry(command);
  pushHistory(command);
  state.termRunning = true;
  var input = $('#term-input');
  var send = $('#term-send');
  input.value = '';
  input.disabled = true;
  send.disabled = true;
  var t0 = performance.now();
  try {
    var res = await ctl(['exec', b64utf8(command), String(timeoutMs)]);
    finishEntry(refs, res, Math.round(performance.now() - t0), timeoutMs);
  } catch (e) {
    refs.entry.classList.remove('pending');
    refs.err.textContent = (e && e.message) ? e.message : String(e);
    refs.meta.className = 'entry-meta bad';
    refs.meta.textContent = '执行失败';
    scrollTerm();
  } finally {
    state.termRunning = false;
    input.disabled = false;
    send.disabled = false;
    input.focus();
  }
}

function clearTerminal() {
  var out = $('#term-out');
  if (out) out.innerHTML = PLACEHOLDER_HTML;
}

function onTermKeydown(ev) {
  if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
  var arr = getHistory();
  if (!arr.length) return;
  ev.preventDefault();
  if (ev.key === 'ArrowUp') {
    state.histIndex = Math.min(arr.length - 1, state.histIndex + 1);
  } else {
    state.histIndex = Math.max(-1, state.histIndex - 1);
  }
  ev.currentTarget.value = state.histIndex >= 0 ? arr[state.histIndex] : '';
}

/* --------------------------------- logs --------------------------------- */

async function loadLogs() {
  if (!hasKsu()) return;
  try {
    var res = await ctl(['log', '200']);
    if (res.errno !== 0) throw new Error(res.stderr.trim() || ('ctl 退出码 ' + res.errno));
    var text = (res.stdout || '').replace(/\s+$/, '');
    setText('#log-daemon', text || '（暂无运行日志）');
    var pre = $('#log-daemon');
    if (pre) pre.scrollTop = pre.scrollHeight;
  } catch (e) {
    setText('#log-daemon', '加载失败：' + (e.message || e));
  }

  var root = $('#log-history');
  if (!root) return;
  try {
    var hres = await ctl(['history', '100']);
    if (hres.errno !== 0) throw new Error(hres.stderr.trim() || ('ctl 退出码 ' + hres.errno));
    var lines = (hres.stdout || '').split('\n').map(function (s) { return s.replace(/\r$/, ''); }).filter(Boolean);
    root.textContent = '';
    if (!lines.length) {
      var d = document.createElement('div');
      d.className = 'muted small';
      d.textContent = '暂无命令历史';
      root.appendChild(d);
      return;
    }
    lines.reverse().forEach(function (line) {
      var parts = line.split('\t');
      var ts = parts[0] || '';
      var code = parts[1] || '';
      var ms = parts[2] || '';
      var cmd = parts.slice(3).join('\t');
      var item = document.createElement('div');
      item.className = 'hitem';
      var top = document.createElement('div');
      top.className = 'hitem-top';
      var meta = document.createElement('span');
      meta.className = 'hitem-meta';
      meta.textContent = ts + ' · ' + ms + ' ms';
      var codeEl = document.createElement('span');
      codeEl.className = 'hitem-code ' + (code === '0' ? 'ok' : 'bad');
      codeEl.textContent = 'exit ' + code;
      top.appendChild(meta);
      top.appendChild(codeEl);
      var cmdEl = document.createElement('div');
      cmdEl.className = 'hitem-cmd';
      cmdEl.textContent = cmd;
      item.appendChild(top);
      item.appendChild(cmdEl);
      root.appendChild(item);
    });
  } catch (e) {
    root.textContent = '';
    var d2 = document.createElement('div');
    d2.className = 'muted small';
    d2.textContent = '加载失败：' + (e.message || e);
    root.appendChild(d2);
  }
}

async function clearLog() {
  var ok = await showModal('清空运行日志', '清空后无法恢复，确定继续？', '清空');
  if (!ok) return;
  try {
    await ctlJson(['clear-log']);
    toast('运行日志已清空', 'success');
    await loadLogs();
  } catch (e) {
    toast(e.message || String(e), 'error', 3600);
  }
}

async function clearSysHistory() {
  var ok = await showModal('清空命令历史', '将清空 rootd 记录的命令历史，确定继续？', '清空');
  if (!ok) return;
  try {
    await ctlJson(['clear-history']);
    toast('命令历史已清空', 'success');
    await loadLogs();
  } catch (e) {
    toast(e.message || String(e), 'error', 3600);
  }
}

/* -------------------------------- views --------------------------------- */

function switchView(name) {
  state.view = name;
  $$('.view').forEach(function (v) {
    v.classList.toggle('active', v.dataset.view === name);
  });
  $$('.tab').forEach(function (t) {
    var active = t.dataset.tab === name;
    t.classList.toggle('active', active);
    t.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  if (name === 'logs') loadLogs();
  if (name === 'settings') {
    state.formDirty = false;
    if (state.status) renderConfig(state.status);
  }
  if (name === 'home' && hasKsu()) pollStatus(false);
  try { window.scrollTo(0, 0); } catch (e) {}
}

/* --------------------------------- init --------------------------------- */

function init() {
  var themeBtn = $('#btn-theme');
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      var cur = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
      document.documentElement.dataset.theme = cur;
      try { localStorage.setItem(THEME_KEY, cur); } catch (e) {}
    });
  }

  $$('.tab').forEach(function (t) {
    t.addEventListener('click', function () { switchView(t.dataset.tab); });
  });

  $('#modal-ok').addEventListener('click', function () { closeModal(true); });
  $('#modal-cancel').addEventListener('click', function () { closeModal(false); });
  $('#modal').addEventListener('click', function (ev) {
    if (ev.target === $('#modal')) closeModal(false);
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && !$('#modal').classList.contains('hidden')) closeModal(false);
  });

  $('#btn-toggle').addEventListener('click', onToggle);
  $('#btn-stop').addEventListener('click', onStop);
  $('#btn-selftest').addEventListener('click', onSelftest);
  $('#btn-export-mcp').addEventListener('click', onExportMcp);
  $('#btn-export-mcp-2').addEventListener('click', onExportMcp);
  $('#btn-copy-config').addEventListener('click', onCopyConfig);
  $('#btn-install-client').addEventListener('click', onInstallClient);
  $('#btn-install-client-2').addEventListener('click', onInstallClient);
  $('#btn-skill-aroot').addEventListener('click', function (ev) { onExportSkill(ev, 'aroot'); });
  $('#btn-skill-mcp').addEventListener('click', function (ev) { onExportSkill(ev, 'mcp'); });
  $('#btn-install-skills').addEventListener('click', onInstallSkills);
  $('#btn-refresh').addEventListener('click', onRefresh);
  $('#btn-rotate').addEventListener('click', onRotate);

  $('#term-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    runTermCommand($('#term-input').value);
  });
  $('#term-clear').addEventListener('click', clearTerminal);
  $('#hist-clear').addEventListener('click', function () {
    try { localStorage.removeItem(HIST_KEY); } catch (e) {}
    state.histIndex = -1;
    renderHistory();
  });
  $('#term-input').addEventListener('keydown', onTermKeydown);
  renderQuick();
  renderHistory();

  $('#config-form').addEventListener('submit', onConfigSubmit);
  ['#cfg-port', '#cfg-token', '#cfg-autostart'].forEach(function (sel) {
    $(sel).addEventListener('input', function () { state.formDirty = true; });
    $(sel).addEventListener('change', function () { state.formDirty = true; });
  });

  $('#btn-refresh-log').addEventListener('click', function (ev) {
    var b = ev.currentTarget;
    b.classList.add('spinning');
    loadLogs().then(function () { setTimeout(function () { b.classList.remove('spinning'); }, 300); });
  });
  $('#btn-clear-log').addEventListener('click', clearLog);
  $('#btn-clear-history').addEventListener('click', clearSysHistory);

  if (!hasKsu()) {
    $('#ksu-warning').classList.remove('hidden');
    $('#status-pill').className = 'status-pill';
    setText('#status-text', 'WebUI 接口不可用');
    return;
  }

  pollStatus(false);
  setInterval(function () {
    if (document.visibilityState === 'visible' && state.view === 'home' && !state.busy) {
      pollStatus(false);
    }
  }, 3000);
}

document.addEventListener('DOMContentLoaded', init);
