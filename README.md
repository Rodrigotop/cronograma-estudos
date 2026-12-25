# Cronograma de Estudos 2.0

Node.js 20.12+ e MySQL 8. O mesmo servidor entrega o app (`/`) e a API (`/api`).
Há somente login: não existe cadastro público.

## Atualizar o Railway (nesta ordem)
1. No app atual, clique em **Sincronizar agora** em cada aparelho e exporte um backup `.json`.
2. Crie uma chave gratuita em https://aistudio.google.com/apikey.
3. Em **Variables**, crie `GEMINI_API_KEY` e apague `OPENAI_API_KEY` e `OPENAI_MODEL`.
4. Publique o código novo (merge na branch que o Railway acompanha) e recarregue as abas abertas.

Não há migração nova. Quem ainda não rodou `migration-002-promete-caderno.sql` precisa rodá-la.

## Variáveis de ambiente
As de banco que você já usa (`DB_*` ou `MYSQL*`); `PORT` vem do Railway.

| Variável | Para quê | Padrão |
| --- | --- | --- |
| `GEMINI_API_KEY` | chave do Google AI Studio (só no servidor) | sem ela, a Promete fica desativada |
| `OWNER_EMAIL` | único e-mail que pode usar a Promete | qualquer conta logada |
| `GEMINI_MODEL` | modelo principal (reserva: `gemini-4-hydrogen`) | `gemini-3.8-flash` |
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

## Assunto automático
Em **+** no dia, marque uma ou mais matérias. O sorteio não repete assunto na mesma semana, deixa os dominados por
último e evita os usados nos últimos 14 dias. Desmarque **Assunto automático** para criar a sessão manualmente.

## Grade fixa até a prova
1. Defina a data da prova (botão **Prova**).
2. Monte as matérias de cada dia em uma semana e clique em **Usar esta semana como Semana 1**.
3. A grade se repete até a véspera da prova.

Editar, mover ou trocar uma sessão a trava (**Manual**); clique no cadeado para destravar. Se a Semana 1 mudar, o app
pergunta antes de atualizar as próximas. Não há migração: a grade é salva junto com o cronograma.

## Atraso e ciclo de estudo
Sessão não concluída até o fim do dia (últimos 30 dias) leva o assunto para a próxima sessão automática da mesma
matéria, e a fila anda. Ordem: atrasados, não estudados, "Revisar", e depois os já estudados, do mais antigo ao mais
recente. Sessões travadas, concluídas, com tempo ou de texto próprio não mudam.

## Privacidade
Mensagens, anexos e, se marcado, o cronograma vão para o Google Gemini. As anotações só vão quando você
marca a autorização (vale para um envio). **No plano gratuito, o Google pode usar o conteúdo para melhorar
os produtos dele, com possível revisão humana.** Não envie dados sensíveis. As respostas ficam no histórico
da conversa; dos anexos, o banco guarda só o nome.

## Ações da Promete
Cadastrar e editar matérias e assuntos, salvar resumos no caderno e agendar sessões. Cada ação aparece na
conversa e só é aplicada depois de **Aplicar**. A Promete não apaga nada.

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

## Analisar print (caderno de erros)
Na aba **Erros**, **Analisar print** envia uma imagem ou PDF ao Gemini e mostra uma prévia editável.
Nada é gravado antes de **Aprovar e salvar**. Não precisa de migration.

## Velocidade da Promete
O chat e a análise de print usam o nível de raciocínio `low` (o gerador de cronograma usa `medium`).
Cada chamada registra o tempo gasto nos logs do Railway (linha `Gemini: <modelo> <status> <ms>`).
Um modelo que responde 404, 429 ou 503 é pulado por 1 minuto.
