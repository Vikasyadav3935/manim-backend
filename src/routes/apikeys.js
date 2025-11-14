const express = require('express');
const crypto = require('crypto');
const pool = require('../config/database');
const auth = require('../middleware/auth');

const router = express.Router();

// Get all API keys for user
router.get('/', auth, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, name, key, created_at, last_used FROM api_keys WHERE user_id = $1 ORDER BY created_at DESC',
      [req.user.userId]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Get API keys error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Create new API key
router.post('/', auth, async (req, res) => {
  try {
    const { name } = req.body;
    const apiKey = 'sk_' + crypto.randomBytes(32).toString('hex');

    const result = await pool.query(
      'INSERT INTO api_keys (user_id, key, name) VALUES ($1, $2, $3) RETURNING id, name, key, created_at',
      [req.user.userId, apiKey, name || 'Untitled Key']
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Create API key error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete API key
router.delete('/:id', auth, async (req, res) => {
  try {
    const result = await pool.query(
      'DELETE FROM api_keys WHERE id = $1 AND user_id = $2 RETURNING id',
      [req.params.id, req.user.userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'API key not found' });
    }

    res.json({ message: 'API key deleted successfully' });
  } catch (error) {
    console.error('Delete API key error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
