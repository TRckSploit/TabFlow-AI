const colorMap = {
  blue: '#4285f4', red: '#ea4335', yellow: '#fbbc04', green: '#34a853',
  pink: '#ff6d93', purple: '#a142f4', cyan: '#24c1e0', orange: '#fa903e', grey: '#888'
};

// Hide broken favicon images (CSP-safe, no inline onerror)
document.addEventListener('error', (e) => {
  if (e.target.tagName === 'IMG' && e.target.classList.contains('tab-favicon')) {
    e.target.style.display = 'none';
  }
}, true);

function esc(str) {
  const d = document.createElement('div');
  d.textContent = str;
  return d.innerHTML;
}

function showStatus(msg, type = '') {
  const el = document.getElementById('statusMsg');
  el.textContent = msg;
  el.className = 'status ' + type;
  setTimeout(() => { el.textContent = ''; }, 3000);
}

// ─── GROUP MANAGER ───

let allGroups = [];
let groupTabCounts = {};
let groupTabs = {};
let expandedGroups = new Set();

async function loadGroups(filter = '') {
  allGroups = await chrome.tabGroups.query({});
  groupTabCounts = {};
  groupTabs = {};

  for (const group of allGroups) {
    const tabs = await chrome.tabs.query({ groupId: group.id });
    groupTabCounts[group.id] = tabs.length;
    groupTabs[group.id] = tabs;
  }

  const totalTabs = await chrome.tabs.query({});
  const ungrouped = totalTabs.filter(t => t.groupId === chrome.tabGroups.TAB_GROUP_ID_NONE).length;
  document.getElementById('stats').textContent =
    `${allGroups.length} groups · ${totalTabs.length} tabs · ${ungrouped} ungrouped`;

  renderGroups(filter);
  populateMergeSelects();
}

function renderGroups(filter = '') {
  const list = document.getElementById('groupsList');
  let groups = allGroups;
  if (filter) {
    groups = groups.filter(g => (g.title || '').toLowerCase().includes(filter.toLowerCase()));
  }
  if (!groups.length) {
    list.innerHTML = filter ? '<div class="status">No groups match</div>' : '<div class="status">No tab groups</div>';
    return;
  }
  list.innerHTML = '';
  for (const group of groups) {
    const count = groupTabCounts[group.id] || 0;
    const isExpanded = expandedGroups.has(group.id);
    const container = document.createElement('div');

    const row = document.createElement('div');
    row.className = 'group-row';
    row.innerHTML = `
      <div class="group-expand" data-id="${group.id}" title="Click to see tabs">${isExpanded ? '▾' : '▸'}</div>
      <div class="group-dot" style="background:${colorMap[group.color] || '#888'}"></div>
      <div class="group-info">
        <div class="group-name">${esc(group.title || 'Untitled')}</div>
        <div class="group-meta">${group.collapsed ? 'collapsed' : 'expanded'} · ${count} tabs</div>
      </div>
      <span class="group-badge">${count}</span>
      <div class="group-actions">
        <button class="g-btn go" data-id="${group.id}" title="Switch to this group">GO</button>
        <button class="g-btn collapse" data-id="${group.id}" data-collapsed="${group.collapsed}" title="${group.collapsed ? 'Expand' : 'Collapse'}">${group.collapsed ? 'EXP' : 'COL'}</button>
        <button class="g-btn close" data-id="${group.id}" data-count="${count}" title="Close entire group (${count} tabs)">✕</button>
      </div>
    `;
    container.appendChild(row);

    if (isExpanded && groupTabs[group.id]) {
      const tabList = document.createElement('div');
      tabList.className = 'group-tab-list';
      for (const tab of groupTabs[group.id]) {
        const favicon = tab.favIconUrl || '';
        const tabItem = document.createElement('div');
        tabItem.className = 'group-tab-item';
        tabItem.innerHTML = `
          ${favicon ? `<img class="tab-favicon" src="${favicon}">` : '<span style="width:12px"></span>'}
          <div class="tab-title" title="${esc(tab.title || '')}">${esc(tab.title || 'Untitled')}</div>
          <span class="tab-switch gtab-go" data-id="${tab.id}" data-wid="${tab.windowId}">GO</span>
          <span class="tab-close gtab-close" data-id="${tab.id}" data-gid="${group.id}">✕</span>
        `;
        tabList.appendChild(tabItem);
      }
      container.appendChild(tabList);
    }

    list.appendChild(container);
  }

  // Expand/collapse tab list
  list.querySelectorAll('.group-expand').forEach(el => {
    el.addEventListener('click', () => {
      const gid = parseInt(el.dataset.id);
      if (expandedGroups.has(gid)) expandedGroups.delete(gid);
      else expandedGroups.add(gid);
      renderGroups(document.getElementById('groupSearch').value);
    });
  });

  // Also toggle on group name click
  list.querySelectorAll('.group-info').forEach(el => {
    el.style.cursor = 'pointer';
    el.addEventListener('click', () => {
      const row = el.closest('.group-row');
      const expandBtn = row.querySelector('.group-expand');
      if (expandBtn) expandBtn.click();
    });
  });

  // GO — switch to group and move it to front
  list.querySelectorAll('.g-btn.go').forEach(btn => {
    btn.addEventListener('click', async () => {
      const groupId = parseInt(btn.dataset.id);
      const tabs = await chrome.tabs.query({ groupId });
      if (tabs.length) {
        // Move all tabs in this group to the front (index 0)
        for (let i = 0; i < tabs.length; i++) {
          try { await chrome.tabs.move(tabs[i].id, { index: i }); } catch {}
        }
        await chrome.tabGroups.update(groupId, { collapsed: false });
        await chrome.tabs.update(tabs[0].id, { active: true });
        await chrome.windows.update(tabs[0].windowId, { focused: true });
      }
    });
  });

  // Collapse/Expand toggle
  list.querySelectorAll('.g-btn.collapse').forEach(btn => {
    btn.addEventListener('click', async () => {
      const groupId = parseInt(btn.dataset.id);
      const isCollapsed = btn.dataset.collapsed === 'true';
      await chrome.tabGroups.update(groupId, { collapsed: !isCollapsed });
      showStatus(isCollapsed ? 'Group expanded' : 'Group collapsed', 'success');
      loadGroups(document.getElementById('groupSearch').value);
    });
  });

  // Close ENTIRE group — with confirmation
  list.querySelectorAll('.g-btn.close').forEach(btn => {
    btn.addEventListener('click', async () => {
      const groupId = parseInt(btn.dataset.id);
      const count = parseInt(btn.dataset.count);
      const group = allGroups.find(g => g.id === groupId);
      const name = group ? (group.title || 'Untitled') : 'this group';
      if (!confirm(`Close entire "${name}" group? This will close all ${count} tabs in it.`)) return;
      const tabs = await chrome.tabs.query({ groupId });
      for (const tab of tabs) await chrome.tabs.remove(tab.id);
      expandedGroups.delete(groupId);
      showStatus('Group closed', 'success');
      loadGroups(document.getElementById('groupSearch').value);
    });
  });

  // Individual tab GO
  list.querySelectorAll('.gtab-go').forEach(btn => {
    btn.addEventListener('click', async () => {
      const tabId = parseInt(btn.dataset.id);
      const wid = parseInt(btn.dataset.wid);
      await chrome.tabs.update(tabId, { active: true });
      await chrome.windows.update(wid, { focused: true });
    });
  });

  // Individual tab close — only closes that one tab
  list.querySelectorAll('.gtab-close').forEach(btn => {
    btn.addEventListener('click', async () => {
      const tabId = parseInt(btn.dataset.id);
      await chrome.tabs.remove(tabId);
      showStatus('Tab closed', 'success');
      loadGroups(document.getElementById('groupSearch').value);
    });
  });
}

