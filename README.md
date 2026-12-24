# Cronograma de Estudos (vários usuários)

Node.js 20.12+ e MySQL 8. O mesmo servidor entrega o app (`/`) e a API (`/api`).

## Atualizar o Railway (nesta ordem)
1. No app **antigo**, clique em **Sincronizar agora** em cada aparelho e exporte um backup `.json`.
2. No MySQL do Railway, rode `migration.sql` (uma vez).
3. Publique o código novo (o Railway faz o deploy a partir do GitHub).
4. Abra o app e crie a sua conta.
5. Troque o e-mail em `vincular-dados-antigos.sql` e rode no MySQL. Recarregue o app.
6. Depois de conferir os dados, a variável `API_TOKEN` pode ser removida.

## Variáveis de ambiente
As mesmas de banco que você já usa (`DB_*` ou `MYSQL*`). `PORT` vem do Railway.
Não há segredo novo: cada sessão usa um token aleatório, e o banco guarda só o hash.
`APP_ORIGIN` é opcional (ver `.env.example`).

## API
| Método | Rota | Proteção |
| --- | --- | --- |
| POST | `/api/register` | origem + limite de tentativas |
| POST | `/api/login` | origem + limite de tentativas |
| POST | `/api/logout` | cookie + CSRF |
| GET | `/api/me` | cookie |
| GET | `/api/cronograma` | cookie |
| PUT | `/api/cronograma` | cookie + CSRF |
| GET | `/api/health` | pública |

## Rodar no computador
    mysql -u root -p estudos_db < schema.sql   # banco novo
    cp .env.example .env                       # ajuste os valores
    npm ci
    npm start

Abra http://localhost:3001 (abrir o arquivo `.html` direto não funciona mais).

## Voltar atrás
Publique novamente o commit anterior e mantenha o `API_TOKEN`. A migração só acrescenta
tabelas e uma coluna, e o registro `default` continua intacto (alterações feitas depois
em contas novas não aparecem no app antigo).

## Limitações
Não há recuperação de senha por e-mail. O limite de tentativas fica em memória.
