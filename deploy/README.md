# Deploy em EC2 (sem Docker)

A API roda direto na máquina: **Node 22 + systemd**, atrás do **Nginx** (TLS via Certbot).
Segredos ficam no **SSM Parameter Store** e viram `/opt/psichogestao/shared/.env`.

> Rode **uma única instância** da API: o rate limit (Throttler) e o agendador de lembretes
> (`setInterval`) vivem em memória. Nada de PM2 cluster ou várias EC2 atrás de um load balancer.

| Arquivo | Para quê |
|---|---|
| `provision.sh` | Prepara a máquina uma vez (Node, pnpm, Nginx, Certbot, AWS CLI, swap, usuário `psicho`, unit, site) |
| `render-env.sh` | Gera `shared/.env` a partir de `/psichogestao/prod/*` no SSM |
| `deploy.sh` | Baixa um ref do git, instala, builda, roda migrations, troca a release e checa `/api/v1/health` |
| `psichogestao-api.service` | Unit do systemd |
| `nginx/psichogestao-api.conf` | Proxy reverso (`__API_DOMAIN__` é substituído pelo provision) |

## Pré-requisitos na AWS

- EC2 Ubuntu 24.04 (ex.: `t4g.small`), EBS gp3 criptografado, Elastic IP.
- Security Group: 80/443 abertos; **sem** 22 (use SSM Session Manager) — ou 22 só para o seu IP.
- IAM role da instância: `AmazonSSMManagedInstanceCore` + `ssm:GetParametersByPath` em
  `arn:aws:ssm:<região>:<conta>:parameter/psichogestao/prod*` (e `kms:Decrypt` se usar CMK própria).
- Banco: RDS PostgreSQL 16, sem acesso público, com SG aceitando 5432 só do SG da EC2.
- DNS: `api.seudominio.com.br` → Elastic IP.

## Parâmetros no SSM (`SecureString`)

```bash
P=/psichogestao/prod
put() { aws ssm put-parameter --name "$P/$1" --type SecureString --value "$2" --overwrite; }
put NODE_ENV production
put PORT 3000
put DATABASE_URL 'postgresql://USER:PASS@<endpoint-rds>:5432/psichogestao?schema=public&sslmode=require'
put JWT_ACCESS_SECRET "$(openssl rand -base64 48)"
put CLINICAL_MASTER_KEY "$(openssl rand -base64 32)"   # FAÇA BACKUP FORA DA AWS — sem ela os prontuários são irrecuperáveis
put CORS_ORIGINS https://app.seudominio.com.br
put APP_URL https://app.seudominio.com.br
put COOKIE_SECURE true
put COOKIE_SAMESITE lax                                # "none" se app e API estiverem em sites diferentes
put COOKIE_DOMAIN .seudominio.com.br
put RESEND_API_KEY 're_xxxxxxxx'                        # domínio do MAIL_FROM verificado no Resend
put MAIL_FROM 'PsichoGestão <nao-responda@seudominio.com.br>'
put REMINDERS_ENABLED false
```

Valores com aspas, espaços ou `\` são escapados pelo `render-env.sh`. Quebras de linha não são suportadas.

## Primeira instalação

```bash
# na EC2, como root (aws ssm start-session --target <instance-id>)
git clone https://github.com/<org>/<repo>.git /root/psichogestao-api && cd /root/psichogestao-api
API_DOMAIN=api.seudominio.com.br REPO_URL=git@github.com:<org>/<repo>.git deploy/provision.sh
# → adicione a deploy key exibida no GitHub (Settings › Deploy keys, somente leitura)

deploy/render-env.sh
certbot --nginx -d api.seudominio.com.br --redirect -m voce@exemplo.com --agree-tos -n
deploy/deploy.sh main
curl https://api.seudominio.com.br/api/v1/health   # {"status":"ok"}
```

## Deploys seguintes

```bash
sudo /root/psichogestao-api/deploy/deploy.sh main        # ou uma tag / SHA
sudo /root/psichogestao-api/deploy/deploy.sh rollback    # volta para a release anterior
```

Mudou um segredo no SSM? `deploy/render-env.sh && systemctl restart psichogestao-api`.

Se o health check falhar após um deploy, o script volta sozinho para a release anterior.
**Migrations não são desfeitas** — mantenha-as compatíveis com a versão anterior do código.

## Operação

```bash
systemctl status psichogestao-api
journalctl -u psichogestao-api -f            # logs (JSON do pino)
ls -l /opt/psichogestao/current              # release ativa
```

- Logs no CloudWatch: instale o CloudWatch Agent lendo o journal da unit.
- Backups: snapshots automáticos do RDS (retenção ≥ 7 dias). Teste uma restauração antes do go-live.
