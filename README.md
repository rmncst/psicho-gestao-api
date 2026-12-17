# psichogestao-api

API do PsichoGestão — NestJS 11 · Prisma 7 · PostgreSQL 16 · arquitetura hexagonal. Contexto completo em [`CONTEXT.md`](./CONTEXT.md).

## Rodando localmente

Postgres e Redis rodam como containers Docker standalone (`docker run`, sem compose); a API roda direto no host.

```bash
pnpm install                 # também roda `prisma generate`
cp .env.example .env         # ajuste JWT_ACCESS_SECRET
pnpm infra:up                # sobe psicho-postgres (5432) e psicho-redis (6379)
pnpm db:deploy               # aplica as migrations (use `pnpm db:migrate` ao criar novas)
pnpm dev                     # http://localhost:3000/api/v1
```

Atalho: `pnpm local` = `infra:up` + `db:deploy` + `dev`.

| Comando | Efeito |
|---|---|
| `pnpm infra:up` | Cria/inicia os containers e espera ficarem prontos |
| `pnpm infra:down` | Para os containers (dados preservados nos volumes) |
| `pnpm infra:status` | Status dos containers |
| `pnpm infra:reset` | Remove containers **e volumes** (apaga os dados) |
| `bash scripts/infra.sh psql` / `redis-cli` | Shell no Postgres / Redis |

Portas, credenciais e imagens podem ser sobrescritas por variáveis (`PG_PORT`, `PG_PASSWORD`, `REDIS_PORT`, `PG_IMAGE`…). O `docker-compose.yml` continua disponível como alternativa (inclui Mailpit).

- Swagger: `http://localhost:3000/api/v1/docs` · OpenAPI: `/api/v1/openapi.json` (fora de produção)
- Testes: `pnpm test` · Typecheck: `pnpm typecheck`

## Auth (`/api/v1/auth`)

| Método | Rota | Descrição |
|---|---|---|
| POST | `/register` | Cria usuário + consultório (tenant) + membership OWNER; devolve access token e seta cookie de refresh |
| POST | `/login` | E-mail + senha |
| POST | `/refresh` | Troca o cookie `pg_refresh` por novo access token (rotação; reuso revoga a família) |
| POST | `/logout` | Revoga a sessão do dispositivo e limpa o cookie |
| GET | `/me` | Usuário/consultório autenticado (Bearer) |
| POST | `/password/forgot` | `{ email }` → sempre 204; se houver conta, envia link `APP_URL/recuperar-senha?token=…` (1 h, uso único; um novo pedido invalida os anteriores) |
| POST | `/password/reset` | `{ token, password }` → troca a senha e encerra **todas** as sessões do usuário |

Access token: JWT HS256, 15 min, no header `Authorization: Bearer`. Refresh: opaco, httpOnly, `Path=/api/v1/auth`, só o hash SHA-256 é armazenado.

E-mail: com `RESEND_API_KEY` definido, envia pela API HTTP do Resend; senão, com `SMTP_URL` (ex.: `smtp://localhost:1025` para o Mailpit), envia via SMTP; sem nenhum dos dois (dev/test), o e-mail é só escrito no log. Em produção `RESEND_API_KEY` (ou `SMTP_URL`) é obrigatório.

## Configurações (`/api/v1/settings`) — RF03

| Método | Rota | Descrição |
|---|---|---|
| GET | `/settings` | Nome do consultório, valor padrão da sessão (`defaultSessionPriceCents`), duração padrão, fuso (IANA), cobrar faltas, modelo de mensagem WhatsApp |
| PATCH | `/settings` | Atualização parcial; só OWNER. `whatsappTemplate: null` volta ao padrão. O modelo aceita apenas `{primeiroNome}`, `{data}`, `{hora}`, `{modalidade}`, `{link}` e precisa conter `{link}` |

## Pacientes (`/api/v1/patients`) — RF04 / RF05

| Método | Rota | Descrição |
|---|---|---|
| GET | `/patients` | Lista ordenada por nome, paginação por cursor (`limit`, `cursor` → `nextCursor`). Filtros: `search` (nome sem acento/caixa; dígitos casam início do CPF e telefone; termos com `@` casam e-mail), `status=ACTIVE,DISCHARGED`, `lastSessionFrom`, `lastSessionTo`, `noSessionSince` (inclui quem nunca teve sessão) |
| POST | `/patients` | Cria. CPF validado e único por consultório; menor de 18 exige `guardian`; `lgpdConsent: true` registra `consentAt` |
| GET | `/patients/:id` | Detalhe |
| PATCH | `/patients/:id` | Atualização parcial (inclui `status`); `null` limpa o campo |
| DELETE | `/patients/:id` | Inativa (`status = INACTIVE`); nada é apagado |

