'use strict';
/* Cadastro, login, sessões em cookie HttpOnly e proteção CSRF. */
const crypto = require('node:crypto');
const express = require('express');
const bcrypt = require('bcryptjs');

const SESSION_MS = 30 * 24 * 60 * 60 * 1000; // 30 dias
const ROUNDS = 12;

module.exports = function createAuth(pool) {
  const router = express.Router();
  const json = express.json({ limit: '10kb' });
  const route = fn => (req, res, next) => fn(req, res, next).catch(next);
  const sha256 = v => crypto.createHash('sha256').update(String(v)).digest('hex');
  const random = () => crypto.randomBytes(32).toString('hex');
  // Usado quando o e-mail não existe, para o tempo de resposta não denunciar isso.
  const dummyHash = bcrypt.hash(random(), ROUNDS);

  /* ---------- Cookie ---------- */
  // Em HTTPS (Railway) o cookie é Secure e usa o prefixo __Host-.
  const cookieName = req => (req.secure ? '__Host-sid' : 'sid');
  const cookieOpts = req => ({ httpOnly: true, secure: req.secure, sameSite: 'lax', path: '/' });
  function readToken(req) {
    const wanted = cookieName(req) + '=';
    const found = (req.headers.cookie || '').split(';').map(c => c.trim()).find(c => c.startsWith(wanted));
    const token = found ? found.slice(wanted.length) : '';
    return /^[0-9a-f]{64}$/.test(token) ? token : '';
  }

  /* ---------- Sessões (no banco só fica o hash do token) ---------- */
  async function startSession(req, res, user) {
    const token = random();
    const csrfToken = random();
    const old = readToken(req);
    if (old) await pool.execute('DELETE FROM sessions WHERE token_hash = ?', [sha256(old)]);
    await pool.execute('DELETE FROM sessions WHERE expires_at < ?', [new Date()]);
    await pool.execute(
      'INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at) VALUES (?, ?, ?, ?)',
      [sha256(token), user.id, csrfToken, new Date(Date.now() + SESSION_MS)]);
    res.cookie(cookieName(req), token, { ...cookieOpts(req), maxAge: SESSION_MS });
    return { user: { id: user.id, name: user.name, email: user.email }, csrfToken };
  }

  async function findSession(req) {
    const token = readToken(req);
    if (!token) return null;
    const [rows] = await pool.execute(
      `SELECT u.id, u.name, u.email, s.csrf_token FROM sessions s
         JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ? AND s.expires_at > ?`, [sha256(token), new Date()]);
    if (!rows.length) return null;
    const { id, name, email, csrf_token } = rows[0];
    return { user: { id, name, email }, csrfToken: csrf_token, tokenHash: sha256(token) };
  }

  // Única fonte da identidade do usuário: a sessão validada no banco.
  const requireAuth = route(async (req, res, next) => {
    const session = await findSession(req);
    if (!session) return res.status(401).json({ error: 'Sua sessão expirou. Entre novamente.' });
    req.session = session;
    next();
  });

  function requireCsrf(req, res, next) {
    const sent = Buffer.from(sha256(req.get('X-CSRF-Token') || ''));
    if (crypto.timingSafeEqual(sent, Buffer.from(sha256(req.session.csrfToken)))) return next();
    res.status(403).json({ error: 'Verificação de segurança falhou. Recarregue a página.', code: 'CSRF' });
  }

  /* ---------- Limite de tentativas (em memória) ---------- */
  function limit(max, windowMs, keyOf) {
    const hits = new Map();
    return (req, res, next) => {
      const now = Date.now();
      if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
      const key = keyOf(req);
      let entry = hits.get(key);
      if (!entry || entry.reset < now) hits.set(key, entry = { n: 0, reset: now + windowMs });
      if (++entry.n > max) return res.status(429).json({ error: 'Muitas tentativas. Aguarde alguns minutos.' });
      next();
    };
  }
  const emailOf = req => String(req.body?.email || '').trim().toLowerCase();
  const loginLimit = limit(10, 15 * 60 * 1000, req => req.ip + '|' + emailOf(req));
  const ipLimit = limit(50, 15 * 60 * 1000, req => req.ip);

  // bcrypt só considera os primeiros 72 bytes, por isso o limite máximo.
  const validPassword = p => typeof p === 'string' && p.length >= 8 && Buffer.byteLength(p) <= 72;
  const validEmail = e => e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
  const onlyJson = (req, res, next) =>
    req.is('application/json') ? next() : res.status(415).json({ error: 'Envie os dados em JSON.' });

  /* ---------- Rotas ---------- */
  router.post('/register', onlyJson, json, ipLimit, route(async (req, res) => {
    const name = String(req.body?.name || '').trim();
    const email = emailOf(req);
    const password = req.body?.password;
    if (name.length < 2 || name.length > 80) return res.status(400).json({ error: 'Informe um nome de 2 a 80 caracteres.' });
    if (!validEmail(email)) return res.status(400).json({ error: 'Informe um e-mail válido.' });
    if (!validPassword(password)) return res.status(400).json({ error: 'A senha precisa ter de 8 a 72 caracteres.' });

    let result;
    try {
      [result] = await pool.execute(
        'INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)',
        [name, email, await bcrypt.hash(password, ROUNDS)]);
    } catch (e) {
      if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Este e-mail já está cadastrado.' });
      throw e;
    }
    res.status(201).json(await startSession(req, res, { id: result.insertId, name, email }));
  }));

  router.post('/login', onlyJson, json, ipLimit, loginLimit, route(async (req, res) => {
    const email = emailOf(req);
    const password = req.body?.password;
    if (!validEmail(email) || typeof password !== 'string' || !password) {
      return res.status(400).json({ error: 'Informe e-mail e senha.' });
    }
    const [rows] = await pool.execute(
      'SELECT id, name, email, password_hash FROM users WHERE email = ?', [email]);
    const ok = await bcrypt.compare(password, rows[0]?.password_hash || await dummyHash);
    if (!rows.length || !ok) return res.status(401).json({ error: 'E-mail ou senha incorretos.' });
    res.json(await startSession(req, res, rows[0]));
  }));

  router.post('/logout', route(async (req, res) => {
    const session = await findSession(req);
    if (session) {
      req.session = session;
      let allowed = false;
      requireCsrf(req, res, () => { allowed = true; });
      if (!allowed) return;
      await pool.execute('DELETE FROM sessions WHERE token_hash = ?', [session.tokenHash]);
    }
    res.clearCookie(cookieName(req), cookieOpts(req));
    res.json({ ok: true });
  }));

  router.get('/me', requireAuth, (req, res) => {
    res.json({ user: req.session.user, csrfToken: req.session.csrfToken });
  });

  return { router, requireAuth, requireCsrf };
};
