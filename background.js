const GROUP_COLORS = ['blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange'];
let colorIndex = 0;

// ─── AUTOMATION PROTECTION ───
// Skip auto-grouping for tabs being controlled by other extensions (e.g. Claude in Chrome)
const automationTabs = new Set();
const AUTOMATION_GRACE_MS = 10000;
const ourGroups = new Set();
const recentlyCreatedTabs = new Set(); // tabs onCreated is still handling

function markAutomationTab(tabId) {
  automationTabs.add(tabId);
  setTimeout(() => automationTabs.delete(tabId), AUTOMATION_GRACE_MS);
}

function isAutomationTab(tabId) {
  return automationTabs.has(tabId);
}

function markOurGroup(groupId) {
  ourGroups.add(groupId);
  chrome.storage.session.get('ourGroupIds', (r) => {
    const ids = r.ourGroupIds || [];
    if (!ids.includes(groupId)) {
      ids.push(groupId);
      chrome.storage.session.set({ ourGroupIds: ids });
    }
  });
}

function isOurGroup(groupId) {
  return ourGroups.has(groupId);
}

chrome.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) {
    if (msg && msg.tabId) markAutomationTab(msg.tabId);
  }
});

chrome.webNavigation.onBeforeNavigate.addListener((details) => {
  if (details.frameId !== 0) return;
  if (details.tabId < 0) return;
  const tab = details.tabId;
  chrome.tabs.get(tab).then(t => {
    if (t && t.url && t.url.startsWith('chrome-extension://') && !t.url.startsWith('chrome-extension://' + chrome.runtime.id)) {
      markAutomationTab(tab);
    }
  }).catch(() => {});
});

// On startup, restore our group IDs from session storage (NOT all groups)
chrome.storage.session.get('ourGroupIds', (r) => {
  const ids = r.ourGroupIds || [];
  // Verify each stored group still exists, keep only valid ones
  chrome.tabGroups.query({}).then(allGroups => {
    const existingIds = new Set(allGroups.map(g => g.id));
    const validIds = ids.filter(id => existingIds.has(id));
    validIds.forEach(id => ourGroups.add(id));
    chrome.storage.session.set({ ourGroupIds: validIds });
  }).catch(() => {});
});

// ─── TRACK REFERER & ORIGIN HEADERS PER TAB ───
// Stores the actual HTTP Referer/Origin for each tab's latest navigation
const tabReferer = {};  // tabId → { referer: hostname, origin: hostname }

function handleRequestHeaders(details) {
  if (details.type !== 'main_frame') return;
  const tabId = details.tabId;
  if (tabId < 0) return;

  let refererHost = null;
  let originHost = null;
  for (const header of (details.requestHeaders || [])) {
    const name = header.name.toLowerCase();
    if (name === 'referer' && header.value) {
      try { refererHost = new URL(header.value).hostname.replace('www.', ''); } catch {}
    }
    if (name === 'origin' && header.value && header.value !== 'null') {
      try { originHost = new URL(header.value).hostname.replace('www.', ''); } catch {}
    }
  }
  if (refererHost || originHost) {
    tabReferer[tabId] = { referer: refererHost, origin: originHost, url: details.url, time: Date.now() };
  }
}

// Try with extraHeaders first (gets Referer/Origin reliably), fall back without
try {
  chrome.webRequest.onBeforeSendHeaders.addListener(
    handleRequestHeaders,
    { urls: ['<all_urls>'] },
    ['requestHeaders', 'extraHeaders']
  );
} catch {
  chrome.webRequest.onBeforeSendHeaders.addListener(
    handleRequestHeaders,
    { urls: ['<all_urls>'] },
    ['requestHeaders']
  );
}

// Also track via webNavigation for redirect chains
const tabNavigationSource = {};  // tabId → sourceHost (the page that started the navigation)

chrome.webNavigation.onBeforeNavigate.addListener((details) => {
  if (details.frameId !== 0) return;
  const tabId = details.tabId;
  // Before navigating, record where the tab currently is
  chrome.tabs.get(tabId).then(tab => {
    if (tab && tab.url && !tab.url.startsWith('chrome://')) {
      tabNavigationSource[tabId] = getFullHost(tab.url);
    }
  }).catch(() => {});
});

// Get the referer/origin host for a tab
function getTabReferer(tabId) {
  const info = tabReferer[tabId];
  if (!info) return null;
  if (Date.now() - info.time > 30000) return null;  // expire after 30 seconds
  return info.referer || info.origin || null;
}

function getTabNavigationSource(tabId) {
  return tabNavigationSource[tabId] || null;
}

// Clean up any stuck ">> Name [NEW TAB] <<" titles from old highlight logic
(async () => {
  try {
    const groups = await chrome.tabGroups.query({});
    for (const g of groups) {
      if (g.title && g.title.startsWith('>> ') && g.title.endsWith(' <<')) {
        const clean = g.title.replace(/^>> /, '').replace(/ \[NEW TAB\] <<$/, '').replace(/ <<$/, '');
        await chrome.tabGroups.update(g.id, { title: clean });
      }
    }
  } catch {}
})();

async function highlightGroup(groupId) {
  try {
    const group = await chrome.tabGroups.get(groupId);
    if (group.collapsed) {
      await chrome.tabGroups.update(groupId, { collapsed: false });
    }
    // Move the ENTIRE group to the front (not individual tabs — that ungroups them)
    try { await chrome.tabGroups.move(groupId, { index: 0 }); } catch {}
  } catch {}
}

function nextColor() {
  const color = GROUP_COLORS[colorIndex % GROUP_COLORS.length];
  colorIndex++;
  return color;
}

function extractKeywords(url, title) {
  const words = new Set();
  try {
    const u = new URL(url);
    const host = u.hostname.replace('www.', '');
    words.add(host);
    host.split('.').forEach(p => { if (p.length > 2) words.add(p); });
    u.pathname.split('/').forEach(p => {
      if (p.length > 2) words.add(p.toLowerCase());
    });
    u.searchParams.forEach((v, k) => {
      if (k === 'q' || k === 'query' || k === 'search') {
        v.split(/[\s+]+/).forEach(w => { if (w.length > 2) words.add(w.toLowerCase()); });
      }
    });
  } catch {}
  if (title) {
    title.split(/[\s\-|:·,/]+/).forEach(w => {
      const clean = w.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (clean.length > 2) words.add(clean);
    });
  }
  const stopWords = new Set(['the', 'and', 'for', 'with', 'this', 'that', 'from', 'has', 'have',
    'com', 'org', 'net', 'www', 'http', 'https', 'html', 'page', 'home', 'index', 'new', 'search']);
  return [...words].filter(w => !stopWords.has(w));
}

function scoreSimilarity(tabKeywords, groupKeywords) {
  if (!groupKeywords.length || !tabKeywords.length) return 0;
  let matches = 0;
  for (const kw of tabKeywords) {
    for (const gkw of groupKeywords) {
      if (kw === gkw) { matches += 3; continue; }
      if (kw.length > 3 && gkw.length > 3 && (kw.includes(gkw) || gkw.includes(kw))) { matches += 2; }
    }
  }
  return matches / Math.max(tabKeywords.length, 1);
}

async function getGroupProfiles() {
  const { groupProfiles = {} } = await chrome.storage.local.get('groupProfiles');
  return groupProfiles;
}

