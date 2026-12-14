# PsichoGestão — Contexto do Projeto (front-end + back-end)

> Arquivo de contexto único para humanos e agentes de IA (Claude Code, Cursor etc.).
> Consolidado em 20/11/2026 a partir de: **Planejamento e System Design** (doc, 17/11/2026), **Protótipos das primeiras telas** (Agenda, Ficha do paciente, Registrar evolução, Financeiro) e **Logo** (versão principal, variações e alternativas descartadas).
> Quando protótipo e planejamento divergem, isso está marcado com **⚠️ Divergência** e há uma decisão sugerida.

---

## 0. Como usar este arquivo

- O projeto usa **dois repositórios separados** (seção 0.1). Coloque **este mesmo arquivo** na raiz de cada um como `CONTEXT.md` (ou `CLAUDE.md` / `AGENTS.md`). Ao alterar, atualize nos dois (ou mantenha a cópia canônica no projeto e sincronize).
- Seções 1–4: produto e domínio (vale para os dois repositórios).
- Seções 5–8: back-end (`psichogestao-api`). Seções 9–13: front-end e marca (`psichogestao-web`).
- Seção 14: regras invioláveis (sigilo, LGPD, CFP). Seção 15: decisões em aberto.

### 0.1 Repositórios

| Repositório | Conteúdo | Stack | Deploy |
|---|---|---|---|
| `psichogestao-api` | API NestJS + worker (BullMQ), migrations, docker-compose local, spec OpenAPI | Node 22, NestJS 11, Prisma, Postgres, Redis | Container (API + worker) |
| `psichogestao-web` | SPA React, design system, assets da marca, página pública `/c/:token` | React 19, Vite 6, Tailwind 4 | Build estático em CDN |

**Contrato entre os dois = OpenAPI.** Não existe pacote compartilhado de código.
- A **API é a fonte da verdade**: DTOs validados com Zod (via `nestjs-zod`), que geram o OpenAPI automaticamente.
- A API publica `openapi.json` em `/api/v1/openapi.json` (dev/staging) e o versiona em `psichogestao-api/openapi/openapi.json` a cada release (gerado no CI, não editado à mão).
- O web gera **tipos, schemas Zod e hooks TanStack Query** a partir desse arquivo com **Orval** (`pnpm api:generate`) em `src/shared/api/generated/` (commitado; não editar à mão).
- CI do web roda `api:generate` contra o spec da versão alvo e falha se o código gerado mudar sem commit (detecta quebra de contrato).
- Mudanças **breaking** na API exigem nova versão de rota (`/api/v2`) ou período de compatibilidade; o CI da API compara o spec com o anterior (`oasdiff`) e bloqueia breaking change sem label `breaking-change`.
- Ordem de trabalho em feature que cruza os dois: (1) PR na API com o endpoint e o spec atualizado → (2) merge/deploy em staging → (3) PR no web regenerando o client.
- Tokens de design, logo e microcopy vivem **só no web**. Enums e rótulos de domínio vêm do spec; o mapa enum → rótulo/cor (seção 4) fica em `psichogestao-web/src/shared/lib/status.ts`.
- Configs de lint/TS são duplicadas em cada repositório (são pequenas; não vale um pacote só para isso).
- Versionamento: SemVer e Conventional Commits nos dois; changelog gerado (release-please).
- Desenvolvimento local: subir a API com `docker compose up` no repositório da API; o web aponta para `VITE_API_URL=http://localhost:3000/api/v1`. Para trabalhar no front sem a API, usar mocks **MSW** gerados pelo Orval a partir do mesmo spec.
- CORS: a API aceita só as origens do web por ambiente; o cookie de refresh usa `SameSite=Lax` com API e web no mesmo domínio-pai (ex.: `api.<domínio>` e `app.<domínio>`), ou `SameSite=None; Secure` se estiverem em domínios diferentes.

---

## 1. Produto

**PsichoGestão** é um SaaS multi-tenant em que cada psicólogo (ou clínica) gerencia **agenda, pacientes, prontuários e financeiro**, com um painel diário que mostra o que precisa de ação hoje e amanhã.

- Mercado: psicólogos autônomos no Brasil. Idioma: **pt-BR**. Moeda: **BRL**. Fuso padrão: **America/Sao_Paulo**.
- Tom: **calmo, discreto e clínico**. Nada de visual "startup barulhento".
- Diferenciais visíveis nos protótipos:
  - **Modo discreto**: "Ocultar nomes" na agenda (mostra só iniciais, ex.: "A.R.") e "Mostrar/Ocultar anotações" no prontuário.
  - **Lembretes e cobranças por WhatsApp sem dado clínico** — só data/horário ou valor + link Pix, texto neutro e editável.
  - **Dados de contato mascarados** por padrão: `(11) 9••••-4821`, `a••••@email.com`.

### ⚠️ Divergência — nome
O planejamento usa **PsicoGestão** (marcado como provisório); o logo, os protótipos e as variações usam **PsichoGestão**. Este arquivo adota **PsichoGestão** (mais recente). Domínio citado no planejamento: `app.psicogestao.com.br` — ajustar quando o nome for fechado. Use uma constante (`APP_NAME`, `APP_URL`) em vez de espalhar o nome no código.

### Atores
| Ator | Acesso |
|---|---|
| Psicólogo (owner do tenant) | Tudo do seu workspace |
| Secretária/assistente (**fase 2**) | Agenda e financeiro; **nunca** conteúdo de prontuário |
| Paciente | Sem login; só links públicos assinados (confirmação de consulta) |
| Admin da plataforma | Tenants e planos (sem cobrança no MVP) |

### Glossário
| Termo (pt) | Código (en) | Significado |
|---|---|---|
| Tenant / Workspace | `Tenant` | Espaço isolado de um psicólogo/clínica; todo dado pertence a um tenant |
| Paciente | `Patient` | Pessoa atendida; dados cadastrais, contato, responsável (se menor) |
| Agendamento / Sessão | `Appointment` | Sessão marcada com data, hora, duração, valor e modalidade |
| Confirmação | `Confirmation` | Resposta do paciente via link público |
| Prontuário | `ClinicalRecord` | Conjunto de evoluções de um paciente |
| Evolução | `SessionNote` | Registro clínico de uma sessão realizada |
| Anamnese | `Anamnesis` | Ficha inicial |
| Adendo | `Addendum` | Correção de evolução já assinada |
| Cobrança | `Charge` | Valor devido; pendente, parcial, paga, isenta ou cancelada |
| Pagamento | `Payment` | Baixa de uma cobrança (data, valor, forma) |
| Tema | `NoteTag` | Etiqueta de assunto trabalhado na sessão (ver protótipo) |
| Combinado | `agreements` | Tarefa/acordo para a próxima sessão (ver protótipo) |

---

## 2. Requisitos funcionais

