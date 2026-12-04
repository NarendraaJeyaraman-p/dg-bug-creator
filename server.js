import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// Resolve __dirname in ES module scope
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MEMORY_FILE = path.join(__dirname, 'learned_rules_memory.json');
const INDEX_FILE = path.join(__dirname, 'index.html');

// Seed rules representing previously trained Dollar General QA flows so they are never lost
const SEED_TRAINED_RULES = [
  {
    id: 'seed_rule_wallet_coupons_01',
    keyword: 'coupons not loading in wallet',
    flow: 'LOGIN->Deals->Clip Coupon->Wallet->Clipped Coupons->observe',
    screen: 'DG Wallet > Coupons',
    steps: [
      '1. Complete LOGIN.',
      '2. Navigate to Deals.',
      '3. Navigate to Clip Coupon.',
      '4. Navigate to Wallet.',
      '5. Navigate to Clipped Coupons.',
      '6. Observe clipped coupon.'
    ],
    description: 'Clipped coupons are not loading under DG Wallet > Coupons in Stage. Shoppers cannot view or apply clipped coupons in their wallet.',
    expectedResult: 'A coupon clipped on Deals should appear in Wallet with accurate status and count.',
    actualResult: 'Clipped coupon is shown on Deals page but missing in Wallet.',
    team: 'Ecomm Experience & Loyalty (Agilitee)',
    assignee: 'Peter Talpey'
  },
  {
    id: 'seed_rule_coupon_search_error_02',
    keyword: 'coupon search shows error processing popup for every keyword',
    flow: 'LOGIN->Deals->Coupon Search->Search lays->observe',
    screen: 'Deals > Coupon Search',
    steps: [
      '1. Complete LOGIN.',
      '2. Navigate to Deals.',
      '3. Navigate to Coupon Search.',
      '4. Navigate to Search \'lays\'.',
      '5. Observe popup message.'
    ],
    description: 'Coupon search displays an Error Processing popup across keywords instead of returning matching coupons.',
    expectedResult: 'Coupon search should process keywords and display matching coupons without Error Processing popup.',
    actualResult: 'Coupon search shows Error Processing popup for every keyword.',
    team: 'Ecomm Experience & Loyalty (Agilitee)',
    assignee: 'Peter Talpey'
  },
  {
    id: 'seed_rule_cart_processing_error_03',
    keyword: 'processing error comes if i click on cart page',
    flow: 'LOGIN->Search->PLP->Cart->observe',
    screen: 'Cart',
    steps: [
      '1. Sign in with a valid user account and add an item to the cart.',
      '2. Click on the Cart icon to open the Cart page.',
      '3. Observe whether the Cart page loads items or displays a processing error.'
    ],
    description: 'A processing error occurs when navigating to the Cart page. Shoppers cannot review cart items or proceed toward checkout.',
    expectedResult: 'Clicking the Cart page should open the shopper cart and display added items and totals without error.',
    actualResult: 'Processing error appears when opening the Cart page.',
    team: 'Ecomm Pre+Post Purchase',
    assignee: 'Neha Karani'
  },
  {
    id: 'seed_rule_wallet_rewards_04',
    keyword: 'rewards not available in dg wallet rewards',
    flow: 'LOGIN->Deals->Rewards->clip the reward->Wallet->observe',
    screen: 'DG Wallet > Rewards',
    steps: [
      '1. Sign in with a valid user account.',
      '2. Navigate to the Deals page.',
      '3. Open the Rewards section on the Deals page.',
      '4. Clip the eligible reward offer.',
      '5. Navigate to Wallet.',
      '6. Observe the displayed rewards state, status, and balance in Wallet.'
    ],
    description: 'Rewards are not available or accurately reflected under DG Wallet > Rewards.',
    expectedResult: 'Available rewards and progress should render accurately under DG Wallet > Rewards.',
    actualResult: 'Rewards are not available under DG Wallet > Rewards.',
    team: 'Ecomm Experience & Loyalty (Agilitee)',
    assignee: 'Peter Talpey'
  },
  {
    id: 'seed_rule_wallet_cashback_05',
    keyword: 'cashback not available in dg wallet cashback',
    flow: 'LOGIN->Deals->Cashback->clip cashback->Wallet->observe',
    screen: 'DG Wallet > Cashback',
    steps: [
      '1. Sign in with a valid user account.',
      '2. Navigate to Deals and open Cashback offers.',
      '3. Clip an eligible cashback offer and open Wallet.',
      '4. Observe cashback items and balance in Wallet.'
    ],
    description: 'Clipped cashback is not available or accurate under DG Wallet > Cashback.',
    expectedResult: 'Clipped cashback offers and balance should display accurately in DG Wallet > Cashback.',
    actualResult: 'Clipped cashback is missing or inaccurate in DG Wallet > Cashback.',
    team: 'Ecomm Experience & Loyalty (Agilitee)',
    assignee: 'Peter Talpey'
  },
  {
    id: 'seed_rule_account_password_06',
    keyword: 'change password fails on my info screen',
    flow: 'LOGIN->My Info->Change Password->observe',
    screen: 'My Info',
    steps: [
      '1. Sign in with a valid user account and open My Info.',
      '2. Open Change Password, enter current and new password values, and submit.',
      '3. Observe whether the password updates or fails with an error.'
    ],
    description: 'Password change fails on the My Info screen.',
    expectedResult: 'Password should update cleanly on My Info and allow sign-in with the new password.',
    actualResult: 'Changing password fails on My Info.',
    team: 'Customer Data Management',
    assignee: 'Garrett'
  }
];

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