document.getElementById('collapseAll').addEventListener('click', async () => {
  for (const group of allGroups) await chrome.tabGroups.update(group.id, { collapsed: true });
  showStatus('All groups collapsed', 'success');
  loadGroups(document.getElementById('groupSearch').value);
});

document.getElementById('expandAll').addEventListener('click', async () => {
  for (const group of allGroups) await chrome.tabGroups.update(group.id, { collapsed: false });
  showStatus('All groups expanded', 'success');
  loadGroups(document.getElementById('groupSearch').value);
});

document.getElementById('groupSearch').addEventListener('input', (e) => renderGroups(e.target.value));

// ─── MERGE GROUPS ───

function populateMergeSelects() {
  const fromSel = document.getElementById('mergeFrom');
  const intoSel = document.getElementById('mergeInto');
  const html = '<option value="">Select group...</option>' +
    allGroups.map(g => `<option value="${g.id}">${g.title || 'Untitled'} (${groupTabCounts[g.id] || 0})</option>`).join('');
  fromSel.innerHTML = html;
  intoSel.innerHTML = html;
}

document.getElementById('mergeBtn').addEventListener('click', async () => {
  const fromId = parseInt(document.getElementById('mergeFrom').value);
  const intoId = parseInt(document.getElementById('mergeInto').value);
  if (!fromId || !intoId) { showStatus('Select both groups'); return; }
  if (fromId === intoId) { showStatus('Pick two different groups'); return; }

  const fromTabs = await chrome.tabs.query({ groupId: fromId });
  if (fromTabs.length) {
    const tabIds = fromTabs.map(t => t.id);
    await chrome.tabs.group({ tabIds, groupId: intoId });
  }
  showStatus('Groups merged!', 'success');
  loadGroups();
});

// ─── RECENTLY CLOSED GROUPS (restore) ───

async function loadRecentlyClosed() {
  const closed = await chrome.runtime.sendMessage({ action: 'getRecentlyClosed' }) || [];
  const section = document.getElementById('restoreSection');
  const list = document.getElementById('closedList');

  if (!closed || !closed.length) {
    section.style.display = 'none';
    return;
  }

  section.style.display = 'block';
  list.innerHTML = '';

  for (let i = 0; i < closed.length; i++) {
    const snap = closed[i];
    const ago = getTimeAgo(snap.savedAt);
    const item = document.createElement('div');
    item.className = 'closed-item';
    item.innerHTML = `
      <div class="group-dot" style="background:${colorMap[snap.color] || '#888'}"></div>
      <div style="flex:1;min-width:0">
        <div class="closed-title">${esc(snap.title)}</div>
        <div class="closed-meta">${snap.urls.length} tabs · closed ${ago}</div>
      </div>
      <button class="restore-btn" data-idx="${i}">Restore</button>
    `;
    list.appendChild(item);
  }

  list.querySelectorAll('.restore-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const idx = parseInt(btn.dataset.idx);
      const result = await chrome.runtime.sendMessage({ action: 'restoreGroup', index: idx }) || {};
      if (result.ok) {
        showStatus(`Restored "${result.title || 'Group'}" (${result.tabs || 0} tabs)`, 'success');
        loadGroups();
        loadRecentlyClosed();
      }
    });
  });
}

function getTimeAgo(ts) {
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

document.getElementById('clearClosed').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ action: 'clearRecentlyClosed' });
  showStatus('Cleared', 'success');
  loadRecentlyClosed();
});

// ─── CUSTOM RULES (domain aliases) ───

async function getRules() {
  const { customRules = [] } = await chrome.storage.local.get('customRules');
  return customRules;
}

async function saveRules(rules) {
  await chrome.storage.local.set({ customRules: rules });
  chrome.runtime.sendMessage({ action: 'reloadRules' });
}

async function loadRules() {
  const rules = await getRules();
  const list = document.getElementById('rulesList');
  if (!rules.length) {
    list.innerHTML = '<div class="status">No custom rules yet</div>';
    return;
  }
  list.innerHTML = '';
  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i];
    const item = document.createElement('div');
    item.className = 'rule-item';
    item.innerHTML = `
      <span class="rule-name">${esc(rule.groupName)}</span>
      <span class="rule-domains">${esc(rule.domains.join(', '))}</span>
      <span class="rule-del" data-idx="${i}" title="Delete rule">✕</span>
    `;
    list.appendChild(item);
  }

  list.querySelectorAll('.rule-del').forEach(btn => {
    btn.addEventListener('click', async () => {
      const rules = await getRules();
      rules.splice(parseInt(btn.dataset.idx), 1);
      await saveRules(rules);
      showStatus('Rule deleted', 'success');
      loadRules();
    });
  });
}

document.getElementById('addRuleBtn').addEventListener('click', () => {
  document.getElementById('ruleForm').style.display = 'block';
  document.getElementById('ruleGroupName').focus();
});

document.getElementById('cancelRuleBtn').addEventListener('click', () => {
  document.getElementById('ruleForm').style.display = 'none';
  document.getElementById('ruleGroupName').value = '';
  document.getElementById('ruleDomains').value = '';
});

document.getElementById('saveRuleBtn').addEventListener('click', async () => {
  const groupName = document.getElementById('ruleGroupName').value.trim();
  const domainsRaw = document.getElementById('ruleDomains').value.trim();
  if (!groupName || !domainsRaw) { showStatus('Fill in both fields'); return; }

  const domains = domainsRaw.split(/[,\s]+/).map(d => d.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*/, '').trim()).filter(Boolean);
  if (domains.length < 2) { showStatus('Add at least 2 domains'); return; }

  const rules = await getRules();
  rules.push({ groupName, domains });
  await saveRules(rules);

  document.getElementById('ruleForm').style.display = 'none';
  document.getElementById('ruleGroupName').value = '';
  document.getElementById('ruleDomains').value = '';
  showStatus(`Rule "${groupName}" saved!`, 'success');
  loadRules();
});

// ─── TAB SEARCH ───

let allTabs = [];

async function loadTabs(filter = '') {
  allTabs = await chrome.tabs.query({});
  renderTabs(filter);
}

