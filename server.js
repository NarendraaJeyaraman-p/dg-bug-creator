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

// Parse JSON and URL-encoded request bodies
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// Serve static files (including index.html) from the project root
app.use(express.static(__dirname));

// Load persisted backend memory rules from disk with safe fallback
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

// Persist backend memory rules to disk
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

// Refresh in-memory rules from disk if learned_rules_memory.json was edited or replaced externally
function syncBackendMemoryFromDisk() {
  const diskRules = loadBackendMemoryRules();
  if (diskRules.length > 0 || backendMemoryRules.length === 0) {
    backendMemoryRules = diskRules;
  }
  return backendMemoryRules;
}

function hasArrowFlow(text) {
  return /\s*(?:->|→|=>)\s*/.test(String(text || ''));
}

function formatArrowSegmentToStep(segment, index) {
  const clean = String(segment || '').replace(/\s+/g, ' ').trim();
  const lower = clean.toLowerCase();
  if (!clean) return null;

  if (lower === 'login' || lower === 'sign in') {
    return `${index}. Sign in with a registered user account.`;
  }
  if (lower === 'deals' || lower === 'deals page') {
    return `${index}. Navigate to the Deals page.`;
  }
  if (lower === 'rewards' || lower === 'rewards section') {
    return `${index}. Open the Rewards section on the Deals page.`;
  }
  if (lower === 'clip the reward' || lower === 'clip reward') {
    return `${index}. Clip the eligible reward offer.`;
  }
  if (lower === 'wallet' || lower === 'dg wallet') {
    return `${index}. Navigate to Wallet.`;
  }
  if (lower === 'observe' || lower === 'verify') {
    return `${index}. Observe the displayed rewards state, status, and balance in Wallet.`;
  }
  if (/^clip\b/i.test(clean)) {
    return `${index}. ${clean.charAt(0).toUpperCase() + clean.slice(1)} and verify the clipped state.`;
  }
  if (/^observe\b/i.test(clean)) {
    return `${index}. ${clean.charAt(0).toUpperCase() + clean.slice(1)} the screen UI state and displayed data.`;
  }
  return `${index}. Navigate to ${clean} and inspect the displayed UI state.`;
}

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

// Merge incoming rules with backend memory and return a single deduplicated list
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

// Score and match incoming observation text against learned rules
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

    if (kw && input.includes(kw)) score += 14;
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

function detectWalletBucket(lowerObs) {
  if (lowerObs.includes('reward') || lowerObs.includes('jfy')) return 'rewards';
  if (lowerObs.includes('coupon')) return 'coupons';
  if (lowerObs.includes('cashback')) return 'cashback';
  return null;
}

