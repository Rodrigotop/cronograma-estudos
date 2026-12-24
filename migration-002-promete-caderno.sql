-- Cronograma 2.0: caderno digital e Promete IA.
-- Rode no MySQL do Railway (banco "railway"). Só CRIA tabelas novas: não altera nem apaga
-- users, sessions ou cronograma_sync. Pode ser rodada de novo sem efeito.

-- 1) Caderno: um rascunho por matéria e usuário. subject_id é o id da matéria no cronograma.
CREATE TABLE IF NOT EXISTS study_notes (
  user_id      INT UNSIGNED NOT NULL,
  subject_id   VARCHAR(64)  NOT NULL,
  subject_name VARCHAR(120) NOT NULL,
  content      MEDIUMTEXT   NOT NULL,
  version      INT UNSIGNED NOT NULL DEFAULT 1,  -- evita que um aparelho sobrescreva o outro
  created_at   DATETIME(3)  NOT NULL,
  updated_at   DATETIME(3)  NOT NULL,
  PRIMARY KEY (user_id, subject_id),
  CONSTRAINT fk_notes_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

-- 2) Conversas com a Promete
CREATE TABLE IF NOT EXISTS ai_conversations (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  subject_id VARCHAR(64)  NULL,
  title      VARCHAR(120) NOT NULL,
  created_at DATETIME(3)  NOT NULL,
  updated_at DATETIME(3)  NOT NULL,
  PRIMARY KEY (id),
  KEY idx_conv_user (user_id, updated_at),
  CONSTRAINT fk_conv_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3) Mensagens das conversas
CREATE TABLE IF NOT EXISTS ai_messages (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  conversation_id INT UNSIGNED NOT NULL,
  user_id         INT UNSIGNED NOT NULL,
  role            VARCHAR(10)  NOT NULL,
  content         MEDIUMTEXT   NOT NULL,
  created_at      DATETIME(3)  NOT NULL,
  PRIMARY KEY (id),
  KEY idx_msg_conv (conversation_id, id),
  CONSTRAINT fk_msg_conv FOREIGN KEY (conversation_id) REFERENCES ai_conversations (id) ON DELETE CASCADE,
  CONSTRAINT fk_msg_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4) Contador diário de uso da IA (limite de custo)
CREATE TABLE IF NOT EXISTS ai_usage (
  user_id  INT UNSIGNED NOT NULL,
  day      DATE         NOT NULL,
  requests INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day),
  CONSTRAINT fk_usage_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Conferência
SHOW TABLES;