function renderTabs(filter = '') {
  const list = document.getElementById('tabsList');
  const filtered = filter
    ? allTabs.filter(t =>
        (t.title || '').toLowerCase().includes(filter.toLowerCase()) ||
        (t.url || '').toLowerCase().includes(filter.toLowerCase())
      )
    : [];
  if (!filter) { list.innerHTML = '<div class="status">Type to search all open tabs</div>'; return; }
  if (!filtered.length) { list.innerHTML = '<div class="status">No tabs match</div>'; return; }

  list.innerHTML = '';
  for (const tab of filtered.slice(0, 50)) {
    const item = document.createElement('div');
    item.className = 'tab-item';
    const favicon = tab.favIconUrl || '';
    item.innerHTML = `
      ${favicon ? `<img class="tab-favicon" src="${favicon}">` : ''}
      <div class="tab-title" title="${esc(tab.title || '')}">${esc(tab.title || 'Untitled')}</div>
      <span class="tab-switch" data-id="${tab.id}">GO</span>
      <span class="tab-close" data-id="${tab.id}">✕</span>
    `;
    list.appendChild(item);
  }

  list.querySelectorAll('.tab-close').forEach(btn => {
    btn.addEventListener('click', async () => {
      await chrome.tabs.remove(parseInt(btn.dataset.id));
      allTabs = allTabs.filter(t => t.id !== parseInt(btn.dataset.id));
      renderTabs(document.getElementById('tabSearch').value);
      showStatus('Tab closed', 'success');
    });
  });

  list.querySelectorAll('.tab-switch').forEach(btn => {
    btn.addEventListener('click', async () => {
      const tabId = parseInt(btn.dataset.id);
      await chrome.tabs.update(tabId, { active: true });
      const tab = allTabs.find(t => t.id === tabId);
      if (tab) await chrome.windows.update(tab.windowId, { focused: true });
    });
  });
}

document.getElementById('tabSearch').addEventListener('input', (e) => renderTabs(e.target.value));

// ─── DUPLICATE FINDER ───

document.getElementById('scanDups').addEventListener('click', async () => {
  showStatus('Scanning for duplicates...');
  const result = await chrome.runtime.sendMessage({ action: 'findDuplicates' });
  const list = document.getElementById('dupsList');
  const countEl = document.getElementById('dupCount');

  if (!result || !result.duplicates || !result.duplicates.length) {
    list.innerHTML = '<div class="status success">No duplicates found!</div>';
    countEl.textContent = '';
    return;
  }

  countEl.textContent = `${result.totalDuplicateTabs} dupes`;
  list.innerHTML = '';

  // Get all groups for the "Move to group" dropdown
  const allGroups = await chrome.tabGroups.query({});

  for (const dup of result.duplicates) {
    const wrapper = document.createElement('div');
    wrapper.style.cssText = 'margin-bottom:8px;border:1px solid #e0e0e0;border-radius:8px;overflow:hidden';

    // Header row — click to expand
    const header = document.createElement('div');
    header.style.cssText = 'display:flex;align-items:center;gap:6px;padding:8px 10px;cursor:pointer;background:#f8f8ff';
    header.innerHTML = `
      <span class="dup-count-badge">${dup.count}x</span>
      <div style="flex:1;font-size:12px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(dup.url)}</div>
      <span style="font-size:10px;color:#888">▼</span>
    `;
    wrapper.appendChild(header);

    // Expandable tab list
    const tabList = document.createElement('div');
    tabList.style.cssText = 'display:none;padding:4px 8px 8px';

    // Action bar — Keep One (close rest), Close All
    const actionBar = document.createElement('div');
    actionBar.style.cssText = 'display:flex;gap:6px;margin-bottom:6px;padding-bottom:6px;border-bottom:1px solid #eee';
    actionBar.innerHTML = `
      <button class="dup-keep-one" style="flex:1;padding:4px 8px;font-size:10px;border:1px solid #34a853;background:#e8f5e9;color:#34a853;border-radius:4px;cursor:pointer">Keep One & Close Rest</button>
      <button class="dup-close-all" style="flex:1;padding:4px 8px;font-size:10px;border:1px solid #ea4335;background:#fce8e6;color:#ea4335;border-radius:4px;cursor:pointer">Close All</button>
    `;
    tabList.appendChild(actionBar);

    // Individual tabs
    for (const t of dup.tabs) {
      const tabRow = document.createElement('div');
      tabRow.style.cssText = 'display:flex;align-items:center;gap:4px;padding:4px 0;font-size:11px;border-bottom:1px solid #f0f0f0';
      tabRow.dataset.tabId = t.id;

      // Group select dropdown
      let groupOptions = '<option value="">Move to group...</option>';
      for (const g of allGroups) {
        const selected = g.id === t.groupId ? ' selected' : '';
        groupOptions += `<option value="${g.id}"${selected}>${esc(g.title || 'Untitled')}</option>`;
      }

      tabRow.innerHTML = `
        <div style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(t.url)}">${esc(t.title.slice(0, 40))}</div>
        <select class="dup-move-select" style="font-size:9px;padding:2px;border-radius:3px;border:1px solid #ccc;max-width:90px">${groupOptions}</select>
        <button class="dup-go" data-id="${t.id}" style="padding:2px 6px;font-size:9px;background:#4285f4;color:#fff;border:none;border-radius:3px;cursor:pointer" title="Switch to this tab">GO</button>
        <button class="dup-close" data-id="${t.id}" style="padding:2px 6px;font-size:9px;background:#ea4335;color:#fff;border:none;border-radius:3px;cursor:pointer" title="Close this tab">✕</button>
      `;
      tabList.appendChild(tabRow);
    }

    wrapper.appendChild(tabList);
    list.appendChild(wrapper);

    // Toggle expand
    header.addEventListener('click', () => {
      tabList.style.display = tabList.style.display === 'none' ? 'block' : 'none';
    });

    // Keep One — close all except the most recently accessed
    actionBar.querySelector('.dup-keep-one').addEventListener('click', async () => {
      const sorted = [...dup.tabs].sort((a, b) => b.lastAccessed - a.lastAccessed);
      const toClose = sorted.slice(1).map(t => t.id);
      for (const id of toClose) {
        try { await chrome.tabs.remove(id); } catch {}
      }
      showStatus(`Kept 1, closed ${toClose.length}`, 'success');
      document.getElementById('scanDups').click();
    });

    // Close All
    actionBar.querySelector('.dup-close-all').addEventListener('click', async () => {
      for (const t of dup.tabs) {
        try { await chrome.tabs.remove(t.id); } catch {}
      }
      showStatus(`Closed ${dup.tabs.length} tabs`, 'success');
      document.getElementById('scanDups').click();
    });

    // Per-tab actions
    tabList.querySelectorAll('.dup-go').forEach(btn => {
      btn.addEventListener('click', async () => {
        const tabId = parseInt(btn.dataset.id);
        await chrome.tabs.update(tabId, { active: true });
        const tab = dup.tabs.find(t => t.id === tabId);
        if (tab) await chrome.windows.update(tab.windowId, { focused: true });
      });
    });

    tabList.querySelectorAll('.dup-close').forEach(btn => {
      btn.addEventListener('click', async () => {
        const tabId = parseInt(btn.dataset.id);
        try { await chrome.tabs.remove(tabId); } catch {}
        btn.closest('[data-tab-id]')?.remove();
        showStatus('Tab closed', 'success');
        document.getElementById('scanDups').click();
      });
    });

    tabList.querySelectorAll('.dup-move-select').forEach(sel => {
      sel.addEventListener('change', async () => {
        const groupId = parseInt(sel.value);
        if (!groupId) return;
        const tabRow = sel.closest('[data-tab-id]');
        const tabId = parseInt(tabRow?.dataset?.tabId);
        if (!tabId) {
          const goBtn = sel.parentElement.querySelector('.dup-go');
          if (goBtn) {
            const tid = parseInt(goBtn.dataset.id);
            try {
              await chrome.tabs.group({ tabIds: [tid], groupId });
              showStatus('Moved to group', 'success');
            } catch { showStatus('Move failed'); }
          }
          return;
        }
        try {
          await chrome.tabs.group({ tabIds: [tabId], groupId });
          showStatus('Moved to group', 'success');
        } catch { showStatus('Move failed'); }
      });
    });
  }
  showStatus(`Found ${result.totalDuplicateTabs} duplicate tabs`, 'success');
});

