const express = require('express');
const axios = require('axios');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const pool = require('../config/database');
const auth = require('../middleware/auth');
const { v4: uuidv4 } = require('uuid');
const { getUserPlanContext } = require('../services/subscriptionService');
const {
  PLAN_LIMITS,
  PLANS,
  MODELS,
  normalizeTier,
} = require('../config/plans');

const router = express.Router();

const ASSISTANT_PLACEHOLDER = 'Here is your generated Manim animation!';

// Context window limit
const CONTEXT_WINDOW_LIMIT = parseInt(process.env.CONTEXT_WINDOW_LIMIT || '10');
const ALL_VALID_QUALITIES = Array.from(
  new Set(PLANS.flatMap(plan => plan.allowedQualities || []))
);
const ALL_VALID_MODELS = Array.from(
  new Set(PLANS.flatMap(plan => plan.allowedModels || []))
);

const MANIM_RENDER_BACKEND = (process.env.MANIM_RENDER_BACKEND || 'lambda').toLowerCase();
const USE_LOCAL_RENDER = MANIM_RENDER_BACKEND === 'local';

const LOCAL_MAX_CONCURRENT = Math.max(
  1,
  parseInt(process.env.MANIM_LOCAL_MAX_CONCURRENT || '1')
);
let localActive = 0;
const localQueue = [];

const VIDEO_STORAGE_DIR = path.resolve(
  process.env.VIDEO_STORAGE_DIR || path.join(__dirname, '..', '..', 'storage', 'videos')
);

const normalizePublicPath = (value) => {
  if (!value) return '/media';
  const trimmed = value.startsWith('/') ? value : `/${value}`;
  return trimmed.endsWith('/') ? trimmed.slice(0, -1) : trimmed;
};

const VIDEO_PUBLIC_PATH = normalizePublicPath(process.env.VIDEO_PUBLIC_PATH || '/media');

const getPublicBaseUrl = (req) => {
  const base = process.env.PUBLIC_BASE_URL;
  if (base) return base.replace(/\/$/, '');
  return `${req.protocol}://${req.get('host')}`;
};

const buildVideoUrl = (req, filename) =>
  `${getPublicBaseUrl(req)}${VIDEO_PUBLIC_PATH}/${encodeURIComponent(filename)}`;

const ensureVideoStorageDir = async () => {
  await fs.promises.mkdir(VIDEO_STORAGE_DIR, { recursive: true });
};

const acquireLocalSlot = () =>
  new Promise(resolve => {
    if (localActive < LOCAL_MAX_CONCURRENT) {
      localActive += 1;
      resolve();
      return;
    }
    localQueue.push(resolve);
  });

const releaseLocalSlot = () => {
  localActive = Math.max(0, localActive - 1);
  if (localQueue.length > 0) {
    localActive += 1;
    const next = localQueue.shift();
    next();
  }
};

const withLocalSlot = async (fn) => {
  await acquireLocalSlot();
  try {
    return await fn();
  } finally {
    releaseLocalSlot();
  }
};

const parseWorkerOutput = (stdout) => {
  const lines = stdout.trim().split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    try {
      return JSON.parse(lines[i]);
    } catch (err) {
      // ignore non-JSON lines
    }
  }
  throw new Error('Failed to parse manim worker output');
};