async function saveGroupProfiles(profiles) {
  await chrome.storage.local.set({ groupProfiles: profiles });
}

async function getSettings() {
  const { settings = { autoGroup: true, threshold: 3.0 } } = await chrome.storage.local.get('settings');
  return settings;
}

async function updateGroupProfile(groupId) {
  const tabs = await chrome.tabs.query({ groupId });
  const allKeywords = [];
  for (const tab of tabs) {
    allKeywords.push(...extractKeywords(tab.url || '', tab.title || ''));
  }
  let groupInfo;
  try {
    groupInfo = await chrome.tabGroups.get(groupId);
  } catch { return; }
  const profiles = await getGroupProfiles();
  profiles[groupId] = {
    title: groupInfo.title || '',
    color: groupInfo.color || 'blue',
    keywords: [...new Set(allKeywords)],
    tabCount: tabs.length,
    updatedAt: Date.now()
  };
  await saveGroupProfiles(profiles);
}

function getBaseDomain(url) {
  try {
    const host = new URL(url).hostname.replace('www.', '');
    return host.split('.').slice(-2).join('.');
  } catch { return ''; }
}

function getFullHost(url) {
  try { return new URL(url).hostname.replace('www.', ''); }
  catch { return ''; }
}

// Detect redirect/auth flows by checking URL params for a return destination
const REDIRECT_PARAMS = ['redirect_uri', 'redirect_url', 'return_to', 'returnTo',
  'return_url', 'callback_url', 'continue', 'next', 'destination', 'target_link_uri',
  'RelayState', 'TARGET', 'service', 'goto', 'post_logout_redirect_uri',
  'logout_redirect_uri', 'signout_redirect_uri', 'post_login_redirect_uri'];

function getRedirectDomain(url) {
  try {
    const u = new URL(url);
    for (const param of REDIRECT_PARAMS) {
      const val = u.searchParams.get(param);
      if (val) {
        try {
          const redirectUrl = new URL(decodeURIComponent(val));
          return redirectUrl.hostname.replace('www.', '');
        } catch {}
      }
    }
    return null;
  } catch { return null; }
}

function isRedirectFlow(url) {
  try {
    const u = new URL(url);
    for (const param of REDIRECT_PARAMS) {
      if (u.searchParams.has(param)) return true;
    }
    return false;
  } catch { return false; }
}

const DEFAULT_RULES = [
  { name: 'Anthropic', domains: ['claude.ai', 'anthropic.com', 'console.anthropic.com'] },
  { name: 'Google', domains: ['google.com', 'google.co.in', 'google.co.uk'] },
  { name: 'Microsoft', domains: ['microsoft.com', 'live.com', 'outlook.com', 'office.com', 'office365.com'] }
];

async function getCustomRules() {
  const { customRules = [] } = await chrome.storage.local.get('customRules');
  return [...DEFAULT_RULES, ...customRules];
}

function domainMatchesRule(domain, ruleDomains) {
  for (const rd of ruleDomains) {
    const ruleBase = rd.replace(/^www\./, '').split('.').slice(-2).join('.');
    if (domain === rd || domain === ruleBase || domain.endsWith('.' + rd)) return true;
  }
  return false;
}

async function findBestGroup(tab) {
  const settings = await getSettings();
  if (!settings.autoGroup) return null;
  if (!tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://')) return null;

  const tabHost = getFullHost(tab.url);
  if (!tabHost) return null;

  const groups = await chrome.tabGroups.query({ windowId: tab.windowId });
  const customRules = await getCustomRules();

  // PASS 1: Custom rules (user-defined domain groupings)
  const tabBaseDomain = getBaseDomain(tab.url);
  for (const rule of customRules) {
    if (domainMatchesRule(tabBaseDomain, rule.domains) || domainMatchesRule(tabHost, rule.domains)) {
      for (const group of groups) {
        const groupTabs = await chrome.tabs.query({ groupId: group.id });
        for (const gt of groupTabs) {
          if (gt.id === tab.id) continue;
          if (domainMatchesRule(getBaseDomain(gt.url), rule.domains) || domainMatchesRule(getFullHost(gt.url), rule.domains)) {
            return group;
          }
        }
        if (group.title && group.title.toLowerCase() === rule.groupName.toLowerCase()) return group;
      }
    }
  }

  // PASS 2: Exact hostname match — find a group that has a tab with the same host
  for (const group of groups) {
    const groupTabs = await chrome.tabs.query({ groupId: group.id });
    for (const gt of groupTabs) {
      if (gt.id === tab.id) continue;
      if (getFullHost(gt.url) === tabHost) return group;
    }
  }

  // PASS 3: Base domain match — github.com matches gist.github.com etc.
  for (const group of groups) {
    const groupTabs = await chrome.tabs.query({ groupId: group.id });
    for (const gt of groupTabs) {
      if (gt.id === tab.id) continue;
      const gtBase = getBaseDomain(gt.url);
      if (gtBase && gtBase === tabBaseDomain) return group;
    }
  }

  // PASS 4: Group name match — check if a group's title matches this tab's hostname brand
  const tabGroupName = getGroupName(tab.url).toLowerCase();
  for (const group of groups) {
    if (group.title && group.title.toLowerCase() === tabGroupName) return group;
  }

  // No match — caller will create a new group
  return null;
}

// Create a friendly group name from a URL
function getGroupName(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace('www.', '');
    // Known brand names
    const brands = {
      'gmail.com': 'Google', 'mail.google.com': 'Google',
      'drive.google.com': 'Google', 'docs.google.com': 'Google',
      'sheets.google.com': 'Google', 'slides.google.com': 'Google',
      'calendar.google.com': 'Google', 'meet.google.com': 'Google',
      'youtube.com': 'YouTube', 'twitter.com': 'Twitter', 'x.com': 'Twitter',
      'facebook.com': 'Facebook', 'instagram.com': 'Instagram',
      'linkedin.com': 'LinkedIn', 'reddit.com': 'Reddit',
      'github.com': 'GitHub', 'gitlab.com': 'GitLab',
      'stackoverflow.com': 'StackOverflow',
      'amazon.com': 'Amazon', 'amazon.in': 'Amazon',
      'netflix.com': 'Netflix', 'spotify.com': 'Spotify',
      'claude.ai': 'Claude', 'anthropic.com': 'Anthropic',
      'google.com': 'Google', 'search.google.com': 'Google',
      'chatgpt.com': 'ChatGPT', 'openai.com': 'OpenAI',
      'notion.so': 'Notion', 'figma.com': 'Figma',
      'slack.com': 'Slack', 'discord.com': 'Discord',
      'whatsapp.com': 'WhatsApp', 'telegram.org': 'Telegram',
    };
    if (brands[host]) return brands[host];
    // Use the main domain part, capitalize it
    const parts = host.split('.');
    const name = parts.length >= 2 ? parts[parts.length - 2] : parts[0];
    return name.charAt(0).toUpperCase() + name.slice(1);
  } catch {
    return 'Other';
  }
}