| ID | Módulo | Requisito | Prioridade |
|---|---|---|---|
| RF01 | Conta | Cadastro do psicólogo (nome, CRP, e-mail, telefone, senha) + criação automática do tenant | MVP |
| RF02 | Conta | Login, logout, recuperação de senha, refresh de sessão | MVP |
| RF03 | Conta | Configurações: valor e duração padrão da sessão, fuso, modelo de mensagem WhatsApp | MVP |
| RF04 | Pacientes | CRUD: nome, CPF, nascimento, telefone/WhatsApp, e-mail, endereço, responsável legal, valor próprio da sessão, status (ativo/inativo/alta) | MVP |
| RF05 | Pacientes | Busca e filtro por nome, status e última sessão | MVP |
| RF06 | Agenda | Criar, editar, remarcar, cancelar (presencial ou online) | MVP |
| RF07 | Agenda | Recorrência (semanal, quinzenal) gerando ocorrências individuais | MVP |
| RF08 | Agenda | Visões dia/semana/mês; bloqueio de conflito de horário | MVP |
| RF09 | Agenda | Marcar realizada, falta (no-show) ou cancelada (por paciente/profissional) | MVP |
| RF10 | Confirmação | Gerar link `wa.me` com mensagem pré-preenchida + link público de confirmação | MVP |
| RF11 | Confirmação | Página pública: paciente confirma ou pede cancelamento, sem login, via link de uso único | MVP |
| RF12 | Prontuário | Registrar evolução de cada sessão realizada (texto rico, data, tipo) | MVP |
| RF13 | Prontuário | Anamnese e histórico cronológico de evoluções | MVP |
| RF14 | Prontuário | Evolução imutável após assinatura; correção = adendo com auditoria | MVP |
| RF15 | Financeiro | Cobrança gerada automaticamente quando sessão é realizada (ou falta cobrável) | MVP |
| RF16 | Financeiro | Registrar pagamento (Pix, dinheiro, cartão, transferência), parcial ou total | MVP |
| RF17 | Financeiro | Listar cobranças pendentes/pagas/isentas por período e paciente | MVP |
| RF18 | Painel | Pacientes do dia seguinte + status de confirmação + ações (cancelar, enviar WhatsApp) | MVP |
| RF19 | Painel | Consultas pendentes de recebimento | MVP |
| RF20 | Painel | Consultas realizadas pendentes de prontuário | MVP |
| RF21 | Painel | Gráfico de receitas mensais (recebido × previsto), 12 meses | MVP |
| RF22 | Equipe | Convidar secretária com perfil restrito | Fase 2 |
| RF23 | Notificações | Lembrete automático via WhatsApp Business API | Fase 2 |
| RF24 | Financeiro | Recibos PDF e relatório para carnê-leão | Fase 2 |

**Requisitos adicionais que surgiram nos protótipos** (incluir no backlog):

| ID | Origem | Requisito | Prioridade sugerida |
|---|---|---|---|
| RF25 | Evolução | Campo **Presença** no registro: Compareceu / Faltou / Cancelou com aviso (atalho para RF09) | MVP |
| RF26 | Evolução | **Temas trabalhados** (tags por tenant, com "+ Novo tema") | MVP |
| RF27 | Evolução | **Combinados para a próxima sessão** (texto curto, exibido na sessão seguinte) | MVP |
| RF28 | Evolução | **Modelos de anotação**: Texto livre · Queixa/Intervenção/Plano · Primeira sessão (anamnese) | MVP |
| RF29 | Evolução | **Rascunho com autosave** ("Rascunho salvo automaticamente às 14:12") | MVP |
| RF30 | Evolução | Painel lateral com **sessão anterior** (resumo + combinado) e **próxima sessão** | MVP |
| RF31 | Agenda | **Modo discreto** (ocultar nomes → iniciais) | MVP |
| RF32 | Agenda | "Reenviar lembrete" em sessões aguardando confirmação | MVP |
| RF33 | Paciente | Contato de emergência e origem do encaminhamento (ex.: "Indicação") | MVP |
| RF34 | Paciente | **Contrato**: valor, periodicidade de cobrança (mensal, dia X), forma (Pix), política de faltas | MVP |
| RF35 | Financeiro | "Enviar cobrança" / "Enviar lembrete" por WhatsApp com link Pix e texto neutro editável | MVP (link wa.me) |
| RF36 | Financeiro | "Exportar para o contador" | Fase 2 (junto com RF24) |
| RF37 | Financeiro | "Emitir recibo" em cobrança paga | Fase 2 (RF24) |

---

## 3. Requisitos não funcionais

| ID | Categoria | Requisito |
|---|---|---|
| RNF01 | Modelo | Multi-tenant, cadastro self-service; sem cobrança de assinatura no MVP, mas entidade `Plan` já modelada |
| RNF02 | Backend | Node.js 22 LTS, NestJS 11, TypeScript estrito, arquitetura hexagonal |
| RNF03 | Frontend | React 19 + Vite, TypeScript estrito |
| RNF04 | Persistência | PostgreSQL 16 + Prisma (ou TypeORM), migrations versionadas; Redis para cache e filas |
| RNF05 | Isolamento | Todo repositório filtra por `tenant_id`; RLS no Postgres como 2ª barreira |
| RNF06 | Segurança | JWT de acesso 15 min + refresh token rotativo em cookie httpOnly; Argon2; rate limit no login e rotas públicas |
| RNF07 | Sigilo clínico | Prontuário criptografado em repouso (AES-256-GCM, chave por tenant via KMS); acesso exclusivo do psicólogo |
| RNF08 | LGPD | Dados de saúde = sensíveis: consentimento, exportação de dados do paciente, auditoria de acesso ao prontuário |
| RNF09 | CFP | Guarda mínima de 5 anos (Res. CFP 01/2009); exclusão lógica, nunca física, dentro do prazo |
| RNF10 | Desempenho | Painel < 1,5 s (p95) para até 500 pacientes/tenant |
| RNF11 | Disponibilidade | 99,5% mensal; backup diário, retenção 30 dias, PITR |
| RNF12 | Usabilidade | Responsivo (mobile-first em painel e agenda); WCAG 2.1 AA |
| RNF13 | Fuso e moeda | Datas em UTC, exibidas no fuso do tenant; dinheiro em **centavos (inteiro)** |
| RNF14 | Qualidade | Cobertura ≥ 80% em domain/application; integração nos adapters; E2E nos fluxos críticos |
| RNF15 | Observabilidade | Logs estruturados (pino), métricas e tracing via OpenTelemetry |

> O prazo de 5 anos e as regras do CFP devem ser validados com advogado/CRP regional antes do lançamento.

---

## 4. Modelo de domínio

Cinco bounded contexts, cada um um módulo NestJS: **Identity, Patients, Scheduling, ClinicalRecords, Billing** (+ `dashboard` como read model). Contextos conversam **só por IDs e eventos de domínio**, nunca por referência direta a entidades de outro contexto.

### Agregados
| Contexto | Agregado raiz | Entidades / VOs | Invariantes |
|---|---|---|---|
| Identity | `Tenant` | User, Membership, Plan; VO: Email, CRP, Password | Um owner por tenant; e-mail único |
| Patients | `Patient` | VO: CPF, Phone, Address, LegalGuardian, EmergencyContact, Money | CPF válido e único por tenant; menor exige responsável |
| Scheduling | `Appointment` | RecurrenceRule, Confirmation; VO: TimeSlot, AppointmentStatus, ConfirmationStatus, Modality | Sem sobreposição; transições válidas |
| ClinicalRecords | `ClinicalRecord` | SessionNote, Addendum, Anamnesis, NoteTag | Nota assinada é imutável; só há nota para sessão realizada |
| Billing | `Charge` | Payment; VO: Money, PaymentMethod, ChargeStatus | Soma dos pagamentos ≤ valor da cobrança |

### Ciclo de vida do agendamento (`AppointmentStatus`)
```
SCHEDULED ──► CONFIRMED
   │              │
   ├──────────────┼──► CANCELED   (motivo: PATIENT | PROFESSIONAL | NO_CONFIRMATION)
   ├──────────────┼──► COMPLETED
   └──────────────┴──► NO_SHOW
COMPLETED, NO_SHOW, CANCELED = finais. Remarcar cria novo Appointment com rescheduledFromId.
```

