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
    .replace(/\s+/g, ' ')
    .trim();
  const titleText = cleanObs.charAt(0).toUpperCase() + cleanObs.slice(1);
  const storeLine = storeType
    ? `${storeType} (AI Store: 9800, 11817, 9822, 21456 vs. Omni Store: 6993, 3178, 10300)`
    : 'Specify active store ID and AI Store (9800, 11817, 9822, 21456) vs. Omni Store (6993, 3178, 10300) context';

  const lines = [
    `### Bug: DG WEB & APP(${platformList})- ${titleText}`,
    '',
    '- **Build:**',
    `  - Web: ${environment}`,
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
    `  - ${titleText} in ${environment}. Shoppers cannot complete the expected flow cleanly with accurate UI state and data.`,
    '- **Steps to Reproduce:**',
    '  1. Sign in with a valid user account and open the relevant DG screen (such as Home Page, Deals, DG Wallet > Rewards, DG Wallet > Cashback, Search > PLP > PDP, or Order Details).',
    '  2. Inspect the relevant UI component or section and observe the rendered state and data.',
    '- **Expected Result:**',
    '  - The screen and component should display accurate data and complete the expected flow cleanly.',
    '- **Actual Result:**',
    `  - ${titleText} in ${environment}.`,
    '- **Notes:**',
    '  - **Note-1:** Note which platforms reproduce the issue and whether any platform behaves as expected.',
    '  - **Note-2:** Compare Stage vs. Stage2 and AI Store (9800, 11817, 9822, 21456) vs. Omni Store (6993, 3178, 10300) context.',
    '  - **Note-3:** Verify signed-in vs. guest state, active store context, and relevant network or console responses.',
    '- **Evidence:**',
    '  - Attach screenshots or screen recording showing the issue, active store and account state, and relevant network or console logs.'
  );

  return lines.join('\n');
}