const runLocalWorker = (payload) =>
  new Promise((resolve, reject) => {
    const pythonBin = process.env.MANIM_PYTHON_BIN || 'python3';
    const scriptPath = process.env.MANIM_WORKER_SCRIPT ||
      path.join(__dirname, '..', '..', 'manim_worker', 'run_generate.py');

    if (!fs.existsSync(scriptPath)) {
      const err = new Error(`Manim worker script not found: ${scriptPath}`);
      err.code = 'MANIM_WORKER_NOT_FOUND';
      reject(err);
      return;
    }

    const env = { ...process.env, PYTHONUNBUFFERED: '1' };
    const timeoutMs = parseInt(process.env.MANIM_WORKER_TIMEOUT_MS || '0');
    const proc = spawn(pythonBin, [scriptPath], {
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      cwd: path.dirname(scriptPath)
    });

    let stdout = '';
    let stderr = '';
    let timeout;

    if (timeoutMs > 0) {
      timeout = setTimeout(() => {
        proc.kill('SIGKILL');
        const err = new Error('Manim worker timed out');
        err.details = { timeoutMs };
        reject(err);
      }, timeoutMs);
    }

    proc.stdout.on('data', chunk => {
      stdout += chunk.toString();
    });
    proc.stderr.on('data', chunk => {
      stderr += chunk.toString();
    });

    proc.on('error', (err) => {
      if (timeout) clearTimeout(timeout);
      const error = new Error('Failed to start manim worker');
      error.details = { message: err.message };
      reject(error);
    });

    proc.on('close', (code) => {
      if (timeout) clearTimeout(timeout);
      if (!stdout.trim()) {
        const err = new Error('Manim worker returned empty output');
        err.details = { stderr, code };
        reject(err);
        return;
      }

      let data;
      try {
        data = parseWorkerOutput(stdout);
      } catch (parseErr) {
        const err = new Error('Failed to parse manim worker output');
        err.details = { stderr, stdout };
        reject(err);
        return;
      }

      if (code !== 0 || data.error) {
        const err = new Error(data.error || `Manim worker failed (code ${code})`);
        err.details = { ...data, stderr, code };
        reject(err);
        return;
      }

      resolve(data);
    });

    proc.stdin.write(JSON.stringify(payload));
    proc.stdin.end();
  });

const hydrateLocalVideo = async (data, req) => {
  if (!data) {
    throw new Error('Manim worker returned empty response');
  }

  let videoPath = data.video_path;
  let filename = data.video_filename || (videoPath ? path.basename(videoPath) : null);

  if (!videoPath && data.video_base64) {
    filename = filename || `manim-${data.job_id || Date.now()}.mp4`;
    videoPath = path.join(VIDEO_STORAGE_DIR, filename);
    const buffer = Buffer.from(data.video_base64, 'base64');
    await fs.promises.writeFile(videoPath, buffer);
  }

  if (!videoPath || !filename) {
    throw new Error('Manim worker did not return a video file');
  }

  const videoUrl = buildVideoUrl(req, filename);
  return {
    ...data,
    video_url: videoUrl,
    s3_key: `${VIDEO_PUBLIC_PATH}/${filename}`
  };
};

const getLambdaBaseUrl = () =>
  (process.env.LAMBDA_API_URL || '').replace(/\/generate\/?$/, '');

const buildLambdaHeaders = () => ({
  'Content-Type': 'application/json',
  ...(process.env.LAMBDA_API_KEY ? { 'x-api-key': process.env.LAMBDA_API_KEY } : {})
});

// Map frontend model value to actual API model name
const getApiModelName = (modelValue) => {
  const modelConfig = MODELS.find(m => m.value === modelValue);
  return modelConfig?.apiModel || modelValue;
};

const toIntOrNull = (value) => {
  if (value === undefined || value === null) return null;
  const num = Number(value);
  return Number.isFinite(num) ? Math.round(num) : null;
};

const extractTokenUsage = (data = {}) => {
  const usage = data.token_usage || data.usage || data.tokens || {};
  const promptTokens = toIntOrNull(
    usage.prompt_tokens ??
    usage.prompt ??
    data.prompt_tokens ??
    usage.input_tokens ??
    data.input_tokens
  );
  const completionTokens = toIntOrNull(
    usage.completion_tokens ??
    usage.completion ??
    data.completion_tokens ??
    usage.output_tokens ??
    data.output_tokens
  );
  const totalTokens = toIntOrNull(
    usage.total_tokens ??
    usage.total ??
    data.total_tokens ??
    data.token_count ??
    data.tokens_used ??
    data.totalTokens ??
    usage.tokens
  );

  const derivedTotal = totalTokens ?? (
    promptTokens !== null && completionTokens !== null
      ? promptTokens + completionTokens
      : null
  );

  const modelUsed = data.model || data.model_used || data.modelName || usage.model;

  const hasAnyTokenValue =
    promptTokens !== null ||
    completionTokens !== null ||
    derivedTotal !== null;

  if (!hasAnyTokenValue) return null;

  return {
    model: modelUsed,
    promptTokens,
    completionTokens,
    totalTokens: derivedTotal
  };
};

const isNonEmptyString = (value) => typeof value === 'string' && value.trim().length > 0;