async function createGroupForTab(tabId, url) {
  try {
    const tab = await chrome.tabs.get(tabId);
    const existingGroups = await chrome.tabGroups.query({ windowId: tab.windowId });
    const tabHost = getFullHost(url);
    const groupName = getGroupName(url);

    // Check if any existing group has a tab with the same hostname
    for (const g of existingGroups) {
      const groupTabs = await chrome.tabs.query({ groupId: g.id });
      for (const gt of groupTabs) {
        if (gt.id === tabId) continue;
        if (getFullHost(gt.url) === tabHost) {
          await chrome.tabs.group({ tabIds: [tabId], groupId: g.id });
          await updateGroupProfile(g.id);
          await highlightGroup(g.id);
          return g.id;
        }
      }
    }

    // Check if a group with this name already exists
    for (const g of existingGroups) {
      if (g.title && g.title.toLowerCase() === groupName.toLowerCase()) {
        await chrome.tabs.group({ tabIds: [tabId], groupId: g.id });
        await updateGroupProfile(g.id);
        await highlightGroup(g.id);
        return g.id;
      }
    }

    // Create a new group
    const groupId = await chrome.tabs.group({ tabIds: [tabId] });
    markOurGroup(groupId);
    await chrome.tabGroups.update(groupId, {
      title: groupName,
      color: nextColor()
    });
    await updateGroupProfile(groupId);
    await snapshotGroup(groupId);
    await highlightGroup(groupId);
    return groupId;
  } catch (e) {
    console.log('Failed to create group for tab:', e);
    return null;
  }
}

// Clean up empty tab groups (groups with 0 tabs)
async function cleanupEmptyGroups() {
  try {
    const groups = await chrome.tabGroups.query({});
    for (const g of groups) {
      const tabs = await chrome.tabs.query({ groupId: g.id });
      if (tabs.length === 0) {
        // Group is empty — Chrome should auto-remove it, but just in case
        console.log(`[TAB-GROUPER] Empty group "${g.title}" detected`);
      }
    }
  } catch {}
}

// Persist last-known host per tab across service worker restarts
async function getLastHost(tabId) {
  const key = `host_${tabId}`;
  const data = await chrome.storage.session.get(key);
  return data[key] || null;
}
async function setLastHost(tabId, host) {
  await chrome.storage.session.set({ [`host_${tabId}`]: host });
}
async function clearLastHost(tabId) {
  await chrome.storage.session.remove(`host_${tabId}`);
}

// Check if a tab belongs in its current group by comparing against OTHER tabs
async function tabBelongsInGroup(tabId, groupId) {
  const groupTabs = await chrome.tabs.query({ groupId });
  const otherTabs = groupTabs.filter(t => t.id !== tabId);
  if (!otherTabs.length) return true; // only tab in group = belongs

  const tab = await chrome.tabs.get(tabId);
  const tabBase = getBaseDomain(tab.url);
  const tabHost = getFullHost(tab.url);

  // Check custom rules first
  const customRules = await getCustomRules();
  for (const rule of customRules) {
    if (domainMatchesRule(tabBase, rule.domains) || domainMatchesRule(tabHost, rule.domains)) {
      for (const gt of otherTabs) {
        if (domainMatchesRule(getBaseDomain(gt.url), rule.domains) || domainMatchesRule(getFullHost(gt.url), rule.domains)) {
          return true;
        }
      }
    }
  }

  // Check base domain match against any other tab
  for (const gt of otherTabs) {
    if (getBaseDomain(gt.url) === tabBase) return true;
  }
  return false;
}

let movingTab = new Set();

// Auto-group: fires on URL change and page complete
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (!tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://')) return;
  if (movingTab.has(tabId)) return;
  if (isAutomationTab(tabId)) return;
  // If onCreated is still handling this tab (waiting for its tryGroup delays), skip
  if (recentlyCreatedTabs.has(tabId)) return;

  // Only act on URL change or page complete
  if (!changeInfo.url && changeInfo.status !== 'complete') return;

  const settings = await getSettings();
  if (!settings.autoGroup) return;

  const currentHost = getFullHost(tab.url);

  // On URL change: check if host changed, persist it
  if (changeInfo.url) {
    const previousHost = await getLastHost(tabId);
    if (currentHost) await setLastHost(tabId, currentHost);

    // If previousHost is unknown but tab is in a group and URL has a redirect param,
    // it's likely a login/logout redirect — stay in the group
    if (!previousHost && tab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE) {
      const redirectDest = getRedirectDomain(tab.url);
      if (redirectDest) {
        console.log(`[TAB-GROUPER] No previous host but redirect param found (${redirectDest}), staying in group`);
        return;
      }
    }

    const baseDomainChanged = previousHost
      ? getBaseDomain('http://' + previousHost) !== getBaseDomain(tab.url)
      : false;

    // Also detect: new tab opened inside a group, user typed a different URL
    const newTabInWrongGroup = !previousHost && tab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE && currentHost;
    let shouldMove = baseDomainChanged;
    if (newTabInWrongGroup) {
      const groupTabs = await chrome.tabs.query({ groupId: tab.groupId });
      const groupHosts = groupTabs.filter(t => t.id !== tabId).map(t => getFullHost(t.url));
      const groupBases = groupTabs.filter(t => t.id !== tabId).map(t => getBaseDomain(t.url));
      if (!groupHosts.includes(currentHost) && !groupBases.includes(getBaseDomain(tab.url))) {
        shouldMove = true;
      }
    }

    // If tab is in a group and domain changed (or new tab doesn't belong), move it
    // But never touch groups created by other extensions
    if (tab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE && shouldMove && isOurGroup(tab.groupId)) {
      // Get current group's hosts to compare
      const groupTabs = await chrome.tabs.query({ groupId: tab.groupId });
      const groupHosts = groupTabs.filter(t => t.id !== tabId).map(t => getFullHost(t.url));

      // STAY if any redirect param points back to the current group
      const redirectDest = getRedirectDomain(tab.url);
      if (redirectDest) {
        // Check 1: redirect destination hostname matches a tab in this group
        if (groupHosts.includes(redirectDest)) {
          console.log(`[TAB-GROUPER] Redirect points back to group host (${redirectDest}), staying`);
          return;
        }
        // Check 2: redirect destination matches the group's TITLE (the tab may have navigated away)
        const currentGroup = await chrome.tabGroups.get(tab.groupId);
        const redirectName = getGroupName('https://' + redirectDest).toLowerCase();
        if (currentGroup.title && currentGroup.title.toLowerCase() === redirectName) {
          console.log(`[TAB-GROUPER] Redirect points back to group name (${currentGroup.title}), staying`);
          return;
        }
        // Check 3: previous host (before redirect) matches a tab in this group
        if (previousHost && groupHosts.includes(previousHost)) {
          console.log(`[TAB-GROUPER] Previous host ${previousHost} is in this group, staying for redirect`);
          return;
        }
      }
      // If new host already has a tab in this group, stay
      if (groupHosts.includes(currentHost)) {
        return;
      }
      // Domain changed and no redirect back — move to the right group by hostname
      movingTab.add(tabId);
      console.log(`[TAB-GROUPER] Domain changed: ${previousHost} → ${currentHost}, moving tab ${tabId}`);
      const oldGroupId = tab.groupId;
      try {
        await chrome.tabs.ungroup(tabId);
        await new Promise(r => setTimeout(r, 300));
        const freshTab = await chrome.tabs.get(tabId);
        const bestGroup = await findBestGroup(freshTab);
        if (bestGroup) {
          await chrome.tabs.group({ tabIds: [tabId], groupId: bestGroup.id });
          await highlightGroup(bestGroup.id);
        } else {
          await createGroupForTab(tabId, freshTab.url || tab.url);
        }
        try { await updateGroupProfile(oldGroupId); } catch {}
      } catch (e) {
        console.log('[TAB-GROUPER] Move failed:', e);
      }
      movingTab.delete(tabId);
      return;
    }
  }

  // On page complete: handle ungrouped tabs AND tabs in wrong group
  if (changeInfo.status === 'complete') {
    if (currentHost) await setLastHost(tabId, currentHost);

    // If tab is in a group we own, check if it actually belongs there
    // Never touch groups created by other extensions
    if (tab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE && isOurGroup(tab.groupId)) {
      if (!movingTab.has(tabId)) {
        const groupTabs = await chrome.tabs.query({ groupId: tab.groupId });
        const otherTabs = groupTabs.filter(t => t.id !== tabId);
        const matchesGroup = otherTabs.length === 0 || otherTabs.some(t => {
          const tHost = getFullHost(t.url);
          const tBase = getBaseDomain(t.url);
          return tHost === currentHost || (tBase && tBase === getBaseDomain(tab.url));
        });
        if (!matchesGroup && currentHost) {
          movingTab.add(tabId);
          const oldGroupId = tab.groupId;
          try {
            await chrome.tabs.ungroup(tabId);
            await new Promise(r => setTimeout(r, 200));
            const freshTab = await chrome.tabs.get(tabId);
            const bestGroup = await findBestGroup(freshTab);
            if (bestGroup) {
              await chrome.tabs.group({ tabIds: [tabId], groupId: bestGroup.id });
              await highlightGroup(bestGroup.id);
            } else {
              await createGroupForTab(tabId, freshTab.url || tab.url);
            }
            try { await updateGroupProfile(oldGroupId); } catch {}
          } catch (e) {
            console.log('[TAB-GROUPER] Move on complete failed:', e);
          }
          movingTab.delete(tabId);
        }
      }
      return;
    }

    // Tab not in a group — find one or create one
    const bestGroup = await findBestGroup(tab);
    if (bestGroup) {
      try {
        await chrome.tabs.group({ tabIds: [tabId], groupId: bestGroup.id });
        await updateGroupProfile(bestGroup.id);
        await highlightGroup(bestGroup.id);
      } catch (e) {
        console.log('[TAB-GROUPER] Failed to add tab to group:', e);
      }
    } else {
      await createGroupForTab(tabId, tab.url);
    }
  }
});