### Status de confirmação (`ConfirmationStatus`) — separado do status da sessão
`PENDING` (link não gerado) → `SENT` (link gerado) → `CONFIRMED` | `DECLINED`

### Status de cobrança (`ChargeStatus`)
`PENDING`, `PARTIALLY_PAID`, `PAID`, `WAIVED`, `CANCELED`. **"Atrasado"** não é status persistido: é derivado (`PENDING|PARTIALLY_PAID` e `due_date < hoje`).

### Mapeamento status → rótulo de UI (usar exatamente estes textos)

**Sessão / agenda**
| Domínio | Rótulo | Fundo | Texto |
|---|---|---|---|
| `COMPLETED` | Realizada | `#EEF1F0` | `#3E4846` |
| `NO_SHOW` | Faltou | `#FBE9E1` | `#8A3A1C` |
| `CONFIRMED` | Confirmada | `#DDEEE8` | `#1F5247` |
| `SCHEDULED` + conf. `SENT`/`PENDING` | Aguardando | `#FFF1CC` | `#6B4900` |
| em curso (derivado: agora ∈ slot) | Em andamento | `#2F6F62` | `#FFFFFF` |
| `CONFIRMED` + conf. `DECLINED` / recusa | Recusou | `#FBE9E1` | `#8A3A1C` |
| `CANCELED` | Cancelada | `#EEF1F0` | `#5B6663` (riscado opcional) |

**Cobrança**
| Domínio | Rótulo | Fundo | Texto | Ação primária |
|---|---|---|---|---|
| `PAID` | Pago | `#DDEEE8` | `#1F5247` | Emitir recibo |
| `PENDING`/`PARTIALLY_PAID` (no prazo) | Em aberto | `#FFF1CC` | `#6B4900` | Enviar cobrança |
| idem, vencido | Atrasado | `#FBE9E1` | `#8A3A1C` | Enviar lembrete |
| `WAIVED` | Isenta | `#F0F2F1` | `#3E4846` | — |

**Paciente**: `ACTIVE` → "Em acompanhamento" (`#DDEEE8`/`#1F5247`) · `INACTIVE` → "Inativo" · `DISCHARGED` → "Alta".

**Presença (form de evolução)**: Compareceu → `COMPLETED` · Faltou → `NO_SHOW` · Cancelou com aviso → `CANCELED(PATIENT)`.

**Modalidade**: `IN_PERSON` → "Presencial" · `ONLINE` → "Online".

> Regra de acessibilidade: status **sempre com texto** (e ícone quando houver espaço), nunca só cor.

### Eventos de domínio
| Evento | Emitido por | Consumido por | Efeito |
|---|---|---|---|
| `AppointmentCompleted` | Scheduling | Billing, ClinicalRecords | Cria Charge pendente; marca sessão como pendente de evolução |
| `AppointmentMarkedNoShow` | Scheduling | Billing | Cria Charge se a política do tenant/contrato cobra faltas |
| `AppointmentCanceled` | Scheduling | Billing | Cancela Charge existente, se houver |
| `AppointmentConfirmed` | Scheduling | Dashboard | Invalida cache |
| `SessionNoteSigned` | ClinicalRecords | Dashboard | Remove de pendentes de prontuário |
| `PaymentRegistered` | Billing | Dashboard | Atualiza pendências e gráfico |

Derivados: **pendente de prontuário** = `COMPLETED` sem `SessionNote` assinada. **Pendente de recebimento** = `Charge` em `PENDING`/`PARTIALLY_PAID`.

---

## 5. Back-end — arquitetura hexagonal (NestJS)

Dependências sempre para dentro: `infrastructure → application → domain`. **O domain é TypeScript puro**: sem `@nestjs/*`, Prisma ou I/O.

| Camada | Contém | Pode depender de |
|---|---|---|
| domain | Entidades, agregados, VOs, eventos, erros de domínio, interfaces de repositório (portas de saída) | nada externo |
| application | Casos de uso (portas de entrada), DTOs de comando/consulta, portas de serviço (`Clock`, `Notifier`, `Crypto`, `EventBus`), queries | domain |
| infrastructure | Controllers HTTP, consumers de fila, cron, repositórios Prisma, Redis, WhatsApp, KMS, módulos e DI | application, domain, frameworks |

### Estrutura do repositório `psichogestao-api`
```
psichogestao-api/
├─ openapi/openapi.json         # gerado no CI a cada release (contrato com o web)
├─ prisma/ schema.prisma  migrations/
├─ docker-compose.yml           # Postgres, Redis, Mailpit
├─ Dockerfile                   # mesma imagem para API e worker (entrypoints diferentes)
├─ .github/workflows/ ci.yml  release.yml
└─ src/
   ├─ shared/
   │  ├─ domain/                # Entity, AggregateRoot, ValueObject, DomainEvent, Result, Money
   │  ├─ application/           # UseCase, ports: Clock, EventBus, UnitOfWork, TenantContext
   │  └─ infrastructure/        # PrismaService, TenantMiddleware, AuthGuard, filtros de erro, outbox
   ├─ modules/
   │  ├─ scheduling/
   │  │  ├─ domain/
   │  │  │  ├─ appointment.entity.ts
   │  │  │  ├─ time-slot.vo.ts
   │  │  │  ├─ appointment-status.ts
   │  │  │  ├─ events/appointment-completed.event.ts
   │  │  │  └─ appointment.repository.ts          # porta (interface)
   │  │  ├─ application/
   │  │  │  ├─ use-cases/
   │  │  │  │  ├─ schedule-appointment.use-case.ts
   │  │  │  │  ├─ confirm-appointment.use-case.ts
   │  │  │  │  ├─ cancel-appointment.use-case.ts
   │  │  │  │  └─ generate-confirmation-link.use-case.ts
   │  │  │  ├─ ports/ confirmation-token.port.ts, message-template.port.ts
   │  │  │  └─ queries/ tomorrow-appointments.query.ts
   │  │  └─ infrastructure/
   │  │     ├─ http/ appointments.controller.ts, public-confirmation.controller.ts, dto/
   │  │     ├─ persistence/ prisma-appointment.repository.ts, appointment.mapper.ts
   │  │     ├─ adapters/ jwt-confirmation-token.adapter.ts, whatsapp-link.adapter.ts
   │  │     └─ scheduling.module.ts
   │  ├─ identity/  patients/  clinical-records/  billing/   # mesma estrutura
   │  └─ dashboard/             # só application (queries) + infrastructure (read model)
   ├─ main.ts                   # API HTTP
   └─ worker.ts                 # consumidores BullMQ (outbox, lembretes)
```

### Exemplo — entidade
```ts
// modules/scheduling/domain/appointment.entity.ts
export class Appointment extends AggregateRoot<AppointmentId> {
  private constructor(private props: AppointmentProps) { super(props.id); }

  static schedule(input: ScheduleInput): Appointment {
    const appt = new Appointment({ ...input, status: AppointmentStatus.SCHEDULED,
      confirmation: ConfirmationStatus.PENDING });
    appt.addEvent(new AppointmentScheduled(appt.id, input.tenantId));
    return appt;
  }

  confirm(at: Date): void {
    if (!this.props.status.canTransitionTo(AppointmentStatus.CONFIRMED))
      throw new InvalidAppointmentTransition(this.props.status, 'CONFIRMED');
    this.props.status = AppointmentStatus.CONFIRMED;
    this.props.confirmation = ConfirmationStatus.CONFIRMED;
    this.props.confirmedAt = at;
    this.addEvent(new AppointmentConfirmed(this.id, this.props.tenantId));
  }

  complete(): void { /* valida transição, emite AppointmentCompleted */ }
}
```