const looksLikeManimCode = (content) => {
  if (!isNonEmptyString(content)) return false;
  const trimmed = content.trim();
  const lineCount = trimmed.split(/\r?\n/).length;
  const hasFence = trimmed.includes('```');
  const hintPatterns = [
    /from\s+manim\s+import/i,
    /\bclass\s+\w+\s*\(.*Scene.*\)/,
    /\bdef\s+construct\b/i,
    /\bself\.play\b/,
    /\bself\.wait\b/,
    /\bMathTex\b/,
    /\bAxes\b/,
  ];
  const hintMatches = hintPatterns.filter(pattern => pattern.test(trimmed)).length;

  if (hasFence) return true;
  if (hintMatches >= 2) return true;
  return lineCount >= 4 && hintMatches >= 1;
};

const sanitizeChatMessage = (row) => {
  const content = typeof row.content === 'string' ? row.content : '';
  const shouldRedact = row.role === 'assistant' && (
    isNonEmptyString(row.generated_code) || looksLikeManimCode(content)
  );
  const safeContent = shouldRedact ? ASSISTANT_PLACEHOLDER : content;
  const { generated_code, ...rest } = row;
  return { ...rest, content: safeContent };
};

const stripGeneratedCode = (payload) => {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return payload;
  const { generated_code, generatedCode, ...rest } = payload;
  return rest;
};