// Load persisted backend memory rules from disk with safe fallback
function loadBackendMemoryRules() {
  try {
    if (!fs.existsSync(MEMORY_FILE)) {
      return [...SEED_TRAINED_RULES];
    }
    const raw = fs.readFileSync(MEMORY_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : [];
    return list.length > 0 ? list : [...SEED_TRAINED_RULES];
  } catch (err) {
    console.warn('Unable to read backend memory file:', err?.message || err);
    return [...SEED_TRAINED_RULES];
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
  if (diskRules.length > 0) {
    backendMemoryRules = diskRules;
  } else if (backendMemoryRules.length === 0) {
    backendMemoryRules = [...SEED_TRAINED_RULES];
  }
  return backendMemoryRules;
}

// Automatically map team and assignee from issue text when user leaves them blank
function inferTeamAndAssigneeFromIssue(text = '', teamInput = '', assigneeInput = '') {
  const explicitTeam = String(teamInput || '').trim();
  const explicitAssignee = String(assigneeInput || '').trim();
  if (explicitTeam && explicitAssignee) {
    return { team: explicitTeam, assignee: explicitAssignee };
  }

  const lower = String(text || '').toLowerCase();
  let inferredTeam = explicitTeam;
  let inferredAssignee = explicitAssignee;

  if (
    lower.includes('password') ||
    lower.includes('account') ||
    lower.includes('my info') ||
    lower.includes('profile') ||
    lower.includes('neptune')
  ) {
    inferredTeam = inferredTeam || 'Customer Data Management';
    inferredAssignee = inferredAssignee || 'Garrett';
  } else if (
    lower.includes('cart') ||
    lower.includes('checkout') ||
    lower.includes('order') ||
    lower.includes('plp') ||
    lower.includes('pdp') ||
    lower.includes('search') ||
    lower.includes('buy it again')
  ) {
    inferredTeam = inferredTeam || 'Ecomm Pre+Post Purchase';
    inferredAssignee = inferredAssignee || 'Neha Karani';
  } else if (
    lower.includes('coupon') ||
    lower.includes('deal') ||
    lower.includes('wallet') ||
    lower.includes('reward') ||
    lower.includes('cashback') ||
    lower.includes('promo')
  ) {
    inferredTeam = inferredTeam || 'Ecomm Experience & Loyalty (Agilitee)';
    inferredAssignee = inferredAssignee || 'Peter Talpey';
  } else {
    inferredTeam = inferredTeam || 'Ecomm Experience & Loyalty (Agilitee)';
    inferredAssignee = inferredAssignee || 'Peter Talpey';
  }

  return { team: inferredTeam, assignee: inferredAssignee };
}

function hasArrowFlow(text) {
  return /(?:->|→|=>)/.test(String(text || ''));
}

function parseArrowFlow(flowText) {
  return String(flowText || '')
    .split(/(?:->|→|=>)/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// Score and match incoming observation text against learned rules
function findBestRuleMatch(lowerText, combinedRules = []) {
  const input = String(lowerText || '').toLowerCase().trim();
  if (!input || !Array.isArray(combinedRules) || combinedRules.length === 0) {
    return null;
  }

  const normalizedInput = input.replace(/\[[^\]]*\]/g, ' ');
  const rawTokens = normalizedInput
    .split(/[^a-z0-9>]+/)
    .map((t) => t.trim())
    .filter(
      (t) =>
        t.length > 2 &&
        !['the', 'and', 'for', 'with', 'from', 'into', 'not', 'are', 'is', 'comes', 'click', 'page', 'error', 'shows', 'every', 'keyword'].includes(t)
    );

  let bestRule = null;
  let bestScore = 0;

  for (const rule of combinedRules) {
    if (!rule) continue;
    let score = 0;

    const kw = String(rule.keyword || '').replace(/\[[^\]]*\]/g, '').toLowerCase().trim();
    const screen = String(rule.screen || '').toLowerCase().trim();
    const flow = String(rule.flow || '').toLowerCase().trim();

    if (kw && (input.includes(kw) || kw.includes(input))) score += 16;
    if (screen && !hasArrowFlow(screen) && input.includes(screen)) score += 10;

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

    for (const token of rawTokens) {
      if (corpusText.includes(token)) {
        const isDomainTerm = [
          'wallet',
          'reward',
          'rewards',
          'cashback',
          'coupon',
          'coupons',
          'deals',
          'carousel',
          'banner',
          'badge',
          'search',
          'plp',
          'pdp',
          'order',
          'password',
          'login',
          'clip',
          'clipped',
          'observe',
          'cart'
        ].includes(token);
        score += isDomainTerm ? 4 : 1;
      }
    }

    if (Array.isArray(rule.steps) && rule.steps.length > 0) score += 2;
    if (rule.description || rule.expectedResult || rule.actualResult) score += 2;

    if (score > bestScore) {
      bestScore = score;
      bestRule = rule;
    }
  }

  return bestScore >= 6 ? bestRule : null;
}

// Call Gemini API (or OpenAI if configured) when no learned rule matches
async function generateBugWithAiModel(body = {}) {
  const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  const environment = body.environment || 'Stage';
  const mapped = inferTeamAndAssigneeFromIssue(body.observation || '', body.team, body.assignee);

  const prompt = [
    'You are a Dollar General (DG) QA bug formatter. Output ONLY the formatted bug report.',
    'Use ONLY these sections in order:',
    '- **Build:** (Web, iOS, Android)',
    `- **Environment:** ${environment}`,
    '- **Detailed Description:**',
    '- **Steps to Reproduce:** (numbered steps 1, 2, 3...)',
    '- **Expected Result:**',
    '- **Actual Result:**',
    '- **Evidence:**',
    'Do not include any extra commentary outside the report.',
    `Context: ${JSON.stringify({ ...body, team: mapped.team, assignee: mapped.assignee })}`
  ].join('\n');

  if (geminiKey) {
    const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    const gemResp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.2 }
        })
      }
    );
    const gemData = await gemResp.json().catch(() => ({}));
    const gemText = gemData?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (gemResp.ok && gemText) {
      return { report: gemText, source: 'gemini', team: mapped.team, assignee: mapped.assignee };
    }
  }

  if (openaiKey) {
    const aiResp = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${openaiKey}`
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
    if (aiResp.ok && aiText) {
      return { report: aiText, source: 'openai', team: mapped.team, assignee: mapped.assignee };
    }
  }

  return null;
}

function detectWalletBucket(lowerObs) {
  if (/\bcash\s*back\b|\bcashback\b/.test(lowerObs)) return 'cashback';
  if (/\breward(s)?\b/.test(lowerObs)) return 'rewards';
  if (/\bcoupon(s)?\b/.test(lowerObs)) return 'coupons';
  return 'coupons';
}

function buildFlowSteps(flowSegments, context = {}) {
  const {
    screenTarget = 'Deals',
    walletBucket = 'coupons',
    storeLabel = 'active store'
  } = context;

  const walletScreenName =
    walletBucket === 'rewards'
      ? 'DG Wallet > Rewards'
      : walletBucket === 'cashback'
        ? 'DG Wallet > Cashback'
        : 'DG Wallet > Coupons';

  return flowSegments.map((seg, idx) => {
    const stepNum = idx + 1;
    const s = seg.trim();
    const low = s.toLowerCase();

    if (/^login$/i.test(s)) {
      return `${stepNum}. Sign in with a valid user account and confirm active store context (${storeLabel}).`;
    }
    if (/^deals$/i.test(s)) {
      return `${stepNum}. Navigate to the Deals page.`;
    }
    if (/^wallet$/i.test(s)) {
      return `${stepNum}. Navigate to ${walletScreenName}.`;
    }
    if (/^observe$/i.test(s)) {
      return `${stepNum}. Observe the UI display, item state, and behavior on ${screenTarget}.`;
    }
    if (/clip.*reward/i.test(low)) {
      return `${stepNum}. Clip the eligible reward offer on Deals.`;
    }
    if (/clip.*cashback/i.test(low)) {
      return `${stepNum}. Clip the eligible cashback offer on Deals.`;
    }
    if (/clip.*coupon|clip/i.test(low)) {
      return `${stepNum}. Clip the eligible offer on Deals.`;
    }
    if (/^rewards$/i.test(low)) {
      return `${stepNum}. Open the Rewards section on Deals.`;
    }
    if (/^cashback$/i.test(low)) {
      return `${stepNum}. Open the Cashback section on Deals.`;
    }
    if (/^home(\s*page)?$/i.test(low)) {
      return `${stepNum}. Navigate to Home Page.`;
    }
    if (/^search$/i.test(low)) {
      return `${stepNum}. Open Search and enter a query (such as "lays").`;
    }
    if (/^plp$/i.test(low)) {
      return `${stepNum}. Review matching items on the Product Listing Page (PLP).`;
    }
    if (/^pdp$/i.test(low)) {
      return `${stepNum}. Open a product to inspect the Product Detail Page (PDP).`;
    }
    if (/^cart$/i.test(low)) {
      return `${stepNum}. Navigate to the Cart page.`;
    }
    if (/order\s*details/i.test(low)) {
      return `${stepNum}. Open Order Details for a recent order.`;
    }
    if (/my\s*info/i.test(low)) {
      return `${stepNum}. Open the My Info screen.`;
    }
    return `${stepNum}. ${s.charAt(0).toUpperCase() + s.slice(1)}.`;
  });
}

// Build structured bug report using learned rules + optional note & evidence
function buildFallbackReport({
  observation = '',
  environment = 'Stage',
  platforms = ['Web', 'iOS', 'Android'],
  storeType = '',
  team = '',
  assignee = '',
  learnedRules = [],
  includeNotes = false,
  optionalNote = '',
  evidenceFiles = [],
  screenshotFiles = []
}) {
  const diskRules = syncBackendMemoryFromDisk();
  const combinedRules = [
    ...diskRules,
    ...backendMemoryRules,
    ...SEED_TRAINED_RULES,
    ...(Array.isArray(learnedRules) ? learnedRules : [])
  ];

  const cleanObs = String(observation || 'Issue on DG Web & App')
    .replace(/^(bug|issue|defect)\s*:\s*/i, '')
    .replace(/\bcorousel\b/gi, 'carousel')
    .replace(/\bcash\s*back\b/gi, 'cashback')
    .replace(/\s+/g, ' ')
    .trim();
  const titleText = cleanObs.charAt(0).toUpperCase() + cleanObs.slice(1);
  const lowerObs = titleText.toLowerCase();

  const matchedRule = findBestRuleMatch(lowerObs, combinedRules);
  const mappedParty = inferTeamAndAssigneeFromIssue(
    titleText,
    team || matchedRule?.team || '',
    assignee || matchedRule?.assignee || ''
  );

  let resolvedTitle = titleText;
  let resolvedTeam = mappedParty.team;
  let resolvedAssignee = mappedParty.assignee;

  if (matchedRule) {
    const rawKw = String(matchedRule.keyword || '').replace(/\[[^\]]*\]/g, '').trim();
    if (rawKw && !hasArrowFlow(titleText) && titleText.length < 45) {
      resolvedTitle = rawKw.charAt(0).toUpperCase() + rawKw.slice(1);
    }
  }

  const platformList = Array.isArray(platforms) && platforms.length > 0 ? platforms : ['Web', 'iOS', 'Android'];
  const envName = environment || 'Stage';
  const walletBucket = detectWalletBucket(lowerObs);

  const storeLower = String(storeType || '').toLowerCase();
  const isAiStore = storeLower.includes('ai');
  const isOmniStore = storeLower.includes('omni');
  const storeLabel = isAiStore
    ? 'AI Store (9800, 11817, 9822, 21456)'
    : isOmniStore
      ? 'Omni Store (6993, 3178, 10300)'
      : 'active store ID and AI Store (9800, 11817, 9822, 21456) vs. Omni Store (6993, 3178, 10300) context';

  let steps = [];
  let detailedDescription = '';
  let expectedResult = '';
  let actualResult = '';

  const flowSource = hasArrowFlow(titleText) ? titleText : matchedRule?.flow || '';
  const flowSegments = hasArrowFlow(flowSource) ? parseArrowFlow(flowSource) : [];

  if (matchedRule && Array.isArray(matchedRule.steps) && matchedRule.steps.length > 0) {
    steps = [...matchedRule.steps];
  } else if (flowSegments.length > 0) {
    steps = buildFlowSteps(flowSegments, {
      screenTarget: matchedRule?.screen || 'Deals',
      walletBucket,
      storeLabel
    });
  } else {
    steps = [
      `1. Sign in with a valid user account and select ${storeLabel} in ${envName}.`,
      `2. Perform the action related to "${resolvedTitle}".`,
      `3. Observe the screen display, item state, and behavior in ${envName}.`
    ];
  }

  if (matchedRule?.description) {
    detailedDescription = String(matchedRule.description).trim();
  } else {
    detailedDescription = `${resolvedTitle} in ${envName}. Shoppers cannot complete the expected flow cleanly with accurate UI state and data.`;
  }

  if (matchedRule?.expectedResult) {
    expectedResult = String(matchedRule.expectedResult).trim();
  } else {
    expectedResult = `Expected behavior for "${resolvedTitle}" should render accurately without errors in ${envName}.`;
  }

  if (matchedRule?.actualResult) {
    actualResult = String(matchedRule.actualResult).trim();
  } else {
    actualResult = `${resolvedTitle} in ${envName}.`;
  }

  const allAttachedFiles = Array.from(
    new Set([
      ...(Array.isArray(evidenceFiles) ? evidenceFiles : []),
      ...(Array.isArray(screenshotFiles) ? screenshotFiles : [])
    ].filter(Boolean))
  );

  const evidenceLines =
    allAttachedFiles.length > 0
      ? allAttachedFiles.map((f) => `  - Attached file: ${f}`)
      : ['  - Attach screenshots or screen recording showing the issue, active store and account state, and relevant network or console logs.'];

  const lines = [
    `- **Build:**`,
    `  - Web: ${envName}`,
    `  - iOS: Latest ${envName} build`,
    `  - Android: Latest ${envName} build`,
    `- **Environment:** ${envName}`,
    `- **Detailed Description:**`,
    `  - ${detailedDescription}`,
    `- **Steps to Reproduce:**`,
    ...steps.map((st) => `  ${st}`),
    `- **Expected Result:**`,
    `  - ${expectedResult}`,
    `- **Actual Result:**`,
    `  - ${actualResult}`
  ];

  const cleanNote = String(optionalNote || '').trim();
  if (includeNotes || cleanNote) {
    lines.push(`- **Notes:**`);
    if (cleanNote) {
      lines.push(`  - **Note:** ${cleanNote}`);
    }
    if (includeNotes) {
      lines.push(`  - **Note-1:** Note which platforms (${platformList.join(', ')}) reproduce the issue and whether any platform behaves as expected.`);
      lines.push(`  - **Note-2:** Compare Stage vs. Stage2 and AI Store (9800, 11817, 9822, 21456) vs. Omni Store (6993, 3178, 10300) context.`);
      lines.push(`  - **Note-3:** Check signed-in vs. guest state, active store context, and relevant network or console responses.`);
    }
  }

  lines.push(`- **Evidence:**`, ...evidenceLines);

  return lines.join('\n');
}

// Generate bug report endpoint (uses learned rules first, and uses Gemini/AI when no learned rule matches)
app.post('/api/copilot/generate-bug', async (req, res) => {
  try {
    const body = req.body || {};
    const diskRules = syncBackendMemoryFromDisk();
    const combinedRules = [
      ...diskRules,
      ...backendMemoryRules,
      ...SEED_TRAINED_RULES,
      ...(Array.isArray(body.learnedRules) ? body.learnedRules : [])
    ];
    const matchedRule = findBestRuleMatch(String(body.observation || '').toLowerCase(), combinedRules);
    const mappedParty = inferTeamAndAssigneeFromIssue(
      body.observation || '',
      body.team || matchedRule?.team || '',
      body.assignee || matchedRule?.assignee || ''
    );

    if (matchedRule) {
      const report = buildFallbackReport({
        ...body,
        team: mappedParty.team,
        assignee: mappedParty.assignee
      });
      return res.status(200).json({
        ok: true,
        report,
        source: 'memory-rule',
        matchedRuleId: matchedRule?.id || null,
        team: mappedParty.team,
        assignee: mappedParty.assignee
      });
    }

    const aiResult = await generateBugWithAiModel(body);
    if (aiResult && aiResult.report) {
      return res.status(200).json({
        ok: true,
        report: aiResult.report,
        source: aiResult.source,
        matchedRuleId: null,
        team: aiResult.team,
        assignee: aiResult.assignee
      });
    }

    const report = buildFallbackReport({
      ...body,
      team: mappedParty.team,
      assignee: mappedParty.assignee
    });
    return res.status(200).json({
      ok: true,
      report,
      source: 'fallback',
      matchedRuleId: null,
      team: mappedParty.team,
      assignee: mappedParty.assignee
    });
  } catch (err) {
    const fallbackBody = req.body || {};
    const mappedParty = inferTeamAndAssigneeFromIssue(
      fallbackBody.observation || '',
      fallbackBody.team,
      fallbackBody.assignee
    );
    return res.status(200).json({
      ok: true,
      report: buildFallbackReport({
        ...fallbackBody,
        team: mappedParty.team,
        assignee: mappedParty.assignee
      }),
      source: 'fallback',
      team: mappedParty.team,
      assignee: mappedParty.assignee,
      warning: err?.message || 'Fallback report used'
    });
  }
});

// Vision / screenshot analysis endpoint
app.post('/api/copilot/analyze-screenshot', async (req, res) => {
  try {
    const { imageDataUrl = '', prompt = '', environment = 'Stage', platforms = ['Web', 'iOS', 'Android'] } = req.body || {};
    if (!imageDataUrl) {
      return res.status(400).json({ ok: false, error: 'Missing imageDataUrl' });
    }

    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return res.status(200).json({
        ok: true,
        analysis: `Screenshot attached for ${environment} (${(platforms || []).join(', ')}). ${prompt || 'Verify UI state, coupon/reward eligibility, and network responses.'}`,
        source: 'local-fallback'
      });
    }

    const resp = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: prompt || `Analyze this Dollar General QA screenshot in ${environment} for ${(platforms || []).join(', ')}. Identify visible UI elements, errors, or state mismatches concisely.`
              },
              {
                type: 'image_url',
                image_url: { url: imageDataUrl }
              }
            ]
          }
        ],
        max_tokens: 300
      })
    });

    const data = await resp.json().catch(() => ({}));
    const text = data?.choices?.[0]?.message?.content?.trim();
    if (!resp.ok || !text) {
      return res.status(200).json({
        ok: true,
        analysis: `Screenshot attached for ${environment}. ${prompt || 'Inspect screen state and API response.'}`,
        source: 'local-fallback'
      });
    }

    return res.status(200).json({ ok: true, analysis: text, source: 'openai' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err?.message || 'Screenshot analysis failed' });
  }
});

// Return backend memory rules
app.get('/api/memory/rules', (_req, res) => {
  const rules = syncBackendMemoryFromDisk();
  return res.status(200).json({ ok: true, rules });
});

// Upsert a single learned rule into backend memory
function upsertMemoryRule(ruleInput = {}) {
  syncBackendMemoryFromDisk();
  const keyword = String(ruleInput.keyword || '').trim();
  const flow = String(ruleInput.flow || '').trim();
  const screen = String(ruleInput.screen || '').trim();
  const steps = Array.isArray(ruleInput.steps) ? ruleInput.steps.filter(Boolean) : [];
  const description = String(ruleInput.description || '').trim();
  const expectedResult = String(ruleInput.expectedResult || '').trim();
  const actualResult = String(ruleInput.actualResult || '').trim();
  const team = String(ruleInput.team || '').trim();
  const assignee = String(ruleInput.assignee || '').trim();

  const keySignature = `${keyword.toLowerCase()}|${flow.toLowerCase()}|${screen.toLowerCase()}`;
  const existingIdx = backendMemoryRules.findIndex(
    (r) =>
      `${String(r.keyword || '').toLowerCase()}|${String(r.flow || '').toLowerCase()}|${String(r.screen || '').toLowerCase()}` ===
      keySignature
  );

  const existingRule = existingIdx >= 0 ? backendMemoryRules[existingIdx] : null;
  const merged = {
    id: existingRule?.id || ruleInput.id || `rule_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    keyword: keyword || existingRule?.keyword || '',
    flow: flow || existingRule?.flow || '',
    screen: screen || existingRule?.screen || '',
    steps: steps.length > 0 ? steps : existingRule?.steps || [],
    description: description || existingRule?.description || '',
    expectedResult: expectedResult || existingRule?.expectedResult || '',
    actualResult: actualResult || existingRule?.actualResult || '',
    team: team || existingRule?.team || '',
    assignee: assignee || existingRule?.assignee || '',
    updatedAt: new Date().toISOString()
  };

  if (existingIdx >= 0) {
    backendMemoryRules[existingIdx] = merged;
  } else {
    backendMemoryRules.unshift(merged);
  }

  saveBackendMemoryRules(backendMemoryRules);
  return merged;
}

