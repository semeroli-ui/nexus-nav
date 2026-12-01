/* ============================================================
   NEXUS 控制台逻辑
   ============================================================ */
(function () {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const TOKEN_KEY = 'nexus_admin_token';

  const store = {
    token: localStorage.getItem(TOKEN_KEY) || '',
    user: null,
    data: null,
    view: 'dashboard',
    siteFilter: 'all',
    siteQuery: '',
    enginesDraft: [],
    selected: new Set(),
  };

  const VIEW_META = {
    dashboard: ['仪表盘', '概览站点运行状态'],
    categories: ['分类管理', '维护导航分类与显示顺序'],
    sites: ['站点管理', '增删改查与拖拽排序全部资源'],
    settings: ['站点设置', '修改前台标题、Logo 与搜索引擎'],
    account: ['账号安全', '修改密码 / 备份与恢复数据'],
  };

  /* ---------------------------- 工具 ---------------------------- */
  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  let toastTimer = null;
  function toast(msg, isErr) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.toggle('err', !!isErr);
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  async function api(path, { method = 'GET', body } = {}) {
    const headers = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (store.token) headers.authorization = `Bearer ${store.token}`;

    const res = await fetch(path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    let payload = {};
    try { payload = await res.json(); } catch (_) { /* ignore */ }

    if (res.status === 401) {
      clearSession();
      showLogin('登录已过期，请重新登录');
      throw new Error(payload.error || '登录已失效');
    }
    if (!res.ok || payload.ok === false) {
      throw new Error(payload.error || `请求失败（${res.status}）`);
    }
    return payload;
  }

  /* ---------------------------- 会话 ---------------------------- */
  function clearSession() {
    store.token = '';
    store.user = null;
    store.data = null;
    localStorage.removeItem(TOKEN_KEY);
  }

  function showLogin(msg) {
    $('#appView').hidden = true;
    $('#loginView').hidden = false;
    $('#loginErr').textContent = msg || '';
    $('#loginPass').value = '';
  }

  function showApp() {
    $('#loginView').hidden = true;
    $('#appView').hidden = false;
  }

  /* ---------------------------- 数据加载 ---------------------------- */
  async function loadData() {
    const res = await fetch('/api/data', { headers: { accept: 'application/json' } });
    const data = await res.json();
    if (!res.ok || data.ok === false) throw new Error(data.error || '数据加载失败');
    store.data = data;
    renderAll();
  }

  /* ---------------------------- 视图切换 ---------------------------- */
  function switchView(name) {
    store.view = name;
    $$('#sideNav button').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
    $$('.view').forEach((v) => (v.hidden = v.dataset.view !== name));

    const [title, desc] = VIEW_META[name] || ['控制台', ''];
    $('#pageTitle').textContent = title;
    $('#pageDesc').textContent = desc;
    $('#headActions').innerHTML = '';
  }

  function renderAll() {
    renderDashboard();
    renderCategories();
    renderSites();
    renderSettings();
    renderSiteFilter();
  }

  /* ---------------------------- 仪表盘 ---------------------------- */
  function renderDashboard() {
    if (!store.data) return;
    const { sites, categories } = store.data;
    $('#statSites').textContent = sites.length;
    $('#statCats').textContent = categories.length;
    $('#statVersion').textContent = `v${store.data.version ?? '-'}`;

    const recent = [...sites]
      .sort((a, b) => (b.created_at || 0) - (a.created_at || 0))
      .slice(0, 5);
    if (recent.length === 0) {
      $('#recentBox').innerHTML = '<p class="muted">还没有站点，去「站点管理」添加第一个吧。</p>';
      return;
    }
    $('#recentBox').innerHTML = recent
      .map(
        (s) => `<div class="cat-row" style="cursor:default">
          <span class="cat-icon-chip">${esc((s.name || '?').charAt(0).toUpperCase())}</span>
          <span class="cat-name">${esc(s.name)}</span>
          <span class="site-url" style="max-width:280px">${esc(s.url)}</span>
        </div>`
      )
      .join('');
  }

  /* ---------------------------- 分类管理 ---------------------------- */
  function renderCategories() {
    if (!store.data) return;
    const { categories, sites } = store.data;
    const counts = {};
    sites.forEach((s) => { counts[s.category_id] = (counts[s.category_id] || 0) + 1; });

    $('#catList').innerHTML = categories
      .map(
        (c) => `<div class="cat-row" data-id="${esc(c.id)}">
          <span class="drag-dots">⋮⋮</span>
          <span class="cat-icon-chip">${esc(c.icon || '◈')}</span>
          <span class="cat-name">${esc(c.name)}</span>
          <span class="cat-count">${counts[c.id] || 0} 站点</span>
          <div class="row-actions">
            <button class="icon-action" data-act="edit" type="button" title="编辑">✎</button>
            <button class="icon-action del" data-act="del" type="button" title="删除">✕</button>
          </div>
        </div>`
      )
      .join('');

    if (categories.length === 0) {
      $('#catList').innerHTML = '<p class="muted">还没有分类，点击右上角新增。</p>';
      return;
    }

    enableDrag('#catList', '.cat-row', async (ids) => {
      try {
        await api('/api/reorder', { method: 'POST', body: { type: 'category', order: ids } });
        await loadData();
        toast('分类顺序已更新');
      } catch (err) { toast(err.message, true); await loadData(); }
    });
  }

  $('#catList').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const row = btn.closest('.cat-row');
    const id = row.dataset.id;
    const cat = store.data.categories.find((c) => c.id === id);
    if (!cat) return;

    if (btn.dataset.act === 'edit') {
      openModal({
        title: '编辑分类',
        bodyHtml:
          fieldHtml({ name: 'name', label: '分类名称', value: cat.name, required: true }) +
          fieldHtml({ name: 'icon', label: '图标符号（可选，1 个字符）', value: cat.icon || '', placeholder: '◈' }),
        onSubmit: async ({ name, icon }) => {
          await api(`/api/categories/${encodeURIComponent(id)}`, { method: 'PUT', body: { name, icon } });
          await loadData();
          toast('分类已更新');
        },
      });
    }

    if (btn.dataset.act === 'del') {
      const count = store.data.sites.filter((s) => s.category_id === id).length;
      const okDel = await confirmDialog(
        '删除分类',
        `确定删除「${cat.name}」吗？其下的 ${count} 个站点也会一并删除，且无法恢复。`
      );
      if (!okDel) return;
      try {
        await api(`/api/categories/${encodeURIComponent(id)}`, { method: 'DELETE' });
        await loadData();
        toast('分类已删除');
      } catch (err) { toast(err.message, true); }
    }
  });

  $('#addCategoryBtn').addEventListener('click', () => {
    openModal({
      title: '新增分类',
      bodyHtml:
        fieldHtml({ name: 'name', label: '分类名称', placeholder: '例如：AI 工具', required: true }) +
        fieldHtml({ name: 'icon', label: '图标符号（可选）', placeholder: '◈' }),
      onSubmit: async ({ name, icon }) => {
        await api('/api/categories', { method: 'POST', body: { name, icon } });
        await loadData();
        toast('分类已创建');
      },
    });
  });

  /* ---------------------------- 站点管理 ---------------------------- */
  function renderSiteFilter() {
    if (!store.data) return;
    const sel = $('#siteFilter');
    const opts = ['<option value="all">全部分类</option>']
      .concat(store.data.categories.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`))
      .join('');
    sel.innerHTML = opts;
    sel.value = store.siteFilter;
  }

  function renderSites() {
    if (!store.data) return;
    const catMap = {};
    store.data.categories.forEach((c) => { catMap[c.id] = c.name; });

    const q = store.siteQuery.trim().toLowerCase();
    const list = store.data.sites.filter((s) => {
      if (store.siteFilter !== 'all' && s.category_id !== store.siteFilter) return false;
      if (!q) return true;
      return [s.name, s.url, s.description, ...(s.tags || [])].join(' ').toLowerCase().includes(q);
    });

    if (list.length === 0) {
      $('#siteTable').innerHTML = '<p class="muted">没有匹配的站点。</p>';
      updateBatchUI();
      return;
    }

    // 清理已经不存在的选中项
    const allIds = new Set(store.data.sites.map((s) => s.id));
    [...store.selected].forEach((id) => { if (!allIds.has(id)) store.selected.delete(id); });

    $('#siteTable').innerHTML = list
      .map(
        (s) => `<div class="site-row ${store.selected.has(s.id) ? 'selected' : ''}" data-id="${esc(s.id)}" draggable="true">
          <input class="row-chk" type="checkbox" data-chk="${esc(s.id)}" ${store.selected.has(s.id) ? 'checked' : ''} aria-label="选择 ${esc(s.name)}" />
          <span class="drag-dots">⋮⋮</span>
          <span class="site-fav">${
            (() => {
              const ini = (s.name || '?').charAt(0).toUpperCase();
              const src = s.icon || `/api/favicon?url=${encodeURIComponent(s.url)}`;
              return `<img src="${esc(src)}" alt="" loading="lazy" decoding="async" data-f="${esc(ini)}" onerror="this.parentNode.textContent=this.dataset.f;this.remove()" />`;
            })()
          }</span>
          <span class="site-name" title="${esc(s.name)}">${esc(s.name)}</span>
          <span class="site-url" title="${esc(s.url)}">${esc(s.url)}</span>
          <span class="site-cat">${esc(catMap[s.category_id] || '未分类')}</span>
          <span class="site-tags">${(s.tags || []).slice(0, 3).map((t) => `<span>${esc(t)}</span>`).join('')}</span>
          <span class="row-actions">
            <a class="icon-action" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer" title="打开站点">↗</a>
            <button class="icon-action" data-act="edit" type="button" title="编辑">✎</button>
            <button class="icon-action del" data-act="del" type="button" title="删除">✕</button>
          </span>
        </div>`
      )
      .join('');

    updateBatchUI();

    // 仅在“全部 + 无搜索”时允许拖拽排序，避免过滤状态下逻辑混乱
    if (store.siteFilter === 'all' && !q) {
      enableDrag('#siteTable', '.site-row', async (ids) => {
        try {
          await api('/api/reorder', { method: 'POST', body: { type: 'site', order: ids } });
          await loadData();
          toast('站点顺序已更新');
        } catch (err) { toast(err.message, true); await loadData(); }
      });
    }
  }

  function updateBatchUI() {
    const btn = $('#batchDeleteBtn');
    const all = $('#selectAll');
    const count = store.selected.size;
    btn.disabled = count === 0;
    btn.textContent = count ? `删除选中 (${count})` : '删除选中';

    if (all) {
      const rows = $$('#siteTable .row-chk');
      const checked = rows.filter((r) => r.checked).length;
      all.checked = rows.length > 0 && checked === rows.length;
      all.indeterminate = checked > 0 && checked < rows.length;
    }
  }

  $('#siteFilter').addEventListener('change', (e) => {
    store.siteFilter = e.target.value;
    renderSites();
  });
  $('#siteSearch').addEventListener('input', (e) => {
    store.siteQuery = e.target.value;
    renderSites();
  });

  $('#siteTable').addEventListener('change', (e) => {
    const chk = e.target.closest('input.row-chk');
    if (!chk) return;
    if (chk.checked) store.selected.add(chk.dataset.chk);
    else store.selected.delete(chk.dataset.chk);
    chk.closest('.site-row').classList.toggle('selected', chk.checked);
    updateBatchUI();
  });

  $('#selectAll').addEventListener('change', (e) => {
    const checked = e.target.checked;
    $$('#siteTable .row-chk').forEach((chk) => {
      chk.checked = checked;
      if (checked) store.selected.add(chk.dataset.chk);
      else store.selected.delete(chk.dataset.chk);
      chk.closest('.site-row').classList.toggle('selected', checked);
    });
    updateBatchUI();
  });

  $('#batchDeleteBtn').addEventListener('click', async () => {
    const ids = [...store.selected];
    if (!ids.length) return;
    const okDel = await confirmDialog('批量删除', `确定删除选中的 ${ids.length} 个站点吗？此操作不可恢复。`);
    if (!okDel) return;
    try {
      const res = await api('/api/sites-batch-delete', { method: 'POST', body: { ids } });
      store.selected.clear();
      await loadData();
      toast(`已删除 ${res.count ?? ids.length} 个站点`);
    } catch (err) {
      toast(err.message, true);
      await loadData();
    }
  });

  $('#siteTable').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const row = btn.closest('.site-row');
    const id = row.dataset.id;
    const site = store.data.sites.find((s) => s.id === id);
    if (!site) return;

    if (btn.dataset.act === 'edit') openSiteModal(site);
    if (btn.dataset.act === 'del') {
      const okDel = await confirmDialog('删除站点', `确定删除「${site.name}」吗？此操作不可恢复。`);
      if (!okDel) return;
      try {
        await api(`/api/sites/${encodeURIComponent(id)}`, { method: 'DELETE' });
        await loadData();
        toast('站点已删除');
      } catch (err) { toast(err.message, true); }
    }
  });

  function categoryOptions(selected) {
    return store.data.categories
      .map((c) => `<option value="${esc(c.id)}" ${c.id === selected ? 'selected' : ''}>${esc(c.name)}</option>`)
      .join('');
  }

  function openSiteModal(site) {
    const isEdit = !!site;
    if (!isEdit && store.data.categories.length === 0) {
      toast('请先创建一个分类', true);
      return;
    }
    openModal({
      title: isEdit ? '编辑站点' : '新增站点',
      bodyHtml:
        fieldHtml({ name: 'name', label: '站点名称', value: site?.name || '', required: true, placeholder: 'GitHub' }) +
        fieldHtml({ name: 'url', label: '网址', value: site?.url || '', required: true, placeholder: 'https://github.com' }) +
        `<label class="field"><span>所属分类</span><select data-name="categoryId">${categoryOptions(site?.category_id || store.data.categories[0].id)}</select></label>` +
        fieldHtml({ name: 'description', label: '一句话描述', value: site?.description || '', placeholder: '全球最大代码托管平台' }) +
        fieldHtml({ name: 'icon', label: '图标地址（可选，留空显示首字母）', value: site?.icon || '', placeholder: 'https://...' }) +
        fieldHtml({ name: 'tags', label: '标签（逗号分隔，最多 8 个）', value: (site?.tags || []).join(','), placeholder: '代码,开源' }),
      onSubmit: async (v) => {
        const payload = {
          name: v.name,
          url: v.url,
          description: v.description,
          icon: v.icon,
          tags: v.tags,
        };
        payload.categoryId = v.categoryId;
        if (isEdit) {
          await api(`/api/sites/${encodeURIComponent(site.id)}`, { method: 'PUT', body: payload });
        } else {
          await api('/api/sites', { method: 'POST', body: payload });
        }
        await loadData();
        toast(isEdit ? '站点已更新' : '站点已创建');
      },
    });
  }

  $('#addSiteBtn').addEventListener('click', () => openSiteModal(null));

  /* ---------------------------- 设置 ---------------------------- */
  function renderSettings() {
    if (!store.data) return;
    const s = store.data.settings;
    $('#setTitle').value = s.title || '';
    $('#setSubtitle').value = s.subtitle || '';
    $('#setLogo').value = s.logo || '';
    $('#setFooter').value = s.footerText || '';
    $('#setBg').checked = s.bgEffect !== false;
    store.enginesDraft = Array.isArray(s.engines) && s.engines.length
      ? s.engines.map((e) => ({ ...e }))
      : [{ name: '百度', url: 'https://www.baidu.com/s?wd=' }];
    renderEngineList();
  }

  function renderEngineList() {
    $('#engineList').innerHTML = store.enginesDraft
      .map(
        (e, i) => `<div class="engine-item" data-idx="${i}">
          <input type="text" value="${esc(e.name)}" data-k="name" placeholder="名称" maxlength="12" />
          <input type="text" value="${esc(e.url)}" data-k="url" placeholder="https://...?q=" />
          <button class="icon-action del" type="button" data-remove="${i}" title="移除">✕</button>
        </div>`
      )
      .join('');
  }

  $('#engineList').addEventListener('input', (e) => {
    const input = e.target.closest('input[data-k]');
    if (!input) return;
    const idx = Number(input.closest('.engine-item').dataset.idx);
    store.enginesDraft[idx][input.dataset.k] = input.value;
  });

  $('#engineList').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-remove]');
    if (!btn) return;
    store.enginesDraft.splice(Number(btn.dataset.remove), 1);
    renderEngineList();
  });

  $('#addEngineBtn').addEventListener('click', () => {
    if (store.enginesDraft.length >= 8) { toast('最多 8 个搜索引擎', true); return; }
    store.enginesDraft.push({ name: '新引擎', url: 'https://' });
    renderEngineList();
  });

  $('#settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/settings', {
        method: 'PUT',
        body: {
          title: $('#setTitle').value.trim(),
          subtitle: $('#setSubtitle').value.trim(),
          logo: $('#setLogo').value.trim(),
          footerText: $('#setFooter').value.trim(),
          bgEffect: $('#setBg').checked,
          engines: store.enginesDraft,
        },
      });
      await loadData();
      toast('设置已保存');
    } catch (err) { toast(err.message, true); }
  });

  /* ---------------------------- 账号 ---------------------------- */
  $('#passwordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const oldPassword = $('#oldPass').value;
    const newPassword = $('#newPass').value;
    const newPassword2 = $('#newPass2').value;

    if (newPassword.length < 6) { toast('新密码至少 6 位', true); return; }
    if (newPassword !== newPassword2) { toast('两次输入的新密码不一致', true); return; }

    try {
      await api('/api/password', { method: 'POST', body: { oldPassword, newPassword } });
      $('#passwordForm').reset();
      clearSession();
      showLogin('密码已更新，请使用新密码重新登录');
      toast('密码已更新');
    } catch (err) { toast(err.message, true); }
  });

  $('#exportBtn').addEventListener('click', () => {
    const { settings, categories, sites } = store.data;
    const blob = new Blob([JSON.stringify({ settings, categories, sites, exportedAt: new Date().toISOString() }, null, 2)], {
      type: 'application/json',
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `nexus-nav-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast('已导出备份文件');
  });

  $('#importFile').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed.categories) || !Array.isArray(parsed.sites)) {
        throw new Error('文件缺少 categories / sites 字段');
      }
      const okImport = await confirmDialog(
        '导入数据',
        `将导入 ${parsed.categories.length} 个分类、${parsed.sites.length} 个站点，并覆盖现有全部数据，确定继续吗？`
      );
      if (!okImport) return;
      const res = await api('/api/import', { method: 'POST', body: { categories: parsed.categories, sites: parsed.sites } });
      await loadData();
      toast(res.skipped ? `导入完成，跳过 ${res.skipped} 条无效网址` : '导入完成');
    } catch (err) {
      toast(err.message || '导入失败', true);
    } finally {
      e.target.value = '';
    }
  });

  /* ---------------------------- 弹窗 ---------------------------- */
  let modalHandler = null;

  function fieldHtml({ name, label, type = 'text', value = '', placeholder = '', required = false }) {
    return `<label class="field">
      <span>${esc(label)}</span>
      <input type="${type}" data-name="${esc(name)}" value="${esc(value)}" placeholder="${esc(placeholder)}" ${required ? 'required' : ''} />
    </label>`;
  }

  function openModal({ title, bodyHtml, submitText = '保存', onSubmit }) {
    $('#modalTitle').textContent = title;
    $('#modalBody').innerHTML = bodyHtml;
    $('#modalSubmit').textContent = submitText;
    $('#modal').hidden = false;
    modalHandler = onSubmit || null;
    const first = $('#modalBody').querySelector('input, select');
    if (first) setTimeout(() => first.focus(), 60);
  }

  function closeModal() {
    $('#modal').hidden = true;
    modalHandler = null;
    $('#modalForm').reset();
    if (pendingConfirm) {
      const done = pendingConfirm;
      pendingConfirm = null;
      done();
    }
  }

  $('#modalForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!modalHandler) return;
    const btn = $('#modalSubmit');
    btn.disabled = true;
    try {
      const values = {};
      $$('#modalBody [data-name]').forEach((el) => { values[el.dataset.name] = el.value.trim(); });
      await modalHandler(values);
      closeModal();
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });

  $('#modalClose').addEventListener('click', closeModal);
  $('#modalCancel').addEventListener('click', closeModal);
  $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#modal').hidden) closeModal();
    // Ctrl/Cmd + S 保存设置
    if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === 's' && store.view === 'settings') {
      e.preventDefault();
      $('#settingsForm').requestSubmit();
    }
  });

  let pendingConfirm = null;

  function confirmDialog(title, message) {
    return new Promise((resolve) => {
      if (pendingConfirm) pendingConfirm(); // 防重复弹窗留下悬挂 Promise
      openModal({
        title,
        bodyHtml: `<p style="margin:0;font-size:13.5px;line-height:1.7;color:var(--muted)">${esc(message)}</p>`,
        submitText: '确定',
        onSubmit: async () => {
          pendingConfirm = null;
          resolve(true);
        },
      });
      // 取消 / 关闭统一由 closeModal 处理，不再累积事件监听器
      pendingConfirm = () => resolve(false);
    });
  }

  /* ---------------------------- 拖拽排序 ---------------------------- */
  function enableDrag(containerSel, itemSel, onReorder) {
    const container = typeof containerSel === 'string' ? $(containerSel) : containerSel;
    let dragged = null;

    $$(itemSel, container).forEach((el) => {
      el.draggable = true;

      el.addEventListener('dragstart', (e) => {
        dragged = el;
        el.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        try { e.dataTransfer.setData('text/plain', el.dataset.id); } catch (_) { /* noop */ }
      });

      el.addEventListener('dragend', () => {
        el.classList.remove('dragging');
        $$('.drop-target', container).forEach((n) => n.classList.remove('drop-target'));
        dragged = null;
      });

      el.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (!dragged || dragged === el) return;
        el.classList.add('drop-target');
      });

      el.addEventListener('dragleave', () => el.classList.remove('drop-target'));

      el.addEventListener('drop', (e) => {
        e.preventDefault();
        el.classList.remove('drop-target');
        if (!dragged || dragged === el) return;

        const items = $$(itemSel, container);
        const from = items.indexOf(dragged);
        const to = items.indexOf(el);
        if (from < 0 || to < 0) return;
        if (from < to) el.after(dragged);
        else el.before(dragged);

        const ids = $$(itemSel, container).map((n) => n.dataset.id);
        onReorder(ids);
      });
    });
  }

  /* ---------------------------- 登录流程 ---------------------------- */
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#loginBtn');
    const err = $('#loginErr');
    err.textContent = '';
    btn.disabled = true;
    btn.textContent = '登录中…';

    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          username: $('#loginUser').value.trim(),
          password: $('#loginPass').value,
        }),
      });
      const data = await res.json();
      if (!res.ok || data.ok === false) throw new Error(data.error || '登录失败');

      store.token = data.token;
      localStorage.setItem(TOKEN_KEY, data.token);
      store.user = { username: data.username, mustChange: data.mustChangePassword };

      await enterConsole();
      if (data.mustChangePassword) {
        toast('当前为默认密码，请尽快修改', true);
        switchView('account');
      }
    } catch (ex) {
      err.textContent = ex.message;
    } finally {
      btn.disabled = false;
      btn.textContent = '进入控制台';
    }
  });

  async function enterConsole() {
    showApp();
    $('#sideUser').textContent = store.user?.username || 'admin';
    await loadData();
    switchView('dashboard');
  }

  $('#logoutBtn').addEventListener('click', async () => {
    try { await api('/api/logout', { method: 'POST', body: {} }); } catch (_) { /* noop */ }
    clearSession();
    showLogin('');
    toast('已退出登录');
  });

  $('#sideNav').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-view]');
    if (btn) switchView(btn.dataset.view);
  });

  /* ---------------------------- 启动 ---------------------------- */
  async function boot() {
    if (!store.token) { showLogin(''); return; }
    try {
      const me = await api('/api/me');
      store.user = me.user;
      await enterConsole();
    } catch (_) {
      showLogin('');
    }
  }

  boot();
})();
