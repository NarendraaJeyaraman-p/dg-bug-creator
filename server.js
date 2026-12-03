import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// Resolve __dirname in ES module scope
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MEMORY_FILE = path.join(__dirname, 'learned_rules_memory.json');

const app = express();
const PORT = process.env.PORT || 3000;

// Parse JSON and URL-encoded request bodies safely
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Serve static files from the project root
app.use(express.static(__dirname));

// Load persisted backend memory rules from disk safely
function loadBackendMemoryRules() {
  try {
    if (!fs.existsSync(MEMORY_FILE)) {
      return [];
    }
    const raw = fs.readFileSync(MEMORY_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn('Unable to read backend memory file:', err?.message || err);
    return [];
  }
}

// Persist backend memory rules to disk safely
function saveBackendMemoryRules(rules) {
  try {
    const safeList = Array.isArray(rules) ? rules : [];
    fs.writeFileSync(MEMORY_FILE, JSON.stringify(safeList, null, 2), 'utf8');
    return safeList;
  } catch (err) {
    console.warn('Unable to persist backend memory file:', err?.message || err);
    return Array.isArray(rules) ? rules : [];
  }
}

let backendMemoryRules = loadBackendMemoryRules();

// Refresh in-memory rules from disk if learned_rules_memory.json changed externally
function syncBackendMemoryFromDisk() {
  const diskRules = loadBackendMemoryRules();
  if (diskRules.length > 0 || backendMemoryRules.length === 0) {
    backendMemoryRules = diskRules;
  }
  return backendMemoryRules;
}

// Check if text contains arrow-delimited flow steps
function hasArrowFlow(text) {
  return /\s*(?:->|→|=>)\s*/.test(String(text || ''));
}

// Convert a single arrow-flow segment into a numbered QA reproduction step
function formatArrowSegmentToStep(segment, index) {
  const clean = String(segment || '').replace(/\s+/g, ' ').trim();
  const lower = clean.toLowerCase();
  if (!clean) return null;

  if (lower === 'login' || lower === 'sign in') {
    return `${index}. Complete LOGIN.`;
  }
  if (lower === 'deals' || lower === 'deals page') {
    return `${index}. Navigate to Deals.`;
  }
  if (lower === 'rewards' || lower === 'rewards section') {
    return `${index}. Navigate to Rewards.`;
  }
  if (lower === 'clip the reward' || lower === 'clip reward') {
    return `${index}. Clip the eligible reward offer.`;
  }
  if (lower === 'wallet' || lower === 'dg wallet') {
    return `${index}. Navigate to Wallet.`;
  }
  if (lower === 'observe' || lower === 'verify') {
    return `${index}. Observe the screen UI state and displayed data.`;
  }
  if (/^clip\b/i.test(clean)) {
    return `${index}. ${clean.charAt(0).toUpperCase() + clean.slice(1)}.`;
  }
  if (/^observe\b/i.test(clean)) {
    return `${index}. ${clean.charAt(0).toUpperCase() + clean.slice(1)}.`;
  }
  return `${index}. Navigate to ${clean}.`;
}

// Convert a full arrow-delimited flow string into numbered QA steps
function parseArrowFlowToSteps(flowText) {
  const parts = String(flowText || '')
    .split(/\s*(?:->|→|=>)\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  const formatted = [];
  parts.forEach((part) => {
    const step = formatArrowSegmentToStep(part, formatted.length + 1);
    if (step) formatted.push(step);
  });
  return formatted;
}

// Merge or insert a learned rule without losing existing entries
function upsertMemoryRule(ruleInput, existingRules = backendMemoryRules) {
  const incoming = ruleInput && typeof ruleInput === 'object' ? ruleInput : {};
  const keyword = String(incoming.keyword || '').trim().toLowerCase();
  const flow = hasArrowFlow(incoming.flow || incoming.screen || '')
    ? String(incoming.flow || incoming.screen || '')
        .split(/\s*(?:->|→|=>)\s*/)
        .map((p) => p.trim())
        .filter(Boolean)
        .join('->')
    : '';
  const screen = String(incoming.screen || flow || '').trim();
  const steps = Array.isArray(incoming.steps) && incoming.steps.length > 0
    ? incoming.steps
    : (flow ? parseArrowFlowToSteps(flow) : []);
  const description = String(incoming.description || '').trim();
  const expectedResult = String(incoming.expectedResult || '').trim();
  const actualResult = String(incoming.actualResult || '').trim();
  const team = String(incoming.team || '').trim();
  const assignee = String(incoming.assignee || '').trim();

  if (!keyword && !flow && !screen && !description && !expectedResult && !actualResult) {
    return Array.isArray(existingRules) ? existingRules : [];
  }

  const list = Array.isArray(existingRules) ? [...existingRules] : [];
  const matchIdx = list.findIndex((item) => {
    if (!item) return false;
    if (flow && String(item.flow || '').toLowerCase() === flow.toLowerCase()) return true;
    if (keyword && String(item.keyword || '').toLowerCase() === keyword) return true;
    return false;
  });

  const baseItem = matchIdx >= 0 ? list[matchIdx] : {};
  const merged = {
    id: baseItem.id || `rule_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    keyword: keyword || baseItem.keyword || '',
    flow: flow || baseItem.flow || '',
    screen: screen || baseItem.screen || '',
    steps: steps.length > 0 ? steps : (Array.isArray(baseItem.steps) ? baseItem.steps : []),
    description: description || baseItem.description || '',
    expectedResult: expectedResult || baseItem.expectedResult || '',
    actualResult: actualResult || baseItem.actualResult || '',
    team: team || baseItem.team || '',
    assignee: assignee || baseItem.assignee || '',
    updatedAt: new Date().toISOString()
  };

  if (matchIdx >= 0) {
    list.splice(matchIdx, 1);
  }
  list.unshift(merged);
  return list;
}

// Score rules against user input using keyword, screen, arrow flow, and domain terms
function findBestRuleMatch(lowerText, combinedRules = []) {
  const input = String(lowerText || '').toLowerCase().trim();
  if (!input || !Array.isArray(combinedRules) || combinedRules.length === 0) {
    return null;
  }

  const normalizedInput = input.replace(/\[[^\]]*\]/g, ' ');
  const inputTokens = normalizedInput
    .split(/[^a-z0-9>]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 2 && !['the', 'and', 'for', 'with', 'from', 'into', 'not', 'are', 'is'].includes(t));

  let bestRule = null;
  let bestScore = 0;

  for (const rule of combinedRules) {
    if (!rule) continue;
    let score = 0;

    const kw = String(rule.keyword || '').replace(/\[[^\]]*\]/g, '').toLowerCase().trim();
    const screen = String(rule.screen || '').toLowerCase().trim();
    const flow = String(rule.flow || '').toLowerCase().trim();

    if (kw && input.includes(kw)) score += 12;
    if (screen && !hasArrowFlow(screen) && input.includes(screen)) score += 8;

    if (flow && hasArrowFlow(input)) {
      const inputHead = input.split(/\s*(?:->|→|=>)\s*/)[0].trim();
      const ruleHead = flow.split(/\s*(?:->|→|=>)\s*/)[0].trim();
      if (inputHead && ruleHead && inputHead === ruleHead) {
        score += 10;
      }
    }

    const corpusText = [
      kw,
      flow.replace(/->/g, ' '),
      screen,
      String(rule.description || ''),
      String(rule.expectedResult || ''),
      String(rule.actualResult || '')
    ]
      .join(' ')
      .toLowerCase();

    for (const token of inputTokens) {
      if (corpusText.includes(token)) {
        const isDomainTerm = [
          'wallet', 'reward', 'rewards', 'cashback', 'coupon', 'coupons',
          'deals', 'carousel', 'banner', 'badge', 'search', 'plp', 'pdp',
          'order', 'password', 'login', 'clip', 'clipped', 'observe'
        ].includes(token);
        score += isDomainTerm ? 3 : 1;
      }
    }

    if (Array.isArray(rule.steps) && rule.steps.length > 0) score += 2;
    if (rule.description || rule.expectedResult || rule.actualResult) score += 2;

    if (score > bestScore) {
      bestScore = score;
      bestRule = rule;
    }
  }

  return bestScore >= 4 ? bestRule : null;
}

// Detect wallet sub-tab intent when no learned rule overrides it
function detectWalletBucket(lowerObs) {
  if (lowerObs.includes('reward') || lowerObs.includes('jfy')) return 'rewards';
  if (lowerObs.includes('coupon')) return 'coupons';
  if (lowerObs.includes('cashback')) return 'cashback';
  return null;
}

// Build a structured QA bug report using matched learned rules first
function buildFallbackReport({
  observation = '',
  environment = 'Stage',
  platforms = ['Web', 'iOS', 'Android'],
  builds = {},
  storeType = '',
  team = '',
  assignee = '',
  learnedRules = [],
  fallbackDraft = '',
  includeNotes = false,
  evidenceFiles = []
}) {
  if (fallbackDraft && typeof fallbackDraft === 'string' && fallbackDraft.trim()) {
    return fallbackDraft.trim();
  }

  if (hasArrowFlow(observation)) {
    backendMemoryRules = saveBackendMemoryRules(upsertMemoryRule({
      keyword: String(observation).split(/\s*(?:->|→|=>)\s*/).slice(0, 3).join(' ').toLowerCase(),
      flow: observation,
      screen: observation
    }, backendMemoryRules));
  }

  const diskRules = syncBackendMemoryFromDisk();
  const combinedRules = [
    ...diskRules,
    ...backendMemoryRules,
    ...(Array.isArray(learnedRules) ? learnedRules : [])
  ];

  const platformList = Array.isArray(platforms) && platforms.length > 0
    ? platforms.join(', ')
    : 'Web, iOS, Android';
  const cleanObs = String(observation || 'Issue on DG Web & App')
    .replace(/^(bug|issue|defect)\s*:\s*/i, '')
    .replace(/\bcorousel\b/gi, 'carousel')
    .replace(/\bcash\s*back\b/gi, 'cashback')
    .replace(/\s+/g, ' ')
    .trim();
  const titleText = cleanObs.charAt(0).toUpperCase() + cleanObs.slice(1);
  const lowerObs = titleText.toLowerCase();
  const storeLine = storeType
    ? `${storeType} (AI Store: 9800, 11817, 9822, 21456 vs. Omni Store: 6993, 3178, 10300)`
    : 'Specify active store ID and AI Store (9800, 11817, 9822, 21456) vs. Omni Store (6993, 3178, 10300) context';

  const matchedRule = findBestRuleMatch(lowerObs, combinedRules);

  let resolvedTitle = titleText;
  let resolvedTeam = team;
  let resolvedAssignee = assignee;

  if (matchedRule) {
    if (matchedRule.team && !resolvedTeam) resolvedTeam = matchedRule.team;
    if (matchedRule.assignee && !resolvedAssignee) resolvedAssignee = matchedRule.assignee;
    if (matchedRule.screen && !hasArrowFlow(matchedRule.screen) && !lowerObs.includes(String(matchedRule.screen).toLowerCase())) {
      resolvedTitle = `${titleText} on ${matchedRule.screen}`;
    }
  }

  let steps = [
    '1. Sign in with a valid user account and open the Home Page.',
    '2. Inspect the Buy It Again carousel on the Home Page for the active store.',
    '3. Check whether product cards inside the Buy It Again carousel render without errors.'
  ];
  let detailedDescription = `${resolvedTitle} in ${environment}. Shoppers cannot complete the expected flow cleanly with accurate UI state and data.`;
  let expectedResult = 'The screen and component should display accurate data and complete the expected flow cleanly.';
  let actualResult = `${resolvedTitle} in ${environment}.`;
  let note3 = 'Check signed-in vs. guest state, active store context, and relevant network or console responses.';

  const isWallet = lowerObs.includes('wallet') || lowerObs.includes('clipped') || lowerObs.includes('in wallet');

  if (matchedRule && Array.isArray(matchedRule.steps) && matchedRule.steps.length > 0) {
    steps = matchedRule.steps;
  } else if (hasArrowFlow(observation)) {
    const parsedSteps = parseArrowFlowToSteps(observation);
    if (parsedSteps.length > 0) {
      steps = parsedSteps;
    }
    if (lowerObs.includes('reward')) {
      resolvedTitle = 'Reward status or availability issue after clipping on Deals and viewing Wallet';
      detailedDescription = `After signing in and clipping a reward on Deals, the expected reward state in Wallet does not render accurately in ${environment}. Shoppers cannot confirm clipped reward availability or balance in Wallet.`;
      expectedResult = 'Clipped rewards from Deals should appear in Wallet with accurate status and balance.';
      actualResult = 'Wallet does not display the expected clipped reward state or balance after clipping on Deals.';
      note3 = 'Verify Deals reward clipping state, Wallet sync behavior, and related API responses.';
    }
  } else if (matchedRule && matchedRule.screen) {
    steps = hasArrowFlow(matchedRule.screen)
      ? parseArrowFlowToSteps(matchedRule.screen)
      : [
          `1. Sign in with a registered user account and navigate to ${matchedRule.screen}.`,
          `2. Inspect the primary list, cards, and status indicators on ${matchedRule.screen} for the active store.`,
          `3. Observe whether expected items and values render accurately on ${matchedRule.screen}.`
        ];
  } else if (lowerObs.includes('password') && (lowerObs.includes('my info') || lowerObs.includes('change'))) {
    steps = [
      '1. Sign in with a valid user account and open the My Info screen from account settings.',
      '2. Select the Change Password section, enter current and new password values, and submit.',
      '3. Check whether the password updates cleanly or fails with an error or unchanged account state.'
    ];
    detailedDescription = `Users cannot change their password on the My Info screen in ${environment}. This blocks account holders from updating their sign-in credentials.`;
    expectedResult = 'The password should update cleanly on the My Info screen and allow signing in with the new password.';
    actualResult = 'Changing the password fails on the My Info screen and does not update the account password.';
    note3 = 'Verify account authentication state, password validation/API errors, and subsequent sign-in behavior.';
  } else if (isWallet) {
    const bucket = detectWalletBucket(lowerObs);
    if (bucket === 'rewards') {
      resolvedTitle = 'Rewards are not available in DG Wallet > Rewards';
      steps = [
        '1. Sign in with a valid user account and open DG Wallet > Rewards.',
        '2. Inspect the rewards list, reward progress indicator, and available reward cards on DG Wallet > Rewards.',
        '3. Check whether expected rewards appear accurately under DG Wallet > Rewards.'
      ];
      detailedDescription = `Rewards are not available under DG Wallet > Rewards in ${environment}. Shoppers cannot view or redeem available rewards in their wallet.`;
      expectedResult = 'Available rewards and reward progress should appear under DG Wallet > Rewards with accurate status.';
      actualResult = 'Rewards are not available under DG Wallet > Rewards.';
      note3 = 'Verify qualifying reward state, account sync to DG Wallet > Rewards, and rewards API responses.';
    } else if (bucket === 'coupons') {
      resolvedTitle = 'Coupons are not available in DG Wallet > Coupons';
      steps = [
        '1. Sign in with a valid user account and open DG Wallet > Coupons.',
        '2. Inspect the clipped coupons list and coupon balance/count on DG Wallet > Coupons.',
        '3. Check whether expected coupons appear accurately under DG Wallet > Coupons.'
      ];
      detailedDescription = `Coupons are not available under DG Wallet > Coupons in ${environment}. Shoppers cannot view or apply clipped coupons in their wallet.`;
      expectedResult = 'Clipped and available coupons should appear under DG Wallet > Coupons with accurate status and counts.';
      actualResult = 'Coupons are not available under DG Wallet > Coupons.';
      note3 = 'Verify coupon clipping sync to DG Wallet > Coupons, expiration/store eligibility, and coupon API responses.';
    } else if (bucket === 'cashback') {
      resolvedTitle = 'Clipped cashback is not available in DG Wallet > Cashback';
      steps = [
        '1. Sign in with a valid user account and open DG Wallet > Cashback.',
        '2. Inspect the clipped cashback list and cashback balance summary on DG Wallet > Cashback.',
        '3. Check whether expected cashback items and balance appear accurately under DG Wallet > Cashback.'
      ];
      detailedDescription = `Clipped cashback is not available under DG Wallet > Cashback in ${environment}. Shoppers cannot verify clipped cashback status or balance in their wallet.`;
      expectedResult = 'Clipped cashback offers should appear under DG Wallet > Cashback with accurate status and balance.';
      actualResult = 'Clipped cashback is not available under DG Wallet > Cashback.';
      note3 = 'Verify Deals clipping sync to DG Wallet > Cashback, account state, and cashback API responses.';
    }
  } else if (lowerObs.includes('deals') || lowerObs.includes('coupon')) {
    steps = [
      '1. Sign in with a valid user account and open Deals.',
      '2. Inspect the unclipped offers list on Deals before clipping.',
      '3. Check whether offer cards load or remain stuck in a loading, empty, or error state.'
    ];
    detailedDescription = `Offers fail to load on the Deals page in ${environment} prior to clipping. Shoppers cannot browse or clip available offers on Deals.`;
    expectedResult = 'Unclipped offers on the Deals page should load and render available cards so shoppers can view and clip them.';
    actualResult = 'Offers fail to load on the Deals page, leaving the list empty or stuck in a loading state.';
    note3 = 'Check unclipped offers on Deals before clipping, active store ID, and Deals/coupon API responses.';
  } else if (lowerObs.includes('reward') || lowerObs.includes('jfy')) {
    steps = [
      '1. Sign in with a valid user account and open DG Wallet > Rewards.',
      '2. Inspect the reward progress bar and available reward cards on DG Wallet > Rewards.',
      '3. Check whether reward progress and reward offer state match account and store data.'
    ];
    detailedDescription = `Rewards state does not update or render accurately under DG Wallet > Rewards in ${environment}. Shoppers cannot reliably track or redeem rewards.`;
    expectedResult = 'DG Wallet > Rewards should display accurate reward progress and available reward cards.';
    actualResult = 'DG Wallet > Rewards fails to display accurate reward progress or reward cards.';
    note3 = 'Verify qualifying order state, active store ID, and Rewards API responses.';
  } else if (lowerObs.includes('search') || lowerObs.includes('plp') || lowerObs.includes('pdp') || lowerObs.includes('lays')) {
    steps = [
      '1. Open Search > PLP > PDP with an active store selected and search for "lays" in the search bar.',
      '2. Select a matching product card on PLP to open the product detail view on PDP.',
      '3. Check whether search results, product titles, prices, and badges render accurately.'
    ];
    detailedDescription = `Search results or product details fail to display accurately across Search > PLP > PDP in ${environment}. Shoppers cannot reliably find or inspect matching products.`;
    expectedResult = 'Search > PLP > PDP should display matching products, accurate pricing, and expected badges for the active store.';
    actualResult = 'Search > PLP > PDP renders incomplete, inaccurate, or empty product results.';
    note3 = 'Compare AI Store vs. Omni Store search behavior, active store ID, and search/catalog API responses.';
  } else if (lowerObs.includes('order')) {
    steps = [
      '1. Sign in with a valid user account and open Order Details for a placed order.',
      '2. Inspect the order status banner, ordered item list, and pricing summary on Order Details.',
      '3. Check whether order state and item details reflect the expected outcome.'
    ];
    detailedDescription = `Order information on Order Details does not match expected state in ${environment}. Shoppers cannot verify accurate order status or item details.`;
    expectedResult = 'Order Details should display accurate order status, item details, and totals.';
    actualResult = 'Order Details displays stale, missing, or inaccurate order information.';
    note3 = 'Verify order fulfillment/cancellation state, account context, and Order Details API responses.';
  }

  if (matchedRule) {
    if (matchedRule.description && String(matchedRule.description).trim()) {
      detailedDescription = String(matchedRule.description).trim();
    } else if (matchedRule.keyword || matchedRule.actualResult) {
      detailedDescription = `${matchedRule.actualResult || resolvedTitle} in ${environment}. Shoppers cannot complete the expected flow cleanly with accurate UI state and data.`;
    }
    if (matchedRule.expectedResult && String(matchedRule.expectedResult).trim()) {
      expectedResult = String(matchedRule.expectedResult).trim();
    }
    if (matchedRule.actualResult && String(matchedRule.actualResult).trim()) {
      actualResult = String(matchedRule.actualResult).trim();
    }
  }

  const normalizedSteps = steps.map((step, idx) => {
    const cleanStep = String(step || '').replace(/^\d+\.\s*/, '').trim();
    return `${idx + 1}. ${cleanStep}`;
  });

  const evidenceItems = Array.isArray(evidenceFiles)
    ? evidenceFiles.map((f) => String(f || '').trim()).filter(Boolean)
    : [];

  const lines = [
    `### Bug: DG WEB & APP(${platformList})- ${resolvedTitle}`,
    '',
    'Build:',
    `- Web: ${builds.web || environment}`,
    `- iOS: ${builds.ios || `Latest ${environment} build`}`,
    `- Android: ${builds.android || `Latest ${environment} build`}`,
    `Environment: ${environment}`,
    `Platforms: ${platformList}`,
    'Test Configuration:',
    `- Store: ${storeLine}`
  ];

  if (resolvedTeam && String(resolvedTeam).trim()) {
    lines.push(`Team: ${String(resolvedTeam).trim()}`);
  }
  if (resolvedAssignee && String(resolvedAssignee).trim()) {
    lines.push(`Assignee: ${String(resolvedAssignee).trim()}`);
  }

  lines.push(
    'Detailed Description:',
    `- ${detailedDescription}`,
    'Steps to Reproduce:',
    ...normalizedSteps,
    'Expected Result:',
    `- ${expectedResult}`,
    'Actual Result:',
    `- ${actualResult}`
  );

  if (includeNotes) {
    lines.push(
      'Notes:',
      '- Note-1: Note which platforms reproduce the issue and whether any platform behaves as expected.',
      '- Note-2: Compare Stage vs. Stage2 and AI Store (9800, 11817, 9822, 21456) vs. Omni Store (6993, 3178, 10300) context.',
      `- Note-3: ${note3}`
    );
  }

  if (evidenceItems.length > 0) {
    lines.push(
      'Evidence:',
      ...evidenceItems.map((fileName) => `- Attached file: ${fileName}`),
      '- Attach screenshots or screen recording showing the issue, active store and account state, and relevant network or console logs.'
    );
  } else {
    lines.push(
      'Evidence:',
      '- Attach screenshots or screen recording showing the issue, active store and account state, and relevant network or console logs.'
    );
  }

  return lines.join('\n');
}

// Health check endpoint
app.get('/health', (_req, res) => {
  const rules = syncBackendMemoryFromDisk();
  res.status(200).json({ status: 'ok', uptime: process.uptime(), rulesCount: rules.length });
});

// Backend memory endpoints
app.get('/api/memory/rules', (_req, res) => {
  const rules = syncBackendMemoryFromDisk();
  res.status(200).json({
    ok: true,
    count: rules.length,
    memoryFile: MEMORY_FILE
  });
});

app.post('/api/memory/rules', (req, res) => {
  try {
    const body = req.body || {};
    if (Array.isArray(body.rules)) {
      let nextList = [...backendMemoryRules];
      body.rules.forEach((r) => {
        nextList = upsertMemoryRule(r, nextList);
      });
      backendMemoryRules = saveBackendMemoryRules(nextList);
    } else {
      backendMemoryRules = saveBackendMemoryRules(upsertMemoryRule(body, backendMemoryRules));
    }
    return res.status(200).json({
      ok: true,
      message: 'Saved successfully',
      count: backendMemoryRules.length
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to save rule in backend memory' });
  }
});

app.delete('/api/memory/rules', (_req, res) => {
  backendMemoryRules = saveBackendMemoryRules([]);
  return res.status(200).json({ ok: true, message: 'Cleared backend memory', count: 0 });
});

// Serve index.html on the root route
app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Generate bug report endpoint
app.post('/api/copilot/generate-bug', async (req, res) => {
  try {
    const body = req.body || {};
    const diskRules = syncBackendMemoryFromDisk();
    const combinedRules = [
      ...diskRules,
      ...backendMemoryRules,
      ...(Array.isArray(body.learnedRules) ? body.learnedRules : [])
    ];
    const matchedRule = findBestRuleMatch(String(body.observation || '').toLowerCase(), combinedRules);
    const apiKey = process.env.OPENAI_API_KEY;

    if (!apiKey || matchedRule) {
      const report = buildFallbackReport(body);
      return res.status(200).json({
        ok: true,
        report,
        source: matchedRule ? 'memory-rule' : 'fallback',
        matchedRuleId: matchedRule?.id || null
      });
    }

    const prompt = [
      'Format a single Dollar General QA bug report cleanly without extra commentary.',
      'Use specific screens (Home Page, Deals, DG Wallet > Rewards, DG Wallet > Cashback, DG Wallet > Coupons, Search > PLP > PDP, Order Details) and named UI components.',
      'Do not copy raw typos or repeat the full platform list in Note-1.',
      `Input: ${JSON.stringify(body)}`
    ].join('\n');

    const aiResp = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
        temperature: 0.2,
        messages: [
          { role: 'system', content: 'You are a precise Dollar General QA bug report formatter.' },
          { role: 'user', content: prompt }
        ]
      })
    });

    const aiData = await aiResp.json().catch(() => ({}));
    const aiText = aiData?.choices?.[0]?.message?.content?.trim();

    if (!aiResp.ok || !aiText) {
      const report = buildFallbackReport(body);
      return res.status(200).json({ ok: true, report, source: 'fallback' });
    }

    return res.status(200).json({ ok: true, report: aiText, source: 'openai' });
  } catch (err) {
    return res.status(200).json({
      ok: true,
      report: buildFallbackReport(req.body || {}),
      source: 'fallback',
      warning: err?.message || 'Fallback report used'
    });
  }
});