document.getElementById('cleanDups').addEventListener('click', async () => {
  showStatus('Cleaning duplicates...');
  const result = await chrome.runtime.sendMessage({ action: 'cleanDuplicates' }) || { closed: 0, merged: 0 };
  showStatus(`Closed ${result.closed || 0} duplicates, merged ${result.merged || 0}`, 'success');
  document.getElementById('dupCount').textContent = '';
  document.getElementById('dupsList').innerHTML = '<div class="status success">All clean!</div>';
  loadGroups();
});

// ─── STALE TAB DETECTOR ───

async function loadStaleTabs() {
  const allTabs = await chrome.tabs.query({});
  const now = Date.now();
  const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;
  const staleTabs = [];

  for (const tab of allTabs) {
    if (!tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://')) continue;
    const lastAccessed = tab.lastAccessed || 0;
    if (lastAccessed && (now - lastAccessed) > SEVEN_DAYS) {
      const daysAgo = Math.floor((now - lastAccessed) / (24 * 60 * 60 * 1000));
      staleTabs.push({ ...tab, daysAgo });
    }
  }

  staleTabs.sort((a, b) => b.daysAgo - a.daysAgo);

  const list = document.getElementById('staleList');
  const countEl = document.getElementById('staleCount');

  if (!staleTabs.length) {
    list.innerHTML = '<div class="status success">No stale tabs!</div>';
    countEl.textContent = '';
    return;
  }

  countEl.textContent = `${staleTabs.length} stale`;
  list.innerHTML = '';

  for (const tab of staleTabs) {
    const item = document.createElement('div');
    item.className = 'stale-item';
    const favicon = tab.favIconUrl || '';
    item.innerHTML = `
      ${favicon ? `<img class="tab-favicon" src="${favicon}">` : '<span style="width:12px"></span>'}
      <div class="tab-title" title="${esc(tab.url)}">${esc(tab.title || 'Untitled')}</div>
      <span class="stale-days">${tab.daysAgo}d</span>
      <span class="tab-switch stale-go" data-id="${tab.id}" data-wid="${tab.windowId}">GO</span>
      <span class="tab-close stale-close" data-id="${tab.id}">✕</span>
    `;
    list.appendChild(item);
  }

  list.querySelectorAll('.stale-go').forEach(btn => {
    btn.addEventListener('click', async () => {
      await chrome.tabs.update(parseInt(btn.dataset.id), { active: true });
      await chrome.windows.update(parseInt(btn.dataset.wid), { focused: true });
    });
  });

  list.querySelectorAll('.stale-close').forEach(btn => {
    btn.addEventListener('click', async () => {
      await chrome.tabs.remove(parseInt(btn.dataset.id));
      showStatus('Stale tab closed', 'success');
      loadStaleTabs();
    });
  });
}

document.getElementById('closeStale').addEventListener('click', async () => {
  const allTabs = await chrome.tabs.query({});
  const now = Date.now();
  const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;
  let closed = 0;
  for (const tab of allTabs) {
    if (!tab.url || tab.url.startsWith('chrome://')) continue;
    const lastAccessed = tab.lastAccessed || 0;
    if (lastAccessed && (now - lastAccessed) > SEVEN_DAYS) {
      await chrome.tabs.remove(tab.id);
      closed++;
    }
  }
  showStatus(`Closed ${closed} stale tabs`, 'success');
  loadStaleTabs();
  loadGroups();
});


// ─── TAB ANALYTICS ───

async function loadAnalytics() {
  const allTabs = await chrome.tabs.query({});
  const groups = await chrome.tabGroups.query({});

  document.getElementById('statTotalTabs').textContent = allTabs.length;
  document.getElementById('statTotalGroups').textContent = groups.length;

  // Estimated memory (average ~50MB per tab)
  const estMB = allTabs.length * 50;
  document.getElementById('statMemory').textContent = estMB >= 1000 ? `${(estMB / 1000).toFixed(1)}G` : `${estMB}M`;

  // Find biggest group
  let biggest = '-';
  let biggestCount = 0;
  for (const group of groups) {
    const tabs = await chrome.tabs.query({ groupId: group.id });
    if (tabs.length > biggestCount) {
      biggestCount = tabs.length;
      biggest = group.title || 'Untitled';
    }
  }
  document.getElementById('statBiggestGroup').textContent = biggestCount > 0 ? `${biggestCount}` : '-';

  // Group distribution chart
  const chart = document.getElementById('groupChart');
  if (!groups.length) { chart.innerHTML = ''; return; }

  const groupData = [];
  for (const g of groups) {
    const tabs = await chrome.tabs.query({ groupId: g.id });
    groupData.push({ name: g.title || 'Untitled', count: tabs.length, color: colorMap[g.color] || '#888' });
  }
  groupData.sort((a, b) => b.count - a.count);
  const maxCount = groupData[0].count;

  chart.innerHTML = '';
  for (const g of groupData.slice(0, 10)) {
    const pct = Math.max(5, (g.count / maxCount) * 100);
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;gap:6px;margin-bottom:3px;font-size:10px';
    row.innerHTML = `
      <span style="width:70px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#9ca3b8" title="${esc(g.name)}">${esc(g.name)}</span>
      <div style="flex:1;height:12px;background:#e2e5f0;border-radius:3px;overflow:hidden">
        <div style="width:${pct}%;height:100%;background:${g.color};border-radius:3px"></div>
      </div>
      <span style="color:#9ca3b8;width:20px;text-align:right">${g.count}</span>
    `;
    chart.appendChild(row);
  }
}

// ─── FOCUS MODE (HIDE / UNHIDE GROUPS) ───
// All hide/unhide runs directly in popup — no service worker message passing

function getCheckedGroupIds() {
  const checked = document.querySelectorAll('.focus-check:checked');
  return [...checked].map(cb => parseInt(cb.dataset.id));
}

function updateHideButton() {
  const btn = document.getElementById('hideSelected');
  const count = getCheckedGroupIds().length;
  btn.style.display = count > 0 ? '' : 'none';
  btn.style.background = '';
  if (count > 0) btn.textContent = `Hide ${count} Group${count > 1 ? 's' : ''}`;
}

async function loadFocusGroups() {
  const groups = await chrome.tabGroups.query({});
  const list = document.getElementById('focusGroupList');

  if (!groups.length) {
    list.innerHTML = '<div class="status">No tab groups to hide</div>';
    document.getElementById('hideSelected').style.display = 'none';
    loadHiddenGroups();
    return;
  }

  list.innerHTML = '';
  for (const group of groups) {
    const tabs = await chrome.tabs.query({ groupId: group.id });
    const row = document.createElement('div');
    row.className = 'group-row';
    row.style.cursor = 'pointer';
    row.dataset.groupId = group.id;
    row.innerHTML = `
      <input type="checkbox" class="focus-check" data-id="${group.id}" style="accent-color:#667eea;cursor:pointer">
      <div class="group-dot" style="background:${colorMap[group.color] || '#888'}"></div>
      <div class="group-info">
        <div class="group-name">${esc(group.title || 'Untitled')}</div>
        <div class="group-meta">${tabs.length} tabs</div>
      </div>
    `;
    list.appendChild(row);
  }

  list.onclick = function(e) {
    const row = e.target.closest('.group-row');
    if (!row) return;
    const cb = row.querySelector('.focus-check');
    if (!cb) return;
    if (e.target !== cb) cb.checked = !cb.checked;
    updateHideButton();
  };

  document.getElementById('hideSelected').style.display = 'none';
  loadHiddenGroups();
}

async function loadHiddenGroups() {
  let hidden = [];
  try {
    const data = await chrome.storage.local.get('hiddenGroups');
    hidden = data.hiddenGroups || [];
    console.log('[TAB-GROUPER] Hidden groups from storage:', hidden.length, JSON.stringify(hidden.map(h => h.title)));
  } catch (e) {
    console.error('[TAB-GROUPER] Error reading hiddenGroups:', e);
    hidden = [];
  }

  const section = document.getElementById('hiddenSection');
  const list = document.getElementById('hiddenGroupList');

  if (!hidden.length) {
    section.style.display = 'none';
    console.log('[TAB-GROUPER] No hidden groups, hiding section');
    return;
  }

  section.style.display = 'block';
  list.innerHTML = '';

  for (let i = 0; i < hidden.length; i++) {
    const snap = hidden[i];
    const ago = getTimeAgo(snap.hiddenAt);
    const item = document.createElement('div');
    item.className = 'closed-item';
    item.innerHTML = `
      <div class="group-dot" style="background:${colorMap[snap.color] || '#888'}"></div>
      <div style="flex:1;min-width:0">
        <div class="closed-title">${esc(snap.title)}</div>
        <div class="closed-meta">${snap.urls.length} tabs · hidden ${ago}</div>
      </div>
      <button class="restore-btn unhide-btn" data-idx="${i}">Unhide</button>
    `;
    list.appendChild(item);
  }

  list.onclick = async function(e) {
    const btn = e.target.closest('.unhide-btn');
    if (!btn) return;
    const idx = parseInt(btn.dataset.idx);
    btn.disabled = true;
    btn.textContent = 'Restoring...';

    try {
      const result = await chrome.runtime.sendMessage({ action: 'unhideGroup', index: idx }) || {};
      if (result.ok) {
        showStatus(`Unhidden "${result.title || 'Group'}" (${result.tabs || 0} tabs)`, 'success');
      } else {
        showStatus('Unhide failed');
      }
    } catch (err) {
      showStatus('Unhide failed: ' + err.message);
    }

    loadFocusGroups();
    loadGroups();
    loadAnalytics();
    populateShareSelect();
  };
}

document.getElementById('hideSelected').addEventListener('click', async () => {
  const groupIds = getCheckedGroupIds();
  if (!groupIds.length) return;

  const btn = document.getElementById('hideSelected');
  btn.disabled = true;
  btn.textContent = 'Hiding...';

  try {
    // Send to background — it won't get killed like the popup can
    const result = await chrome.runtime.sendMessage({ action: 'hideGroups', groupIds }) || {};
    if (result.ok) {
      showStatus(`Hidden ${result.hidden || 0} groups`, 'success');
    } else {
      showStatus('Hide failed');
    }
  } catch (err) {
    showStatus('Hide failed: ' + err.message);
  }

  btn.disabled = false;
  btn.textContent = 'Hide';
  loadFocusGroups();
  loadGroups();
  loadAnalytics();
  populateShareSelect();
});

document.getElementById('unhideAll').addEventListener('click', async () => {
  const btn = document.getElementById('unhideAll');
  btn.disabled = true;
  btn.textContent = 'Restoring...';

  try {
    const result = await chrome.runtime.sendMessage({ action: 'unhideAll' }) || {};
    if (result.ok) {
      showStatus(`Restored ${result.restored || 0} groups`, 'success');
    } else {
      showStatus('Restore failed');
    }
  } catch (err) {
    showStatus('Restore failed: ' + err.message);
  }

  btn.disabled = false;
  btn.textContent = 'Unhide All';
  loadFocusGroups();
  loadGroups();
  loadAnalytics();
  populateShareSelect();
});

// ─── MEMORY MONITOR ───

async function loadMemoryMonitor() {
  const groups = await chrome.tabGroups.query({});
  const list = document.getElementById('memoryList');

  if (!groups.length) { list.innerHTML = '<div class="status">No groups</div>'; return; }

  const groupData = [];
  for (const g of groups) {
    const tabs = await chrome.tabs.query({ groupId: g.id });
    const estMB = tabs.length * 50;
    groupData.push({ name: g.title || 'Untitled', tabs: tabs.length, mb: estMB, color: colorMap[g.color] || '#888' });
  }
  groupData.sort((a, b) => b.mb - a.mb);
  const maxMB = groupData[0].mb;

  list.innerHTML = '';
  for (const g of groupData) {
    const pct = Math.max(5, (g.mb / maxMB) * 100);
    const memColor = g.mb > 500 ? '#e94560' : g.mb > 200 ? '#fbbc04' : '#4ecca3';
    const row = document.createElement('div');
    row.style.cssText = 'padding:4px 0';
    row.innerHTML = `
      <div style="display:flex;align-items:center;gap:6px;font-size:11px">
        <div class="group-dot" style="background:${g.color}"></div>
        <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(g.name)}</span>
        <span style="color:#888;font-size:10px">${g.tabs} tabs</span>
        <span style="color:${memColor};font-size:10px;width:45px;text-align:right">~${g.mb}MB</span>
      </div>
      <div class="mem-bar"><div class="mem-fill" style="width:${pct}%;background:${memColor}"></div></div>
    `;
    list.appendChild(row);
  }
}

document.getElementById('refreshMemory').addEventListener('click', () => {
  loadMemoryMonitor();
  showStatus('Memory refreshed', 'success');
});

// ─── TAB NOTES ───

async function getNotes() {
  const { tabNotes = {} } = await chrome.storage.local.get('tabNotes');
  return tabNotes;
}

async function loadNotes() {
  const notes = await getNotes();
  const list = document.getElementById('notesList');
  const entries = Object.entries(notes);

  if (!entries.length) {
    list.innerHTML = '<div class="status">No notes yet</div>';
    return;
  }

  list.innerHTML = '';
  for (const [tabId, note] of entries) {
    const item = document.createElement('div');
    item.className = 'stale-item';
    item.innerHTML = `
      <div class="tab-title" title="${esc(note.url)}">${esc(note.text)}</div>
      <span style="font-size:9px;color:#666">${esc(note.title.slice(0, 20))}</span>
      <span class="tab-close note-del" data-id="${tabId}">✕</span>
    `;
    list.appendChild(item);
  }

  list.querySelectorAll('.note-del').forEach(btn => {
    btn.addEventListener('click', async () => {
      const notes = await getNotes();
      delete notes[btn.dataset.id];
      await chrome.storage.local.set({ tabNotes: notes });
      showStatus('Note deleted', 'success');
      loadNotes();
    });
  });
}

document.getElementById('addNote').addEventListener('click', () => {
  document.getElementById('noteForm').style.display = 'block';
  document.getElementById('noteText').focus();
});

document.getElementById('cancelNote').addEventListener('click', () => {
  document.getElementById('noteForm').style.display = 'none';
  document.getElementById('noteText').value = '';
});

document.getElementById('saveNote').addEventListener('click', async () => {
  const text = document.getElementById('noteText').value.trim();
  if (!text) { showStatus('Enter a note'); return; }

  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!activeTab) { showStatus('No active tab'); return; }

  const notes = await getNotes();
  notes[activeTab.id] = { text, title: activeTab.title || '', url: activeTab.url || '', savedAt: Date.now() };
  await chrome.storage.local.set({ tabNotes: notes });

  document.getElementById('noteForm').style.display = 'none';
  document.getElementById('noteText').value = '';
  showStatus('Note saved!', 'success');
  loadNotes();
});