// Auto-group on new tab creation — try multiple times since pages load at different speeds
chrome.tabs.onCreated.addListener(async (tab) => {
  // Skip tabs created by other extensions / automation tools
  if (tab.pendingUrl && tab.pendingUrl.startsWith('chrome-extension://') && !tab.pendingUrl.startsWith('chrome-extension://' + chrome.runtime.id)) {
    markAutomationTab(tab.id);
    return;
  }
  // If the tab is ALREADY in a group at creation time, another extension placed it — don't touch
  if (tab.groupId && tab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE && !isOurGroup(tab.groupId)) {
    markAutomationTab(tab.id);
    return;
  }

  // Mark as recently created so onUpdated doesn't double-handle it
  recentlyCreatedTabs.add(tab.id);

  // If this tab was opened from another tab, inherit its group
  const openerGroupId = tab.openerTabId ? await (async () => {
    try {
      const opener = await chrome.tabs.get(tab.openerTabId);
      return opener.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE ? opener.groupId : null;
    } catch { return null; }
  })() : null;

  const tryGroup = async (delay) => {
    return new Promise(resolve => {
      setTimeout(async () => {
        try {
          if (isAutomationTab(tab.id)) { resolve(false); return; }
          const settings = await getSettings();
          if (!settings.autoGroup) { resolve(false); return; }

          const updatedTab = await chrome.tabs.get(tab.id);
          if (!updatedTab.url || updatedTab.url.startsWith('chrome://') || updatedTab.url.startsWith('chrome-extension://')) {
            resolve(false); return;
          }
          // If tab is already in a group, don't touch it — another extension may own it
          if (updatedTab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE) {
            if (!isOurGroup(updatedTab.groupId)) {
              markAutomationTab(updatedTab.id);
            }
            resolve(true); return;
          }

          // If opened from a grouped tab, check if it's our group
          if (openerGroupId && !isOurGroup(openerGroupId)) {
            markAutomationTab(updatedTab.id);
            resolve(false); return;
          }
          if (openerGroupId) {
            try {
              await chrome.tabGroups.get(openerGroupId);
              await chrome.tabs.group({ tabIds: [updatedTab.id], groupId: openerGroupId });
              await updateGroupProfile(openerGroupId);
              await highlightGroup(openerGroupId);
              resolve(true);
              return;
            } catch {}
          }

          const bestGroup = await findBestGroup(updatedTab);
          if (bestGroup) {
            await chrome.tabs.group({ tabIds: [updatedTab.id], groupId: bestGroup.id });
            await updateGroupProfile(bestGroup.id);
            await highlightGroup(bestGroup.id);
            resolve(true);
          } else {
            await createGroupForTab(updatedTab.id, updatedTab.url);
            resolve(true);
          }
        } catch { resolve(false); }
      }, delay);
    });
  };
  // Quick check: wait 500ms, see if another extension claimed the tab
  await new Promise(r => setTimeout(r, 500));
  try {
    const quickCheck = await chrome.tabs.get(tab.id);
    if (quickCheck.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE && !isOurGroup(quickCheck.groupId)) {
      markAutomationTab(tab.id);
      recentlyCreatedTabs.delete(tab.id);
      return;
    }
  } catch { recentlyCreatedTabs.delete(tab.id); return; }

  if (await tryGroup(1500)) { recentlyCreatedTabs.delete(tab.id); return; }
  if (await tryGroup(2000)) { recentlyCreatedTabs.delete(tab.id); return; }
  await tryGroup(3000);
  recentlyCreatedTabs.delete(tab.id);
});

let merging = false;
const groupTitles = {};

chrome.tabGroups.onUpdated.addListener(async (group) => {
  const oldTitle = groupTitles[group.id];
  groupTitles[group.id] = group.title;

  await updateGroupProfile(group.id);
  await snapshotGroup(group.id);

  // Auto-merge: only when title actually changed to a new value
  if (merging) return;
  if (!group.title) return;
  if (oldTitle === group.title) return;

  // Delay slightly so Chrome finishes the rename
  setTimeout(async () => {
    if (merging) return;
    try {
      // Query ALL groups across all windows
      const allGroups = await chrome.tabGroups.query({});
      // Find another group with the same title (not this one)
      const target = allGroups.find(g =>
        g.id !== group.id &&
        g.title &&
        g.title.toLowerCase().trim() === group.title.toLowerCase().trim()
      );
      if (!target) return;

      merging = true;
      // Move all tabs from the renamed group into the existing matching group
      const tabs = await chrome.tabs.query({ groupId: group.id });
      if (tabs.length) {
        const tabIds = tabs.map(t => t.id);
        await chrome.tabs.group({ tabIds, groupId: target.id });
        await highlightGroup(target.id);
      }
      delete groupTitles[group.id];
      merging = false;
    } catch (e) {
      console.log('Auto-merge on rename failed:', e);
      merging = false;
    }
  }, 500);
});