### Exemplo — porta, caso de uso e wiring
```ts
// domain/appointment.repository.ts  (porta de saída)
export interface AppointmentRepository {
  findById(tenantId: TenantId, id: AppointmentId): Promise<Appointment | null>;
  hasOverlap(tenantId: TenantId, slot: TimeSlot, ignoreId?: AppointmentId): Promise<boolean>;
  save(appt: Appointment): Promise<void>;
}
export const APPOINTMENT_REPOSITORY = Symbol('AppointmentRepository');

// application/use-cases/confirm-appointment.use-case.ts  (porta de entrada)
@Injectable()
export class ConfirmAppointmentUseCase {
  constructor(
    @Inject(APPOINTMENT_REPOSITORY) private readonly repo: AppointmentRepository,
    @Inject(CONFIRMATION_TOKEN) private readonly tokens: ConfirmationTokenPort,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(EVENT_BUS) private readonly events: EventBus,
  ) {}

  async execute(cmd: { token: string }): Promise<void> {
    const { tenantId, appointmentId } = this.tokens.verify(cmd.token);
    const appt = await this.repo.findById(tenantId, appointmentId);
    if (!appt) throw new AppointmentNotFound(appointmentId);
    appt.confirm(this.clock.now());
    await this.repo.save(appt);
    await this.events.publishAll(appt.pullEvents());
  }
}

// infrastructure/scheduling.module.ts
@Module({
  controllers: [AppointmentsController, PublicConfirmationController],
  providers: [
    ConfirmAppointmentUseCase, ScheduleAppointmentUseCase, CancelAppointmentUseCase,
    { provide: APPOINTMENT_REPOSITORY, useClass: PrismaAppointmentRepository },
    { provide: CONFIRMATION_TOKEN, useClass: JwtConfirmationTokenAdapter },
  ],
})
export class SchedulingModule {}
```
`@Injectable()` no caso de uso é a única concessão ao framework na application (alternativa: `useFactory` no módulo).

### Decisões transversais
- **Multi-tenancy**: `TenantMiddleware` extrai `tenantId` do JWT → `AsyncLocalStorage`; `PrismaService` executa `SET app.tenant_id` por transação (ativa RLS). **`tenantId` nunca vem da URL ou do body.**
- **Eventos entre contextos**: Outbox (`outbox_events` na mesma transação) + worker BullMQ. Garante que sessão realizada sempre gere cobrança.
- **Erros**: domain lança `DomainError` tipado; `ExceptionFilter` traduz para 404/409/422.
- **Validação e contrato**: DTOs com Zod (`nestjs-zod`) dentro de cada módulo (`infrastructure/http/dto/`); o OpenAPI é gerado deles e é o que o front consome (seção 0.1). Todo endpoint precisa de schema de request **e** de response, para o client gerado ficar completo.
- **Testes**: domain/application sem Nest, repositórios in-memory; adapters com Testcontainers.
- **Dashboard**: read model (CQRS leve) — queries lendo direto das tabelas dos outros contextos.

---

## 6. Modelo de dados (PostgreSQL)

Toda tabela de negócio: `id uuid`, `tenant_id uuid`, `created_at`, `updated_at`, e `deleted_at` onde houver exclusão (soft delete). Dinheiro = `integer` em centavos.

| Tabela | Colunas principais | Índices / restrições |
|---|---|---|
| tenants | name, plan_id, timezone, default_session_price, default_duration_min, charge_no_show, whatsapp_template | — |
| users | email, password_hash, name, crp, phone | unique(email) |
| memberships | tenant_id, user_id, role (`OWNER`, `ASSISTANT`) | unique(tenant_id, user_id) |
| plans | name, max_patients, features jsonb | — |
| patients | name, cpf, birth_date, phone, email, address jsonb, guardian jsonb, session_price, status, consent_at | unique(tenant_id, cpf); idx(tenant_id, name) |
| recurrence_rules | patient_id, frequency, weekday, time, duration_min, starts_on, ends_on | — |
| appointments | patient_id, recurrence_id, starts_at, ends_at, modality, price, status, confirmation_status, confirmation_sent_at, confirmed_at, cancel_reason, rescheduled_from_id | idx(tenant_id, starts_at); exclusion constraint em `tstzrange` contra sobreposição |
| anamneses | patient_id, content_encrypted bytea, signed_at | unique(patient_id) |
| session_notes | appointment_id, patient_id, content_encrypted bytea, signed_at, author_id | unique(appointment_id) |
| note_addenda | session_note_id, content_encrypted, author_id | — |
| charges | appointment_id, patient_id, amount, due_date, status | idx(tenant_id, status, due_date) |
| payments | charge_id, amount, paid_at, method, notes | idx(tenant_id, paid_at) |
| audit_logs | actor_id, action, entity, entity_id, ip, at | idx(tenant_id, entity, entity_id) |
| outbox_events | type, payload jsonb, occurred_at, processed_at | idx(processed_at) where null |

### Acréscimos sugeridos pelos protótipos
| Onde | Coluna / tabela nova | Motivo |
|---|---|---|
| patients | `emergency_contact jsonb` (nome, relação, telefone), `referral_source text` | Card "Dados" da ficha |
| patients (ou `patient_contracts`) | `billing_cycle` (`PER_SESSION` \| `MONTHLY`), `billing_day smallint`, `preferred_method`, `no_show_policy` (`ALWAYS` \| `WITHOUT_24H_NOTICE` \| `NEVER`) | Card "Contrato" (ex.: "Mensal, dia 5 · Pix", "Faltas cobradas sem aviso de 24h") |
| session_notes | `status` (`DRAFT`, `SIGNED`), `template` (`FREE`, `SOAP_LIKE`, `FIRST_SESSION`), `agreements_encrypted bytea` | Autosave de rascunho, seletor de modelo, campo "Combinados" |
| `note_tags` (nova) | tenant_id, name | "Temas trabalhados" |
| `session_note_tags` (nova) | session_note_id, tag_id | N:N |
| charges | `reference text` (ex.: "4 sessões · outubro", "Falta sem aviso · 16/11") | Coluna "Referência" do financeiro |
| `charge_items` (nova, se cobrança mensal) | charge_id, appointment_id, amount | Cobrança mensal agrupando várias sessões |
| appointments | `reminder_sent_at`, `cancel_notice_hours` | "Reenviar lembrete"; "Faltou · avisou com 2h de antecedência" |

> ⚠️ **Divergência — cobrança por sessão × mensal.** O planejamento gera 1 `Charge` por sessão (`AppointmentCompleted`). O protótipo mostra contrato **mensal** (várias sessões numa cobrança, vencimento dia 5). Sugestão: manter 1 charge por sessão como fonte da verdade e, para contratos mensais, gerar uma **fatura** (`invoice`/`charge` agrupadora com `charge_items`) no fechamento do mês. Decidir antes da Fase 4.

> Os temas e combinados são conteúdo clínico: **criptografar** (combinados) e não expor temas fora do prontuário.

### Queries do painel
```sql
-- Pendentes de prontuário
SELECT a.* FROM appointments a
LEFT JOIN session_notes n ON n.appointment_id = a.id AND n.signed_at IS NOT NULL
WHERE a.tenant_id = $1 AND a.status = 'COMPLETED' AND n.id IS NULL
ORDER BY a.starts_at;

-- Evolução de receitas (recebido por mês)
SELECT date_trunc('month', paid_at AT TIME ZONE $2) AS month, sum(amount) AS received
FROM payments WHERE tenant_id = $1 AND paid_at >= now() - interval '12 months'
GROUP BY 1 ORDER BY 1;
```
"Previsto" = soma de `charges.amount` por mês da sessão, exceto `CANCELED` e `WAIVED`.

