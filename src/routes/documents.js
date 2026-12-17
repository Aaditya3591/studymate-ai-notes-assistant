const express = require('express');
const path = require('path');
const multer = require('multer');
const pool = require('../db');
const requireAuth = require('../middleware/auth');
const { chunkText } = require('../chunker');

const router = express.Router();

router.use(requireAuth);

function parseId(rawId) {
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }
  return id;
}

async function insertChunks(client, documentId, chunks) {
  if (chunks.length === 0) return;
  const docIds = chunks.map(() => documentId);
  const indices = chunks.map((_, i) => i);
  await client.query(
    `INSERT INTO chunks (document_id, chunk_index, text)
     SELECT * FROM UNNEST($1::int[], $2::int[], $3::text[])`,
    [docIds, indices, chunks]
  );
}

const MAX_FILE_SIZE = 2 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set(['.txt', '.md']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      const err = new Error('Only .txt and .md files are allowed');
      err.status = 400;
      return cb(err);
    }
    cb(null, true);
  },
});

router.post('/', async (req, res) => {
  const { title, content } = req.body ?? {};
  if (typeof title !== 'string' || title.trim() === '') {
    return res.status(400).json({ error: 'Title is required' });
  }
  if (typeof content !== 'string') {
    return res.status(400).json({ error: 'Content is required' });
  }
  const chunks = chunkText(content);
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const result = await client.query(
      'INSERT INTO documents (user_id, title, content) VALUES ($1, $2, $3) RETURNING id, title, content, created_at',
      [req.userId, title.trim(), content]
    );
    const doc = result.rows[0];
    await insertChunks(client, doc.id, chunks);
    await client.query('COMMIT');
    res.status(201).json({ ...doc, chunk_count: chunks.length });
  } catch (err) {
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch (_) {}
    }
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  } finally {
    if (client) client.release();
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


router.post('/upload', upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }

  const buffer = req.file.buffer;
  if (buffer.length === 0) {
    return res.status(400).json({ error: 'File is empty' });
  }

  if (buffer.includes(0)) {
    return res.status(400).json({ error: 'File is not readable text' });
  }

  let content;
  try {
    content = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return res.status(400).json({ error: 'File is not readable text' });
  }

  const chunks = chunkText(content);
  if (chunks.length === 0) {
    return res.status(400).json({ error: 'File is empty or contains only whitespace' });
  }

  const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const title = rawTitle || path.basename(req.file.originalname);

  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');

    const result = await client.query(
      'INSERT INTO documents (user_id, title, content) VALUES ($1, $2, $3) RETURNING id, title',
      [req.userId, title, content]
    );
    const doc = result.rows[0];

    await insertChunks(client, doc.id, chunks);

    await client.query('COMMIT');
    res.status(201).json({ id: doc.id, title: doc.title, chunk_count: chunks.length });
  } catch (err) {
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch (_) {}
    }
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  } finally {
    if (client) client.release();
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


router.get('/:id/chunks', async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) {
    return res.status(400).json({ error: 'Invalid document id' });
  }

  try {
    const docCheck = await pool.query(
      'SELECT id FROM documents WHERE id = $1 AND user_id = $2',
      [id, req.userId]
    );
    if (docCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Document not found' });
    }

    const result = await pool.query(
      'SELECT id, chunk_index, text, created_at FROM chunks WHERE document_id = $1 ORDER BY chunk_index ASC',
      [id]
    );
    res.status(200).json(result.rows);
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
  if (content === undefined) {
    try {
      const result = await pool.query(
        `UPDATE documents
         SET title = $1
         WHERE id = $2 AND user_id = $3
         RETURNING id, title, content, created_at`,
        [cleanTitle, id, req.userId]
      );
      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'Document not found' });
      }
      return res.status(200).json(result.rows[0]);
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Database error' });
    }
  }
  const chunks = chunkText(content);
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const result = await client.query(
      `UPDATE documents
       SET title = COALESCE($1, title),
           content = $2
       WHERE id = $3 AND user_id = $4
       RETURNING id, title, content, created_at`,
      [cleanTitle, content, id, req.userId]
    );
    if (result.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Document not found' });
    }
    await client.query('DELETE FROM chunks WHERE document_id = $1', [id]);
    await insertChunks(client, id, chunks);

    await client.query('COMMIT');
    res.status(200).json({ ...result.rows[0], chunk_count: chunks.length });
  } catch (err) {
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch (_) {}
    }
    console.error(err);
    res.status(500).json({ error: 'Database error' });
  } finally {
    if (client) client.release();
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