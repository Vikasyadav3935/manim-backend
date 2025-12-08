const express = require('express');
const auth = require('../middleware/auth');
const pool = require('../config/database');

const router = express.Router();

// Report content
router.post('/reports', auth, async (req, res) => {
  try {
    const { contentId, contentType, reason, details } = req.body;
    const userId = req.user.userId;

    // Validate input
    if (!contentType || !reason) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const validContentTypes = ['video', 'message', 'chat'];
    const validReasons = ['offensive', 'inappropriate', 'misleading', 'copyright', 'spam', 'other'];

    if (!validContentTypes.includes(contentType)) {
      return res.status(400).json({ error: 'Invalid content type' });
    }

    if (!validReasons.includes(reason)) {
      return res.status(400).json({ error: 'Invalid report reason' });
    }

    // Create reports table if it doesn't exist
    await pool.query(`
      CREATE TABLE IF NOT EXISTS content_reports (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL,
        content_id VARCHAR(255),
        content_type VARCHAR(50) NOT NULL,
        reason VARCHAR(50) NOT NULL,
        details TEXT,
        status VARCHAR(20) DEFAULT 'pending',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        reviewed_at TIMESTAMP,
        reviewed_by INTEGER
      )
    `);

    // Insert the report
    const result = await pool.query(
      `INSERT INTO content_reports (user_id, content_id, content_type, reason, details, status)
       VALUES ($1, $2, $3, $4, $5, 'pending')
       RETURNING id, created_at`,
      [userId, contentId || null, contentType, reason, details || null]
    );

    console.log(`Content report created: ${result.rows[0].id} by user ${userId}`);

    res.json({
      success: true,
      message: 'Thank you for your report. We will review it shortly.',
      reportId: result.rows[0].id,
      createdAt: result.rows[0].created_at,
    });
  } catch (error) {
    console.error('Create report error:', error);
    res.status(500).json({ error: 'Failed to submit report', details: error.message });
  }
});

// Get user's reports (optional - for users to see their report history)
router.get('/reports/my-reports', auth, async (req, res) => {
  try {
    const userId = req.user.userId;

    const result = await pool.query(
      `SELECT id, content_id, content_type, reason, details, status, created_at
       FROM content_reports
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [userId]
    );

    res.json({
      reports: result.rows,
      count: result.rows.length,
    });
  } catch (error) {
    // If table doesn't exist yet, return empty array
    if (error.code === '42P01') {
      return res.json({ reports: [], count: 0 });
    }
    console.error('Get reports error:', error);
    res.status(500).json({ error: 'Failed to fetch reports' });
  }
});

// Admin: Get all reports (optional - for moderation dashboard)
router.get('/reports/all', auth, async (req, res) => {
  try {
    // TODO: Add admin check middleware
    // For now, this is just a placeholder for future admin functionality

    const { status, limit = 100 } = req.query;

    let query = `
      SELECT r.id, r.user_id, r.content_id, r.content_type, r.reason, r.details,
             r.status, r.created_at, u.email as reporter_email
      FROM content_reports r
      LEFT JOIN users u ON r.user_id = u.id
    `;

    const params = [];

    if (status) {
      query += ` WHERE r.status = $1`;
      params.push(status);
    }

    query += ` ORDER BY r.created_at DESC LIMIT $${params.length + 1}`;
    params.push(parseInt(limit));

    const result = await pool.query(query, params);

    res.json({
      reports: result.rows,
      count: result.rows.length,
    });
  } catch (error) {
    console.error('Get all reports error:', error);
    res.status(500).json({ error: 'Failed to fetch reports' });
  }
});

module.exports = router;
