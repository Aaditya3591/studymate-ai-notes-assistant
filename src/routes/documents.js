const express = require('express');
const pool = require('../db');
const requireAuth = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth);

function parseId(rawId) {
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }
  return id;
}


router.post('/', async (req, res) => {
  const { title, content } = req.body || {};
  if (typeof title !== 'string' || title.trim() === '' || title.trim().length > 200) {
    return res.status(400).json({ error: 'Valid title is required' });
  }
  if (typeof content !== 'string') {
    return res.status(400).json({ error: 'Content must be a string' });
  }
  try {
    const result = await pool.query(
      'INSERT INTO documents (user_id, title, content) VALUES ($1, $2, $3) RETURNING id, title, content, created_at',
      [req.userId, title.trim(), content]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});


router.get('/', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, title, created_at FROM documents WHERE user_id = $1 ORDER BY created_at DESC, id DESC',
      [req.userId]
    );
    res.status(200).json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});


router.get('/:id', async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) {
    return res.status(400).json({ error: 'Invalid document id' });
  }
  try {
    const result = await pool.query(
      'SELECT id, title, content, created_at FROM documents WHERE id = $1 AND user_id = $2',
      [id, req.userId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Document not found' });
    }
    res.status(200).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});



router.put('/:id', async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) {
    return res.status(400).json({ error: 'Invalid document id' });
  }
  const { title, content } = req.body || {};
  if (title === undefined && content === undefined) {
    return res.status(400).json({ error: 'Provide title or content to update' });
  }
  let cleanTitle = null;
  if (title !== undefined) {
    if (typeof title !== 'string' || title.trim() === '' || title.trim().length > 200) {
      return res.status(400).json({ error: 'Valid title is required' });
    }
    cleanTitle = title.trim();
  }
  if (content !== undefined && typeof content !== 'string') {
    return res.status(400).json({ error: 'Content must be a string' });
  }
  const cleanContent = content === undefined ? null : content;
  try {
    const result = await pool.query(
      `UPDATE documents
       SET title = COALESCE($1, title),
           content = COALESCE($2, content)
       WHERE id = $3 AND user_id = $4
       RETURNING id, title, content, created_at`,
      [cleanTitle, cleanContent, id, req.userId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Document not found' });
    }
    res.status(200).json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});



router.delete('/:id', async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) {
    return res.status(400).json({ error: 'Invalid document id' });
  }
  try {
    const result = await pool.query(
      'DELETE FROM documents WHERE id = $1 AND user_id = $2 RETURNING id',
      [id, req.userId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Document not found' });
    }
    res.status(200).json({ deleted: true, id: result.rows[0].id });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  }
});



module.exports = router;