// Populate initial titles
chrome.tabGroups.query({}).then(groups => {
  for (const g of groups) groupTitles[g.id] = g.title;
});

chrome.tabGroups.onCreated.addListener(async (group) => {
  groupTitles[group.id] = group.title;
  await updateGroupProfile(group.id);
  await snapshotGroup(group.id);
});

// ─── GROUP SNAPSHOTS (for restore after accidental close) ───

const liveSnapshots = {};

async function snapshotGroup(groupId) {
  try {
    const group = await chrome.tabGroups.get(groupId);
    const tabs = await chrome.tabs.query({ groupId });
    if (!tabs.length) return;
    liveSnapshots[groupId] = {
      title: group.title || 'Untitled',
      color: group.color || 'blue',
      urls: tabs.map(t => ({ url: t.url, title: t.title })).filter(t => t.url && !t.url.startsWith('chrome://')),
      savedAt: Date.now()
    };
  } catch {}
}

async function snapshotAllGroups() {
  const groups = await chrome.tabGroups.query({});
  for (const g of groups) await snapshotGroup(g.id);
}

// Track which group each tab belongs to (since onRemoved doesn't tell us)
const tabGroupMap = {};

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  const prevGroupId = tabGroupMap[tabId];
  if (tab.groupId !== undefined) tabGroupMap[tabId] = tab.groupId;

  // Detect tabs that just became ungrouped (e.g. another extension released them)
  if (prevGroupId && prevGroupId !== chrome.tabGroups.TAB_GROUP_ID_NONE
      && tab.groupId === chrome.tabGroups.TAB_GROUP_ID_NONE
      && !movingTab.has(tabId) && !isAutomationTab(tabId) && !recentlyCreatedTabs.has(tabId)) {
    const settings = await getSettings();
    if (!settings.autoGroup) return;
    // Wait a moment then auto-group the orphaned tab
    setTimeout(async () => {
      try {
        const freshTab = await chrome.tabs.get(tabId);
        if (freshTab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE) return;
        if (!freshTab.url || freshTab.url.startsWith('chrome://')) return;
        const bestGroup = await findBestGroup(freshTab);
        if (bestGroup) {
          await chrome.tabs.group({ tabIds: [tabId], groupId: bestGroup.id });
          await highlightGroup(bestGroup.id);
        } else {
          await createGroupForTab(tabId, freshTab.url);
        }
      } catch {}
    }, 1000);
  }
});

chrome.tabs.onAttached.addListener(async (tabId) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab.groupId !== undefined) tabGroupMap[tabId] = tab.groupId;
  } catch {}
});

// Populate map on startup
chrome.tabs.query({}).then(tabs => {
  for (const t of tabs) {
    if (t.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE) tabGroupMap[t.id] = t.groupId;
  }
});

let restoringGroups = new Set();
let hidingGroups = new Set();

chrome.tabs.onRemoved.addListener(async (tabId, removeInfo) => {
  if (removeInfo.isWindowClosing) return;
  clearLastHost(tabId);

  const groupId = tabGroupMap[tabId];
  delete tabGroupMap[tabId];

  if (!groupId || groupId === chrome.tabGroups.TAB_GROUP_ID_NONE) return;
  if (restoringGroups.has(groupId)) return;
  if (hidingGroups.has(groupId)) return;

  // Check if popup is hiding groups via storage flag
  try {
    const { focusHiding } = await chrome.storage.session.get('focusHiding');
    if (focusHiding) return;
  } catch {}

  // Small delay to let Chrome finish removing
  setTimeout(async () => {
    // Re-check focus hiding flag (popup may have set it after tab close started)
    try {
      const { focusHiding } = await chrome.storage.session.get('focusHiding');
      if (focusHiding) return;
    } catch {}
    // Check if the group still exists
    try {
      await chrome.tabGroups.get(groupId);
      // Group still exists — re-snapshot it
      await snapshotGroup(groupId);
    } catch {
      // Group is gone — it lost its last tab. Restore it!
      const snap = liveSnapshots[groupId];
      if (snap && snap.urls.length > 0) {
        restoringGroups.add(groupId);
        try {
          // Create a new tab to keep the group alive
          const newTab = await chrome.tabs.create({ url: 'chrome://newtab', active: false });
          const newGroupId = await chrome.tabs.group({ tabIds: [newTab.id] });
          await chrome.tabGroups.update(newGroupId, { title: snap.title, color: snap.color });
          await snapshotGroup(newGroupId);
        } catch (e) {
          // If restore fails, save to recently closed instead
          const { recentlyClosed = [] } = await chrome.storage.local.get('recentlyClosed');
          recentlyClosed.unshift(snap);
          await chrome.storage.local.set({ recentlyClosed: recentlyClosed.slice(0, 20) });
        }
        delete liveSnapshots[groupId];
        restoringGroups.delete(groupId);
      }
    }
  }, 300);
});

// Also snapshot when tabs change groups or load
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE) {
    await snapshotGroup(tab.groupId);
  }
});

// Snapshot all on startup + populate session storage with current hosts
snapshotAllGroups();
chrome.tabs.query({}).then(async (tabs) => {
  for (const t of tabs) {
    const h = getFullHost(t.url || '');
    if (h) await setLastHost(t.id, h);
  }
});

// ─── OFFSCREEN AI DOCUMENT ───
let creatingOffscreen = null;
let offscreenReady = false;

async function ensureOffscreen() {
  if (offscreenReady) {
    const exists = await chrome.offscreen.hasDocument().catch(() => false);
    if (exists) return;
    offscreenReady = false;
  }
  const existing = await chrome.offscreen.hasDocument().catch(() => false);
  if (existing) { offscreenReady = true; return; }
  if (creatingOffscreen) { await creatingOffscreen; return; }
  creatingOffscreen = (async () => {
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['WORKERS'],
      justification: 'AI model inference for smart tab grouping'
    });
    // Wait for offscreen to signal ready
    await new Promise((resolve) => {
      const timeout = setTimeout(() => resolve(), 5000);
      const listener = (msg) => {
        if (msg && msg.type === 'offscreen-ready') {
          chrome.runtime.onMessage.removeListener(listener);
          clearTimeout(timeout);
          offscreenReady = true;
          resolve();
        }
      };
      chrome.runtime.onMessage.addListener(listener);
    });
  })();
  await creatingOffscreen;
  creatingOffscreen = null;
}

async function sendToOffscreen(action, data) {
  await ensureOffscreen();
  try {
    const response = await chrome.runtime.sendMessage({ target: 'offscreen', action, data });
    return response;
  } catch (e) {
    // Offscreen might have been closed, retry once
    offscreenReady = false;
    await ensureOffscreen();
    return await chrome.runtime.sendMessage({ target: 'offscreen', action, data });
  }
}