// Copilot / AI-assisted DG bug generation endpoint
app.post('/api/copilot/generate-bug', async (req, res) => {
  try {
    const {
      chatName = 'QA Test Design',
      chatShareUrl = 'https://gemini.google.com/share/d/1QxXnzr4dIvxUsdECRmxS2EjgTjQIwheA?usp=sharing',
      customInstructions = '',
      observation = '',
      platformScope = 'DG Web & App',
      platforms = ['Web', 'iOS', 'Android'],
      builds = {},
      environment = 'Stage',
      storeType = '',
      ffmMode = '',
      evidence = '',
      imageSummary = '',
      classification = {},
      fallbackDraft = ''
    } = req.body || {};

    if (!observation || typeof observation !== 'string' || !observation.trim()) {
      return res.status(400).json({ ok: false, error: 'Observation is required.' });
    }

    const copilotEndpoint = process.env.COPILOT_ENDPOINT;
    const copilotApiKey = process.env.COPILOT_API_KEY;
    const geminiApiKey = process.env.GEMINI_API_KEY;

    // Attempt to fetch and extract text content directly from a public Gemini share page if reachable
    let sharePageSnippet = '';
    let shareExtractedOutput = '';
    if (typeof chatShareUrl === 'string' && /^https:\/\/gemini\.google\.com\/share\//i.test(chatShareUrl.trim())) {
      try {
        const shareResp = await fetch(chatShareUrl.trim(), {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
          }
        });

        if (shareResp.ok) {
          const htmlText = await shareResp.text();
          const stripped = htmlText
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<[^>]+>/g, '\n')
            .split('\n')
            .map((line) => line.replace(/\s+/g, ' ').trim())
            .filter((line) => line.length > 0 && !/^(enable javascript|sign in|skip to main content|google|gemini)$/i.test(line));

          if (stripped.length > 0 && !/enable javascript to run this app/i.test(stripped.join(' ').slice(0, 200))) {
            sharePageSnippet = stripped.join('\n').slice(0, 2400);
            shareExtractedOutput = sharePageSnippet;
          }
        }
      } catch (_shareErr) {
        // Ignore network errors when fetching share link
      }
    }

    // 1. Forward to an external Copilot / OpenAI-compatible chat endpoint if configured
    if (copilotEndpoint && copilotApiKey) {
      const systemPrompt = [
        `You are connected to the "${chatName}" Gemini/AI QA chat (${chatShareUrl}) for Dollar General.`,
        'Output ONLY one bug report using specific DG screens and named UI components.',
        'Never copy raw input typos into Detailed Description, Expected Result, or Actual Result.',
        customInstructions ? `Custom QA Test Design Rules:\n${customInstructions}` : ''
      ].filter(Boolean).join('\n');

      const userPrompt = JSON.stringify({
        chatName,
        chatShareUrl,
        observation,
        environment,
        platformScope,
        platforms,
        builds,
        storeType,
        ffmMode,
        evidence,
        imageSummary,
        classification
      }, null, 2);

      const upstreamRes = await fetch(copilotEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${copilotApiKey}`,
          'Api-Key': copilotApiKey
        },
        body: JSON.stringify({
          prompt: `${systemPrompt}\n\nChat: ${chatName}\nObservation: ${observation}\nEnvironment: ${environment}\n\nContext:\n${userPrompt}`,
          message: observation,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt }
          ],
          temperature: 0.2
        })
      });

      const upstreamData = await upstreamRes.json().catch(() => ({}));
      const replyText =
        upstreamData?.report ||
        upstreamData?.bugText ||
        upstreamData?.reply ||
        upstreamData?.answer ||
        upstreamData?.response ||
        upstreamData?.output ||
        upstreamData?.message ||
        upstreamData?.content ||
        upstreamData?.text ||
        upstreamData?.choices?.[0]?.message?.content ||
        upstreamData?.output_text ||
        '';

      if (upstreamRes.ok && replyText) {
        const extractedTitleMatch = replyText.match(/(?:^|\n)(?:###\s*Bug:|Bug:|Title|Summary):\s*(.+)/i);
        const resolvedTitle =
          (upstreamData?.title && String(upstreamData.title).trim()) ||
          (extractedTitleMatch && extractedTitleMatch[1].trim()) ||
          `DG WEB & APP(${Array.isArray(platforms) ? platforms.join(', ') : 'Web, iOS, Android'})- ${observation.trim().replace(/[.]+$/, '')}`;

        return res.status(200).json({
          ok: true,
          source: 'copilot',
          chatName,
          title: resolvedTitle,
          report: replyText.trim()
        });
      }

      return res.status(upstreamRes.status || 502).json({
        ok: false,
        error: 'Copilot upstream request failed.',
        details: upstreamData,
        report: buildFallbackReport({
          observation,
          environment,
          platforms,
          builds,
          storeType,
          team: classification.team,
          assignee: classification.assignee,
          fallbackDraft
        })
      });
    }

    // 2. Otherwise use GEMINI_API_KEY directly with the QA Test Design instructions
    if (geminiApiKey) {
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiApiKey)}`;
      const promptText = [
        `Act as the "${chatName}" QA Test Design assistant (${chatShareUrl}) for Dollar General.`,
        sharePageSnippet ? `Reference Share Content:\n${sharePageSnippet}` : '',
        'Output ONLY one bug report using specific DG screens (Home Page, Deals, DG Wallet > Rewards, DG Wallet > Cashback, Search > PLP > PDP, Order Details) and named UI components.',
        'Never copy raw input typos into Detailed Description, Expected Result, or Actual Result.',
        customInstructions ? `Custom QA Test Design Rules:\n${customInstructions}` : '',
        `Problem: ${observation}`,
        `Environment: ${environment}`,
        `Platform Scope: ${platformScope} (${Array.isArray(platforms) ? platforms.join(', ') : 'Web, iOS, Android'})`,
        `Builds: Web ${environment} / iOS ${builds.ios || 'Latest Stage build'} / Android ${builds.android || 'Latest Stage build'}`,
        `Store Context: ${storeType || 'Specify active store ID and AI Store (9800, 11817, 9822, 21456) vs. Omni Store (6993, 3178, 10300) context'}`,
        ffmMode ? `FFM Mode: ${ffmMode}` : '',
        evidence ? `Evidence: ${evidence}` : '',
        imageSummary ? `Image / OCR: ${imageSummary}` : '',
        `Routing Hints: Team=${classification.team || ''}, Assignee=${classification.assignee || ''}, Priority=${classification.priority || 'P2 (Medium)'}, Severity=${classification.severity || 'Medium'}`
      ].filter(Boolean).join('\n');

      const gRes = await fetch(geminiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: promptText }] }],
          generationConfig: { temperature: 0.2 }
        })
      });

      if (gRes.ok) {
        const gData = await gRes.json();
        const gText =
          gData?.candidates?.[0]?.content?.parts
            ?.map((p) => (typeof p?.text === 'string' ? p.text : ''))
            .join('\n')
            .trim() || '';

        if (gText) {
          const titleMatch = gText.match(/(?:^|\n)(?:###\s*Bug:|Bug:|Title|Summary):\s*(.+)/i);
          const resolvedTitle =
            (titleMatch && titleMatch[1].trim()) ||
            `DG WEB & APP(${Array.isArray(platforms) ? platforms.join(', ') : 'Web, iOS, Android'})- ${observation.trim().replace(/[.]+$/, '')}`;

          return res.status(200).json({
            ok: true,
            source: 'gemini',
            chatName,
            title: resolvedTitle,
            report: gText
          });
        }
      }
    }

    // 3. Fallback response when no external API key is configured
    const resolvedReport = buildFallbackReport({
      observation,
      environment,
      platforms,
      builds,
      storeType,
      team: classification.team,
      assignee: classification.assignee,
      fallbackDraft
    });
    const fallbackTitleMatch = resolvedReport.match(/(?:^|\n)(?:###\s*Bug:|Bug:)\s*(.+)/i);
    const resolvedTitle =
      (fallbackTitleMatch && fallbackTitleMatch[1].trim()) ||
      `DG WEB & APP(${Array.isArray(platforms) ? platforms.join(', ') : 'Web, iOS, Android'})- ${observation.trim().replace(/[.]+$/, '')}`;

    return res.status(200).json({
      ok: true,
      source: 'fallback',
      chatName,
      message: shareExtractedOutput
        ? `Retrieved output from ${chatShareUrl} and generated fallback bug report.`
        : 'Generated fallback bug report. Set GEMINI_API_KEY (or COPILOT_ENDPOINT + COPILOT_API_KEY) to enable live model generation.',
      title: resolvedTitle,
      report: resolvedReport
    });
  } catch (err) {
    console.error('Error in /api/copilot/generate-bug:', err);
    return res.status(500).json({
      ok: false,
      error: err?.message || 'Failed to generate bug with QA Test Design chat.'
    });
  }
});