function inputLooksBrief(text) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  return words.length <= 6;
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
  optionalNote = '',
  evidenceFiles = [],
  screenshotFiles = []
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
  const storeLine = storeType && !storeType.toLowerCase().startsWith('auto')
    ? `${storeType} (AI Store: 9800, 11817, 9822, 21456 vs. Omni Store: 6993, 3178, 10300)`
    : 'Specify active store ID and AI Store (9800, 11817, 9822, 21456) vs. Omni Store (6993, 3178, 10300) context';

  const matchedRule = findBestRuleMatch(lowerObs, combinedRules);

  let resolvedTitle = titleText;
  let resolvedTeam = team;
  let resolvedAssignee = assignee;

  if (matchedRule) {
    if (matchedRule.team && !resolvedTeam) resolvedTeam = matchedRule.team;
    if (matchedRule.assignee && !resolvedAssignee) resolvedAssignee = matchedRule.assignee;
    const ruleScreen = String(matchedRule.screen || '').trim();
    if (
      ruleScreen &&
      !hasArrowFlow(ruleScreen) &&
      !lowerObs.includes(ruleScreen.toLowerCase()) &&
      !inputLooksBrief(observation)
    ) {
      resolvedTitle = `${titleText} on ${ruleScreen}`;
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
    detailedDescription = String(matchedRule.description || '').trim() ||
      `${resolvedTitle} in ${environment}. Shoppers cannot complete the expected flow cleanly with accurate UI state and data.`;
    expectedResult = String(matchedRule.expectedResult || '').trim() || expectedResult;
    actualResult = String(matchedRule.actualResult || '').trim() || actualResult;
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

  const cleanNote = String(optionalNote || '').trim();
  const evidenceItems = Array.from(new Set([
    ...(Array.isArray(evidenceFiles) ? evidenceFiles : []),
    ...(Array.isArray(screenshotFiles) ? screenshotFiles : [])
  ]))
    .map((f) => String(f || '').trim())
    .filter(Boolean);

  const lines = [
    '- **Build:**',
    `  - Web: ${builds.web || environment}`,
    `  - iOS: ${builds.ios || `Latest ${environment} build`}`,
    `  - Android: ${builds.android || `Latest ${environment} build`}`,
    `- **Environment:** ${environment}`,
    '- **Detailed Description:**',
    `  - ${detailedDescription}`,
    '- **Steps to Reproduce:**',
    ...normalizedSteps.map((step) => `  ${step}`),
    '- **Expected Result:**',
    `  - ${expectedResult}`,
    '- **Actual Result:**',
    `  - ${actualResult}`
  ];

  if (includeNotes || cleanNote) {
    lines.push('- **Notes:**');
    if (cleanNote) {
      lines.push(`  - **Note:** ${cleanNote}`);
    }
    if (includeNotes) {
      lines.push(
        '  - **Note-1:** Note which platforms reproduce the issue and whether any platform behaves as expected.',
        '  - **Note-2:** Compare Stage vs. Stage2 and AI Store (9800, 11817, 9822, 21456) vs. Omni Store (6993, 3178, 10300) context.',
        `  - **Note-3:** ${note3}`
      );
    }
  }

  if (evidenceItems.length > 0) {
    lines.push(
      '- **Evidence:**',
      `  - Attached files: ${evidenceItems.join(', ')}`
    );
  } else {
    lines.push(
      '- **Evidence:**',
      '  - Attach screenshots or screen recording showing the issue, active store and account state, and relevant network or console logs.'
    );
  }

  return lines.join('\n');
}

// Parse multipart/form-data files without requiring external dependencies
function parseMultipartRequest(req) {
  return new Promise((resolve, reject) => {
    const contentType = String(req.headers['content-type'] || '');
    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      resolve({ fields: req.body || {}, files: [] });
      return;
    }

    const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
    const boundary = boundaryMatch ? (boundaryMatch[1] || boundaryMatch[2] || '').trim() : '';
    if (!boundary) {
      reject(new Error('Missing multipart boundary'));
      return;
    }

    const chunks = [];
    req.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    req.on('end', () => {
      try {
        const buffer = Buffer.concat(chunks);
        const delimiter = Buffer.from(`--${boundary}`);
        const fields = {};
        const files = [];

        let start = buffer.indexOf(delimiter);
        while (start !== -1) {
          start += delimiter.length;
          if (buffer.slice(start, start + 2).toString('utf8') === '--') {
            break;
          }
          if (buffer.slice(start, start + 2).toString('utf8') === '\r\n') {
            start += 2;
          }

          const nextBoundary = buffer.indexOf(delimiter, start);
          if (nextBoundary === -1) break;

          let partEnd = nextBoundary;
          if (buffer.slice(partEnd - 2, partEnd).toString('utf8') === '\r\n') {
            partEnd -= 2;
          }

          const partBuf = buffer.slice(start, partEnd);
          const headerEnd = partBuf.indexOf(Buffer.from('\r\n\r\n'));
          if (headerEnd !== -1) {
            const rawHeaders = partBuf.slice(0, headerEnd).toString('utf8');
            const bodyBuf = partBuf.slice(headerEnd + 4);
            const dispositionMatch = rawHeaders.match(/content-disposition:[^\r\n]*/i);
            const disposition = dispositionMatch ? dispositionMatch[0] : '';
            const nameMatch = disposition.match(/\bname="([^"]+)"/i);
            const filenameMatch = disposition.match(/\bfilename="([^"]*)"/i);
            const fieldName = nameMatch ? nameMatch[1] : '';

            if (filenameMatch && filenameMatch[1]) {
              const mimeMatch = rawHeaders.match(/content-type:\s*([^\r\n;]+)/i);
              files.push({
                fieldName,
                filename: path.basename(filenameMatch[1]),
                mimeType: mimeMatch ? mimeMatch[1].trim() : 'application/octet-stream',
                buffer: bodyBuf
              });
            } else if (fieldName) {
              fields[fieldName] = bodyBuf.toString('utf8');
            }
          }

          start = nextBoundary;
        }

        resolve({ fields, files });
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

// Fetch Jira field metadata so custom fields like Bug Environment and TeamName can be matched dynamically
async function fetchJiraFields(cleanBase, auth) {
  try {
    const resp = await fetch(`${cleanBase}/rest/api/3/field`, {
      method: 'GET',
      headers: {
        Authorization: `Basic ${auth}`,
        Accept: 'application/json'
      }
    });
    if (!resp.ok) return [];
    const data = await resp.json().catch(() => []);
    return Array.isArray(data) ? data : [];
  } catch (_err) {
    return [];
  }
}

// Resolve Jira user accountId by display name or email
async function resolveJiraAssigneeField(cleanBase, auth, assigneeInput) {
  const cleanName = String(assigneeInput || '').trim();
  if (!cleanName) return null;

  try {
    const query = encodeURIComponent(cleanName);
    const resp = await fetch(`${cleanBase}/rest/api/3/user/search?query=${query}`, {
      method: 'GET',
      headers: {
        Authorization: `Basic ${auth}`,
        Accept: 'application/json'
      }
    });
    if (!resp.ok) return null;
    const users = await resp.json().catch(() => []);
    if (!Array.isArray(users) || users.length === 0) return null;

    const lower = cleanName.toLowerCase();
    const exactMatch = users.find((u) => {
      const display = String(u.displayName || '').toLowerCase();
      const email = String(u.emailAddress || '').toLowerCase();
      return display === lower || email === lower;
    });
    const chosen = exactMatch || users[0];
    return chosen?.accountId ? { accountId: chosen.accountId } : null;
  } catch (_err) {
    return null;
  }
}

// Build candidate field sets for Bug Environment and TeamName
function buildFieldCandidates(fieldsMeta, { environment, team }) {
  const envFields = fieldsMeta.filter((f) =>
    /bug\s*environment/i.test(String(f.name || ''))
  );
  const teamField = fieldsMeta.find((f) =>
    /^(team\s*name|teamname|team)$/i.test(String(f.name || '').trim())
  );

  const envUpper = String(environment || 'Stage').trim().toUpperCase();
  const envTitle = String(environment || 'Stage').trim();
  const teamClean = String(team || '').trim();

  const candidates = [];

  for (const envField of envFields) {
    if (!envField?.id) continue;
    candidates.push({
      label: `${envField.id} array { value: ${envUpper} }`,
      fields: {
        [envField.id]: [{ value: envUpper }]
      }
    });
    candidates.push({
      label: `${envField.id} array { value: ${envTitle} }`,
      fields: {
        [envField.id]: [{ value: envTitle }]
      }
    });
    candidates.push({
      label: `${envField.id} object { value: ${envUpper} }`,
      fields: {
        [envField.id]: { value: envUpper }
      }
    });
    candidates.push({
      label: `${envField.id} object { value: ${envTitle} }`,
      fields: {
        [envField.id]: { value: envTitle }
      }
    });
    candidates.push({
      label: `${envField.id} string ${envUpper}`,
      fields: {
        [envField.id]: envUpper
      }
    });
    candidates.push({
      label: `${envField.id} string ${envTitle}`,
      fields: {
        [envField.id]: envTitle
      }
    });
  }

  if (teamField?.id && teamClean) {
    const teamShort = teamClean.replace(/\s*\([^)]*\)\s*/g, '').trim();
    const teamSlug = teamClean
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    candidates.push({
      label: `${teamField.id} { value: ${teamClean} }`,
      fields: {
        [teamField.id]: { value: teamClean }
      }
    });
    candidates.push({
      label: `${teamField.id} { name: ${teamClean} }`,
      fields: {
        [teamField.id]: { name: teamClean }
      }
    });
    candidates.push({
      label: `${teamField.id} { id: ${teamClean} }`,
      fields: {
        [teamField.id]: { id: teamClean }
      }
    });
    if (teamShort && teamShort !== teamClean) {
      candidates.push({
        label: `${teamField.id} { value: ${teamShort} }`,
        fields: {
          [teamField.id]: { value: teamShort }
        }
      });
      candidates.push({
        label: `${teamField.id} { name: ${teamShort} }`,
        fields: {
          [teamField.id]: { name: teamShort }
        }
      });
    }
    if (teamSlug) {
      candidates.push({
        label: `${teamField.id} { value: ${teamSlug} }`,
        fields: {
          [teamField.id]: { value: teamSlug }
        }
      });
    }
  }

  return candidates;
}

// Build clean Jira labels from selected platforms and environment
function buildIssueLabels(platforms = [], environment = 'Stage') {
  const labels = [];
  const platArr = Array.isArray(platforms) ? platforms : [];
  platArr.forEach((p) => {
    const lower = String(p || '').toLowerCase().trim();
    if (lower === 'web') labels.push('DG_Web', 'Web');
    else if (lower === 'ios') labels.push('DG_iOS', 'iOS');
    else if (lower === 'android') labels.push('DG_Android', 'Android');
    else if (lower === 'api') labels.push('DG_API', 'API');
    else if (lower) labels.push(String(p).trim().replace(/\s+/g, '_'));
  });
  const envClean = String(environment || '').trim().replace(/\s+/g, '_');
  if (envClean) {
    labels.push(`Env_${envClean}`);
  }
  return Array.from(new Set(labels));
}

// Upload screenshot or evidence buffers directly to a created Jira issue
async function uploadAttachmentsToJiraIssue({
  cleanBase,
  auth,
  issueKey,
  files = []
}) {
  const uploaded = [];
  const errors = [];

  for (const file of files) {
    if (!file || !file.buffer || file.buffer.length === 0) continue;

    const boundary = `----DGQAFormBoundary${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
    const safeFilename = String(file.filename || 'screenshot.png').replace(/"/g, '_');
    const mimeType = file.mimeType || 'image/png';

    const preamble = Buffer.from(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="${safeFilename}"\r\n` +
      `Content-Type: ${mimeType}\r\n\r\n`,
      'utf8'
    );
    const epilogue = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
    const multipartBody = Buffer.concat([preamble, file.buffer, epilogue]);

    const attachResp = await fetch(
      `${cleanBase}/rest/api/3/issue/${encodeURIComponent(issueKey)}/attachments`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          Accept: 'application/json',
          'X-Atlassian-Token': 'no-check',
          'Content-Type': `multipart/form-data; boundary=${boundary}`
        },
        body: multipartBody
      }
    );

    if (attachResp.ok) {
      const attachData = await attachResp.json().catch(() => []);
      const firstItem = Array.isArray(attachData) ? attachData[0] : attachData;
      uploaded.push(firstItem?.filename || safeFilename);
    } else {
      const errText = await attachResp.text().catch(() => '');
      errors.push(`${safeFilename} (HTTP ${attachResp.status}${errText ? `: ${errText.slice(0, 120)}` : ''})`);
    }
  }

  return { uploaded, errors };
}

