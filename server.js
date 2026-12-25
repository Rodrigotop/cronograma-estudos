'use strict';
const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise');
require('dotenv').config()
const path = require('node:path');
const createAuth = require('./auth');
const createNotes = require('./notes');
const createPromete = require('./promete');

// Lê o .env sem dependência extra (Node 20.12+). Sem o arquivo, usa o ambiente.
try { process.loadEnvFile(path.join(__dirname, '.env')); }
catch (e) { if (e.code !== 'ENOENT') console.warn('Não foi possível ler o .env; usando variáveis de ambiente.'); }

const {
  DB_HOST = process.env.MYSQLHOST || '127.0.0.1',
  DB_PORT = process.env.MYSQLPORT || '3306',
  DB_USER = process.env.MYSQLUSER,
  DB_PASSWORD = process.env.MYSQLPASSWORD,
  DB_NAME = process.env.MYSQLDATABASE || 'railway',
  PORT = '3001',
  APP_ORIGIN = ''
} = process.env;
if (!DB_USER || DB_PASSWORD === undefined) {
  console.error('Defina DB_USER e DB_PASSWORD (ou MYSQLUSER e MYSQLPASSWORD).');
  process.exit(1);
}

const pool = mysql.createPool({
  host: DB_HOST, port: Number(DB_PORT), user: DB_USER, password: DB_PASSWORD, database: DB_NAME,
  timezone: 'Z', connectionLimit: 5
});
const auth = createAuth(pool);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // o Railway termina o HTTPS antes de chegar aqui

app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' });
  next();
});

// O app é servido por este mesmo servidor, então não precisa de CORS.
// APP_ORIGIN (opcional) libera outros endereços, separados por vírgula.
const allowedOrigins = APP_ORIGIN.split(',').map(o => o.trim().replace(/\/+$/, '')).filter(Boolean);
app.use(cors({
  origin: allowedOrigins.length ? allowedOrigins : false,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'X-CSRF-Token']
}));

// Recusa requisições de escrita vindas de outros sites.
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const origin = req.get('Origin');
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !origin || allowedOrigins.includes(origin)) return next();
  try { if (new URL(origin).host === req.get('host')) return next(); } catch { /* origem inválida */ }
  res.status(403).json({ error: 'Origem não permitida.' });
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'cronograma.html'));
});

// Somente estes arquivos são públicos (não há express.static: a pasta do projeto não fica exposta).
for (const file of ['app-caderno.js', 'app-promete.js', 'app-erros.js']) {
  app.get('/' + file, (req, res) => res.sendFile(path.join(__dirname, file)));
}

app.use('/api', auth.router);
app.use('/api/notes', createNotes(pool, auth));
app.use('/api/promete', createPromete(pool, auth));

const route = fn => (req, res, next) => fn(req, res).catch(next);
const iso = d => (d ? new Date(d).toISOString() : null);

function isCronograma(p) {
  const obj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  return obj(p)
    && ['subjects', 'logs', 'questions', 'notes', 'goals'].every(k => Array.isArray(p[k]))
    && ['weeks', 'exam', 'pomo'].every(k => obj(p[k]))
    && p.subjects.every(s => obj(s) && typeof s.name === 'string' && Array.isArray(s.topics))
    && Object.values(p.weeks).every(Array.isArray)
    && typeof p.updatedAt === 'string' && !Number.isNaN(Date.parse(p.updatedAt));
}

app.get('/api/health', route(async (req, res) => {
  await pool.query('SELECT 1');
  res.json({ ok: true });
}));

// O usuário vem sempre de req.session (nunca do corpo, da URL ou de cabeçalhos).
app.get('/api/cronograma', auth.requireAuth, route(async (req, res) => {
  const userId = req.session.user.id;
  const [rows] = await pool.execute(
    'SELECT payload, updated_at FROM cronograma_sync WHERE user_id = ?', [userId]);
  if (!rows.length) return res.json({ userId, payload: null, updated_at: null });
  const { payload, updated_at } = rows[0];
  res.json({
    userId,
    payload: typeof payload === 'string' ? JSON.parse(payload) : payload, // MariaDB devolve texto
    updated_at: iso(updated_at)
  });
}));

app.put('/api/cronograma', auth.requireAuth, auth.requireCsrf, express.json({ limit: '5mb' }), route(async (req, res) => {
  const userId = req.session.user.id;
  const { payload, baseUpdatedAt = null, force = false } = req.body || {};
  if (!isCronograma(payload)) return res.status(400).json({ error: 'Cronograma em formato inválido.' });

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // Trava o usuário: duas gravações dele ao mesmo tempo são feitas em fila.
    await conn.execute('SELECT id FROM users WHERE id = ? FOR UPDATE', [userId]);
    const [rows] = await conn.execute(
      'SELECT updated_at FROM cronograma_sync WHERE user_id = ? FOR UPDATE', [userId]);
    const current = rows.length ? iso(rows[0].updated_at) : null;
    if (force !== true && current !== baseUpdatedAt) {
      await conn.rollback();
      return res.status(409).json({ error: 'Conflito: o banco mudou.', updated_at: current });
    }
    // Garante que cada versão tenha um horário maior que a anterior.
    const now = new Date(Math.max(Date.now(), current ? Date.parse(current) + 1 : 0));
    if (rows.length) {
      await conn.execute(
        'UPDATE cronograma_sync SET payload = ?, updated_at = ? WHERE user_id = ?',
        [JSON.stringify(payload), now, userId]);
    } else {
      // user_key continua existindo por compatibilidade com a tabela antiga.
      await conn.execute(
        'INSERT INTO cronograma_sync (user_id, user_key, payload, updated_at) VALUES (?, ?, ?, ?)',
        [userId, `user:${userId}`, JSON.stringify(payload), now]);
    }
    await conn.commit();
    res.json({ ok: true, updated_at: now.toISOString() });
  } catch (e) {
    await conn.rollback().catch(() => {});
    throw e;
  } finally {
    conn.release();
  }
}));

app.use((err, req, res, next) => {
  console.error(err.code || '', err.message);
  if (err.code === 'ER_NO_SUCH_TABLE') {
    return res.status(503).json({ error: 'Falta rodar a migration-002-promete-caderno.sql no banco.' });
  }
  const status = err.status || 500;
  res.status(status).json({ error: status === 500 ? 'Erro no servidor ou no MySQL. Veja o terminal.' : 'Requisição inválida.' });
});

app.listen(Number(PORT), '0.0.0.0', () => console.log(`API em http://0.0.0.0:${PORT}`));