// Generate video (proxy to Lambda)
router.post('/generate', auth, async (req, res) => {
  try {
    const {
      prompt,
      session_id,
      quality = '480p',
      model = 'gemini-3-pro-preview',
      mode = 'landscape',
      // Note: substype removed - always use database tier for security
    } = req.body;

    if (!prompt) {
      return res.status(400).json({ error: 'Prompt is required' });
    }

    // Validate quality
    const selectedQuality = ALL_VALID_QUALITIES.includes(quality) ? quality : '480p';

    // Validate model
    const selectedModel = ALL_VALID_MODELS.includes(model) ? model : 'gemini-3-pro-preview';

    // Get user's subscription tier from database (authoritative source)
    const planContext = await getUserPlanContext(req.user.userId);
    if (!planContext) {
      return res.status(404).json({ error: 'User not found' });
    }

    const subscriptionTier = planContext.tier;  // 'free' or 'pro' from database
    const planDetails = PLANS.find(p => p.id === subscriptionTier) || PLANS[0];

    // Check user's usage for the current billing month:
    // - Pro: cycles from subscription_started_at
    // - Free: cycles from user.created_at
    const usageResult = planContext.cycleStart && planContext.cycleEnd
      ? await pool.query(
          `SELECT COUNT(*) as count
           FROM usage
           WHERE user_id = $1
             AND created_at >= $2
             AND created_at < $3`,
          [req.user.userId, planContext.cycleStart, planContext.cycleEnd]
        )
      : await pool.query(
          `SELECT COUNT(*) as count
           FROM usage
           WHERE user_id = $1
             AND created_at >= NOW() - INTERVAL '1 month'`,
          [req.user.userId]
        );
    const usageCount = parseInt(usageResult.rows[0].count);

    // Define limits per tier
    const monthlyLimit =
      planDetails?.renders || PLAN_LIMITS[subscriptionTier] || PLAN_LIMITS.free;

    // Check if user has exceeded their limit
    if (usageCount >= monthlyLimit) {
      return res.status(429).json({
        error: 'Monthly limit exceeded',
        usage: { current: usageCount, limit: monthlyLimit, remaining: 0 },
        message: `You've reached your monthly limit of ${monthlyLimit} videos. Please upgrade your plan.`
      });
    }

    // Enforce plan-based feature access
    const allowedQualities = planDetails.allowedQualities || ['480p'];
    if (!allowedQualities.includes(selectedQuality)) {
      return res.status(403).json({
        error: 'Upgrade required for selected quality',
        requiredPlan: 'pro',
        message: 'Upgrade to Pro to render in this quality.',
      });
    }

    const allowedModels = planDetails.allowedModels || ['claude-sonnet-4-5'];
    if (!allowedModels.includes(selectedModel)) {
      return res.status(403).json({
        error: 'Upgrade required for selected model',
        requiredPlan: 'pro',
        message: 'Upgrade to Pro to use this model.',
      });
    }

    const allowedModes = ['landscape', 'portrait'];
    const selectedMode = allowedModes.includes((mode || '').toLowerCase())
      ? mode.toLowerCase()
      : 'landscape';

    // Session management
    let currentSessionId = session_id;
    let conversationHistory = [];

    // Create or retrieve session
    if (!currentSessionId) {
      // Create new session
      currentSessionId = uuidv4();
      await pool.query(
        'INSERT INTO chat_sessions (user_id, session_id, title) VALUES ($1, $2, $3)',
        [req.user.userId, currentSessionId, prompt.substring(0, 100)]
      );
    } else {
      // Verify session belongs to user and exists
      const sessionCheck = await pool.query(
        'SELECT id FROM chat_sessions WHERE session_id = $1 AND user_id = $2',
        [currentSessionId, req.user.userId]
      );

      if (sessionCheck.rows.length === 0) {
        // Session doesn't exist, create new one
        currentSessionId = uuidv4();
        await pool.query(
          'INSERT INTO chat_sessions (user_id, session_id, title) VALUES ($1, $2, $3)',
          [req.user.userId, currentSessionId, prompt.substring(0, 100)]
        );
      } else {
        // Load conversation history for context
        const historyResult = await pool.query(
          `SELECT role, content, prompt, generated_code FROM chat_messages
           WHERE session_id = $1
           ORDER BY created_at DESC
           LIMIT $2`,
          [currentSessionId, CONTEXT_WINDOW_LIMIT * 2]
        );

        // Reverse to get chronological order and build proper context
        conversationHistory = historyResult.rows.reverse().map(msg => {
          if (msg.role === 'user') {
            // For user messages, use the original prompt
            return {
              role: msg.role,
              content: `Generate Manim code for: ${msg.prompt || msg.content}`
            };
          } else {
            // For assistant messages, send the actual content we saved
            // This provides context to the AI about what was previously generated
            return {
              role: msg.role,
              content: msg.content || 'I generated a Manim animation for your request.'
            };
          }
        });

        // Update session activity
        await pool.query(
          'UPDATE chat_sessions SET last_activity = NOW(), updated_at = NOW() WHERE session_id = $1',
          [currentSessionId]
        );
      }
    }

    // Add user message to history
    await pool.query(
      'INSERT INTO chat_messages (session_id, role, content, prompt) VALUES ($1, $2, $3, $4)',
      [currentSessionId, 'user', prompt, prompt]
    );

    const pollJobStatus = async (statusUrl, jobId, maxMs) => {
      const start = Date.now();
      const intervalMs = parseInt(process.env.LAMBDA_STATUS_POLL_MS || '3000');
      let lastStatus = null;
      let lastStage = null;

      while (Date.now() - start < maxMs) {
        let statusResp;
        try {
          statusResp = await axios.get(statusUrl, { timeout: 15000 });
        } catch (err) {
          console.error('Status poll error:', err.message);
          if (err.response) {
            console.error('Status poll resp:', err.response.status, err.response.data);
          }
          throw err;
        }
        lastStatus = statusResp.data;
        const { stage, stage_message, progress } = statusResp.data || {};
        const status = statusResp.data?.status;

        if (stage && stage !== lastStage) {
          console.log(
            '[Lambda job]', jobId,
            'stage:', stage,
            stage_message || '',
            typeof progress === 'number' ? `progress: ${progress}%` : ''
          );
          lastStage = stage;
        }

        if (status === 'completed' || statusResp.data?.video_url) {
          return statusResp.data;
        }
        if (status === 'failed') {
          const err = new Error(statusResp.data?.error || 'Job failed');
          err.details = statusResp.data;
          throw err;
        }
        await new Promise(r => setTimeout(r, intervalMs));
      }

      const err = new Error('Job status check timed out');
      err.details = { job_id: jobId, lastStatus };
      throw err;
    };

    // Call render backend (local worker or Lambda)
    try {
      const defaultPollMs = 600000; // default 10 minutes for generation
      const pollMaxMs = parseInt(process.env.LAMBDA_STATUS_TIMEOUT_MS || `${defaultPollMs}`);

      // Always use database subscription tier (never trust client-provided substype)
      const effectiveSubtype = subscriptionTier === 'pro' ? 'pro' : 'free';

      const renderPayload = {
        prompt,
        session_id: currentSessionId,
        user_id: req.user.userId,
        quality: selectedQuality,
        model: getApiModelName(selectedModel),
        mode: selectedMode,
        conversation_history: conversationHistory,
        substype: effectiveSubtype
      };

      let finalData;

      if (USE_LOCAL_RENDER) {
        await ensureVideoStorageDir();
        console.log('Running local Manim worker with payload:', {
          ...renderPayload,
          prompt: `[${prompt.length} chars]`
        });

        finalData = await withLocalSlot(async () => {
          const workerData = await runLocalWorker({
            ...renderPayload,
            output_dir: VIDEO_STORAGE_DIR
          });
          return hydrateLocalVideo(workerData, req);
        });
      } else {
        const lambdaHeaders = buildLambdaHeaders();
        if (!process.env.LAMBDA_API_URL) {
          throw new Error('LAMBDA_API_URL is not configured');
        }

        console.log('Calling Lambda with payload:', {
          ...renderPayload,
          prompt: `[${prompt.length} chars]`
        });

        const lambdaBase = getLambdaBaseUrl();
        const response = await axios.post(
          process.env.LAMBDA_API_URL,
          renderPayload,
          {
            headers: lambdaHeaders,
            timeout: 180000 // 3 minutes timeout for higher quality
          }
        );

        console.log('Lambda response status:', response.status);
        console.log('Lambda response data keys:', Object.keys(response.data || {}));
        if (response.data?.compute_type) {
          console.log(`🚀 Video generation using: ${response.data.compute_type.toUpperCase()} compute (quality: ${selectedQuality})`);
        }
        if (response.data?.video_url) {
          console.log('Lambda returned video_url:', response.data.video_url);
        }
        if (response.data?.title) {
          console.log('AI-generated title:', response.data.title);
        }
        if (response.data?.generated_code) {
          console.log('Manim code generated:', response.data.generated_code.substring(0, 100) + '...');
        }

        finalData = response.data;

        if (finalData?.video_path && !finalData.video_url) {
          finalData = await hydrateLocalVideo(finalData, req);
        }

        // If Lambda responds with async job info, poll the status endpoint
        if (!finalData?.video_url && (response.data?.status_url || response.data?.job_id)) {
          const rawStatusUrl = response.data.status_url;
          const statusUrl = rawStatusUrl
            ? rawStatusUrl.startsWith('http')
              ? rawStatusUrl
              : `${lambdaBase}${rawStatusUrl.startsWith('/') ? '' : '/'}${rawStatusUrl}`
            : `${lambdaBase}/status/${response.data.job_id}`;
          console.log('Polling job status at:', statusUrl);
          finalData = await pollJobStatus(statusUrl, response.data.job_id, pollMaxMs);
          console.log('Final job status:', finalData.status, 'video_url:', finalData.video_url);
          if (finalData.title) {
            console.log('AI-generated title:', finalData.title);
          }
          if (finalData.generated_code) {
            console.log('Manim code generated:', finalData.generated_code.substring(0, 100) + '...');
          }
          finalData.status_url = statusUrl;
        } else if (response.data?.job_id) {
          // Ensure status_url is always present for clients to poll if needed
          finalData.status_url =
            response.data.status_url ||
            `${lambdaBase}/status/${response.data.job_id}`;
        }
      }

      // Update session title with AI-generated title if provided
      if (finalData.title) {
        try {
          await pool.query(
            'UPDATE chat_sessions SET title = $1, updated_at = NOW() WHERE session_id = $2',
            [finalData.title, currentSessionId]
          );
          console.log('Updated session title to:', finalData.title);
        } catch (titleError) {
          console.error('Failed to update session title:', titleError);
        }
      }

      const tokenUsage = extractTokenUsage(finalData);

      if (tokenUsage) {
        const modelUsed =
          tokenUsage.model ||
          getApiModelName(selectedModel) ||
          selectedModel;

        try {
          await pool.query(
            `INSERT INTO model_usage (
              user_id,
              session_id,
              model,
              prompt_tokens,
              completion_tokens,
              total_tokens
            ) VALUES ($1, $2, $3, $4, $5, $6)`,
            [
              req.user.userId,
              currentSessionId,
              modelUsed,
              tokenUsage.promptTokens,
              tokenUsage.completionTokens,
              tokenUsage.totalTokens
            ]
          );
        } catch (dbError) {
          console.error('Failed to record model usage:', dbError);
        }
      }

      // Track usage
      await pool.query(
        'INSERT INTO usage (user_id, session_id, prompt, video_url, s3_key, quality, generated_code, status) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
        [
          req.user.userId,
          currentSessionId,
          prompt,
          finalData.video_url || '',
          finalData.s3_key || '',
          selectedQuality,
          finalData.generated_code || '',
          'completed'
        ]
      );

      // Add assistant message to history with a meaningful description
      const assistantContent = `I generated a Manim animation for your request. The animation has been rendered successfully in ${selectedQuality} quality.`;
      await pool.query(
        'INSERT INTO chat_messages (session_id, role, content, generated_code, video_url, s3_key, quality) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [
          currentSessionId,
          'assistant',
          assistantContent,
          finalData.generated_code || '',
          finalData.video_url || '',
          finalData.s3_key || '',
          selectedQuality
        ]
      );

      // Clean up old messages beyond context window
      await pool.query(
        `DELETE FROM chat_messages
         WHERE session_id = $1
         AND id NOT IN (
           SELECT id FROM chat_messages
           WHERE session_id = $1
           ORDER BY created_at DESC
           LIMIT $2
         )`,
        [currentSessionId, CONTEXT_WINDOW_LIMIT * 2]
      );

      const sanitizedFinalData = stripGeneratedCode(finalData);
      res.json({
        ...sanitizedFinalData,
        session_id: currentSessionId,
        status_url: finalData.status_url,
        quality: selectedQuality,
        model: selectedModel,
        mode: selectedMode,
        title: finalData.title,
        usage: {
          current: usageCount + 1,
          limit: monthlyLimit,
          remaining: Math.max(0, monthlyLimit - usageCount - 1)
        }
      });
    } catch (renderError) {
      console.error(`${USE_LOCAL_RENDER ? 'Local worker' : 'Lambda'} API error:`, renderError.message);
      if (renderError.response) {
        console.error('Lambda status:', renderError.response.status);
        console.error('Lambda data:', renderError.response.data);
      }

      const lambdaBase = getLambdaBaseUrl();
      const fallbackJobId =
        renderError.response?.data?.job_id || renderError.details?.job_id;
      const statusUrl = !USE_LOCAL_RENDER
        ? (
          renderError.response?.data?.status_url ||
          renderError.details?.status_url ||
          (fallbackJobId ? `${lambdaBase}/status/${fallbackJobId}` : undefined)
        )
        : undefined;

      // Track failed attempt
      await pool.query(
        'INSERT INTO usage (user_id, session_id, prompt, quality, status) VALUES ($1, $2, $3, $4, $5)',
        [req.user.userId, currentSessionId, prompt, selectedQuality, 'failed']
      );

      res.status(renderError.response?.status || 500).json({
        error: 'Video generation failed',
        message: renderError.response?.data?.error || renderError.message,
        session_id: currentSessionId,
        details: renderError.response?.data || renderError.details,
        job_id: fallbackJobId,
        status_url: statusUrl
      });
    }
  } catch (error) {
    console.error('Video generation error:', error);
    res.status(500).json({ error: 'Server error during video generation' });
  }
});