---

## 7. API REST

Base `/api/v1`, JSON, OpenAPI via Swagger do Nest. `tenantId` sempre do token.

| Método | Rota | Caso de uso |
|---|---|---|
| POST | `/auth/register` | Criar conta + tenant |
| POST | `/auth/login` · `/auth/refresh` · `/auth/logout` | Sessão |
| GET / PATCH | `/settings` | Configurações do consultório |
| GET / POST | `/patients` | Listar (filtros, paginação por cursor) / criar |
| GET / PATCH / DELETE | `/patients/:id` | Detalhe / editar / inativar |
| GET | `/appointments?from=&to=` | Agenda do período |
| POST | `/appointments` | Agendar (recorrência opcional) |
| PATCH | `/appointments/:id` | Remarcar / editar |
| POST | `/appointments/:id/cancel` | Cancelar com motivo |
| POST | `/appointments/:id/complete` · `/no-show` · `/confirm` | Mudar status |
| POST | `/appointments/:id/confirmation-link` | Gerar link wa.me + token |
| GET | `/public/confirmations/:token` | Dados mínimos (página pública) |
| POST | `/public/confirmations/:token` | Paciente confirma ou recusa |
| GET / PUT | `/patients/:id/anamnesis` | Ficha inicial |
| GET | `/patients/:id/notes` | Histórico de evoluções |
| POST | `/appointments/:id/note` · `/note/sign` · `/note/addenda` | Evolução, assinatura, adendo |
| GET | `/charges?status=&from=&to=` | Cobranças |
| POST | `/charges/:id/payments` · `/charges/:id/waive` | Pagamento / isentar |
| GET | `/dashboard/summary` | Painel completo |
| GET | `/dashboard/revenue?months=12` | Série mensal de receitas |

**Rotas sugeridas pelos protótipos:**
| Método | Rota | Tela |
|---|---|---|
| PUT | `/appointments/:id/note/draft` | Autosave do rascunho (debounce ~2 s) |
| GET / POST | `/note-tags` | Temas trabalhados |
| GET | `/appointments/:id/context` | Sessão anterior (resumo + combinado) e próxima sessão |
| POST | `/charges/:id/whatsapp-link` | "Enviar cobrança"/"Enviar lembrete" (wa.me + Pix) |
| GET / PUT | `/patients/:id/contract` | Card "Contrato" |
| GET | `/dashboard/week?from=` | KPIs da agenda: sessões na semana, hoje, aguardando, faltas |
| GET | `/charges/summary?month=` | Cards Recebido / A receber / Em atraso |

### Contrato do painel
```http
GET /api/v1/dashboard/summary
```
```json
{
  "date": "2026-11-18",
  "tomorrow": [
    { "appointmentId": "…", "patient": { "id": "…", "name": "Ana Souza", "phone": "+5511999990000" },
      "startsAt": "2026-11-18T12:00:00Z", "confirmation": "SENT", "modality": "ONLINE" }
  ],
  "pendingPayments": { "count": 7, "totalCents": 105000, "items": [] },
  "pendingNotes": { "count": 3, "items": [] },
  "kpis": { "monthReceivedCents": 840000, "monthExpectedCents": 1020000, "sessionsThisMonth": 68 }
}
```
Convenções: valores monetários sempre `*Cents` (inteiro); datas ISO-8601 UTC; enums em `UPPER_SNAKE`.

---

## 8. Confirmação via WhatsApp (MVP, sem API paga)

1. Psicólogo clica **Enviar WhatsApp** (painel) ou **Reenviar lembrete** (agenda).
2. Front → `POST /appointments/:id/confirmation-link`.
3. Back gera um código aleatório de uso único (16 caracteres alfanuméricos, gravado em `confirmation_token_id`; expira no início da consulta; um novo link invalida o anterior), grava `confirmation_status = SENT`, monta mensagem pelo template do tenant.
4. Back retorna `https://wa.me/55DDDNUMERO?text=<mensagem codificada>`; front abre em nova aba.
5. Mensagem contém `https://<origem>/c/<código>` — origem = domínio do front que fez a requisição, se estiver em `APP_URL`/`CORS_ORIGINS`; senão `APP_URL` (lembretes automáticos sempre usam `APP_URL`). Links JWT antigos seguem aceitos até expirarem.
6. Paciente vê **só primeiro nome, data, horário e modalidade**; clica **Confirmar** ou **Não poderei ir**.
7. Back executa `ConfirmAppointmentUseCase` ou registra `DECLINED`; painel atualiza no próximo refetch.

Template padrão: `Olá, {primeiroNome}! Sua sessão está marcada para {data} às {hora}. Confirme sua presença aqui: {link}`

Regras:
- Mensagem e página pública **nunca** contêm dado clínico, nome completo ou mais do que o necessário sobre o profissional.
- Token de uso único, rate limit por IP, expiração curta. Recusa **não** cancela automaticamente: destaca a linha em vermelho.
- Cancelar pelo painel pede motivo e oferece mensagem de aviso no WhatsApp.
- Fase 2: adapter `WhatsAppBusinessNotifier` (Meta Cloud API, Z-API ou Twilio), envio automático às 18h da véspera (o protótipo diz "24h antes") — sem mudar domain/application.
- Cobrança por WhatsApp: mesmo mecanismo, com link Pix e **texto neutro editável** ("Assim você não precisa tocar no assunto durante a sessão").

---

## 9. Front-end — system design (React + Vite)

SPA feature-sliced. Estado de servidor no **TanStack Query**; UI local ou **Zustand**. Nenhuma tela chama `fetch` direto.

| Preocupação | Escolha |
|---|---|
| Build | Vite 6 + TS estrito |
| Rotas | TanStack Router (ou React Router 7) |
| Estado servidor | TanStack Query (mutations otimistas no painel) |
| Estado UI | Zustand (sidebar, filtros, modo discreto, tenant) |
| Forms | React Hook Form + Zod (schemas gerados do OpenAPI pelo Orval, estendidos localmente quando a UI pede mais regras) |
| Client da API | Orval → tipos, schemas Zod, hooks TanStack Query e mocks MSW |
| UI | Tailwind CSS 4 + shadcn/ui (Radix) |
| Calendário | FullCalendar (ou Schedule-X) |
| Gráficos | Recharts |
| Editor de prontuário | TipTap (sem colar HTML arbitrário) |
| Datas | date-fns + date-fns-tz |
| HTTP | ky ou axios com interceptors |
| Testes | Vitest + Testing Library + MSW; Playwright |

### Camadas e regra de import
- `app/` bootstrap (providers, layouts, erro global) · `pages/` só composição · `features/` (`api/`, `components/`, `model/`, `index.ts`) · `shared/` (ui, http, lib, hooks).
- `pages → features → shared`; feature não importa feature (só via `index.ts`). Imposto com `eslint-plugin-boundaries`.

