'use strict';
/* Caderno digital: um rascunho por matéria, sempre do usuário da sessão. */
const express = require('express');

const MAX_CHARS = 200000;
const validId = id => /^[\w:-]{1,64}$/.test(id);

module.exports = function createNotes(pool, auth) {
  const router = express.Router();
  const json = express.json({ limit: '1mb' });
  const route = fn => (req, res, next) => fn(req, res).catch(next);
  const view = r => ({
    subjectId: r.subject_id, subjectName: r.subject_name, content: r.content,
    version: r.version, updatedAt: new Date(r.updated_at).toISOString()
  });
  const find = async (userId, subjectId) => {
    const [rows] = await pool.execute(
      'SELECT * FROM study_notes WHERE user_id = ? AND subject_id = ?', [userId, subjectId]);
    return rows.length ? view(rows[0]) : null;
  };

  router.use(auth.requireAuth);
  router.param('subjectId', (req, res, next, id) =>
    validId(id) ? next() : res.status(400).json({ error: 'Matéria inválida.' }));

  router.get('/', route(async (req, res) => {
    const [rows] = await pool.execute('SELECT * FROM study_notes WHERE user_id = ?', [req.session.user.id]);
    res.json({ notes: rows.map(view) });
  }));

  // baseVersion = versão que o aparelho conhece (0 = nota nova).
  router.put('/:subjectId', auth.requireCsrf, json, route(async (req, res) => {
    const userId = req.session.user.id;
    const { subjectId } = req.params;
    const { content, subjectName, baseVersion } = req.body || {};
    if (typeof content !== 'string' || !Number.isInteger(baseVersion) || baseVersion < 0) {
      return res.status(400).json({ error: 'Anotação em formato inválido.' });
    }
    if (content.length > MAX_CHARS) return res.status(413).json({ error: 'Anotação longa demais (máximo de 200 mil caracteres).' });
    const name = String(subjectName || 'Matéria').slice(0, 120);
    const now = new Date();
    let saved = false;
    if (baseVersion === 0) {
      try {
        await pool.execute(
          `INSERT INTO study_notes (user_id, subject_id, subject_name, content, version, created_at, updated_at)
           VALUES (?, ?, ?, ?, 1, ?, ?)`, [userId, subjectId, name, content, now, now]);
        saved = true;
      } catch (e) { if (e.code !== 'ER_DUP_ENTRY') throw e; }
    } else {
      const [result] = await pool.execute(
        `UPDATE study_notes SET content = ?, subject_name = ?, version = version + 1, updated_at = ?
          WHERE user_id = ? AND subject_id = ? AND version = ?`,
        [content, name, now, userId, subjectId, baseVersion]);
      saved = result.affectedRows === 1;
    }
    const note = await find(userId, subjectId);
    if (!saved) return res.status(409).json({ error: 'A anotação mudou em outro aparelho.', note });
    res.json({ note });
  }));

  router.delete('/:subjectId', auth.requireCsrf, route(async (req, res) => {
    await pool.execute('DELETE FROM study_notes WHERE user_id = ? AND subject_id = ?',
      [req.session.user.id, req.params.subjectId]);
    res.json({ ok: true });
  }));

  return router;
};
module.exports.validId = validId;