// Server-side OCR / Vision screenshot analysis endpoint
app.post('/api/vision/analyze', async (req, res) => {
  try {
    const {
      observation = '',
      evidence = '',
      screenshots = []
    } = req.body || {};

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(200).json({
        ok: false,
        reason: 'missing_api_key',
        message: 'Set GEMINI_API_KEY in environment variables to run server-side vision/OCR analysis.'
      });
    }

    const parts = [
      {
        text: [
          'You are a senior Dollar General QA engineer performing OCR and visual defect inspection on uploaded screenshots.',
          'Extract visible UI text, error messages, screen/page names, badges, prices, coupons/rewards/cashback/DoorDash details, and discrepancies.',
          'Return ONLY valid JSON with keys: {"shortTitle": string, "extractedText": string, "detectedPage": string, "refinedActual": string}.',
          'Keep shortTitle under 12 words.',
          `Existing Observation: ${observation || 'None'}`,
          `URL / Log Context: ${evidence || 'None'}`
        ].join('\n')
      }
    ];

    if (Array.isArray(screenshots)) {
      for (const shot of screenshots.slice(0, 3)) {
        if (!shot || typeof shot.dataUrl !== 'string') continue;
        const match = shot.dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
        if (match) {
          parts.push({
            inlineData: {
              mimeType: match[1],
              data: match[2]
            }
          });
        }
      }
    }

    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const response = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: { responseMimeType: 'application/json' }
      })
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      return res.status(response.status).json({
        ok: false,
        error: 'Gemini Vision API request failed.',
        details: errBody
      });
    }

    const data = await response.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const parsed = JSON.parse(rawText);

    return res.status(200).json({
      ok: true,
      analysis: {
        shortTitle: parsed.shortTitle || '',
        extractedText: parsed.extractedText || '',
        detectedPage: parsed.detectedPage || '',
        refinedActual: parsed.refinedActual || ''
      }
    });
  } catch (err) {
    console.error('Error in /api/vision/analyze:', err);
    return res.status(500).json({
      ok: false,
      error: err?.message || 'Failed to analyze screenshot with OCR/vision.'
    });
  }
});