```
psichogestao-web/
├─ orval.config.ts              # input: spec da API (URL de staging ou arquivo da release)
├─ public/ logo.svg  logo-sm.svg  favicon.svg
├─ .github/workflows/ ci.yml  deploy.yml
└─ src/
   ├─ app/
   │  ├─ providers/  router.tsx  main.tsx
   │  └─ layouts/ AppLayout.tsx (sidebar + topbar)  PublicLayout.tsx
   ├─ pages/
   │  ├─ dashboard/  agenda/  patients/  patient-detail/  records/  finance/  settings/
   │  ├─ auth/ login, register, forgot-password
   │  └─ public/confirm/$token
   ├─ features/
   │  ├─ auth/             api/useLogin.ts  model/session.store.ts  components/LoginForm.tsx
   │  ├─ patients/         api/usePatients.ts  components/PatientForm.tsx  PatientTable.tsx
   │  ├─ scheduling/       api/useAppointments.ts  useConfirmationLink.ts  components/Calendar.tsx  AppointmentDialog.tsx
   │  ├─ clinical-records/ components/NoteEditor.tsx  NotesTimeline.tsx
   │  ├─ billing/          api/useCharges.ts  components/PaymentDialog.tsx
   │  └─ dashboard/        api/useDashboardSummary.ts  components/TomorrowList.tsx  PendingPayments.tsx  PendingNotes.tsx  RevenueChart.tsx  KpiCards.tsx
   └─ shared/
      ├─ ui/     Button, Input, Dialog, Table, Badge, Card, EmptyState, Skeleton…
      ├─ api/    http.ts (mutator do Orval)  queryKeys.ts  errors.ts  generated/ (não editar)
      ├─ lib/    money.ts (centavos ↔ BRL)  date.ts (UTC ↔ fuso)  whatsapp.ts  mask.ts  status.ts (enum → rótulo/cor)
      └─ hooks/  useDebounce, useMediaQuery, useDiscreetMode
```

### Rotas
| Rota | Tela | Acesso |
|---|---|---|
| `/login` · `/cadastro` · `/recuperar-senha` | Autenticação | Público |
| `/c/:token` | Confirmação pelo paciente | Público (token) |
| `/` | Painel de controle | Autenticado |
| `/agenda` | Calendário dia/semana/mês | Autenticado |
| `/pacientes` · `/pacientes/:id` | Lista e ficha (dados, sessões, prontuário, financeiro) | Autenticado |
| `/prontuarios/pendentes` | Fila de evoluções | Só psicólogo |
| `/sessoes/:appointmentId/evolucao` | Registrar evolução (protótipo) | Só psicólogo |
| `/financeiro` | Cobranças, pagamentos, relatório | Autenticado |
| `/configuracoes` | Consultório, perfil, WhatsApp | Owner |

> ⚠️ **Divergência — tela inicial e menu.** O planejamento define o **Painel** como home (`/`). Os protótipos têm menu **Agenda · Pacientes · Prontuários · Financeiro** e não desenham o Painel. Sugestão: menu final **Painel · Agenda · Pacientes · Prontuários · Financeiro** (+ Configurações no rodapé), com `/` = Painel. O Painel ainda precisa ser prototipado.

### Padrões de dados
- Features usam os hooks gerados pelo Orval, embrulhados em `features/*/api/` (ex.: `useDashboardSummary` chama o hook gerado e adiciona `refetchInterval`). Páginas nunca importam de `generated/` direto.
- Query keys: as geradas pelo Orval, reexportadas em `shared/api/queryKeys.ts` com nomes de domínio (`qk.dashboard.summary()`, `qk.appointments.range(from, to)`); mutations invalidam por prefixo.
- Atualização otimista ao confirmar/cancelar, com rollback.
- Painel: `refetchOnWindowFocus` + `refetchInterval: 60_000`.
- `ApiError` tipado; `ErrorBoundary` por rota; toasts em mutations.
- Access token só em memória; refresh em cookie httpOnly; retry único após 401.
- Lazy loading por rota; TipTap e FullCalendar sob demanda; listas longas com TanStack Virtual.

---

## 10. Telas prototipadas (especificação)

Layout comum: **sidebar fixa 232 px** (branca, borda direita) + conteúdo (`padding 28px 32px 40px`, fundo `#F5F7F6`, `gap 24px`). Sidebar: logo 32 px + wordmark 18 px; itens com ícone 20 px (stroke 1.8), altura mínima 44 px, raio 8; item ativo `bg #E3F0EC`, texto `#1F5247`, peso 600. Rodapé da sidebar: avatar com iniciais (36 px, `#CFE3DC`/`#1F5247`), nome e "CRP 00/00000".

### 10.1 Agenda (semana)
- Cabeçalho: data por extenso ("Sexta-feira, 20 de novembro") + H1 "Agenda". Ações: **Ocultar nomes** (toggle, `aria-pressed`), navegação de semana (‹ 16 – 20 nov 2026 ›), **Nova sessão** (primário).
- 4 KPIs: Sessões na semana · Hoje · Aguardando confirmação (texto `#7A5300`) · Faltas na semana (texto `#8A3A1C`).
- Grade semanal seg–sex, 08:00–18:00, **60 px por hora**, blocos de 52 px coloridos pelo status (tabela da seção 4); dia atual com número em círculo verde; **linha "agora"** em `#B4542D` com bolinha.
- Coluna lateral "Hoje": lista horário · nome · chip de status · modalidade; botão **Reenviar lembrete** quando aguardando.
- Aviso fixo: "Lembretes saem por WhatsApp 24h antes, só com data e horário. Nenhuma informação clínica vai na mensagem."
- Modo discreto: nomes viram iniciais (palavras com > 2 letras → "A.R.").

### 10.2 Ficha do paciente
- "‹ Voltar para a agenda".
- Header card: avatar 56 px com iniciais, nome (H1 26 px), chip "Em acompanhamento", "Segundas, 08:00 · Presencial", "34 sessões desde mar/2025". Ações: **Agendar sessão** (secundário), **+ Registrar evolução** (primário).
- Coluna principal "Evoluções": "🔒 Visível só para você · criptografado"; toggle **Mostrar/Ocultar anotações** (padrão **oculto**, texto substituído por barras skeleton); cada item = data + "Sessão N" + texto + tags de temas. Faltas aparecem na timeline como chip ("Faltou · avisou com 2h de antecedência").
- Lateral "Dados": idade, telefone e e-mail **mascarados**, contato de emergência, encaminhamento; link "Editar dados".
- Lateral "Contrato": valor por sessão, cobrança ("Mensal, dia 5 · Pix"), política de faltas; alerta amarelo "Em aberto: R$ 360,00 · Ver cobrança".

### 10.3 Registrar evolução
- Subtítulo "Sessão 12 · Hoje, 14:00 · Presencial"; H1 "Evolução — {nome}"; indicador "✓ Rascunho salvo automaticamente às HH:MM".
- Form: **Presença** (3 toggles) · **Anotação da sessão** (textarea/TipTap, 9 linhas, placeholder "O que foi trabalhado, como o paciente chegou e saiu, observações relevantes…") · **Temas trabalhados** (chips toggle + "+ Novo tema" tracejado) · **Combinados para a próxima sessão** (input) · Cancelar / **Salvar evolução**.
- Lateral: **Modelo** (select), **Sessão anterior** (resumo + "Combinado:"), **Próxima sessão** (data, recorrência, lembrete agendado).
- ⚠️ O protótipo tem "Salvar evolução"; o domínio exige **assinatura** (imutável). Sugestão: "Salvar rascunho" automático + botão primário **"Assinar e salvar"** com confirmação explicando que depois só cabe adendo.

### 10.4 Financeiro
- Subtítulo "Novembro de 2026", H1 "Financeiro". Ações: **Exportar para o contador**, **Nova cobrança** (primário).
- 3 cards: Recebido (`#1F5247`) · A receber (`#6B4900`) · Em atraso (`#8A3A1C`).
- Tabela "Cobranças": Paciente · Referência · Valor (à direita, `tabular-nums`) · Vencimento · Status (chip) · Ação (botão contextual). Filtros em chips: Todas · Em aberto · Atrasadas · Pagas.
- Aviso: "A cobrança vai por WhatsApp com link Pix e texto neutro, que você pode editar…"