// ─── SHARE GROUP ───

async function populateShareSelect() {
  const groups = await chrome.tabGroups.query({});
  const sel = document.getElementById('shareGroup');
  sel.innerHTML = '<option value="">Select group...</option>';
  for (const g of groups) {
    const tabs = await chrome.tabs.query({ groupId: g.id });
    const opt = document.createElement('option');
    opt.value = g.id;
    opt.textContent = `${g.title || 'Untitled'} (${tabs.length})`;
    sel.appendChild(opt);
  }
}

document.getElementById('shareBtn').addEventListener('click', async () => {
  const groupId = parseInt(document.getElementById('shareGroup').value);
  if (!groupId) { showStatus('Select a group first'); return; }

  const tabs = await chrome.tabs.query({ groupId });
  const urls = tabs.map(t => t.url).filter(u => u && !u.startsWith('chrome://'));
  if (!urls.length) { showStatus('No shareable tabs in group'); return; }

  const group = await chrome.tabGroups.get(groupId);
  const shareText = `Tab Group: ${group.title || 'Untitled'}\n${urls.join('\n')}`;

  await navigator.clipboard.writeText(shareText);
  showStatus('Copied to clipboard!', 'success');
});

// ─── SETTINGS ───

async function loadSettings() {
  const settings = await chrome.runtime.sendMessage({ action: 'getSettings' }) || {};
  document.getElementById('autoGroup').checked = !!settings.autoGroup;
  document.getElementById('autoDedup').checked = settings.autoDedup !== false;
  document.getElementById('tabLimit').checked = !!settings.tabLimit;
  if (settings.tabLimit) {
    document.getElementById('tabLimitRow').style.display = 'block';
    document.getElementById('tabLimitNum').value = settings.tabLimitMax || 50;
  }
  const masterToggle = document.getElementById('masterToggle');
  masterToggle.checked = !!settings.autoGroup;
  updateToggleUI(!!settings.autoGroup);
}