// Jira defect creation proxy endpoint
app.post('/api/jira/create-bug', async (req, res) => {
  try {
    const {
      summary,
      description,
      labels = [],
      team = '',
      assignee = '',
      issueType = 'Bug',
      jiraBaseUrl: bodyJiraBaseUrl = '',
      jiraProjectKey: bodyJiraProjectKey = '',
      jiraUsername = '',
      jiraEmail = '',
      jiraApiToken: bodyJiraApiToken = ''
    } = req.body || {};

    if (!summary || typeof summary !== 'string' || !summary.trim()) {
      return res.status(400).json({ ok: false, error: 'Summary is required.' });
    }

    const jiraBaseUrl = (bodyJiraBaseUrl || process.env.JIRA_BASE_URL || '').trim();
    const resolvedJiraUser = (jiraUsername || jiraEmail || process.env.JIRA_EMAIL || process.env.JIRA_USERNAME || '').trim();
    const jiraApiToken = (bodyJiraApiToken || process.env.JIRA_API_TOKEN || '').trim();
    const jiraProjectKey = (bodyJiraProjectKey || process.env.JIRA_PROJECT_KEY || 'DGQA').trim();

    const routingMeta = [
      team ? `Team: ${team}` : '',
      assignee ? `Suggested Assignee: ${assignee}` : ''
    ].filter(Boolean).join(' | ');

    const fullDescriptionText = routingMeta
      ? `${description || summary.trim()}\n\n${routingMeta}`
      : `${description || summary.trim()}`;

    // Forward to Jira Cloud REST API when base URL, username/email, and API token are provided
    if (jiraBaseUrl && resolvedJiraUser && jiraApiToken) {
      const authHeader = Buffer.from(`${resolvedJiraUser}:${jiraApiToken}`).toString('base64');
      const normalizedBaseUrl = jiraBaseUrl.replace(/\/+$/, '');

      const jiraPayload = {
        fields: {
          project: { key: jiraProjectKey },
          summary: summary.trim(),
          issuetype: { name: issueType },
          labels: Array.isArray(labels) ? labels.filter(Boolean) : [],
          description: {
            type: 'doc',
            version: 1,
            content: [
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: fullDescriptionText
                  }
                ]
              }
            ]
          }
        }
      };

      const jiraResponse = await fetch(`${normalizedBaseUrl}/rest/api/3/issue`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authHeader}`,
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(jiraPayload)
      });

      const jiraData = await jiraResponse.json().catch(() => ({}));

      if (!jiraResponse.ok) {
        return res.status(jiraResponse.status).json({
          ok: false,
          error: 'Jira API rejected the request.',
          details: jiraData
        });
      }

      return res.status(201).json({
        ok: true,
        key: jiraData.key,
        id: jiraData.id,
        url: `${normalizedBaseUrl}/browse/${jiraData.key}`,
        team,
        assignee
      });
    }

    // Dry-run response when Jira credentials are not provided
    return res.status(200).json({
      ok: true,
      mode: 'dry-run',
      message: 'Payload validated. Provide Jira Base URL, Jira Username/Email, and Jira API Key/Token (or set JIRA_BASE_URL, JIRA_EMAIL, and JIRA_API_TOKEN in environment variables) to create live Jira issues.',
      bug: {
        summary: summary.trim(),
        team,
        assignee,
        labels
      }
    });
  } catch (err) {
    console.error('Error in /api/jira/create-bug:', err);
    return res.status(500).json({
      ok: false,
      error: err?.message || 'Internal server error while processing bug request.'
    });
  }
});

// Global error handler
app.use((err, _req, res, _next) => {
  console.error('Unhandled server error:', err);
  res.status(500).json({ ok: false, error: 'Unexpected server error.' });
});

app.listen(PORT, () => {
  console.log(`DG QA Bug Studio server running on port ${PORT}`);
});