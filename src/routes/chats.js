const express = require('express');
const router = express.Router();
const pool = require('../config/database');
const auth = require('../middleware/auth');

const ASSISTANT_PLACEHOLDER = 'Here is your generated Manim animation!';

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

// Get all chat sessions for a user
router.get('/sessions', auth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT
        cs.id,
        cs.session_id,
        cs.title,
        cs.created_at,
        cs.updated_at,
        cs.last_activity,
        COUNT(cm.id) as message_count,
        MAX(cm.created_at) as last_message_at
      FROM chat_sessions cs
      LEFT JOIN chat_messages cm ON cs.session_id = cm.session_id
      WHERE cs.user_id = $1
      GROUP BY cs.id, cs.session_id, cs.title, cs.created_at, cs.updated_at, cs.last_activity
      ORDER BY cs.last_activity DESC`,
      [req.user.userId]
    );

    res.json({
      success: true,
      sessions: result.rows
    });
  } catch (error) {
    console.error('Error fetching chat sessions:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch chat sessions'
    });
  }
});

// Get messages for a specific chat session
router.get('/sessions/:sessionId/messages', auth, async (req, res) => {
  try {
    const { sessionId } = req.params;

    // Verify session belongs to user
    const sessionCheck = await pool.query(
      'SELECT id FROM chat_sessions WHERE session_id = $1 AND user_id = $2',
      [sessionId, req.user.userId]
    );

    if (sessionCheck.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Chat session not found'
      });
    }

    const result = await pool.query(
      `SELECT
        id,
        role,
        content,
        prompt,
        generated_code,
        video_url,
        s3_key,
        created_at
      FROM chat_messages
      WHERE session_id = $1
      ORDER BY created_at ASC`,
      [sessionId]
    );

    const messages = result.rows.map(sanitizeChatMessage);
    res.json({
      success: true,
      messages
    });
  } catch (error) {
    console.error('Error fetching messages:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch messages'
    });
  }
});

// Create a new chat session
router.post('/sessions', auth, async (req, res) => {
  try {
    const { sessionId, title } = req.body;

    const result = await pool.query(
      `INSERT INTO chat_sessions (user_id, session_id, title, created_at, updated_at, last_activity)
      VALUES ($1, $2, $3, NOW(), NOW(), NOW())
      RETURNING *`,
      [req.user.userId, sessionId, title || 'New Chat']
    );

    res.json({
      success: true,
      session: result.rows[0]
    });
  } catch (error) {
    console.error('Error creating chat session:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to create chat session'
    });
  }
});

// Add a message to a chat session
router.post('/sessions/:sessionId/messages', auth, async (req, res) => {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const { sessionId } = req.params;
    const { role, content, prompt, generatedCode, videoUrl, s3Key } = req.body;
    const rawContent = typeof content === 'string' ? content : '';
    const shouldRedact = role === 'assistant' && (
      isNonEmptyString(generatedCode) || looksLikeManimCode(rawContent)
    );
    const contentToStore = shouldRedact ? ASSISTANT_PLACEHOLDER : rawContent;

    // Verify session belongs to user
    const sessionCheck = await client.query(
      'SELECT id FROM chat_sessions WHERE session_id = $1 AND user_id = $2',
      [sessionId, req.user.userId]
    );

    if (sessionCheck.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({
        success: false,
        error: 'Chat session not found'
      });
    }

    // Insert message
    const messageResult = await client.query(
      `INSERT INTO chat_messages (session_id, role, content, prompt, generated_code, video_url, s3_key, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
      RETURNING *`,
      [sessionId, role, contentToStore, prompt, generatedCode, videoUrl, s3Key]
    );

    // Update session last_activity
    await client.query(
      'UPDATE chat_sessions SET last_activity = NOW(), updated_at = NOW() WHERE session_id = $1',
      [sessionId]
    );

    await client.query('COMMIT');

    res.json({
      success: true,
      message: sanitizeChatMessage(messageResult.rows[0])
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error adding message:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to add message'
    });
  } finally {
    client.release();
  }
});

// Update chat session title
router.patch('/sessions/:sessionId', auth, async (req, res) => {
  try {
    const { sessionId } = req.params;
    const { title } = req.body;

    const result = await pool.query(
      `UPDATE chat_sessions
      SET title = $1, updated_at = NOW()
      WHERE session_id = $2 AND user_id = $3
      RETURNING *`,
      [title, sessionId, req.user.userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Chat session not found'
      });
    }

    res.json({
      success: true,
      session: result.rows[0]
    });
  } catch (error) {
    console.error('Error updating session:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to update session'
    });
  }
});

// Delete a chat session
router.delete('/sessions/:sessionId', auth, async (req, res) => {
  try {
    const { sessionId } = req.params;

    const result = await pool.query(
      'DELETE FROM chat_sessions WHERE session_id = $1 AND user_id = $2 RETURNING *',
      [sessionId, req.user.userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Chat session not found'
      });
    }

    res.json({
      success: true,
      message: 'Chat session deleted successfully'
    });
  } catch (error) {
    console.error('Error deleting session:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to delete session'
    });
  }
});

module.exports = router;