// Open history groups as tab groups
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === 'openHistoryGroups') {
    openHistoryGroups(msg.days || 7, msg.maxTabs || 5).then(sendResponse).catch(e => { console.error('[openHistoryGroups]', e); sendResponse({ created: 0 }); });
    return true;
  }
  if (msg.action === 'getGroupProfiles') {
    getGroupProfiles().then(sendResponse).catch(e => { console.error('[getGroupProfiles]', e); sendResponse({}); });
    return true;
  }
  if (msg.action === 'getSettings') {
    getSettings().then(sendResponse).catch(e => { console.error('[getSettings]', e); sendResponse({ autoGroup: true, autoDedup: true }); });
    return true;
  }
  if (msg.action === 'saveSettings') {
    chrome.storage.local.set({ settings: msg.settings }).then(() => sendResponse({ ok: true })).catch(e => { console.error('[saveSettings]', e); sendResponse({ ok: false }); });
    return true;
  }
  if (msg.action === 'refreshProfiles') {
    refreshAllProfiles().then(sendResponse).catch(e => { console.error('[refreshProfiles]', e); sendResponse({ ok: false }); });
    return true;
  }
  if (msg.action === 'reloadRules') {
    sendResponse({ ok: true });
    return false;
  }
  if (msg.action === 'getRecentlyClosed') {
    chrome.storage.local.get('recentlyClosed').then(({ recentlyClosed = [] }) => sendResponse(recentlyClosed)).catch(e => { console.error('[getRecentlyClosed]', e); sendResponse([]); });
    return true;
  }
  if (msg.action === 'restoreGroup') {
    restoreGroup(msg.index).then(sendResponse).catch(e => { console.error('[restoreGroup]', e); sendResponse({ ok: false }); });
    return true;
  }
  if (msg.action === 'clearRecentlyClosed') {
    chrome.storage.local.set({ recentlyClosed: [] }).then(() => sendResponse({ ok: true })).catch(e => { console.error('[clearRecentlyClosed]', e); sendResponse({ ok: false }); });
    return true;
  }
  if (msg.action === 'findDuplicates') {
    findDuplicates().then(sendResponse).catch(e => { console.error('[findDuplicates]', e); sendResponse({ duplicates: [], totalDuplicateTabs: 0 }); });
    return true;
  }
  if (msg.action === 'cleanDuplicates') {
    cleanDuplicates().then(sendResponse).catch(e => { console.error('[cleanDuplicates]', e); sendResponse({ closed: 0, merged: 0 }); });
    return true;
  }
  if (msg.action === 'hideGroups') {
    hideGroups(msg.groupIds).then(sendResponse).catch(e => { console.error('[hideGroups]', e); sendResponse({ ok: false }); });
    return true;
  }
  if (msg.action === 'unhideGroup') {
    unhideGroup(msg.index).then(sendResponse).catch(e => { console.error('[unhideGroup]', e); sendResponse({ ok: false }); });
    return true;
  }
  if (msg.action === 'unhideAll') {
    unhideAllGroups().then(sendResponse).catch(e => { console.error('[unhideAll]', e); sendResponse({ ok: false }); });
    return true;
  }
  if (msg.action === 'getHiddenGroups') {
    chrome.storage.local.get('hiddenGroups').then(({ hiddenGroups = [] }) => sendResponse(hiddenGroups));
    return true;
  }
  if (msg.action === 'resetChrome') {
    resetChrome().then(sendResponse).catch(e => { console.error('[resetChrome]', e); sendResponse({ ok: false }); });
    return true;
  }
  if (msg.action === 'activateGrouping') {
    activateGrouping().then(sendResponse).catch(e => { console.error('[activateGrouping]', e); sendResponse({ ok: false }); });
    return true;
  }
  if (msg.action === 'ai-categorize' || msg.action === 'ai-search' || msg.action === 'ai-status') {
    (async () => {
      try {
        const response = await sendToOffscreen(msg.action, msg.data);
        if (response === undefined || response === null) {
          sendResponse({ ok: false, error: 'AI engine not responding. Close and reopen popup to retry.' });
        } else {
          sendResponse(response);
        }
      } catch (e) {
        sendResponse({ ok: false, error: 'AI engine error: ' + e.message });
      }
    })();
    return true;
  }
  if (msg.target === 'popup' || msg.target === 'offscreen' || msg.type === 'offscreen-ready') {
    return false;
  }
});

async function resetChrome() {
  const settings = await getSettings();
  settings.autoGroup = false;
  settings.autoDedup = false;
  await chrome.storage.local.set({ settings });

  await chrome.storage.session.set({ focusHiding: true });

  const { hiddenGroups = [] } = await chrome.storage.local.get('hiddenGroups');
  for (const snap of hiddenGroups) {
    for (const item of snap.urls) {
      try { await chrome.tabs.create({ url: item.url, active: false }); } catch {}
    }
  }
  await chrome.storage.local.set({ hiddenGroups: [] });

  for (const key of Object.keys(liveSnapshots)) delete liveSnapshots[key];

  const groups = await chrome.tabGroups.query({});
  for (const group of groups) {
    try {
      const tabs = await chrome.tabs.query({ groupId: group.id });
      for (const tab of tabs) {
        try { await chrome.tabs.ungroup(tab.id); } catch {}
      }
    } catch {}
  }

  await new Promise(r => setTimeout(r, 1000));
  try { await chrome.storage.session.set({ focusHiding: false }); } catch {}

  return { ok: true, ungrouped: groups.length };
}

