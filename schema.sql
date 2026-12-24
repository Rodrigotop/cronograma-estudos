-- Banco NOVO (instalação do zero). Em um banco que já tem dados, use migration.sql.
-- Selecione o banco antes de rodar (no Railway ele se chama "railway").

CREATE TABLE IF NOT EXISTS users (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name          VARCHAR(80)  NOT NULL,
  email         VARCHAR(254) NOT NULL,
  password_hash VARCHAR(100) NOT NULL,
  created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash CHAR(64)     NOT NULL,
  user_id    INT UNSIGNED NOT NULL,
  csrf_token CHAR(64)     NOT NULL,
  expires_at DATETIME(3)  NOT NULL,
  PRIMARY KEY (token_hash),
  KEY idx_sessions_user (user_id),
  KEY idx_sessions_expires (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS cronograma_sync (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NULL,
  user_key   VARCHAR(64)  NOT NULL,
  payload    JSON         NOT NULL,
  updated_at DATETIME(3)  NOT NULL,  -- sempre em UTC
  PRIMARY KEY (id),
  UNIQUE KEY uk_user (user_key),
  UNIQUE KEY uk_cronograma_user (user_id),
  CONSTRAINT fk_cronograma_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB;
