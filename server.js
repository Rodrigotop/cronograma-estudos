'use strict';
const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise');
require('dotenv').config()
const crypto = require('node:crypto');
const path = require('node:path');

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
  API_TOKEN
} = process.env;
if (!DB_USER || DB_PASSWORD === undefined || !API_TOKEN || API_TOKEN.length < 16) {
  console.error('Defina DB_USER, DB_PASSWORD e API_TOKEN (16+ caracteres) no .env.');
  process.exit(1);
}

const USER_KEY = 'default'; // troque pela identidade autenticada quando houver vários usuários
const pool = mysql.createPool({
  host: DB_HOST, port: Number(DB_PORT), user: DB_USER, password: DB_PASSWORD, database: DB_NAME,
  timezone: 'Z', connectionLimit: 5
});

const app = express();




app.use(cors({
  // "null" é a origem de páginas abertas como arquivo; por isso o token é obrigatório.
  origin(origin, cb) {
    cb(null, !origin || origin === 'null' || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
  },
  methods: ['GET', 'PUT'],
  allowedHeaders: ['Content-Type', 'X-API-Token']
}));

const hash = v => crypto.createHash('sha256').update(String(v)).digest();
app.use('/api', (req, res, next) => {
  if (crypto.timingSafeEqual(hash(req.get('X-API-Token') || ''), hash(API_TOKEN))) return next();
  res.status(401).json({ error: 'Token inválido.' });
});
app.use(express.json({ limit: '5mb' }));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'cronograma.html'));
});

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
  const [db] = await pool.query('SELECT DATABASE() AS banco');
  const [tables] = await pool.query('SHOW TABLES');

  res.json({
    ok: true,
    banco: db[0].banco,
    tabelas: tables
  });
}));

app.get('/api/cronograma', route(async (req, res) => {
  const [rows] = await pool.execute(
    'SELECT payload, updated_at FROM cronograma_sync WHERE user_key = ?', [USER_KEY]);
  if (!rows.length) return res.json({ payload: null, updated_at: null });
  const { payload, updated_at } = rows[0];
  res.json({
    payload: typeof payload === 'string' ? JSON.parse(payload) : payload, // MariaDB devolve texto
    updated_at: iso(updated_at)
  });
}));

app.put('/api/cronograma', route(async (req, res) => {
  const { payload, baseUpdatedAt = null, force = false } = req.body || {};
  if (!isCronograma(payload)) return res.status(400).json({ error: 'Cronograma em formato inválido.' });

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.execute(
      'SELECT updated_at FROM cronograma_sync WHERE user_key = ? FOR UPDATE', [USER_KEY]);
    const current = rows.length ? iso(rows[0].updated_at) : null;
    if (force !== true && current !== baseUpdatedAt) {
      await conn.rollback();
      return res.status(409).json({ error: 'Conflito: o banco mudou.', updated_at: current });
    }
    // Garante que cada versão tenha um horário maior que a anterior.
    const now = new Date(Math.max(Date.now(), current ? Date.parse(current) + 1 : 0));
    await conn.execute(
      `INSERT INTO cronograma_sync (user_key, payload, updated_at) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE payload = VALUES(payload), updated_at = VALUES(updated_at)`,
      [USER_KEY, JSON.stringify(payload), now]);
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
  const status = err.status || 500;
  res.status(status).json({ error: status === 500 ? 'Erro no servidor ou no MySQL. Veja o terminal.' : 'Requisição inválida.' });
});

// Só aceita conexões desta máquina.
app.listen(Number(PORT), '0.0.0.0', () => console.log(`API em http://0.0.0.0:${PORT}`));