`lastSessionAt` é desnormalizado no paciente e mantido pelo evento `AppointmentCompleted` da Agenda (nunca retrocede).

## Agenda (`/api/v1/appointments`) — RF06 / RF07 / RF08 / RF09

| Método | Rota | Descrição |
|---|---|---|
| GET | `/appointments` | `view=day\|week\|month&date=YYYY-MM-DD` (limites no fuso do consultório; semana seg–dom) **ou** `from`/`to` (máx. 62 dias). Filtros `patientId`, `status=SCHEDULED,CONFIRMED`. Itens trazem `patient: { id, name }` |
| POST | `/appointments` | Agenda sessão avulsa ou série (`recurrence: { frequency: WEEKLY\|BIWEEKLY, count? \| until? }`; sem fim → ~6 meses, máx. 52). Duração/valor padrão: paciente → consultório. Conflito → 409 `APPOINTMENT_CONFLICT` com `details.conflicts`; em série, `skipConflicts: true` agenda as datas livres e devolve as ocupadas em `skipped`. **Cadastro rápido:** em vez de `patientId`, envie `newPatient: { name, phone?, email?, cpf? }` — o paciente é criado (regras do cadastro valem: CPF válido e único etc.) na mesma transação do agendamento e volta em `createdPatient`; se o agendamento falhar, nenhum paciente é criado |
| GET | `/appointments/:id` | Detalhe |
| PATCH | `/appointments/:id` | Modalidade e valor (só sessões em aberto) |
| POST | `/appointments/:id/reschedule` | Remarcar: cancela a original (`reason` PATIENT/PROFESSIONAL) e cria nova com `rescheduledFromId` |
| POST | `/appointments/:id/cancel` | `{ reason: PATIENT \| PROFESSIONAL \| NO_CONFIRMATION }`; grava `cancelNoticeHours`; libera o horário |
| POST | `/appointments/:id/complete` · `/no-show` | Realizada / Faltou — só a partir do início da sessão |
| POST | `/appointments/:id/confirm` | Confirmação manual pelo profissional |
| POST | `/recurrences/:id/cancel` | "Esta e as próximas": cancela as ocorrências em aberto a partir de `from` (padrão: agora) e encerra a série |
| POST | `/appointments/:id/confirmation-link` | RF10 — gera link público `APP_URL/c/<token>` + mensagem do modelo do consultório + `whatsappUrl` (`wa.me`; telefone do paciente ou, se não houver, do responsável; `null` sem telefone). `confirmation` → `SENT` (se já `CONFIRMED`, mantém). Um novo link invalida o anterior |

## Confirmação pública (`/api/v1/public/confirmations`) — RF11

Sem login; rate limit por IP (GET 30/min, POST 10/min).

| Método | Rota | Descrição |
|---|---|---|
| GET | `/public/confirmations/:token` | Só `firstName`, `startsAt`/`endsAt`, `timezone`, `modality`, `session` (`OPEN`/`CANCELED`/`CLOSED`), `confirmation`, `canRespond` |
| POST | `/public/confirmations/:token` | `{ answer: CONFIRM \| DECLINE }`. CONFIRM confirma a sessão; DECLINE só marca `confirmation = DECLINED` (não cancela) |

- Token: JWT HS256 com `exp` = início da sessão, assinado com chave **derivada** de `JWT_ACCESS_SECRET` (não serve como access token, nem o contrário). O `jti` fica em `appointments.confirmation_token_id`: link substituído → 404 `CONFIRMATION_LINK_INVALID`; expirado → 410 `CONFIRMATION_LINK_EXPIRED`.
- Uso único: uma resposta por link (lock de linha; respostas concorrentes → 409 `CONFIRMATION_ALREADY_ANSWERED`). A página continua consultável (`canRespond: false`). Para perguntar de novo, gere outro link.
- O token é removido do log de requisições (`/public/confirmations/[redacted]`).