app.post('/api/memory/rules', (req, res) => {
  try {
    const body = req.body || {};
    if (Array.isArray(body.rules)) {
      const saved = saveBackendMemoryRules(body.rules);
      backendMemoryRules = saved;
      return res.status(200).json({ ok: true, count: saved.length, rules: saved });
    }
    const savedRule = upsertMemoryRule(body);
    return res.status(200).json({ ok: true, rule: savedRule, rules: backendMemoryRules });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to save rule' });
  }
});

app.delete('/api/memory/rules', (_req, res) => {
  backendMemoryRules = [];
  saveBackendMemoryRules([]);
  return res.status(200).json({ ok: true, rules: [] });
});

// Convert plain text / markdown report into Atlassian Document Format (ADF)
function textToAdf(text) {
  const rawLines = String(text || '').split(/\r?\n/);
  const content = [];
  let paragraphBuffer = [];

  const flushParagraph = () => {
    if (paragraphBuffer.length > 0) {
      content.push({
        type: 'paragraph',
        content: [{ type: 'text', text: paragraphBuffer.join('\n') }]
      });
      paragraphBuffer = [];
    }
  };

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushParagraph();
      continue;
    }
    if (trimmed.startsWith('### ')) {
      flushParagraph();
      content.push({
        type: 'heading',
        attrs: { level: 3 },
        content: [{ type: 'text', text: trimmed.replace(/^###\s+/, '') }]
      });
    } else if (/^[-*]\s+/.test(trimmed)) {
      flushParagraph();
      content.push({
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: trimmed.replace(/^[-*]\s+/, '') }]
              }
            ]
          }
        ]
      });
    } else {
      paragraphBuffer.push(line);
    }
  }

  flushParagraph();

  if (content.length === 0) {
    content.push({
      type: 'paragraph',
      content: [{ type: 'text', text: 'Bug created via DG QA Bug Studio.' }]
    });
  }

  return {
    version: 1,
    type: 'doc',
    content
  };
}

