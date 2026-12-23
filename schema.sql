CREATE DATABASE IF NOT EXISTS estudos_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE estudos_db;

CREATE TABLE IF NOT EXISTS cronograma_sync (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_key   VARCHAR(64)  NOT NULL,
  payload    JSON         NOT NULL,
  updated_at DATETIME(3)  NOT NULL,  -- sempre em UTC
  PRIMARY KEY (id),
  UNIQUE KEY uk_user (user_key)
) ENGINE=InnoDB;

-- Usuário exclusivo do app (troque a senha e use a mesma no .env):
-- CREATE USER 'estudos'@'localhost' IDENTIFIED BY 'TROQUE_ESTA_SENHA';
-- GRANT SELECT, INSERT, UPDATE ON estudos_db.* TO 'estudos'@'localhost';
