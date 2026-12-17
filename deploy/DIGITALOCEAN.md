# Deploy no DigitalOcean App Platform

A API roda como container (`Dockerfile`) no App Platform, com PostgreSQL gerenciado do DO.
A especificação do app está em `.do/app.yaml`.

- **Serviço `api`**: `node dist/main.js`, health check em `/api/v1/health`, **1 instância fixa**
  (rate limit e agendador de lembretes vivem em memória: não ligue autoscaling).
- **Job `migrate`** (`PRE_DEPLOY`): `prisma migrate deploy` antes de cada deploy. Se falhar, o deploy é abortado.
- Deploy automático a cada push em `main`.

## 1. Pré-requisitos

```bash
# CLI do DigitalOcean
sudo snap install doctl   # ou: https://docs.digitalocean.com/reference/doctl/how-to/install/
doctl auth init           # cole um token criado em API › Tokens
```

No painel do DO, conecte sua conta do GitHub ao App Platform (Apps › Create App › GitHub › autorizar o repo).

## 2. Banco PostgreSQL gerenciado

```bash
doctl databases create psichogestao-db --engine pg --version 16 --region nyc1 --size db-s-1vcpu-1gb --num-nodes 1
doctl databases list                                   # anote o ID; espere o status "online"
doctl databases db create <ID> psichogestao
doctl databases user create <ID> psichogestao
```

Depois que o app existir, em **Databases › psichogestao-db › Settings › Trusted sources**, adicione o app
`psichogestao-api` (e remova acessos abertos).

> O App Platform não tem região no Brasil. `nyc` é o padrão. Mantenha o banco e o app na mesma região.

## 3. Segredos

Gere os valores:

```bash
openssl rand -base64 48   # JWT_ACCESS_SECRET
openssl rand -base64 32   # CLINICAL_MASTER_KEY
```

> **Faça backup da `CLINICAL_MASTER_KEY` fora do DigitalOcean** (gerenciador de senhas, cofre).
> Sem ela, os prontuários criptografados não podem ser recuperados.

**E-mail:** o envio usa a API HTTP do [Resend](https://resend.com) (o DO costuma bloquear as portas
SMTP de saída 25/465/587). No Resend, verifique o domínio do `MAIL_FROM` (registros SPF/DKIM no DNS) e
crie uma API key com permissão *Sending access* → `RESEND_API_KEY`.

**Anti-robô:** login, "esqueci a senha" e redefinição exigem um token do [Cloudflare Turnstile](https://dash.cloudflare.com/?to=/:account/turnstile).
Crie um widget (modo *Managed*) com o hostname do app; a *Secret Key* vai em `TURNSTILE_SECRET_KEY` e a
*Site Key* em `VITE_TURNSTILE_SITE_KEY` no build do front-end. Sem `TURNSTILE_SECRET_KEY` a verificação é desligada.

## 4. Criar o app

Copie a especificação para um arquivo **não versionado** (está no `.gitignore`) e preencha:

```bash
cp .do/app.yaml .do/app.local.yaml
# edite .do/app.local.yaml:
#   - JWT_ACCESS_SECRET, CLINICAL_MASTER_KEY, RESEND_API_KEY, TURNSTILE_SECRET_KEY  (os CHANGE_ME)
#   - MAIL_FROM, APP_URL, CORS_ORIGINS, COOKIE_DOMAIN   (seu domínio)
doctl apps spec validate .do/app.local.yaml
doctl apps create --spec .do/app.local.yaml
```

Acompanhe:

```bash
doctl apps list                                  # anote o APP_ID e a URL *.ondigitalocean.app
doctl apps logs <APP_ID> migrate --type deploy   # migrations
doctl apps logs <APP_ID> api --type run --follow
curl https://<sua-url>.ondigitalocean.app/api/v1/health   # {"status":"ok"}
```

Depois de criado, o DO guarda os segredos criptografados. Para editar a spec depois, use
`doctl apps spec get <APP_ID>`, que mostra os segredos como `EV[...]`, e `doctl apps update <APP_ID> --spec ...`.

## 5. Domínio próprio

Descomente o bloco `domains` na spec (ou use Settings › Domains no painel) e crie no seu DNS um
`CNAME api → <sua-url>.ondigitalocean.app`. O certificado TLS é emitido automaticamente.

**Cookies:** com o front em `app.seudominio.com.br` e a API em `api.seudominio.com.br`, use
`COOKIE_SAMESITE=lax` e `COOKIE_DOMAIN=.seudominio.com.br`. Se ficarem em domínios diferentes
(ex.: front em `*.vercel.app`), use `COOKIE_SAMESITE=none` e remova o `COOKIE_DOMAIN`.

## Variáveis específicas do App Platform

| Variável | Valor | Por quê |
|---|---|---|
| `DATABASE_URL` | `${db.DATABASE_URL}` | Injetada pelo DO a partir do banco vinculado |
| `DATABASE_CA_CERT` | `${db.CA_CERT}` | O DO usa um CA próprio, e o `pg` verifica o certificado. Com o CA, a conexão é validada corretamente |
| `CLIENT_IP_HEADER` | `do-connecting-ip` | IP real do cliente (rate limit e auditoria). Sem isso, todos aparecem com o IP do load balancer |

## Lembretes por WhatsApp

Para ligar, defina `REMINDERS_ENABLED=true` e os segredos `WHATSAPP_ACCESS_TOKEN` e `WHATSAPP_PHONE_NUMBER_ID`.
O serviço fica sempre ligado, então o agendador por `setInterval` funciona normalmente.