// Parse multipart/form-data (including uploaded screenshot/evidence files) or JSON body
async function parseCreateBugRequest(req) {
  const contentType = String(req.headers['content-type'] || '');
  if (!contentType.includes('multipart/form-data')) {
    return {
      fields: req.body || {},
      files: []
    };
  }

  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!boundaryMatch) {
    return { fields: {}, files: [] };
  }
  const boundary = boundaryMatch[1] || boundaryMatch[2];

  const chunks = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const rawBuffer = Buffer.concat(chunks);
  const boundaryBuf = Buffer.from(`--${boundary}`);
  const fields = {};
  const files = [];

  let pos = rawBuffer.indexOf(boundaryBuf);
  while (pos !== -1) {
    const partStart = pos + boundaryBuf.length;
    if (rawBuffer.slice(partStart, partStart + 2).equals(Buffer.from('--'))) {
      break;
    }
    const headerEnd = rawBuffer.indexOf(Buffer.from('\r\n\r\n'), partStart);
    if (headerEnd === -1) break;

    const headersText = rawBuffer.slice(partStart, headerEnd).toString('utf8');
    const bodyStart = headerEnd + 4;
    let nextBoundary = rawBuffer.indexOf(boundaryBuf, bodyStart);
    if (nextBoundary === -1) break;

    let bodyEnd = nextBoundary;
    if (rawBuffer.slice(bodyEnd - 2, bodyEnd).equals(Buffer.from('\r\n'))) {
      bodyEnd -= 2;
    }

    const partData = rawBuffer.slice(bodyStart, bodyEnd);
    const nameMatch = headersText.match(/name="([^"]+)"/i);
    const filenameMatch = headersText.match(/filename="([^"]*)"/i);
    const mimeMatch = headersText.match(/Content-Type:\s*([^\r\n]+)/i);

    if (nameMatch) {
      const fieldName = nameMatch[1];
      if (filenameMatch && filenameMatch[1]) {
        files.push({
          fieldName,
          filename: path.basename(filenameMatch[1]),
          contentType: (mimeMatch && mimeMatch[1].trim()) || 'application/octet-stream',
          buffer: partData
        });
      } else {
        fields[fieldName] = partData.toString('utf8');
      }
    }

    pos = nextBoundary;
  }

  return { fields, files };
}

