import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

// Parse JSON and URL-encoded request bodies
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Serve static assets (including index.html) from the project root
app.use(express.static(__dirname));

// Health check endpoint for Render
app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok', uptime: process.uptime() });
});

// Serve index.html on the root route
app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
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
        message: 'Set GEMINI_API_KEY in Render environment variables to run server-side vision/OCR analysis.'
      });
    }

    const parts = [
      {
        text: [
          'You are a senior Dollar General QA engineer performing OCR and visual defect inspection on uploaded screenshots.',
          'Extract visible UI text, error messages, screen/page names, badges, prices, coupons/rewards/DG Cash/ERC/DoorDash details, and discrepancies.',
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
      team = 'AppDev Cloud Engineering',
      assignee = 'Jennifer Reader',
      issueType = 'Bug'
    } = req.body || {};

    if (!summary || typeof summary !== 'string' || !summary.trim()) {
      return res.status(400).json({ ok: false, error: 'Summary is required.' });
    }

    const jiraBaseUrl = process.env.JIRA_BASE_URL;
    const jiraEmail = process.env.JIRA_EMAIL;
    const jiraApiToken = process.env.JIRA_API_TOKEN;
    const jiraProjectKey = process.env.JIRA_PROJECT_KEY || 'DGQA';

    // Forward to Jira Cloud REST API when credentials are configured in environment variables
    if (jiraBaseUrl && jiraEmail && jiraApiToken) {
      const authHeader = Buffer.from(`${jiraEmail}:${jiraApiToken}`).toString('base64');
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
                    text: `${description || summary.trim()}\n\nTeam: ${team} | Suggested Assignee: ${assignee}`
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
        url: `${normalizedBaseUrl}/browse/${jiraData.key}`
      });
    }

    // Dry-run response when Jira environment variables are not configured
    return res.status(200).json({
      ok: true,
      mode: 'dry-run',
      message: 'Payload validated. Set JIRA_BASE_URL, JIRA_EMAIL, and JIRA_API_TOKEN in environment variables to create live Jira issues.',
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
  console.log(`DG QA Bug Generator server running on port ${PORT}`);
});