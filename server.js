// ... existing code ...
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
// ... existing code ...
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
// ... existing code ...
  if (includeNotes || cleanNote) {
    lines.push('Notes:');
    if (cleanNote) {
      lines.push(`- Note: ${cleanNote}`);
    }
    if (includeNotes) {
      lines.push(
        '- Note-1: Note which platforms reproduce the issue and whether any platform behaves as expected.',
        '- Note-2: Compare Stage vs. Stage2 and AI Store (9800, 11817, 9822, 21456) vs. Omni Store (6993, 3178, 10300) context.',
        `- Note-3: ${note3}`
      );
    }
  }

  if (evidenceItems.length > 0) {
// ... existing code ...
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

// Upload screenshot buffers directly to a created Jira issue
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

// Jira bug creation endpoint with Bug Environment, TeamName, Assignee, Labels, and Screenshot Attachments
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
      jiraBaseUrl = '',
      jiraProjectKey = 'DSE',
      jiraUsername = '',
      jiraApiToken = ''
    } = { ...parsedFields, platforms: parsedPlatforms };
// ... existing code ...
    if (jiraResp.ok && jiraData.key) {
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
        priority,
        attachments: attachmentSummary.uploaded,
        attachmentErrors: attachmentSummary.errors
      });
    }
// ... existing code ...