- Status finais (`COMPLETED`, `NO_SHOW`, `CANCELED`) são imutáveis → 409 `INVALID_APPOINTMENT_TRANSITION`.
- Sem sobreposição entre sessões não canceladas do consultório: checagem na aplicação + constraint `EXCLUDE USING gist` (`appointments_no_overlap`, requer `btree_gist`) como barreira final contra requisições concorrentes (nesse caso o 409 vem sem `details.conflicts`).
- Recorrência guarda o horário local + fuso: a sessão das 14:00 continua às 14:00 mesmo com mudança de horário de verão.
- Eventos (`AppointmentScheduled/Confirmed/Canceled/Completed/MarkedNoShow`, `ConfirmationLinkGenerated`, `AppointmentConfirmationDeclined`, `RecurrenceCreated/Ended`) vão para `outbox_events` na mesma transação; handlers em processo (ex.: `lastSessionAt` do paciente) rodam na mesma transação. O worker que consome o outbox (cobrança) ainda não existe.

## Prontuário — RF12 / RF13 / RF14

Só o psicólogo (`OWNER`); secretárias recebem 403 `CLINICAL_ACCESS_DENIED` (checado no back). Toda leitura e alteração gera `audit_logs` (com IP).

| Método | Rota | Descrição |
|---|---|---|
| PUT | `/appointments/:id/note` | Cria o rascunho (só sessão `COMPLETED`) ou salva (autosave). `{ content?, template?: FREE\|SOAP_LIKE\|FIRST_SESSION }` |
| GET | `/appointments/:id/note` | Evolução + adendos (leitura auditada) |
| POST | `/appointments/:id/note/sign` | Assinar e salvar: imutável daqui em diante (409 `SESSION_NOTE_SIGNED`) |
| POST | `/appointments/:id/note/addenda` | Correção de evolução assinada (append-only) |
| GET / PUT | `/patients/:id/anamnesis` | Ficha inicial (uma por paciente; reescrita auditada) |
| GET | `/patients/:id/notes` | Histórico cronológico: realizadas ("Sessão N"), faltas e cancelamentos do paciente, com **metadados** da evolução — nunca o conteúdo (CONTEXT §14.2) |

- Conteúdo criptografado em repouso: AES-256-GCM com chave por consultório (`tenant_keys`, embrulhada por `CLINICAL_MASTER_KEY` — trocar `LocalKeyWrapper` por KMS em produção). O AAD amarra o ciphertext à linha.
- Postgres reforça: trigger impede `UPDATE`/`DELETE` de evolução assinada e de adendos.
- `content` e `notes` são removidos dos logs de requisição.

## Financeiro (`/api/v1/charges`) — RF15 / RF16 / RF17 / RF24

| Método | Rota | Descrição |
|---|---|---|
| GET | `/charges` | Filtros `status=…`, `overdue=true\|false`, `patientId`, `from`/`to` (vencimento); cursor. Itens com `paidCents`, `balanceCents`, `overdue` (derivado) |
| GET | `/charges/summary?month=YYYY-MM` | Recebido (pagamentos no mês) · A receber (saldo do mês no prazo) · Em atraso (todo saldo vencido) |
| POST | `/charges` | "Nova cobrança" manual |
| GET | `/charges/:id` | Detalhe + pagamentos |
| POST | `/charges/:id/payments` | `{ amountCents, method: PIX\|CASH\|CARD\|TRANSFER, paidAt?, notes? }` — parcial ou total; soma ≤ valor (422 `PAYMENT_EXCEEDS_BALANCE`) |
| POST | `/charges/:id/waive` | Isentar o saldo |
| GET | `/charges/:id/receipt` | Recibo PDF (só `PAID`). Pagador = responsável legal quando houver; beneficiário = paciente |
| GET | `/reports/carne-leao?year=` · `/reports/carne-leao.csv?year=` | Pagamentos do ano (regime de caixa) com CPF de pagador/beneficiário, totais mensais e `missingCpf`. Só OWNER. **Validar o formato com o contador** |

- RF15: `AppointmentCompleted` cria a cobrança (vencimento = data da sessão) **na mesma transação**; `AppointmentMarkedNoShow` cobra se `chargeNoShow`; sessão de valor 0 não gera cobrança. Uma cobrança por sessão (fatura mensal fica para depois).
- Dados do emissor do recibo: `PATCH /settings` `{ taxId (CPF/CNPJ), addressLine }` + nome/CRP do responsável.