document.getElementById('autoGroup').addEventListener('change', async (e) => {
  const settings = await chrome.runtime.sendMessage({ action: 'getSettings' }) || {};
  await chrome.runtime.sendMessage({
    action: 'saveSettings',
    settings: { ...settings, autoGroup: e.target.checked }
  });
  showStatus(e.target.checked ? 'Auto-grouping on' : 'Auto-grouping off', 'success');
});

document.getElementById('autoDedup').addEventListener('change', async (e) => {
  const settings = await chrome.runtime.sendMessage({ action: 'getSettings' }) || {};
  await chrome.runtime.sendMessage({
    action: 'saveSettings',
    settings: { ...settings, autoDedup: e.target.checked }
  });
  showStatus(e.target.checked ? 'Auto-dedup on' : 'Auto-dedup off', 'success');
});

document.getElementById('tabLimit').addEventListener('change', async (e) => {
  document.getElementById('tabLimitRow').style.display = e.target.checked ? 'block' : 'none';
  const settings = await chrome.runtime.sendMessage({ action: 'getSettings' }) || {};
  await chrome.runtime.sendMessage({
    action: 'saveSettings',
    settings: { ...settings, tabLimit: e.target.checked }
  });
});

document.getElementById('tabLimitNum').addEventListener('change', async (e) => {
  const settings = await chrome.runtime.sendMessage({ action: 'getSettings' }) || {};
  await chrome.runtime.sendMessage({
    action: 'saveSettings',
    settings: { ...settings, tabLimitMax: parseInt(e.target.value) || 50 }
  });
  showStatus('Tab limit updated', 'success');
});

// ─── ACTIONS ───

document.getElementById('openHistory').addEventListener('click', async () => {
  const days = parseInt(document.getElementById('historyDays').value) || 7;
  const maxTabs = parseInt(document.getElementById('historyMaxTabs').value) || 5;
  showStatus(`Loading ${days}-day history (max ${maxTabs} tabs/group)...`);
  const result = await chrome.runtime.sendMessage({ action: 'openHistoryGroups', days, maxTabs }) || { created: 0 };
  showStatus(`Created ${result.created || 0} groups`, 'success');
  setTimeout(() => { loadGroups(); loadAnalytics(); populateShareSelect(); }, 1000);
});

document.getElementById('refreshProfiles').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ action: 'refreshProfiles' });
  showStatus('Profiles refreshed', 'success');
  loadGroups();
});

// ─── MASTER TOGGLE (Plug & Play) ───

function updateToggleUI(active) {
  const label = document.getElementById('toggleLabel');
  const status = document.getElementById('toggleStatus');
  if (active) {
    label.textContent = 'TabFlow Active';
    label.style.color = '#51cf66';
    status.textContent = 'Toggle off to remove all groups and go back to normal Chrome';
  } else {
    label.textContent = 'TabFlow Off';
    label.style.color = '#ff6b6b';
    status.textContent = 'Toggle on to auto-group all your tabs instantly';
  }
}

