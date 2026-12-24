# Cronograma de Estudos 2.0

Node.js 20.12+ e MySQL 8. O mesmo servidor entrega o app (`/`) e a API (`/api`).
Há somente login: não existe cadastro público.

## Atualizar o Railway (nesta ordem)
1. No app atual, clique em **Sincronizar agora** em cada aparelho e exporte um backup `.json`.
2. Faça um backup do MySQL.
3. No MySQL do Railway, rode `migration-002-promete-caderno.sql` (só cria 4 tabelas).
4. Em **Variables**, crie `OPENAI_API_KEY`, `OWNER_EMAIL` e, se quiser, `OPENAI_MODEL` e `AI_DAILY_LIMIT`.
5. Publique o código novo (merge na branch que o Railway acompanha).

## Variáveis de ambiente
As de banco que você já usa (`DB_*` ou `MYSQL*`); `PORT` vem do Railway.

| Variável | Para quê | Padrão |
| --- | --- | --- |
| `OPENAI_API_KEY` | chave da OpenAI (só no servidor) | sem ela, a Promete fica desativada |
| `OWNER_EMAIL` | único e-mail que pode usar a Promete | qualquer conta logada |
| `OPENAI_MODEL` | modelo | `gpt-6-luna` |
| `AI_DAILY_LIMIT` | pedidos à IA por dia | 50 |
| `APP_ORIGIN` | opcional (ver `.env.example`) | |

## API
| Método | Rota | Proteção |
| --- | --- | --- |
| POST | `/api/login` | origem + limite de tentativas |
| POST | `/api/logout` | cookie + CSRF |
| GET | `/api/me`, `/api/cronograma` | cookie |
| PUT | `/api/cronograma` | cookie + CSRF |
| GET | `/api/notes` | cookie |
| PUT, DELETE | `/api/notes/:subjectId` | cookie + CSRF |
| GET | `/api/promete/conversations`, `/api/promete/conversations/:id` | cookie + dono |
| DELETE | `/api/promete/conversations/:id` | cookie + CSRF + dono |
| POST | `/api/promete/chat`, `/api/promete/plan` | cookie + CSRF + dono + limite |
| GET | `/api/health` | pública |

## Privacidade
As anotações só vão para a OpenAI quando você marca a autorização no pedido (vale para um envio).
As respostas geradas a partir delas ficam no histórico da conversa e entram no contexto das
próximas mensagens dessa conversa.

## Rodar no computador
    mysql -u root -p estudos_db < schema.sql   # banco novo
    cp .env.example .env                       # ajuste os valores
    npm ci
    npm start

Abra http://localhost:3001 (abrir o arquivo `.html` direto não funciona mais).

## Voltar atrás
Publique novamente o commit anterior. As tabelas novas podem ficar no banco: o código antigo as ignora.
(O código antigo volta a ter cadastro público.)

## Limitações
Não há recuperação de senha por e-mail: não perca a sua. O limite de tentativas fica em memória.