async function activateGrouping() {
  const settings = await getSettings();
  settings.autoGroup = true;
  settings.autoDedup = true;
  await chrome.storage.local.set({ settings });

  const allTabs = await chrome.tabs.query({});
  const domainTabs = {};

  for (const tab of allTabs) {
    if (!tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://') || tab.url === 'about:blank') continue;
    if (tab.groupId !== -1) continue;
    try {
      const host = new URL(tab.url).hostname.replace('www.', '');
      if (!host) continue;
      if (!domainTabs[host]) domainTabs[host] = [];
      domainTabs[host].push(tab);
    } catch {}
  }

  let grouped = 0;
  for (const [host, tabs] of Object.entries(domainTabs)) {
    const existingGroup = await findBestGroup(tabs[0]);
    if (existingGroup) {
      for (const tab of tabs) {
        try {
          await chrome.tabs.group({ tabIds: [tab.id], groupId: existingGroup.id });
          grouped++;
        } catch {}
      }
    } else {
      const tabIds = tabs.map(t => t.id);
      try {
        const groupId = await chrome.tabs.group({ tabIds });
        const label = host.split('.').slice(-2, -1)[0] || host.split('.')[0];
        await chrome.tabGroups.update(groupId, {
          title: label.charAt(0).toUpperCase() + label.slice(1),
          color: nextColor()
        });
        grouped += tabs.length;
      } catch {}
    }
  }

  return { ok: true, grouped };
}

async function restoreGroup(index) {
  const { recentlyClosed = [] } = await chrome.storage.local.get('recentlyClosed');
  if (index < 0 || index >= recentlyClosed.length) return { ok: false };
  const snap = recentlyClosed[index];
  const tabIds = [];
  for (const item of snap.urls) {
    const tab = await chrome.tabs.create({ url: item.url, active: false });
    tabIds.push(tab.id);
  }
  if (tabIds.length) {
    const groupId = await chrome.tabs.group({ tabIds });
    await chrome.tabGroups.update(groupId, { title: snap.title, color: snap.color });
    await updateGroupProfile(groupId);
    await snapshotGroup(groupId);
  }
  recentlyClosed.splice(index, 1);
  await chrome.storage.local.set({ recentlyClosed });
  return { ok: true, title: snap.title, tabs: snap.urls.length };
}

// ─── FOCUS MODE: HIDE / UNHIDE GROUPS ───

async function hideGroups(groupIds) {
  const { hiddenGroups = [] } = await chrome.storage.local.get('hiddenGroups');
  let hidden = 0;
  const tabsToClose = [];

  // STEP 1: Snapshot all groups and save to storage FIRST
  for (const groupId of groupIds) {
    try {
      const group = await chrome.tabGroups.get(groupId);
      const tabs = await chrome.tabs.query({ groupId });
      if (!tabs.length) continue;

      const snapshot = {
        title: group.title || 'Untitled',
        color: group.color || 'blue',
        urls: tabs.map(t => ({ url: t.url, title: t.title })).filter(t => t.url && !t.url.startsWith('chrome://')),
        hiddenAt: Date.now()
      };

      if (snapshot.urls.length) {
        hiddenGroups.push(snapshot);
        hidingGroups.add(groupId);
        tabsToClose.push(...tabs.map(t => t.id));
        hidden++;
      }
    } catch (e) {
      console.log('[TAB-GROUPER] hideGroups error for group', groupId, e);
    }
  }

  // STEP 2: Save to storage BEFORE closing any tabs
  await chrome.storage.local.set({ hiddenGroups });
  console.log('[TAB-GROUPER] Saved', hiddenGroups.length, 'hidden groups to storage');

  // STEP 3: Set focusHiding flag so onRemoved doesn't auto-restore
  await chrome.storage.session.set({ focusHiding: true });

  // STEP 4: Ensure at least one tab stays open in EVERY window that has tabs being closed
  const windows = await chrome.windows.getAll({ populate: true });
  for (const win of windows) {
    const closingInWindow = win.tabs.filter(t => tabsToClose.includes(t.id));
    const remainingInWindow = win.tabs.filter(t => !tabsToClose.includes(t.id));
    if (closingInWindow.length > 0 && remainingInWindow.length === 0) {
      await chrome.tabs.create({ windowId: win.id, url: 'chrome://newtab', active: true });
    }
  }

  // STEP 5: Now close the tabs
  console.log('[TAB-GROUPER] Closing', tabsToClose.length, 'tabs');
  for (const tabId of tabsToClose) {
    try { await chrome.tabs.remove(tabId); } catch (e) { console.log('[TAB-GROUPER] Failed to close tab', tabId, e.message); }
  }
  console.log('[TAB-GROUPER] Done closing tabs');

  // Clear hiding flags after a delay
  setTimeout(async () => {
    for (const gid of groupIds) hidingGroups.delete(gid);
    try { await chrome.storage.session.set({ focusHiding: false }); } catch {}
  }, 5000);

  return { ok: true, hidden };
}

async function unhideGroup(index) {
  const { hiddenGroups = [] } = await chrome.storage.local.get('hiddenGroups');
  if (index < 0 || index >= hiddenGroups.length) return { ok: false };

  const snap = hiddenGroups[index];
  console.log('[TAB-GROUPER] Unhiding group:', snap.title, 'with', snap.urls.length, 'URLs');
  const tabIds = [];

  for (const item of snap.urls) {
    if (!item.url) { console.log('[TAB-GROUPER] Skipping empty URL'); continue; }
    try {
      console.log('[TAB-GROUPER] Creating tab:', item.url.substring(0, 60));
      const tab = await chrome.tabs.create({ url: item.url, active: false });
      tabIds.push(tab.id);
    } catch (e) {
      console.error('[TAB-GROUPER] Failed to create tab for', item.url, e.message);
    }
  }

  console.log('[TAB-GROUPER] Created', tabIds.length, 'tabs');
  if (tabIds.length) {
    const groupId = await chrome.tabs.group({ tabIds });
    await chrome.tabGroups.update(groupId, { title: snap.title, color: snap.color });
    try { await updateGroupProfile(groupId); } catch {}
    try { await snapshotGroup(groupId); } catch {}
  }

  hiddenGroups.splice(index, 1);
  await chrome.storage.local.set({ hiddenGroups });
  return { ok: true, title: snap.title, tabs: tabIds.length };
}

async function unhideAllGroups() {
  const { hiddenGroups = [] } = await chrome.storage.local.get('hiddenGroups');
  console.log('[TAB-GROUPER] Unhiding ALL', hiddenGroups.length, 'groups');
  let restored = 0;

  for (const snap of hiddenGroups) {
    console.log('[TAB-GROUPER] Restoring group:', snap.title, 'with', snap.urls.length, 'URLs');
    const tabIds = [];
    for (const item of snap.urls) {
      if (!item.url) continue;
      try {
        const tab = await chrome.tabs.create({ url: item.url, active: false });
        tabIds.push(tab.id);
      } catch (e) {
        console.error('[TAB-GROUPER] Failed to create tab for', item.url, e.message);
      }
    }
    if (tabIds.length) {
      const groupId = await chrome.tabs.group({ tabIds });
      await chrome.tabGroups.update(groupId, { title: snap.title, color: snap.color });
      try { await updateGroupProfile(groupId); } catch {}
      restored++;
    }
  }

  await chrome.storage.local.set({ hiddenGroups: [] });
  return { ok: true, restored };
}

async function refreshAllProfiles() {
  const groups = await chrome.tabGroups.query({});
  for (const group of groups) {
    await updateGroupProfile(group.id);
  }
  return { ok: true };
}

async function openHistoryGroups(days = 7, maxTabsPerGroup = 5) {
  const existingTabs = await chrome.tabs.query({});
  const existingUrls = new Set(existingTabs.map(t => t.url).filter(Boolean));

  const existingGroups = await chrome.tabGroups.query({});
  const existingGroupDomains = new Set();
  for (const group of existingGroups) {
    const groupTabs = await chrome.tabs.query({ groupId: group.id });
    for (const gt of groupTabs) {
      try {
        const host = new URL(gt.url).hostname.replace('www.', '');
        existingGroupDomains.add(host.split('.').slice(-2).join('.'));
      } catch {}
    }
  }

  const startTime = Date.now() - (days * 24 * 60 * 60 * 1000);
  const historyItems = await chrome.history.search({ text: '', maxResults: 10000, startTime });

  // Group history by domain — skip already-open URLs and already-grouped domains
  const domainGroups = {};
  for (const item of historyItems) {
    try {
      if (!item.url || item.url.startsWith('chrome://') || item.url.startsWith('chrome-extension://')) continue;
      if (existingUrls.has(item.url)) continue;

      const host = new URL(item.url).hostname.replace('www.', '');
      const baseDomain = host.split('.').slice(-2).join('.');

      // Skip domains that already have a tab group
      if (existingGroupDomains.has(baseDomain)) continue;

      if (!domainGroups[baseDomain]) domainGroups[baseDomain] = [];
      if (domainGroups[baseDomain].length < maxTabsPerGroup) {
        const exists = domainGroups[baseDomain].some(existing => existing.url === item.url);
        if (!exists) domainGroups[baseDomain].push(item);
      }
    } catch {}
  }

  // Create groups with 2+ unique tabs
  const groupsToCreate = Object.entries(domainGroups)
    .filter(([, items]) => items.length >= 2)
    .sort((a, b) => b[1].length - a[1].length);

  let created = 0;
  let skipped = 0;

  for (const [domain, items] of groupsToCreate) {
    const tabIds = [];
    for (const item of items) {
      const tab = await chrome.tabs.create({ url: item.url, active: false });
      tabIds.push(tab.id);
    }
    if (tabIds.length) {
      const groupId = await chrome.tabs.group({ tabIds });
      const label = domain.split('.')[0];
      await chrome.tabGroups.update(groupId, {
        title: label.charAt(0).toUpperCase() + label.slice(1),
        color: nextColor()
      });
      await updateGroupProfile(groupId);
      created++;
    }
  }

  return { created, total: groupsToCreate.length, skipped };
}

// ─── KEYBOARD SHORTCUTS ───

chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'collapse-all') {
    const groups = await chrome.tabGroups.query({});
    for (const g of groups) {
      try { await chrome.tabGroups.update(g.id, { collapsed: true }); } catch {}
    }
  }
  if (command === 'expand-all') {
    const groups = await chrome.tabGroups.query({});
    for (const g of groups) {
      try { await chrome.tabGroups.update(g.id, { collapsed: false }); } catch {}
    }
  }
  if (command === 'clean-duplicates') {
    await cleanDuplicates();
  }
});