// Vision / screenshot analysis endpoint
app.post('/api/vision/analyze', async (req, res) => {
  try {
    const { observation = '', imageName = 'screenshot' } = req.body || {};
    return res.status(200).json({
      ok: true,
      summary: `Captured ${imageName} context${observation ? ` for: ${observation}` : ''}.`
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err?.message || 'Vision analysis failed' });
  }
});

// Jira bug creation endpoint with Bug Environment, TeamName, Assignee, and Labels support
app.post('/api/jira/create-bug', async (req, res) => {
  try {
    const {
      summary = '',
      description = '',
      team = '',
      assignee = '',
      priority = 'P2 (Medium)',
      environment = 'Stage',
      jiraBaseUrl = '',
      jiraProjectKey = 'DSE',
      jiraUsername = '',
      jiraApiToken = ''
    } = req.body || {};

    if (!summary && !description) {
      return res.status(400).json({ ok: false, error: 'Bug summary or description is required.' });
    }

    const resolvedBaseUrl = String(jiraBaseUrl || process.env.JIRA_BASE_URL || '').trim();
    const resolvedUsername = String(jiraUsername || process.env.JIRA_USERNAME || process.env.JIRA_EMAIL || '').trim();
    const resolvedToken = String(jiraApiToken || process.env.JIRA_API_TOKEN || '').trim();
    const resolvedProjectKey = String(jiraProjectKey || 'DSE').trim() || 'DSE';

    if (!resolvedBaseUrl) {
      return res.status(400).json({
        ok: false,
        error: 'Jira Base URL is required to create a real Jira bug (for example, https://dollargeneral.atlassian.net).'
      });
    }

    if (!resolvedUsername || !resolvedToken) {
      return res.status(400).json({
        ok: false,
        error: 'Jira Username / Email and API Key / Token are required to authenticate with Jira.'
      });
    }

    const cleanBase = resolvedBaseUrl.replace(/\/+$/, '');
    const auth = Buffer.from(`${resolvedUsername}:${resolvedToken}`).toString('base64');
    const authHeaders = {
      Authorization: `Basic ${auth}`,
      Accept: 'application/json',
      'Content-Type': 'application/json'
    };

    const buildIssuePayload = (extraFields = {}) => ({
      fields: {
        project: { key: resolvedProjectKey },
        summary,
        issuetype: { name: 'Bug' },
        description: {
          type: 'doc',
          version: 1,
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: description || summary
                }
              ]
            }
          ]
        },
        ...extraFields
      }
    });

    const postIssue = async (payload) => {
      const resp = await fetch(`${cleanBase}/rest/api/3/issue`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(payload)
      });
      const data = await resp.json().catch(() => ({}));
      return { resp, data };
    };

    const extractErrorMessage = (data, status) => {
      const detailMessages = [
        data?.message,
        ...(Array.isArray(data?.errorMessages) ? data.errorMessages : []),
        ...(data?.errors && typeof data.errors === 'object' ? Object.values(data.errors) : [])
      ].filter(Boolean);
      const combinedError = detailMessages.join('; ');
      return {
        combinedError,
        formatted: detailMessages.length > 0
          ? `Jira rejected issue creation (${status}) for ${resolvedProjectKey}: ${combinedError}`
          : `Jira returned HTTP ${status} while creating issue in ${resolvedProjectKey}.`
      };
    };

    const resolveBugEnvironmentFields = async (fieldsList = []) => {
      const candidates = [];
      const envRaw = String(environment || 'Stage').trim();
      const envVariants = Array.from(new Set([
        envRaw,
        envRaw.toUpperCase(),
        envRaw.charAt(0).toUpperCase() + envRaw.slice(1).toLowerCase(),
        envRaw.toLowerCase()
      ])).filter(Boolean);

      try {
        const envField = Array.isArray(fieldsList)
          ? fieldsList.find((f) => String(f?.name || '').trim().toLowerCase() === 'bug environment')
          : null;

        if (envField?.id) {
          let allowedOptions = [];
          try {
            const metaResp = await fetch(
              `${cleanBase}/rest/api/3/issue/createmeta/${encodeURIComponent(resolvedProjectKey)}/issuetypes`,
              { method: 'GET', headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' } }
            );
            const metaData = metaResp.ok ? await metaResp.json().catch(() => ({})) : {};
            const issueTypes = Array.isArray(metaData?.issueTypes) ? metaData.issueTypes : [];
            const bugType = issueTypes.find((t) => String(t?.name || '').toLowerCase() === 'bug');

            if (bugType?.id) {
              const fieldMetaResp = await fetch(
                `${cleanBase}/rest/api/3/issue/createmeta/${encodeURIComponent(resolvedProjectKey)}/issuetypes/${encodeURIComponent(bugType.id)}`,
                { method: 'GET', headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' } }
              );
              const fieldMetaData = fieldMetaResp.ok ? await fieldMetaResp.json().catch(() => ({})) : {};
              const fieldItems = Array.isArray(fieldMetaData?.fields)
                ? fieldMetaData.fields
                : Object.values(fieldMetaData?.fields || {});
              const matchedMeta = fieldItems.find((item) => item?.fieldId === envField.id || item?.key === envField.id);
              if (Array.isArray(matchedMeta?.allowedValues)) {
                allowedOptions = matchedMeta.allowedValues;
              }
            }
          } catch (_metaErr) {
            // Fall back to direct value/id candidates if createmeta is restricted
          }

          for (const variant of envVariants) {
            const matchedOpt = allowedOptions.find(
              (opt) => String(opt?.value || opt?.name || '').toLowerCase() === variant.toLowerCase()
            );
            if (matchedOpt?.id) {
              candidates.push({ [envField.id]: [{ id: String(matchedOpt.id) }] });
              candidates.push({ [envField.id]: { id: String(matchedOpt.id) } });
            }
            candidates.push({ [envField.id]: [{ value: variant }] });
            candidates.push({ [envField.id]: [{ name: variant }] });
            candidates.push({ [envField.id]: { value: variant } });
            candidates.push({ [envField.id]: variant });
          }
        }
      } catch (_fieldErr) {
        // Fall back to common custom field IDs if field lookup fails
      }

      for (const fieldId of ['customfield_10050', 'customfield_10100', 'customfield_10200']) {
        for (const variant of envVariants) {
          candidates.push({ [fieldId]: [{ value: variant }] });
        }
      }

      return candidates;
    };

    // Resolve optional TeamName, Assignee, and Labels safely without blocking issue creation
    const resolveMetadataFields = async (fieldsList = []) => {
      const extra = {};
      const cleanTeam = String(team || '').trim();
      const cleanAssignee = String(assignee || '').trim();

      if (cleanTeam && Array.isArray(fieldsList)) {
        const teamField = fieldsList.find((f) =>
          ['teamname', 'team name', 'team'].includes(String(f?.name || '').trim().toLowerCase()) &&
          String(f?.id || '').startsWith('customfield_')
        );
        if (teamField?.id) {
          const normalizedTeam = cleanTeam.replace(/\s*\([^)]*\)\s*/g, '').trim();
          const candidates = Array.from(new Set([
            normalizedTeam,
            /^dse-/i.test(normalizedTeam) ? normalizedTeam : `DSE-${normalizedTeam}`,
            `DSE-${normalizedTeam.replace(/\s+/g, ' ')}`
          ])).filter(Boolean);

          let matchedOption = null;
          try {
            const metaResp = await fetch(
              `${cleanBase}/rest/api/3/issue/createmeta/${encodeURIComponent(resolvedProjectKey)}/issuetypes`,
              { method: 'GET', headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' } }
            );
            const metaData = metaResp.ok ? await metaResp.json().catch(() => ({})) : {};
            const issueTypes = Array.isArray(metaData?.issueTypes) ? metaData.issueTypes : [];
            const bugType = issueTypes.find((t) => String(t?.name || '').toLowerCase() === 'bug');
            if (bugType?.id) {
              const fieldMetaResp = await fetch(
                `${cleanBase}/rest/api/3/issue/createmeta/${encodeURIComponent(resolvedProjectKey)}/issuetypes/${encodeURIComponent(bugType.id)}`,
                { method: 'GET', headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' } }
              );
              const fieldMetaData = fieldMetaResp.ok ? await fieldMetaResp.json().catch(() => ({})) : {};
              const fieldItems = Array.isArray(fieldMetaData?.fields)
                ? fieldMetaData.fields
                : Object.values(fieldMetaData?.fields || {});
              const matchedMeta = fieldItems.find((item) => item?.fieldId === teamField.id || item?.key === teamField.id);
              const allowed = Array.isArray(matchedMeta?.allowedValues) ? matchedMeta.allowedValues : [];
              matchedOption = allowed.find((opt) => {
                const label = String(opt?.value || opt?.name || '').toLowerCase();
                return candidates.some((c) => label === c.toLowerCase() || label.includes(normalizedTeam.toLowerCase()));
              });
            }
          } catch (_teamMetaErr) {
            matchedOption = null;
          }

          if (matchedOption?.id) {
            extra[teamField.id] = { id: String(matchedOption.id) };
          } else if (matchedOption?.value || matchedOption?.name) {
            extra[teamField.id] = { value: String(matchedOption.value || matchedOption.name) };
          } else {
            extra[teamField.id] = candidates[1] || candidates[0];
          }
        }
      }

      if (cleanAssignee) {
        try {
          const userResp = await fetch(
            `${cleanBase}/rest/api/3/user/search?query=${encodeURIComponent(cleanAssignee)}`,
            { method: 'GET', headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' } }
          );
          const users = userResp.ok ? await userResp.json().catch(() => []) : [];
          const matchedUser = Array.isArray(users)
            ? users.find((u) => String(u?.displayName || '').toLowerCase() === cleanAssignee.toLowerCase()) || users[0]
            : null;
          if (matchedUser?.accountId) {
            extra.assignee = { accountId: matchedUser.accountId };
          }
        } catch (_userErr) {
          // Skip assignee field if user search is restricted
        }
      }

      const defaultLabels = [];
      if (Array.isArray(req.body?.platforms)) {
        const lowerPlats = req.body.platforms.map((p) => String(p).toLowerCase());
        if (lowerPlats.some((p) => p.includes('ios') || p.includes('android') || p.includes('app'))) {
          defaultLabels.push('Feature_Release_E2E_App_Bug');
        }
        if (lowerPlats.some((p) => p.includes('web'))) {
          defaultLabels.push('Feature_Release_E2E_Web_Bug');
        }
      }
      if (Array.isArray(req.body?.labels) && req.body.labels.length > 0) {
        req.body.labels.forEach((lbl) => {
          const cleanLbl = String(lbl || '').trim();
          if (cleanLbl && !defaultLabels.includes(cleanLbl)) defaultLabels.push(cleanLbl);
        });
      }
      if (defaultLabels.length > 0) {
        extra.labels = defaultLabels;
      }

      return extra;
    };

    let allJiraFields = [];
    try {
      const fieldsResp = await fetch(`${cleanBase}/rest/api/3/field`, {
        method: 'GET',
        headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' }
      });
      if (fieldsResp.ok) {
        const parsedFields = await fieldsResp.json().catch(() => []);
        if (Array.isArray(parsedFields)) allJiraFields = parsedFields;
      }
    } catch (_err) {
      allJiraFields = [];
    }

    const metadataFields = await resolveMetadataFields(allJiraFields);

    let { resp: jiraResp, data: jiraData } = await postIssue(buildIssuePayload(metadataFields));
    let errInfo = extractErrorMessage(jiraData, jiraResp.status);

    if (!jiraResp.ok && /bug environment/i.test(errInfo.combinedError)) {
      const envCandidates = await resolveBugEnvironmentFields(allJiraFields);
      for (const extra of envCandidates) {
        const retry = await postIssue(buildIssuePayload({ ...metadataFields, ...extra }));
        jiraResp = retry.resp;
        jiraData = retry.data;
        errInfo = extractErrorMessage(jiraData, jiraResp.status);
        if (jiraResp.ok && jiraData.key) {
          break;
        }
      }
    }

    if (!jiraResp.ok && metadataFields && Object.keys(metadataFields).length > 0) {
      const fallbackMeta = {
        ...(metadataFields.assignee ? { assignee: metadataFields.assignee } : {}),
        ...(metadataFields.labels ? { labels: metadataFields.labels } : {})
      };
      const retryMeta = await postIssue(buildIssuePayload(fallbackMeta));
      if (retryMeta.resp.ok && retryMeta.data?.key) {
        jiraResp = retryMeta.resp;
        jiraData = retryMeta.data;
        errInfo = extractErrorMessage(jiraData, jiraResp.status);
      }
    }

    if (jiraResp.ok && jiraData.key) {
      return res.status(200).json({
        ok: true,
        key: jiraData.key,
        url: `${cleanBase}/browse/${jiraData.key}`,
        team,
        assignee,
        priority
      });
    }

    const isIpAllowlistBlock =
      jiraResp.status === 403 && /ip allowlist|not listed in the ip allowlist/i.test(errInfo.combinedError);

    if (isIpAllowlistBlock) {
      return res.status(200).json({
        ok: true,
        preparedOnly: true,
        ipAllowlistBlocked: true,
        message: `Prepared Jira bug payload for project ${resolvedProjectKey} | Summary: ${summary} (Jira IP allowlist blocked direct API call: ${errInfo.combinedError})`,
        warning: `Jira blocked direct API creation (${jiraResp.status}) for ${resolvedProjectKey}: ${errInfo.combinedError}`,
        payload: {
          projectKey: resolvedProjectKey,
          summary,
          description,
          team,
          assignee,
          priority
        }
      });
    }

    return res.status(jiraResp.status >= 400 ? jiraResp.status : 502).json({
      ok: false,
      error: errInfo.formatted
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err?.message || 'Failed to connect to Jira REST API'
    });
  }
});

// Start server with error handling
app.listen(PORT, () => {
  console.log(`DG QA Bug Studio server running on http://localhost:${PORT}`);
});