// Upload attached files to Jira issue (/rest/api/3/issue/{issueKey}/attachments)
async function uploadAttachmentsToJira(cleanBase, authHeader, issueKey, files = []) {
  const uploaded = [];
  const errors = [];

  for (const file of files) {
    if (!file || !file.buffer || file.buffer.length === 0) continue;
    try {
      const uploadBoundary = `----DGUploadBoundary${Date.now()}${Math.random().toString(16).slice(2)}`;
      const headerPart = Buffer.from(
        `--${uploadBoundary}\r\n` +
          `Content-Disposition: form-data; name="file"; filename="${file.filename.replace(/"/g, '_')}"\r\n` +
          `Content-Type: ${file.contentType || 'application/octet-stream'}\r\n\r\n`,
        'utf8'
      );
      const footerPart = Buffer.from(`\r\n--${uploadBoundary}--\r\n`, 'utf8');
      const bodyPayload = Buffer.concat([headerPart, file.buffer, footerPart]);

      const resp = await fetch(`${cleanBase}/rest/api/3/issue/${encodeURIComponent(issueKey)}/attachments`, {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          Accept: 'application/json',
          'X-Atlassian-Token': 'no-check',
          'Content-Type': `multipart/form-data; boundary=${uploadBoundary}`
        },
        body: bodyPayload
      });

      const data = await resp.json().catch(() => ({}));
      if (resp.ok) {
        uploaded.push(file.filename);
      } else {
        const msg =
          data?.message ||
          (Array.isArray(data?.errorMessages) ? data.errorMessages.join('; ') : '') ||
          `HTTP ${resp.status}`;
        errors.push(`${file.filename}: ${msg}`);
      }
    } catch (err) {
      errors.push(`${file.filename}: ${err?.message || 'Upload failed'}`);
    }
  }

  return { uploaded, errors };
}