// ─── TAB LIMIT ALERT ───

chrome.tabs.onCreated.addListener(async () => {
  const settings = await getSettings();
  if (!settings.tabLimit) return;
  const max = settings.tabLimitMax || 50;
  const allTabs = await chrome.tabs.query({});
  const pct = allTabs.length / max;
  if (pct >= 1) {
    chrome.action.setBadgeText({ text: '!' });
    chrome.action.setBadgeBackgroundColor({ color: '#e94560' });
  } else if (pct >= 0.8) {
    chrome.action.setBadgeText({ text: `${allTabs.length}` });
    chrome.action.setBadgeBackgroundColor({ color: '#fbbc04' });
  } else {
    chrome.action.setBadgeText({ text: '' });
  }
});

// ─── DUPLICATE TAB FINDER & AUTO-DEDUP ───

function normalizeUrl(url) {
  try {
    const u = new URL(url);
    // Strip hash, trailing slashes, and sort search params for consistent comparison
    u.searchParams.sort();
    // Remove common tracking/state params that don't change the page
    const stripParams = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
      'fbclid', 'gclid', 'ref', '_ga', 'mc_cid', 'mc_eid'];
    for (const p of stripParams) u.searchParams.delete(p);
    let normalized = u.origin + u.pathname.replace(/\/+$/, '');
    const search = u.searchParams.toString();
    if (search) normalized += '?' + search;
    return normalized.toLowerCase();
  } catch { return url; }
}

function normalizeUrlPathOnly(url) {
  try {
    const u = new URL(url);
    return (u.origin + u.pathname.replace(/\/+$/, '')).toLowerCase();
  } catch { return url; }
}

async function findDuplicates() {
  const allTabs = await chrome.tabs.query({});
  const hostMap = {};

  for (const tab of allTabs) {
    if (!tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://') || tab.url === 'about:blank') continue;
    const host = getFullHost(tab.url);
    if (!host) continue;
    if (!hostMap[host]) hostMap[host] = [];
    hostMap[host].push({
      id: tab.id,
      title: tab.title || 'Untitled',
      url: tab.url,
      groupId: tab.groupId,
      windowId: tab.windowId,
      lastAccessed: tab.lastAccessed || 0,
      active: tab.active
    });
  }

  const duplicates = [];
  for (const [host, tabs] of Object.entries(hostMap)) {
    if (tabs.length > 1) {
      duplicates.push({ url: host, tabs, count: tabs.length });
    }
  }

  return { duplicates, totalDuplicateTabs: duplicates.reduce((s, d) => s + d.count - 1, 0) };
}

async function cleanDuplicates() {
  const { duplicates } = await findDuplicates();
  let closed = 0;
  let merged = 0;

  for (const dup of duplicates) {
    // Decide which tab to keep:
    // 1. Prefer the one in a group
    // 2. Prefer the most recently accessed one
    // 3. Prefer the active one
    const sorted = [...dup.tabs].sort((a, b) => {
      if (a.active && !b.active) return -1;
      if (!a.active && b.active) return 1;
      const aGrouped = a.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE;
      const bGrouped = b.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE;
      if (aGrouped && !bGrouped) return -1;
      if (!aGrouped && bGrouped) return 1;
      return (b.lastAccessed || 0) - (a.lastAccessed || 0);
    });

    const keeper = sorted[0];
    const toClose = sorted.slice(1);

    // If keeper is ungrouped but a duplicate was in a group, move keeper to that group
    if (keeper.groupId === chrome.tabGroups.TAB_GROUP_ID_NONE) {
      const groupedDup = dup.tabs.find(t => t.id !== keeper.id && t.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE);
      if (groupedDup) {
        try {
          await chrome.tabs.group({ tabIds: [keeper.id], groupId: groupedDup.groupId });
          merged++;
        } catch {}
      }
    }

    // Close duplicates
    for (const tab of toClose) {
      try {
        await chrome.tabs.remove(tab.id);
        closed++;
      } catch {}
    }
  }

  return { closed, merged, groups: duplicates.length };
}

// Auto-dedup: when a tab finishes loading, check if it's a duplicate
let dedupCooldown = new Set();

async function autoDedupTab(tabId) {
  if (isAutomationTab(tabId)) return;
  if (recentlyCreatedTabs.has(tabId)) return;
  if (dedupCooldown.has(tabId)) return;
  dedupCooldown.add(tabId);
  setTimeout(() => dedupCooldown.delete(tabId), 2000);

  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://') || tab.url === 'about:blank') return;

    const settings = await getSettings();
    if (settings.autoDedup === false) return;

    const normalizedUrl = normalizeUrl(tab.url);
    const normalizedPath = normalizeUrlPathOnly(tab.url);
    const allTabs = await chrome.tabs.query({});
    // Match by exact URL first, then by same path (same page, different query)
    let matches = allTabs.filter(t =>
      t.id !== tabId &&
      t.url && normalizeUrl(t.url) === normalizedUrl
    );
    if (!matches.length) {
      matches = allTabs.filter(t =>
        t.id !== tabId &&
        t.url && normalizeUrlPathOnly(t.url) === normalizedPath
      );
    }

    if (!matches.length) return;

    // Find the best tab to keep — prefer one that's in a group or was accessed more recently
    const existing = matches.find(m => m.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE) || matches[0];

    // The new tab is the duplicate — close it and switch to the existing one
    console.log(`[TAB-GROUPER] Duplicate detected: ${tab.url}, switching to existing tab ${existing.id}`);

    // If the existing tab is in a group, expand and focus it
    if (existing.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE) {
      try {
        await chrome.tabGroups.update(existing.groupId, { collapsed: false });
        await highlightGroup(existing.groupId);
      } catch {}
    }

    await chrome.tabs.update(existing.id, { active: true });
    await chrome.windows.update(existing.windowId, { focused: true });

    // Close the duplicate new tab
    try {
      await chrome.tabs.remove(tabId);
    } catch {}
  } catch {}
}

// Hook into the existing onUpdated to auto-dedup on page complete
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete') {
    await autoDedupTab(tabId);
  }
});