// Health check endpoint
app.get('/health', (_req, res) => {
  const rules = syncBackendMemoryFromDisk();
  res.status(200).json({ status: 'ok', uptime: process.uptime(), rulesCount: rules.length });
});

// Backend memory status endpoint
app.get('/api/memory/rules', (_req, res) => {
  const rules = syncBackendMemoryFromDisk();
  res.status(200).json({
    ok: true,
    count: rules.length,
    memoryFile: MEMORY_FILE
  });
});

// Save new or updated rule(s) to backend memory and disk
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

// Clear backend memory rules
app.delete('/api/memory/rules', (_req, res) => {
  backendMemoryRules = saveBackendMemoryRules([]);
  return res.status(200).json({ ok: true, message: 'Cleared backend memory', count: 0 });
});

// Serve index.html on the root route
app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Generate bug report endpoint (uses learned_rules_memory.json first, and uses OpenAI only if no learned rule matches)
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

// Jira bug creation endpoint with Bug Environment retries, Assignee lookup, and Screenshot attachment upload
app.post('/api/jira/create-bug', async (req, res) => {
  try {
    const { fields: parsedFields, files: uploadedFiles } = await parseMultipartRequest(req);
    let parsedPlatforms = parsedFields.platforms;
    if (typeof parsedPlatforms === 'string') {
      try {
        parsedPlatforms = JSON.parse(parsedPlatforms);
      } catch (_platErr) {
        parsedPlatforms = parsedPlatforms.split(',').map((s) => s.trim()).filter(Boolean);
      }
    }

    const {
      summary = '',
      description = '',
      team = '',
      assignee = '',
      priority = 'P2 (Medium)',
      environment = 'Stage',
      includeNotes = 'false',
      optionalNote = '',
      parentKey = '',
      affectedVersion = '',
      jiraBaseUrl = '',
      jiraProjectKey = 'DSE',
      jiraUsername = '',
      jiraApiToken = ''
    } = { ...parsedFields, platforms: parsedPlatforms };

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

    let finalDescriptionText = String(description || summary || '').trim();
    const shouldIncludeNotes = String(includeNotes).toLowerCase() === 'true' || includeNotes === true;
    const cleanOptionalNote = String(optionalNote || '').trim();
    if (finalDescriptionText && (shouldIncludeNotes || cleanOptionalNote) && !/\*\s*\*\*Notes:\*\*/i.test(finalDescriptionText)) {
      const noteBlock = ['- **Notes:**'];
      if (cleanOptionalNote) noteBlock.push(`  - **Note:** ${cleanOptionalNote}`);
      if (shouldIncludeNotes) {
        noteBlock.push(
          '  - **Note-1:** Note which platforms reproduce the issue and whether any platform behaves as expected.',
          '  - **Note-2:** Compare Stage vs. Stage2 and AI Store (9800, 11817, 9822, 21456) vs. Omni Store (6993, 3178, 10300) context.',
          '  - **Note-3:** Check signed-in vs. guest state, active store context, and relevant network or console responses.'
        );
      }
      finalDescriptionText = `${finalDescriptionText}\n${noteBlock.join('\n')}`;
    }

    const labels = buildIssueLabels(parsedPlatforms, environment);
    const cleanParentKey = String(parentKey || '').trim();
    const cleanAffectedVersion = String(affectedVersion || '').trim();

    const baseFields = {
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
                text: finalDescriptionText
              }
            ]
          }
        ]
      }
    };

    if (labels.length > 0) {
      baseFields.labels = labels;
    }
    if (cleanParentKey) {
      baseFields.parent = { key: cleanParentKey };
    }
    if (cleanAffectedVersion) {
      baseFields.versions = [{ name: cleanAffectedVersion }];
    }

    const assigneeField = await resolveJiraAssigneeField(cleanBase, auth, assignee);
    if (assigneeField) {
      baseFields.assignee = assigneeField;
    }

    const fieldsMeta = await fetchJiraFields(cleanBase, auth);
    const candidates = buildFieldCandidates(fieldsMeta, { environment, team });
    const envOnlyFieldSets = candidates
      .filter((item) => !/team/i.test(item.label))
      .map((item) => item.fields);

    const payloadsToTry = [
      {
        fields: {
          ...baseFields,
          ...candidates.reduce((acc, item) => ({ ...acc, ...item.fields }), {})
        }
      },
      ...envOnlyFieldSets.map((envFields) => ({
        fields: {
          ...baseFields,
          ...envFields
        }
      })),
      {
        fields: baseFields
      }
    ];

    let jiraResp = null;
    let jiraData = {};

    for (const payload of payloadsToTry) {
      jiraResp = await fetch(`${cleanBase}/rest/api/3/issue`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });
      jiraData = await jiraResp.json().catch(() => ({}));
      if (jiraResp.ok && jiraData.key) {
        break;
      }
    }

    if (jiraResp && jiraResp.ok && jiraData.key) {
      const screenshotFiles = (uploadedFiles || []).filter(
        (f) => f.fieldName === 'screenshots' || f.fieldName === 'file' || f.fieldName === 'evidence'
      );
      let attachmentSummary = { uploaded: [], errors: [] };
      if (screenshotFiles.length > 0) {
        attachmentSummary = await uploadAttachmentsToJiraIssue({
          cleanBase,
          auth,
          issueKey: jiraData.key,
          files: screenshotFiles
        });
      }

      return res.status(200).json({
        ok: true,
        key: jiraData.key,
        url: `${cleanBase}/browse/${jiraData.key}`,
        team,
        assignee,
        labels,
        parentKey: cleanParentKey || null,
        affectedVersion: cleanAffectedVersion || null,
        priority,
        attachments: attachmentSummary.uploaded,
        attachmentErrors: attachmentSummary.errors
      });
    }

    const statusCode = jiraResp ? jiraResp.status : 502;
    const detailMessages = [
      jiraData.message,
      ...(Array.isArray(jiraData.errorMessages) ? jiraData.errorMessages : []),
      ...(jiraData.errors && typeof jiraData.errors === 'object' ? Object.values(jiraData.errors) : [])
    ].filter(Boolean);

    const combinedError = detailMessages.join('; ');
    const isIpAllowlistBlock =
      statusCode === 403 && /ip allowlist|not listed in the ip allowlist/i.test(combinedError);

    if (isIpAllowlistBlock) {
      return res.status(200).json({
        ok: true,
        preparedOnly: true,
        ipAllowlistBlocked: true,
        message: `Prepared Jira bug payload for project ${resolvedProjectKey} | Summary: ${summary} (Jira IP allowlist blocked direct API call: ${combinedError})`,
        warning: `Jira blocked direct API creation (${statusCode}) for ${resolvedProjectKey}: ${combinedError}`,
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

    return res.status(statusCode >= 400 ? statusCode : 502).json({
      ok: false,
      error: detailMessages.length > 0
        ? `Jira rejected issue creation (${statusCode}) for ${resolvedProjectKey}: ${combinedError}`
        : `Jira returned HTTP ${statusCode} while creating issue in ${resolvedProjectKey}.`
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