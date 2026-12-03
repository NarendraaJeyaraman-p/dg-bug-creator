import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

// Resolve __dirname in ES module scope
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

// Parse JSON and URL-encoded request bodies
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Serve static files (including index.html) from the project root
app.use(express.static(__dirname));

// Health check endpoint
app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok', uptime: process.uptime() });
});

// Serve index.html on the root route
app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Helper to build a clean fallback bug report when no external AI key is configured
function buildFallbackReport({
  observation = '',
  environment = 'Stage',
  platforms = ['Web', 'iOS', 'Android'],
  builds = {},
  storeType = '',
  team = '',
  assignee = '',
  fallbackDraft = ''
}) {
  if (fallbackDraft && typeof fallbackDraft === 'string' && fallbackDraft.trim()) {
    return fallbackDraft.trim();
  }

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

  // Build specific steps and clean QA prose without generic placeholders or raw typos
  let steps = [
    '1. Sign in with a valid user account and open the Home Page.',
    '2. Inspect the Buy It Again carousel on the Home Page for the active store.',
    '3. Check whether product cards inside the Buy It Again carousel render without errors.'
  ];
  let detailedDescription = `${titleText} in ${environment}. Shoppers cannot complete the expected flow cleanly with accurate UI state and data.`;
  let expectedResult = 'The screen and component should display accurate data and complete the expected flow cleanly.';
  let actualResult = `${titleText} in ${environment}.`;
  let note3 = 'Check signed-in vs. guest state, active store context, and relevant network or console responses.';

  if (lowerObs.includes('password') && (lowerObs.includes('my info') || lowerObs.includes('change'))) {
    steps = [
      '1. Sign in with a valid user account and open the My Info screen from account settings.',
      '2. Select the Change Password section, enter current and new password values, and submit.',
      '3. Check whether the password updates cleanly or fails with an error or unchanged account state.'
    ];
    detailedDescription = `Users cannot change their password on the My Info screen in ${environment}. This blocks account holders from updating their sign-in credentials.`;
    expectedResult = 'The password should update cleanly on the My Info screen and allow signing in with the new password.';
    actualResult = 'Changing the password fails on the My Info screen and does not update the account password.';
    note3 = 'Verify account authentication state, password validation/API errors, and subsequent sign-in behavior.';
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
  } else if (lowerObs.includes('clipped') && lowerObs.includes('cashback')) {
    steps = [
      '1. Sign in with a valid user account and clip a cashback offer on Deals.',
      '2. Open DG Wallet > Cashback and inspect the clipped cashback list and balance summary.',
      '3. Check whether the clipped cashback item and balance appear accurately under DG Wallet > Cashback.'
    ];
    detailedDescription = `Clipped cashback is not available under DG Wallet > Cashback in ${environment}. Shoppers cannot verify clipped cashback status or balance in their wallet.`;
    expectedResult = 'Clipped cashback offers should appear under DG Wallet > Cashback with accurate status and balance.';
    actualResult = 'Clipped cashback is not available under DG Wallet > Cashback.';
    note3 = 'Verify Deals clipping sync to DG Wallet > Cashback, account state, and cashback API responses.';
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

  const lines = [
    `### Bug: DG WEB & APP(${platformList})- ${titleText}`,
    '',
    '- **Build:**',
    `  - Web: ${builds.web || environment}`,
    `  - iOS: ${builds.ios || 'Latest Stage build'}`,
    `  - Android: ${builds.android || 'Latest Stage build'}`,
    `- **Environment:** ${environment}`,
    `- **Platforms:** ${platformList}`,
    '- **Test Configuration:**',
    `  - Store: ${storeLine}`
  ];

  if (team && String(team).trim()) {
    lines.push(`- **Team:** ${String(team).trim()}`);
  }
  if (assignee && String(assignee).trim()) {
    lines.push(`- **Assignee:** ${String(assignee).trim()}`);
  }

  lines.push(
    '- **Detailed Description:**',
    `  - ${detailedDescription}`,
    '- **Steps to Reproduce:**',
    ...steps.map((step) => `  ${step}`),
    '- **Expected Result:**',
    `  - ${expectedResult}`,
    '- **Actual Result:**',
    `  - ${actualResult}`,
    '- **Notes:**',
    '  - **Note-1:** Note which platforms reproduce the issue and whether any platform behaves as expected.',
    '  - **Note-2:** Compare Stage vs. Stage2 and AI Store (9800, 11817, 9822, 21456) vs. Omni Store (6993, 3178, 10300) context.',
    `  - **Note-3:** ${note3}`,
    '- **Evidence:**',
    '  - Attach screenshots or screen recording showing the issue, active store and account state, and relevant network or console logs.'
  );

  return lines.join('\n');
}

// Generate bug report endpoint (uses OpenAI API if OPENAI_API_KEY is set, otherwise clean fallback)
app.post('/api/copilot/generate-bug', async (req, res) => {
  try {
    const body = req.body || {};
    const apiKey = process.env.OPENAI_API_KEY;

    if (!apiKey) {
      const report = buildFallbackReport(body);
      return res.status(200).json({ ok: true, report, source: 'fallback' });
    }

    const prompt = [
      'Format a single Dollar General QA bug report cleanly without extra commentary.',
      'Use specific screens (Home Page, Deals, DG Wallet > Rewards, DG Wallet > Cashback, Search > PLP > PDP, Order Details) and named UI components.',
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

// Jira bug creation endpoint
app.post('/api/jira/create-bug', async (req, res) => {
  try {
    const {
      summary = '',
      description = '',
      team = '',
      assignee = '',
      priority = 'P2 (Medium)',
      jiraBaseUrl = '',
      jiraProjectKey = 'DGQA',
      jiraUsername = '',
      jiraApiToken = ''
    } = req.body || {};

    if (!summary && !description) {
      return res.status(400).json({ ok: false, error: 'Bug summary or description is required.' });
    }

    const resolvedBaseUrl = String(jiraBaseUrl || process.env.JIRA_BASE_URL || '').trim();
    const resolvedUsername = String(jiraUsername || process.env.JIRA_USERNAME || process.env.JIRA_EMAIL || '').trim();
    const resolvedToken = String(jiraApiToken || process.env.JIRA_API_TOKEN || '').trim();
    const resolvedProjectKey = String(jiraProjectKey || 'DGQA').trim() || 'DGQA';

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

    const issuePayload = {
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
        }
      }
    };

    const jiraResp = await fetch(`${cleanBase}/rest/api/3/issue`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(issuePayload)
    });

    const jiraData = await jiraResp.json().catch(() => ({}));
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

    const detailMessages = [
      jiraData.message,
      ...(Array.isArray(jiraData.errorMessages) ? jiraData.errorMessages : []),
      ...(jiraData.errors && typeof jiraData.errors === 'object' ? Object.values(jiraData.errors) : [])
    ].filter(Boolean);

    const combinedError = detailMessages.join('; ');
    const isIpAllowlistBlock =
      jiraResp.status === 403 && /ip allowlist|not listed in the ip allowlist/i.test(combinedError);

    if (isIpAllowlistBlock) {
      return res.status(200).json({
        ok: true,
        preparedOnly: true,
        message: `Prepared Jira bug payload for project ${resolvedProjectKey} | Summary: ${summary} (Jira IP allowlist blocked direct API call: ${combinedError})`,
        warning: `Jira blocked direct API creation (${jiraResp.status}) for ${resolvedProjectKey}: ${combinedError}`,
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
      error: detailMessages.length > 0
        ? `Jira rejected issue creation (${jiraResp.status}) for ${resolvedProjectKey}: ${combinedError}`
        : `Jira returned HTTP ${jiraResp.status} while creating issue in ${resolvedProjectKey}.`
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