### Ainda não prototipadas
Painel de controle (`/`), página pública `/c/:token`, login/cadastro, lista de pacientes, configurações, visões dia/mês, mobile.

---

## 11. Marca

### Logo
- **Símbolo**: balão de fala (diálogo/escuta terapêutica) com a letra **ψ (psi)** vazada em branco dentro, sobre um quadrado arredondado (raio 12/48).
- **Wordmark**: "Psicho" em `#1C2321` + "Gestão" em `#2F6F62`; **Plus Jakarta Sans ExtraBold (800)**, `letter-spacing: -0.035em`, `line-height: 1`. No app (sidebar) usa peso 700, 18 px, `-0.03em`.
- Alternativas **descartadas**: A "Broto" (ψ com ponta em broto) e B "Encontro" (dois círculos). Não usar.

**Variações**
| Uso | Fundo do quadrado | Balão | ψ | Wordmark |
|---|---|---|---|---|
| Horizontal, fundo claro (padrão) | `#E3F0EC` | `#2F6F62` | `#FFFFFF` | Psicho `#1C2321` / Gestão `#2F6F62` |
| Horizontal, fundo verde `#2F6F62` | `#FFFFFF` | `#2F6F62` | `#FFFFFF` | Psicho `#FFFFFF` / Gestão `#CFE3DC` |
| Monocromática (docs, impressão) | `#1C2321` | `#FFFFFF` | `#1C2321` | tudo `#1C2321` |
| Vertical (redes, login) | símbolo 96 px acima do wordmark, gap 18 px | | | |

**Tamanhos do símbolo** — há desenhos otimizados por tamanho:
- **≥ 48 px** (traço 2.6):
```svg
<svg viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="PsichoGestão">
  <rect width="48" height="48" rx="12" fill="#E3F0EC"/>
  <path d="M9 13a4 4 0 0 1 4-4h22a4 4 0 0 1 4 4v15a4 4 0 0 1-4 4H22l-7 6v-6h-2a4 4 0 0 1-4-4z" fill="#2F6F62"/>
  <path d="M17.5 14.5c0 5.5 2.8 8.5 6.5 8.5s6.5-3 6.5-8.5" fill="none" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round"/>
  <path d="M24 12.5v15" fill="none" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round"/>
</svg>
```
- **24–40 px** (sidebar 32 px, traço 3.4, balão maior):
```svg
<svg viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="PsichoGestão">
  <rect width="48" height="48" rx="12" fill="#E3F0EC"/>
  <path d="M7 12a4 4 0 0 1 4-4h26a4 4 0 0 1 4 4v17a4 4 0 0 1-4 4H22l-8 7v-7h-3a4 4 0 0 1-4-4z" fill="#2F6F62"/>
  <path d="M16.5 14c0 6.5 3.3 9.5 7.5 9.5s7.5-3 7.5-9.5" fill="none" stroke="#FFFFFF" stroke-width="3.4" stroke-linecap="round"/>
  <path d="M24 12v16" fill="none" stroke="#FFFFFF" stroke-width="3.4" stroke-linecap="round"/>
</svg>
```
- **Favicon 16 px** (sem quadrado de fundo, traço 5):
```svg
<svg viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg">
  <path d="M3 9a6 6 0 0 1 6-6h30a6 6 0 0 1 6 6v22a6 6 0 0 1-6 6H22l-10 9v-9H9a6 6 0 0 1-6-6z" fill="#2F6F62"/>
  <path d="M14 11c0 8.5 4.5 13 10 13s10-4.5 10-13" fill="none" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round"/>
  <path d="M24 8v22" fill="none" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round"/>
</svg>
```
Salvar como `psichogestao-web/public/logo.svg`, `logo-sm.svg`, `favicon.svg`; componente `<Logo variant="horizontal|vertical|mark" tone="light|onPrimary|mono" />` em `shared/ui`.

---

## 12. Design tokens

### Cores
| Token | Hex | Uso |
|---|---|---|
| `primary-700` | `#1F5247` | Texto sobre verde claro, hover de link, valores "Recebido" |
| `primary-600` (**primary**) | `#2F6F62` | Botões primários, links, marca, dia atual |
| `primary-200` | `#CFE3DC` | Avatares, "Gestão" sobre verde |
| `primary-100` | `#E3F0EC` | Item ativo do menu, toggle ligado, fundo do símbolo |
| `success-bg` | `#DDEEE8` | Chip Confirmada / Pago / Em acompanhamento |
| `ink` (texto) | `#1C2321` | Texto principal |
| `ink-2` | `#3E4846` | Texto secundário forte, itens de menu |
| `muted` | `#5B6663` | Legendas, labels |
| `border-strong` | `#B9C2BF` | Borda tracejada ("+ Novo tema") |
| `border-input` | `#D5DBD9` | Inputs e botões secundários |
| `border` | `#E3E7E5` | Cards, sidebar |
| `divider` | `#EDF0EF` | Linhas internas, grade do calendário |
| `skeleton` | `#E6EAE8` | Placeholder de anotação oculta |
| `neutral-chip` | `#F0F2F1` | Tags de tema |
| `neutral-bg` | `#EEF1F0` | Chip Realizada |
| `bg` | `#F5F7F6` | Fundo das páginas |
| `surface` | `#FFFFFF` | Cards |
| `accent` | `#B4542D` | Terracota: linha "agora" e acento da paleta |
| `warning-bg` / `warning-fg` | `#FFF1CC` / `#6B4900` | Aguardando, Em aberto (KPI usa `#7A5300`) |
| `danger-bg` / `danger-fg` | `#FBE9E1` / `#8A3A1C` | Faltou, Atrasado |

Paleta oficial do logo: `#1F5247 · #2F6F62 · #CFE3DC · #E3F0EC · #1C2321 · #B4542D`.

### Tipografia
- **Títulos / números / marca**: Plus Jakarta Sans 600–800.
- **Corpo / UI**: Inter 400–700.
- Escala usada: 12 (meta, chips) · 13 (labels, legendas) · 14 (corpo de tabela/lista) · 15 (menu, inputs) · 16–18 (H2 de card) · 26 (KPIs, H1 ficha) · 28–30 (H1 de página).
- Números financeiros: `font-variant-numeric: tabular-nums`.

> ⚠️ O planejamento citava só Inter e escala 12/14/16/20/24/32; os protótipos e o logo adotaram **Plus Jakarta Sans** para títulos. Seguir os protótipos.

### Forma e espaço
- Espaçamento em múltiplos de 4 px (gaps usados: 4, 6, 8, 10, 12, 16, 20, 24).
- Raios: **8** botões/inputs/itens de menu · **10** alertas internos e textarea · **12** cards · **16** cards de marca · **999** chips/pills · **50%** avatares.
- Alvo de toque mínimo **44 px** (botões principais); botões pequenos 36 px.
- Sem sombras: separação por borda 1 px + fundo `#F5F7F6`.
- Ícones: estilo linha (24×24, stroke 1.8–2, round caps/joins) — compatível com **Lucide** (`calendar`, `users`, `file-text`, `credit-card`, `eye-off`, `lock`, `bell`, `message-square`, `check`, `plus`, `chevron-left/right`).

