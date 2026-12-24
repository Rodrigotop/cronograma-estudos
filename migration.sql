-- Migração para vários usuários. Rode UMA vez, no banco atual do Railway, ANTES do deploy.
-- Não apaga tabela, coluna nem registro. O servidor antigo continua funcionando depois dela.

-- 1) Cópia de segurança da tabela atual
CREATE TABLE cronograma_sync_backup LIKE cronograma_sync;
INSERT INTO cronograma_sync_backup SELECT * FROM cronograma_sync;

-- 2) Usuários
CREATE TABLE users (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name          VARCHAR(80)  NOT NULL,
  email         VARCHAR(254) NOT NULL,
  password_hash VARCHAR(100) NOT NULL,
  created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3) Sessões de login (guarda apenas o hash do token)
CREATE TABLE sessions (
  token_hash CHAR(64)     NOT NULL,
  user_id    INT UNSIGNED NOT NULL,
  csrf_token CHAR(64)     NOT NULL,
  expires_at DATETIME(3)  NOT NULL,
  PRIMARY KEY (token_hash),
  KEY idx_sessions_user (user_id),
  KEY idx_sessions_expires (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 4) Vínculo do cronograma com o usuário (um registro por usuário).
--    Fica NULL no registro antigo 'default', que é preservado como está.
ALTER TABLE cronograma_sync
  ADD COLUMN user_id INT UNSIGNED NULL AFTER id,
  ADD UNIQUE KEY uk_cronograma_user (user_id),
  ADD CONSTRAINT fk_cronograma_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