document.getElementById('masterToggle').addEventListener('change', async (e) => {
  if (e.target.checked) {
    showStatus('Activating TabFlow — grouping all tabs...');
    updateToggleUI(true);
    const result = await chrome.runtime.sendMessage({ action: 'activateGrouping' }) || {};
    document.getElementById('autoGroup').checked = true;
    if (result.ok) {
      showStatus(`TabFlow on! Grouped ${result.grouped || 0} tabs.`, 'success');
    } else {
      showStatus('Activation failed', 'error');
    }
    setTimeout(() => loadGroups(), 500);
  } else {
    const confirmed = confirm(
      'This will remove ALL tab groups and go back to normal Chrome.\n\n' +
      'Your tabs will NOT be closed — just ungrouped.\n\n' +
      'You can turn TabFlow back on anytime to re-group everything.\n\n' +
      'Continue?'
    );
    if (!confirmed) {
      e.target.checked = true;
      return;
    }
    showStatus('Resetting Chrome...');
    updateToggleUI(false);
    const result = await chrome.runtime.sendMessage({ action: 'resetChrome' }) || {};
    document.getElementById('autoGroup').checked = false;
    if (result.ok) {
      showStatus(`Done! Ungrouped ${result.ungrouped || 0} groups. Chrome is normal.`, 'success');
    } else {
      showStatus('Reset failed', 'error');
    }
    setTimeout(() => loadGroups(), 500);
  }
});

// ─── AI SMART GROUPS ───

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.target !== 'popup' || msg.type !== 'ai-progress') return;
  const statusEl = document.getElementById('aiStatus');
  if (statusEl) {
    statusEl.textContent = msg.message || 'Processing...';
    statusEl.style.display = 'block';
  }
});

async function checkAiStatus() {
  try {
    const res = await chrome.runtime.sendMessage({ action: 'ai-status' }) || {};
    return res.status || 'not_loaded';
  } catch { return 'not_loaded'; }
}

async function updateAiStatusBadge() {
  const status = await checkAiStatus();
  const badge = document.getElementById('aiStatusBadge');
  if (!badge) return;
  if (status === 'ready') {
    badge.textContent = 'Model Ready';
    badge.style.background = '#51cf66';
  } else if (status === 'downloading') {
    badge.textContent = 'Downloading...';
    badge.style.background = '#fcc419';
  } else {
    badge.textContent = 'Not Loaded';
    badge.style.background = '#868e96';
  }
}

document.getElementById('aiCategorize').addEventListener('click', async () => {
  const statusEl = document.getElementById('aiStatus');
  const resultsEl = document.getElementById('aiResults');
  statusEl.textContent = 'Initializing AI...';
  statusEl.style.display = 'block';
  resultsEl.innerHTML = '';

  try {
    const allTabs = await chrome.tabs.query({});
    const tabs = allTabs.filter(t =>
      t.url && !t.url.startsWith('chrome://') && !t.url.startsWith('chrome-extension://')
    ).map(t => ({
      id: t.id,
      title: t.title || '',
      url: t.url,
      host: (() => { try { return new URL(t.url).hostname.replace('www.', ''); } catch { return ''; } })(),
      windowId: t.windowId,
      groupId: t.groupId
    }));

    if (tabs.length < 2) {
      statusEl.textContent = 'Need at least 2 tabs to categorize';
      return;
    }

    statusEl.textContent = 'Loading AI model (first time downloads ~22MB)...';
    const response = await chrome.runtime.sendMessage({ action: 'ai-categorize', data: { tabs, threshold: 0.45 } }) || {};
    if (!response.ok) throw new Error(response.error || 'AI categorization failed');
    const clusters = response.result;

    statusEl.textContent = `Found ${clusters.length} topic groups — edit names, remove tabs, then apply`;

    // Store snapshot for undo
    const allTabsSnap = await chrome.tabs.query({});
    const undoSnap = allTabsSnap.map(t => ({ id: t.id, groupId: t.groupId }));
    window._aiUndoSnap = undoSnap;
    window._aiClusters = clusters;

    renderAiClusters(clusters, resultsEl);

  } catch (e) {
    statusEl.textContent = `Error: ${e.message}`;
  }
});

function renderAiClusters(clusters, resultsEl) {
  resultsEl.innerHTML = '';
  clusters.forEach((cluster, ci) => {
    if (cluster._skipped) return;
    const div = document.createElement('div');
    div.className = 'ai-cluster';
    div.dataset.index = ci;
    const applied = cluster._applied;
    div.innerHTML = `
      <div class="ai-cluster-header">
        <input class="ai-cluster-rename" value="${esc(cluster.name)}" data-ci="${ci}" title="Edit group name" ${applied ? 'disabled' : ''} />
        <span class="ai-cluster-count">${cluster.tabs.length} tabs</span>
        ${applied
          ? `<button class="ai-undo-btn" data-ci="${ci}">Undo</button>`
          : `<button class="ai-apply-btn" data-ci="${ci}">Apply</button>
             <button class="ai-skip-btn" data-ci="${ci}" title="Skip this group">✕</button>`
        }
      </div>
      <div class="ai-cluster-tabs">${cluster.tabs.map((t, ti) =>
        `<div class="ai-tab-item" title="${esc(t.url)}" data-ci="${ci}" data-ti="${ti}">
          <img src="chrome-extension://${chrome.runtime.id}/_favicon/?pageUrl=${encodeURIComponent(t.url)}&size=16" width="14" height="14" style="border-radius:2px">
          <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc((t.title || t.host).slice(0, 35))}</span>
          <span class="ai-tab-remove" data-ci="${ci}" data-ti="${ti}" title="Remove from group">✕</span>
        </div>`
      ).join('')}</div>
    `;
    resultsEl.appendChild(div);
  });

  // Rename handlers
  resultsEl.querySelectorAll('.ai-cluster-rename').forEach(input => {
    input.addEventListener('change', () => {
      const ci = parseInt(input.dataset.ci);
      if (window._aiClusters[ci]) window._aiClusters[ci].name = input.value.trim() || 'Unnamed';
    });
  });

  // Remove tab from cluster
  resultsEl.querySelectorAll('.ai-tab-remove').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const ci = parseInt(btn.dataset.ci);
      const ti = parseInt(btn.dataset.ti);
      if (window._aiClusters[ci]) {
        window._aiClusters[ci].tabs.splice(ti, 1);
        window._aiClusters[ci].count = window._aiClusters[ci].tabs.length;
        if (window._aiClusters[ci].tabs.length === 0) window._aiClusters[ci]._skipped = true;
        renderAiClusters(window._aiClusters, resultsEl);
      }
    });
  });

  // Skip cluster
  resultsEl.querySelectorAll('.ai-skip-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const ci = parseInt(btn.dataset.ci);
      if (window._aiClusters[ci]) {
        window._aiClusters[ci]._skipped = true;
        renderAiClusters(window._aiClusters, resultsEl);
      }
    });
  });

  // Apply single cluster
  resultsEl.querySelectorAll('.ai-apply-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const ci = parseInt(btn.dataset.ci);
      const cluster = window._aiClusters[ci];
      if (!cluster || cluster.tabs.length === 0) return;
      btn.textContent = '...';
      btn.disabled = true;
      try {
        // Save per-cluster undo state
        cluster._prevGroups = cluster.tabs.map(t => ({ id: t.id, groupId: t.groupId }));
        await applyAiCluster(cluster);
        cluster._applied = true;
        renderAiClusters(window._aiClusters, resultsEl);
        setTimeout(() => loadGroups(), 500);
      } catch (e) {
        btn.textContent = 'Failed';
        btn.style.background = '#ff6b6b';
      }
    });
  });

  // Per-cluster undo
  resultsEl.querySelectorAll('.ai-undo-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const ci = parseInt(btn.dataset.ci);
      const cluster = window._aiClusters[ci];
      if (!cluster || !cluster._prevGroups) return;
      btn.textContent = '...';
      btn.disabled = true;
      try {
        for (const t of cluster._prevGroups) {
          try {
            if (t.groupId === -1 || t.groupId === undefined) {
              await chrome.tabs.ungroup(t.id);
            } else {
              await chrome.tabs.group({ tabIds: [t.id], groupId: t.groupId });
            }
          } catch {}
        }
        cluster._applied = false;
        cluster._prevGroups = null;
        renderAiClusters(window._aiClusters, resultsEl);
        setTimeout(() => loadGroups(), 500);
      } catch (e) {
        btn.textContent = 'Failed';
      }
    });
  });
}