### Tailwind 4 (`psichogestao-web/src/app/styles.css`)
```css
@import "tailwindcss";

@theme {
  --font-sans: "Inter", system-ui, sans-serif;
  --font-display: "Plus Jakarta Sans", "Inter", sans-serif;

  --color-primary-700: #1F5247;
  --color-primary: #2F6F62;
  --color-primary-200: #CFE3DC;
  --color-primary-100: #E3F0EC;
  --color-accent: #B4542D;

  --color-ink: #1C2321;
  --color-ink-2: #3E4846;
  --color-muted: #5B6663;

  --color-bg: #F5F7F6;
  --color-surface: #FFFFFF;
  --color-border: #E3E7E5;
  --color-border-input: #D5DBD9;
  --color-border-strong: #B9C2BF;
  --color-divider: #EDF0EF;
  --color-skeleton: #E6EAE8;
  --color-neutral-chip: #F0F2F1;
  --color-neutral-bg: #EEF1F0;

  --color-success-bg: #DDEEE8;
  --color-success-fg: #1F5247;
  --color-warning-bg: #FFF1CC;
  --color-warning-fg: #6B4900;
  --color-danger-bg: #FBE9E1;
  --color-danger-fg: #8A3A1C;

  --radius-sm: 8px;
  --radius-md: 10px;
  --radius-lg: 12px;
  --radius-xl: 16px;
}

body { @apply bg-bg text-ink font-sans; }
a { color: var(--color-primary); }
a:hover { color: var(--color-primary-700); }
```
Tema escuro: previsto no planejamento, ainda sem paleta definida.

### Componentes de domínio (shared/ui + features)
`Logo`, `PatientAvatar` (iniciais), `AppointmentStatusBadge`, `ChargeStatusBadge`, `PatientStatusBadge`, `MoneyText` (centavos → "R$ 1.234,56"), `DateTimeText` (fuso do tenant), `MaskedText` (telefone/e-mail), `WhatsAppButton`, `KpiCard`, `PrivacyToggle` (ocultar nomes/anotações), `HiddenNotePlaceholder`, `TagToggle`, `InfoNote` (aviso com ícone sobre `#F5F7F6`). Documentar no Storybook com addon a11y.

---

## 13. Microcopy (pt-BR)

Tom: direto, gentil, sem jargão técnico, sem exclamações em excesso. Exemplos já aprovados nos protótipos:
- Botões: "Nova sessão", "Registrar evolução", "Agendar sessão", "Salvar evolução", "Cancelar", "Nova cobrança", "Exportar para o contador", "Enviar cobrança", "Enviar lembrete", "Emitir recibo", "Reenviar lembrete", "Ocultar nomes" / "Mostrar nomes", "Mostrar anotações" / "Ocultar anotações", "Editar dados", "Ver cobrança", "+ Novo tema".
- Garantias: "Visível só para você · criptografado"; "Nenhuma informação clínica vai na mensagem."
- Formatos: datas curtas "16 nov", "27 out"; período "16 – 20 nov 2026"; hora "14:00"; moeda "R$ 180,00"; "Sessão 34".

---

## 14. Regras invioláveis (para qualquer código gerado)

1. **Todo** acesso a dados filtra por `tenant_id` vindo do contexto autenticado; RLS ligado em produção.
2. Conteúdo de prontuário (evolução, anamnese, adendos, combinados) é **criptografado** no back com chave do tenant; nunca em cache, log, analytics, mensagem de erro ou payload de lista.
3. Logs com redação automática de conteúdo clínico, CPF e telefone/e-mail completos.
4. Evolução assinada é **imutável**; correção só por adendo, com `audit_logs`.
5. Leitura de prontuário gera registro de auditoria.
6. Nenhuma exclusão física de paciente/prontuário dentro do prazo legal (soft delete).
7. Mensagens de WhatsApp e páginas públicas: **zero dado clínico**, só primeiro nome, data, hora, modalidade (ou valor + Pix na cobrança).
8. Dinheiro sempre em centavos (inteiro); datas em UTC no banco e na API.
9. Secretária (fase 2) nunca acessa conteúdo de prontuário — checar no back, não só esconder no front.
10. Status nunca comunicado só por cor; WCAG 2.1 AA; alvos de toque ≥ 44 px.
11. Na UI, prontuário começa **oculto** e dados de contato **mascarados**.

---

## 15. Infra, roadmap e pendências

### Infra (MVP)
Dois repositórios independentes, cada um com pnpm, CI e deploy próprios.

| | `psichogestao-api` | `psichogestao-web` |
|---|---|---|
| Hospedagem | Docker (API + worker) em ECS Fargate / Fly.io / Railway, **região São Paulo** | Build estático em Cloudflare Pages / Vercel / S3+CloudFront |
| Dependências | Postgres gerenciado com PITR (RDS / Neon / Supabase); Redis (Upstash / ElastiCache) + BullMQ; KMS/Secrets Manager | Só a URL da API por ambiente (`VITE_API_URL`) |
| CI (GitHub Actions) | lint, typecheck, testes (Testcontainers), `oasdiff` no spec, migrations, publica `openapi.json` na release | lint, typecheck, `api:generate` + checagem de diff, testes (Vitest + MSW), Playwright contra staging |
| Ambientes | dev, staging, prod | preview por PR, staging, prod |
| Observabilidade | OpenTelemetry → Grafana Cloud ou Datadog; Sentry | Sentry |
| Local | `docker compose up` (Postgres, Redis, Mailpit) | `pnpm dev` apontando para a API local ou mocks MSW |

Os testes E2E (Playwright) ficam no repositório do web e rodam contra a API de staging.

### Roadmap (~10 semanas, 1 pessoa)
| Fase | Semanas | Entregas | Pronto quando |
|---|---|---|---|
| 0. Fundação | 1–2 | Dois repositórios com CI, pipeline OpenAPI → Orval, shared kernel, auth, multi-tenancy + RLS, design system base | Cadastro e login em staging |
| 1. Pacientes e agenda | 3–4 | CRUD pacientes, agendamento avulso e recorrente, calendário, status | Psicólogo monta a semana inteira |
| 2. Confirmação e painel | 5–6 | Link wa.me, página pública, widget de amanhã, cancelamento | Paciente confirma pelo celular e o painel reflete |
| 3. Prontuário | 7–8 | Anamnese, evoluções criptografadas, assinatura, adendos, auditoria, pendentes | Nenhuma sessão realizada fica sem fila de evolução |
| 4. Financeiro | 9–10 | Cobrança via outbox, pagamentos, pendências, gráfico, KPIs | Painel completo; beta com 3–5 psicólogos |
| Fase 2 | pós-beta | Secretária, WhatsApp Business API, recibos PDF, relatórios fiscais, assinatura do SaaS | — |

### Decisões em aberto
- [ ] Nome final: **PsichoGestão** × PsicoGestão (e domínio).
- [ ] ORM: Prisma × TypeORM. Roteador: TanStack Router × React Router 7.
- [ ] Domínios da API e do web (mesmo domínio-pai simplifica cookie e CORS).
- [ ] De onde o web lê o spec no CI: URL de staging × arquivo da release da API.
- [ ] Cobrança por sessão × fatura mensal (contrato por paciente).
- [ ] Botão final da evolução: "Salvar" × "Assinar e salvar".
- [ ] Horário do lembrete automático (fase 2): 18h da véspera × 24h antes.
- [ ] Prototipar: Painel, página pública `/c/:token`, login, lista de pacientes, configurações, mobile, tema escuro.
- [ ] Validar guarda/sigilo do prontuário com CRP e advogado LGPD.
- [ ] Recrutar 3–5 psicólogos para o beta.

### Fontes
- Planejamento e System Design: https://claude.ai/artifact/4BUQGzXtj7dBTWmHf2iMui
- Protótipos das primeiras telas: https://claude.ai/artifact/Dp9sSPRANayA8YCAu7AetL
- Logo: https://claude.ai/artifact/2WhSxWfBEkFAv13hRzaGpH