// Proxy job status for clients (includes stage/progress)
router.get('/status/:jobId', auth, async (req, res) => {
  if (USE_LOCAL_RENDER) {
    return res.status(400).json({
      error: 'Status polling is not available in local render mode'
    });
  }

  const { jobId } = req.params;
  const lambdaBase = getLambdaBaseUrl();
  const statusUrl = `${lambdaBase}/status/${jobId}`;

  try {
    const response = await axios.get(statusUrl, {
      headers: buildLambdaHeaders(),
      timeout: 20000
    });
    const sanitizedStatus = stripGeneratedCode(response.data || {});
    res.json({
      ...sanitizedStatus,
      status_url: statusUrl
    });
  } catch (error) {
    console.error('Lambda status proxy error:', error.message);
    if (error.response) {
      console.error('Lambda status proxy details:', error.response.data);
    }
    res.status(error.response?.status || 500).json({
      error: 'Failed to fetch job status',
      job_id: jobId,
      status_url: statusUrl,
      details: error.response?.data
    });
  }
});

// Get user's videos
router.get('/', auth, async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 50;
    const offset = parseInt(req.query.offset) || 0;

    const result = await pool.query(
      'SELECT id, prompt, video_url, s3_key, status, created_at FROM usage WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3',
      [req.user.userId, limit, offset]
    );

    // Get total count
    const countResult = await pool.query(
      'SELECT COUNT(*) as total FROM usage WHERE user_id = $1',
      [req.user.userId]
    );

    res.json({
      videos: result.rows,
      total: parseInt(countResult.rows[0].total),
      limit,
      offset
    });
  } catch (error) {
    console.error('Get videos error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get usage stats
router.get('/stats', auth, async (req, res) => {
  try {
    const planContext = await getUserPlanContext(req.user.userId);
    if (!planContext) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Monthly usage (billing-cycle-based)
    const monthlyUsage = planContext.cycleStart && planContext.cycleEnd
      ? await pool.query(
          `SELECT COUNT(*) as count
           FROM usage
           WHERE user_id = $1
             AND created_at >= $2
             AND created_at < $3`,
          [req.user.userId, planContext.cycleStart, planContext.cycleEnd]
        )
      : await pool.query(
          `SELECT COUNT(*) as count
           FROM usage
           WHERE user_id = $1
             AND created_at >= NOW() - INTERVAL '1 month'`,
          [req.user.userId]
        );

    // Total usage
    const totalUsage = await pool.query(
      'SELECT COUNT(*) as count FROM usage WHERE user_id = $1',
      [req.user.userId]
    );

    const normalizedTier = planContext.tier;
    const planDetails =
      PLANS.find(p => p.id === normalizedTier) || PLANS.find(p => p.id === 'free');
    const monthlyLimit =
      planDetails?.renders || PLAN_LIMITS[normalizedTier] || PLAN_LIMITS.free;

    res.json({
      monthly: parseInt(monthlyUsage.rows[0].count),
      total: parseInt(totalUsage.rows[0].count),
      limit: monthlyLimit,
      remaining: Math.max(0, monthlyLimit - parseInt(monthlyUsage.rows[0].count)),
      subscription_tier: normalizedTier,
      cycleStart: planContext.cycleStart ? planContext.cycleStart.toISOString() : null,
      cycleEnd: planContext.cycleEnd ? planContext.cycleEnd.toISOString() : null,
    });
  } catch (error) {
    console.error('Get stats error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get user's chat sessions
router.get('/sessions', auth, async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 50;
    const offset = parseInt(req.query.offset) || 0;

    const result = await pool.query(
      'SELECT session_id, title, created_at, updated_at, last_activity FROM chat_sessions WHERE user_id = $1 ORDER BY last_activity DESC LIMIT $2 OFFSET $3',
      [req.user.userId, limit, offset]
    );

    const countResult = await pool.query(
      'SELECT COUNT(*) as total FROM chat_sessions WHERE user_id = $1',
      [req.user.userId]
    );

    res.json({
      sessions: result.rows,
      total: parseInt(countResult.rows[0].total),
      limit,
      offset
    });
  } catch (error) {
    console.error('Get sessions error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get messages for a session
router.get('/sessions/:sessionId/messages', auth, async (req, res) => {
  try {
    const { sessionId } = req.params;

    // Verify session belongs to user
    const sessionCheck = await pool.query(
      'SELECT id FROM chat_sessions WHERE session_id = $1 AND user_id = $2',
      [sessionId, req.user.userId]
    );

    if (sessionCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Session not found' });
    }

    const result = await pool.query(
      'SELECT role, content, prompt, generated_code, video_url, s3_key, quality, created_at FROM chat_messages WHERE session_id = $1 ORDER BY created_at ASC',
      [sessionId]
    );

    const messages = result.rows.map(sanitizeChatMessage);
    res.json({
      session_id: sessionId,
      messages
    });
  } catch (error) {
    console.error('Get messages error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete a session
router.delete('/sessions/:sessionId', auth, async (req, res) => {
  try {
    const { sessionId } = req.params;

    // Verify session belongs to user
    const sessionCheck = await pool.query(
      'SELECT id FROM chat_sessions WHERE session_id = $1 AND user_id = $2',
      [sessionId, req.user.userId]
    );

    if (sessionCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Session not found' });
    }

    // Delete session (messages will be deleted automatically due to CASCADE)
    await pool.query(
      'DELETE FROM chat_sessions WHERE session_id = $1 AND user_id = $2',
      [sessionId, req.user.userId]
    );

    res.json({ message: 'Session deleted successfully' });
  } catch (error) {
    console.error('Delete session error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