async function applyAiCluster(cluster) {
  const tabIds = cluster.tabs.map(t => t.id);
  for (const tid of tabIds) {
    try { await chrome.tabs.ungroup(tid); } catch {}
  }
  await new Promise(r => setTimeout(r, 200));
  const groupId = await chrome.tabs.group({ tabIds });
  const colors = ['blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange'];
  await chrome.tabGroups.update(groupId, {
    title: cluster.name,
    color: colors[Math.floor(Math.random() * colors.length)]
  });
}

document.getElementById('aiApplyAll').addEventListener('click', async () => {
  const resultsEl = document.getElementById('aiResults');
  const clusters = window._aiClusters;
  if (!clusters || !clusters.length) {
    showStatus('Run AI Categorize first', 'error');
    return;
  }
  let applied = 0;
  for (const cluster of clusters) {
    if (cluster._skipped || cluster._applied || cluster.tabs.length === 0) continue;
    try {
      await applyAiCluster(cluster);
      cluster._applied = true;
      applied++;
      await new Promise(r => setTimeout(r, 300));
    } catch {}
  }
  showStatus(`Applied ${applied} groups!`, 'success');
  renderAiClusters(clusters, resultsEl);
  setTimeout(() => loadGroups(), 500);
});


function detectUrl(text) {
  const stripped = text.replace(/^open\s+/i, '').trim();
  if (/^https?:\/\//i.test(stripped)) return stripped;
  if (/^[a-z0-9]([a-z0-9-]*[a-z0-9])?\.[a-z]{2,}/i.test(stripped)) return 'https://' + stripped;
  const openMatch = text.match(/^open\s+(.+)/i);
  if (openMatch) {
    const site = openMatch[1].trim();
    if (/^[a-z0-9]+$/i.test(site)) return 'https://' + site + '.com';
  }
  return null;
}

let aiSearchTimeout = null;
document.getElementById('aiSearch').addEventListener('input', async (e) => {
  const query = e.target.value.trim();
  const resultsEl = document.getElementById('aiSearchResults');
  if (query.length < 3) {
    resultsEl.innerHTML = '';
    return;
  }

  const urlToOpen = detectUrl(query);
  if (urlToOpen) {
    resultsEl.innerHTML = '';
    const div = document.createElement('div');
    div.className = 'ai-tab-item ai-search-result';
    div.style.cursor = 'pointer';
    div.style.background = 'rgba(81,207,102,0.1)';
    div.style.border = '1px solid rgba(81,207,102,0.3)';
    div.style.borderRadius = '6px';
    div.style.padding = '6px 8px';
    const displayUrl = urlToOpen.replace('https://', '');
    div.innerHTML = `
      <span style="color:#51cf66;font-weight:600;font-size:11px">Open</span>
      <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px">${esc(displayUrl)}</span>
      <span style="font-size:9px;color:#51cf66">↗</span>
    `;
    div.addEventListener('click', async () => {
      await chrome.tabs.create({ url: urlToOpen });
      resultsEl.innerHTML = '<div style="font-size:11px;color:#51cf66;padding:4px">Opened! Tab will auto-group.</div>';
    });
    resultsEl.appendChild(div);
    return;
  }

  if (aiSearchTimeout) clearTimeout(aiSearchTimeout);
  aiSearchTimeout = setTimeout(async () => {
    try {
      const allTabs = await chrome.tabs.query({});
      const tabs = allTabs.filter(t =>
        t.url && !t.url.startsWith('chrome://') && !t.url.startsWith('chrome-extension://')
      ).map(t => ({
        id: t.id,
        title: t.title || '',
        url: t.url,
        host: (() => { try { return new URL(t.url).hostname.replace('www.', ''); } catch { return ''; } })()
      }));

      const response = await chrome.runtime.sendMessage({ action: 'ai-search', data: { query, tabs } }) || {};
      if (!response.ok) throw new Error(response.error || 'AI search failed');
      const results = response.result;

      resultsEl.innerHTML = '';
      if (!results.length) {
        resultsEl.innerHTML = '<div style="font-size:11px;color:#888;padding:4px">No matches</div>';
        return;
      }

      for (const r of results) {
        const div = document.createElement('div');
        div.className = 'ai-tab-item ai-search-result';
        div.style.cursor = 'pointer';
        div.innerHTML = `
          <img src="chrome-extension://${chrome.runtime.id}/_favicon/?pageUrl=${encodeURIComponent(r.url)}&size=16" width="14" height="14" style="border-radius:2px">
          <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc((r.title || r.host).slice(0, 35))}</span>
          <span style="font-size:9px;color:#888">${Math.round(r.score * 100)}%</span>
        `;
        div.addEventListener('click', async () => {
          await chrome.tabs.update(r.id, { active: true });
        });
        resultsEl.appendChild(div);
      }
    } catch (e) {
      resultsEl.innerHTML = `<div style="font-size:11px;color:#ff6b6b;padding:4px">${e.message}</div>`;
    }
  }, 300);
});

// ─── INIT ───
// Wrap each init call so one failure doesn't stop others
(async () => {
  try { await loadSettings(); } catch (e) { console.error('[INIT] loadSettings:', e); }
  try { await loadGroups(); } catch (e) { console.error('[INIT] loadGroups:', e); }
  try { loadTabs(); } catch (e) { console.error('[INIT] loadTabs:', e); }
  try { await loadRules(); } catch (e) { console.error('[INIT] loadRules:', e); }
  try { await loadRecentlyClosed(); } catch (e) { console.error('[INIT] loadRecentlyClosed:', e); }
  try { await loadStaleTabs(); } catch (e) { console.error('[INIT] loadStaleTabs:', e); }
  try { await loadAnalytics(); } catch (e) { console.error('[INIT] loadAnalytics:', e); }
  try { await loadFocusGroups(); } catch (e) { console.error('[INIT] loadFocusGroups:', e); }
  try { await loadHiddenGroups(); } catch (e) { console.error('[INIT] loadHiddenGroups:', e); }
  try { await loadMemoryMonitor(); } catch (e) { console.error('[INIT] loadMemoryMonitor:', e); }
  try { await loadNotes(); } catch (e) { console.error('[INIT] loadNotes:', e); }
  try { await populateShareSelect(); } catch (e) { console.error('[INIT] populateShareSelect:', e); }
  try { await updateAiStatusBadge(); } catch (e) { console.error('[INIT] updateAiStatusBadge:', e); }
})();