## Painel (`/api/v1/dashboard`) — RF18 / RF19 / RF20 / RF21

| Método | Rota | Descrição |
|---|---|---|
| GET | `/dashboard/summary` | `tomorrow` (sessões de amanhã + confirmação; ações = `/cancel` e `/confirmation-link`), `pendingPayments`, `pendingNotes` (realizadas sem evolução assinada), `kpis` do mês |
| GET | `/dashboard/revenue?months=12` | Recebido × previsto por mês (previsto = cobranças do mês exceto canceladas/isentas) |

## Equipe (`/api/v1/team`) — RF22

| Método | Rota | Descrição |
|---|---|---|
| GET | `/team` | Membros + convites pendentes (OWNER) |
| POST | `/team/invitations` | `{ email, name? }` → e-mail com `APP_URL/convite?token=…` (validade `INVITATION_TTL_HOURS`, uso único; novo convite substitui o anterior) |
| DELETE | `/team/invitations/:id` · `/team/members/:userId` | Revoga convite · remove secretária (e encerra as sessões dela no consultório) |
| GET | `/auth/invitations?token=` | Público: consultório, e-mail, `hasAccount` |
| POST | `/auth/invitations/accept` | Público: `{ token, password, name? }` — cria a conta ou valida a senha da existente; entra como `ASSISTANT` e já devolve a sessão |

Perfil `ASSISTANT`: agenda, pacientes, financeiro e painel. Nunca prontuário, configurações, equipe ou relatório fiscal. O login usa o vínculo mais antigo do usuário (troca de consultório ainda não existe).

## Lembretes automáticos — RF23

Com `REMINDERS_ENABLED=true` + `WHATSAPP_ACCESS_TOKEN` + `WHATSAPP_PHONE_NUMBER_ID` (Meta Cloud API), a cada `REMINDER_INTERVAL_SECONDS` a API envia o template aprovado `WHATSAPP_TEMPLATE_NAME` (variáveis: primeiro nome, data, hora, link de confirmação) para sessões que começam nas próximas `REMINDER_LEAD_HOURS` horas, ainda sem resposta, em consultórios com `autoReminders: true`. Cada sessão recebe um lembrete (claim atômico, seguro com várias instâncias); falha de envio é reprocessada. Gera um link novo (substitui o enviado manualmente). Sem configuração, nada é enviado.

## Estrutura

```
src/
├─ config/                    # env (validado com Zod) e constantes
├─ shared/
│  ├─ domain/                 # Entity, AggregateRoot, ValueObject, DomainError, Email, Phone
│  ├─ application/ports/      # Clock, UnitOfWork, TenantContext, Mailer, EventBus
│  └─ infrastructure/         # PrismaService, JwtAuthGuard (global), TenantContext (ALS), filtro de erros, OutboxEventBus
└─ modules/
   ├─ identity/
   │  ├─ domain/              # User, Tenant (+ settings), RefreshSession, PasswordResetToken, VOs (Crp, PlainPassword)
   │  ├─ application/         # casos de uso + portas (PasswordHasher, AccessTokenIssuer, token generators, PasswordResetNotifier)
   │  └─ infrastructure/      # controllers (auth, settings), DTOs Zod, repositórios Prisma, adapters (argon2, JWT, crypto, e-mail)
   ├─ patients/
   │  ├─ domain/              # Patient, Cpf, endereço/responsável/contato de emergência, porta PatientRepository
   │  ├─ application/         # register, update, get, list (busca/filtros), inactivate, record session
   │  └─ infrastructure/      # controller, DTOs Zod, repositório Prisma (keyset pagination), subscriber AppointmentCompleted
   ├─ scheduling/
   │  ├─ domain/              # Appointment, RecurrenceRule, TimeSlot, status/transições, portas de repositório
   │  ├─ application/         # schedule, reschedule, cancel, status, confirmação (RF10/11), lembretes (RF23), agenda
   │  └─ infrastructure/      # controllers, repositórios Prisma, JWT de confirmação, WhatsApp (Meta), scheduler
   ├─ clinical-records/       # SessionNote (+adendos), Anamnesis; cifra AES-GCM por tenant; auditoria
   ├─ billing/                # Charge (+pagamentos), cobrança via eventos, recibo PDF, carnê-leão
   └─ dashboard/              # read model: resumo do painel e série de receitas
```
