import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

// Parse JSON and URL-encoded bodies
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Serve static assets (including index.html) from the project root
app.use(express.static(__dirname));

// Health check endpoint for Render
app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok', uptime: process.uptime() });
});

// Serve index.html on root route
app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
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

    // If Jira credentials are configured in Render environment variables, forward to Jira Cloud REST API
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

    // Fallback response when Jira env vars are not yet set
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