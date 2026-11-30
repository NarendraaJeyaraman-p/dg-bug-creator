import express from 'express';
const app = express();
app.use(express.json());

app.post('/api/jira/create-bug', async (req, res) => {
  try {
    const { summary, description, labels = [], team = 'Search, Browse, SEO', assignee = 'Akshita Khetarpa' } = req.body;
    if (!summary) return res.status(400).json({ error: 'Summary is required' });
    // Forward payload to Jira REST API using JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN env vars
    return res.status(200).json({ ok: true, received: { summary, team, assignee, labels } });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.listen(process.env.PORT || 3000, () => console.log('DG Jira Proxy running'));