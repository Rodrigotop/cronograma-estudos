-- Copia o cronograma antigo ('default') para a SUA conta.
-- Antes: cadastre-se no app. Depois: troque o e-mail abaixo e rode UMA vez.
-- O registro 'default' não é alterado. Se rodar de novo mais tarde,
-- o cronograma da sua conta volta a ser a versão antiga.
INSERT INTO cronograma_sync (user_id, user_key, payload, updated_at)
SELECT src.uid, src.k, src.p, src.t
  FROM (SELECT u.id AS uid, CONCAT('user:', u.id) AS k, c.payload AS p, UTC_TIMESTAMP(3) AS t
          FROM cronograma_sync c
          JOIN users u ON u.email = 'seu-email@exemplo.com'  -- << troque pelo seu e-mail
         WHERE c.user_key = 'default') AS src
ON DUPLICATE KEY UPDATE payload = src.p, updated_at = src.t;

-- Conferência: deve listar o registro 'default' e o da sua conta, com o mesmo tamanho.
SELECT c.user_key, c.user_id, u.email, LENGTH(c.payload) AS tamanho, c.updated_at
  FROM cronograma_sync c LEFT JOIN users u ON u.id = c.user_id;
