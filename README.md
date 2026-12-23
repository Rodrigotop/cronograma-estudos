# Cronograma com sincronização MySQL

Requisitos: Node.js 20.12 ou mais novo e MySQL 8. Coloque os arquivos na mesma pasta.

## 1. Banco
Abra o `schema.sql`, descomente as duas linhas do usuário, troque a senha e rode:

    mysql -u root -p < schema.sql

No PowerShell: `Get-Content schema.sql | mysql -u root -p`

## 2. Arquivo `.env`
Crie na mesma pasta:

    DB_HOST=127.0.0.1
    DB_PORT=3306
    DB_USER=estudos
    DB_PASSWORD=a-senha-que-voce-escolheu
    DB_NAME=estudos_db
    PORT=3001
    API_TOKEN=um-texto-longo-e-aleatorio

Para gerar o token: `node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"`

Não compartilhe nem versione o `.env`.

## 3. Servidor

    npm init -y
    npm i express cors mysql2
    node server.js

## 4. App
Abra `cronograma.html` no navegador, vá em **Backup**, informe a URL e o token
e clique em **Sincronizar agora**.

## Cuidados
- Exporte um backup `.json` antes da primeira sincronização.
- O token fica salvo no `localStorage` e não entra no backup.
- O servidor só escuta em `127.0.0.1`. Para acessar de outro aparelho será
  preciso HTTPS e autenticação por usuário.