// Fetch Jira field metadata so custom fields like "Bug Environment" and "TeamName" can be resolved dynamically
async function fetchJiraFields(cleanBase, authHeader) {
  try {
    const resp = await fetch(`${cleanBase}/rest/api/3/field`, {
      method: 'GET',
      headers: {
        Authorization: authHeader,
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

// Resolve Jira user accountId by name or email
async function resolveJiraAssigneeAccountId(cleanBase, authHeader, projectKey, assigneeQuery) {
  const q = String(assigneeQuery || '').trim();
  if (!q) return null;

  const candidateQueries = Array.from(
    new Set([q, q.split(/\s+/)[0], q.split('@')[0]].map((s) => String(s || '').trim()).filter(Boolean))
  );

  for (const queryTerm of candidateQueries) {
    try {
      const assignableUrl = `${cleanBase}/rest/api/3/user/assignable/search?project=${encodeURIComponent(projectKey)}&query=${encodeURIComponent(queryTerm)}`;
      const resp = await fetch(assignableUrl, {
        method: 'GET',
        headers: { Authorization: authHeader, Accept: 'application/json' }
      });
      if (resp.ok) {
        const users = await resp.json().catch(() => []);
        if (Array.isArray(users) && users.length > 0) {
          const exact = users.find((u) => String(u.displayName || '').toLowerCase() === q.toLowerCase());
          const match = exact || users[0];
          if (match?.accountId) return match.accountId;
        }
      }
    } catch (_err) {
      // Continue to fallback endpoint
    }
  }

  for (const queryTerm of candidateQueries) {
    try {
      const searchUrl = `${cleanBase}/rest/api/3/user/search?query=${encodeURIComponent(queryTerm)}`;
      const resp = await fetch(searchUrl, {
        method: 'GET',
        headers: { Authorization: authHeader, Accept: 'application/json' }
      });
      if (resp.ok) {
        const users = await resp.json().catch(() => []);
        if (Array.isArray(users) && users.length > 0) {
          const exact = users.find((u) => String(u.displayName || '').toLowerCase() === q.toLowerCase());
          const match = exact || users[0];
          if (match?.accountId) return match.accountId;
        }
      }
    } catch (_err) {
      // Ignore user lookup errors and allow issue creation to proceed
    }
  }

  return null;
}

// Build candidate custom-field payloads for Bug Environment and TeamName
function buildFieldCandidates(fieldsMeta = [], { environment = 'Stage', team = '' }) {
  const envField = fieldsMeta.find(
    (f) => String(f.name || '').trim().toLowerCase() === 'bug environment'
  );
  const teamField = fieldsMeta.find((f) => {
    const n = String(f.name || '').trim().toLowerCase();
    return n === 'teamname' || n === 'team name' || n === 'team';
  });

  const envUpper = String(environment || 'Stage').toUpperCase();
  const envTitle =
    String(environment || 'Stage').charAt(0).toUpperCase() +
    String(environment || 'Stage').slice(1).toLowerCase();
  const envVariants = Array.from(new Set([envUpper, envTitle, String(environment || 'Stage')]));

  const candidates = [];
  const envFieldIds = Array.from(
    new Set([envField?.id, 'customfield_10050', 'customfield_10051', 'customfield_10100'].filter(Boolean))
  );
  const teamFieldIds = Array.from(
    new Set([teamField?.id].filter(Boolean))
  );

  for (const envId of envFieldIds) {
    for (const ev of envVariants) {
      const baseEnv = { [envId]: [{ value: ev }] };
      if (team && teamFieldIds.length > 0) {
        for (const tId of teamFieldIds) {
          candidates.push({
            label: `${envId}=[{value:${ev}}]+${tId}={value:${team}}`,
            fields: { ...baseEnv, [tId]: { value: team } }
          });
          candidates.push({
            label: `${envId}=[{value:${ev}}]+${tId}={name:${team}}`,
            fields: { ...baseEnv, [tId]: { name: team } }
          });
          candidates.push({
            label: `${envId}=[{value:${ev}}]+${tId}=[{value:${team}}]`,
            fields: { ...baseEnv, [tId]: [{ value: team }] }
          });
        }
      }
      candidates.push({
        label: `${envId}=[{value:${ev}}]`,
        fields: baseEnv
      });
      candidates.push({
        label: `${envId}={value:${ev}}`,
        fields: { [envId]: { value: ev } }
      });
      candidates.push({
        label: `${envId}=${ev}`,
        fields: { [envId]: ev }
      });
    }
  }

  candidates.push({ label: 'no-custom-fields', fields: {} });
  return candidates;
}

// Create Jira issue endpoint supporting both JSON and multipart/form-data with screenshots
app.post('/api/jira/create-bug', async (req, res) => {
  try {
    const { fields: parsedFields, files: uploadedFiles } = await parseCreateBugRequest(req);
    let parsedPlatforms = parsedFields.platforms;
    if (typeof parsedPlatforms === 'string') {
      try {
        parsedPlatforms = JSON.parse(parsedPlatforms);
      } catch (_err) {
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

    const mappedParty = inferTeamAndAssigneeFromIssue(
      `${summary} ${description}`,
      team,
      assignee
    );
    const effectiveTeam = mappedParty.team;
    const effectiveAssignee = mappedParty.assignee;

    if (!summary && !description) {
      return res.status(400).json({ ok: false, error: 'Bug summary or description is required.' });
    }

    const resolvedBaseUrl = String(jiraBaseUrl || process.env.JIRA_BASE_URL || '').trim();
    const resolvedProjectKey = String(jiraProjectKey || process.env.JIRA_PROJECT_KEY || 'DSE').trim();
    const resolvedUsername = String(jiraUsername || process.env.JIRA_USERNAME || '').trim();
    const resolvedApiToken = String(jiraApiToken || process.env.JIRA_API_TOKEN || '').trim();

    const platformList =
      Array.isArray(parsedPlatforms) && parsedPlatforms.length > 0
        ? parsedPlatforms
        : ['Web', 'iOS', 'Android'];
    const labels = Array.from(
      new Set([
        'DG_QA_Bug_Studio',
        `env_${String(environment || 'Stage').toLowerCase().replace(/[^a-z0-9_-]/g, '_')}`,
        ...platformList.map((p) => `platform_${String(p).toLowerCase().replace(/[^a-z0-9_-]/g, '_')}`)
      ])
    );

    const cleanParentKey = String(parentKey || '').trim();
    const cleanAffectedVersion = String(affectedVersion || '').trim();

    const fullDescription = [
      String(description || '').trim(),
      String(optionalNote || '').trim() ? `\n- **Note:** ${String(optionalNote || '').trim()}` : ''
    ]
      .filter(Boolean)
      .join('\n');

    if (!resolvedBaseUrl || !resolvedUsername || !resolvedApiToken) {
      return res.status(200).json({
        ok: true,
        preparedOnly: true,
        message: `Prepared Jira bug payload for project ${resolvedProjectKey} | Summary: ${summary} (Enter Jira Base URL, Email, and API Token to submit directly to Jira.)`,
        payload: {
          projectKey: resolvedProjectKey,
          summary,
          description: fullDescription,
          team: effectiveTeam,
          assignee: effectiveAssignee,
          labels,
          parentKey: cleanParentKey || null,
          affectedVersion: cleanAffectedVersion || null,
          priority,
          environment,
          includeNotes: String(includeNotes) === 'true',
          attachments: uploadedFiles.map((f) => f.filename)
        }
      });
    }

    const cleanBase = resolvedBaseUrl.replace(/\/+$/, '');
    const auth = 'Basic ' + Buffer.from(`${resolvedUsername}:${resolvedApiToken}`).toString('base64');
    const fieldsMeta = await fetchJiraFields(cleanBase, auth);
    const assigneeAccountId = await resolveJiraAssigneeAccountId(
      cleanBase,
      auth,
      resolvedProjectKey,
      effectiveAssignee
    );

    const candidates = buildFieldCandidates(fieldsMeta, {
      environment,
      team: effectiveTeam
    });

    const baseFields = {
      project: { key: resolvedProjectKey },
      summary: String(summary || 'DG QA Bug').slice(0, 255),
      issuetype: { name: 'Bug' },
      description: textToAdf(fullDescription || summary),
      labels
    };

    if (assigneeAccountId) {
      baseFields.assignee = { accountId: assigneeAccountId };
    }
    if (cleanParentKey) {
      baseFields.parent = { key: cleanParentKey };
    }
    if (cleanAffectedVersion) {
      baseFields.versions = [{ name: cleanAffectedVersion }];
    }

    let jiraResp = null;
    let jiraData = {};

    for (const candidate of candidates) {
      const attemptBody = {
        fields: {
          ...baseFields,
          ...candidate.fields
        }
      };

      jiraResp = await fetch(`${cleanBase}/rest/api/3/issue`, {
        method: 'POST',
        headers: {
          Authorization: auth,
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(attemptBody)
      });

      jiraData = await jiraResp.json().catch(() => ({}));
      if (jiraResp.ok) {
        break;
      }

      const errText = JSON.stringify(jiraData || '').toLowerCase();
      const isProjectOrAuthError =
        jiraResp.status === 401 ||
        jiraResp.status === 403 ||
        /目标项目不存在|无权在该项目中创建事务|project is required|valid project/.test(errText);
      if (isProjectOrAuthError) {
        break;
      }
    }

    if (jiraResp && jiraResp.ok && jiraData.key) {
      const attachmentSummary = await uploadAttachmentsToJira(
        cleanBase,
        auth,
        jiraData.key,
        uploadedFiles
      );

      return res.status(200).json({
        ok: true,
        key: jiraData.key,
        url: `${cleanBase}/browse/${jiraData.key}`,
        team: effectiveTeam,
        assignee: effectiveAssignee,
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
    const isMissingProjectOrPermission =
      statusCode === 400 &&
      /目标项目不存在|无权在该项目中创建事务|project is required|valid project/i.test(combinedError);

    if (isMissingProjectOrPermission) {
      return res.status(400).json({
        ok: false,
        error: `Jira rejected issue creation (400) for project "${resolvedProjectKey}" on ${cleanBase}: ${combinedError} (Check that project "${resolvedProjectKey}" exists on that Jira instance and your Jira account/API token has Create Issue permission in "${resolvedProjectKey}").`
      });
    }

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
          description: fullDescription,
          team: effectiveTeam,
          assignee: effectiveAssignee,
          priority
        }
      });
    }

    return res.status(statusCode >= 400 ? statusCode : 502).json({
      ok: false,
      error:
        detailMessages.length > 0
          ? `Jira rejected issue creation (${statusCode}) for ${resolvedProjectKey}: ${combinedError}`
          : `Jira returned HTTP ${statusCode} while creating issue in ${resolvedProjectKey}.`
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err?.message || 'Unexpected server error while creating Jira issue.'
    });
  }
});

// Serve index.html for root and fallback routes
app.get('/', (_req, res) => {
  res.sendFile(INDEX_FILE);
});

app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ ok: false, error: 'API route not found' });
  }
  return res.sendFile(INDEX_FILE);
});

app.listen(PORT, () => {
  console.log(`DG QA Bug Studio server running on http://localhost:${PORT}`);
});