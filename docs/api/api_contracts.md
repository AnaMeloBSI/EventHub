# Contratos de API — EventHub

Referência oficial dos endpoints, payloads JSON, códigos HTTP e permissões RBAC definida por Ana Clara e Maísa.

## 1. Convenções gerais

| Item | Regra |
| :--- | :--- |
| Entrada única | Todas as chamadas do front passam pelo **API Gateway** (`http://localhost:5000`). As rotas também aceitam o prefixo `/api` (ex.: `/api/events`). |
| Autenticação | `Authorization: Bearer <token JWT>` obtido em `POST /auth/login`. O token leva `sub` (id do usuário), `role` e `name`. |
| Perfis (RBAC) | `PARTICIPANT`, `ORGANIZER`, `ADMIN`. |
| Rotas `/internal/*` | Uso exclusivo entre microsserviços. Exigem o cabeçalho `X-Internal-Token`. Não são expostas pelo Gateway. |
| Formato de erro | `{"error": {"code": "CODIGO", "message": "texto", "details": {}}}` |
| Datas | ISO 8601 (`2026-04-20T19:00:00`). |
| Documentação interativa | Cada serviço publica o Swagger em `/apidocs`. |

### Códigos HTTP usados

| Código | Quando |
| :--- | :--- |
| 200 / 201 | Sucesso / recurso criado |
| 400 | Dados inválidos ou faltando (`MISSING_FIELDS`, `INVALID_*`) |
| 401 | Sem token, token inválido ou expirado (`MISSING_TOKEN`, `INVALID_TOKEN`, `TOKEN_EXPIRED`) |
| 403 | Perfil sem permissão ou recurso de outra pessoa (`FORBIDDEN`) |
| 404 | Recurso não encontrado (`*_NOT_FOUND`) |
| 409 | Conflito de regra de negócio (vagas esgotadas, já inscrito, evento encerrado…) |
| 502 / 503 | Falha ou indisponibilidade de outro microsserviço |

### Roteamento do Gateway

| Prefixo | Serviço de destino |
| :--- | :--- |
| `/auth/*` | identity_service |
| `/events/*` | events_service |
| `PATCH /events/{id}/cancel` | orchestrator_service (cancela e avisa os inscritos) |
| `GET /events/{id}/registrations` | registrations_service |
| `POST /registrations` | orchestrator_service (valida evento → inscreve → notifica) |
| `/registrations/*` (demais) | registrations_service |
| `/certificates/*` | certificates_service |

---

## 2. Identity Service — contas e perfis

| Método | Rota | Quem acessa | Descrição |
| :--- | :--- | :--- | :--- |
| POST | `/auth/register` | Público | Cria conta de **participante**. |
| POST | `/auth/login` | Público | Devolve o token JWT. Contas desativadas não entram. |
| GET | `/auth/me` | Todos logados | Dados da própria conta (inclui `photo` e o pedido de organizador). |
| PUT | `/auth/me/photo` | Todos logados | Envia ou troca a foto do perfil. |
| DELETE | `/auth/me/photo` | Todos logados | Remove a foto do perfil. |
| POST | `/auth/me/organizer-request` | PARTICIPANT | Pede para virar organizador. |
| GET | `/auth/users` | ADMIN | Lista contas, com filtros. |
| POST | `/auth/users` | ADMIN | Cadastra um organizador. |
| PATCH | `/auth/users/{id}` | ADMIN | Muda o perfil e/ou ativa e desativa a conta. |
| PATCH | `/auth/users/{id}/organizer-request` | ADMIN | Aprova ou recusa o pedido de organizador. |
| GET | `/internal/users/{id}` | Interna | Dados de um participante (usado pelo check-in e pelo certificado). |
| GET | `/internal/users/by-email?email=` | Interna | Procura conta pelo e-mail (usado no certificado de palestrante). |

**POST /auth/register** — corpo `{"name", "email", "password"}` → 201 com o usuário. Erros: 400 `MISSING_FIELDS`, 409 `EMAIL_ALREADY_EXISTS`.

**POST /auth/login** — corpo `{"email", "password"}` → 200 `{"access_token", "user"}`. Erro: 401 `INVALID_CREDENTIALS`.

**PUT /auth/me/photo** — corpo `{"photo": "data:image/jpeg;base64,..."}`. Aceita JPEG, PNG ou WEBP com até 400.000 caracteres (o front já reduz a imagem para 320 px). Erros: 400 `INVALID_PHOTO`, 400 `PHOTO_TOO_LARGE`.

**POST /auth/me/organizer-request** — corpo `{"reason": "texto"}` → 201. Erros: 400 `MISSING_FIELDS`, 409 `REQUEST_ALREADY_PENDING`.

**GET /auth/users** — parâmetros opcionais: `role` (`PARTICIPANT`, `ORGANIZER`, `ADMIN`), `request=PENDING` (só quem pediu para ser organizador) e `q` (busca por nome ou e-mail).

**PATCH /auth/users/{id}** — corpo com `role` e/ou `is_active` (booleano). O admin não pode alterar a própria conta: 409 `CANNOT_CHANGE_SELF`. Outros erros: 400 `VALIDATION_ERROR`, 404 `USER_NOT_FOUND`.

**PATCH /auth/users/{id}/organizer-request** — corpo `{"approve": true}` (a conta vira `ORGANIZER`) ou `{"approve": false}` (pedido recusado, a conta continua participante). Erro: 409 `NO_PENDING_REQUEST`.
> A pessoa promovida precisa sair e entrar de novo, porque o perfil vai dentro do token.

---

## 3. Events Service — eventos

| Método | Rota | Quem acessa | Descrição |
| :--- | :--- | :--- | :--- |
| GET | `/events` | Público | Eventos aprovados (vitrine do participante). |
| GET | `/events/{id}` | Público | Detalhe de um evento. |
| GET | `/events/mine` | ORGANIZER | Eventos criados pelo organizador logado, em qualquer situação. |
| POST | `/events` | ORGANIZER | Cria evento; ele nasce `PENDING`. |
| PUT | `/events/{id}` | ORGANIZER (dono), ADMIN | Edita evento. |
| GET | `/events/pending` | ADMIN | Fila de aprovação. |
| GET | `/events/all` | ADMIN | Todos os eventos, para o painel de gestão e os relatórios. |
| PATCH | `/events/{id}/approve` | ADMIN | Aprova (publica) o evento. |
| PATCH | `/events/{id}/reject` | ADMIN | Recusa, com motivo. |
| PATCH | `/events/{id}/cancel` | ADMIN | Cancela, com motivo (passa pelo orquestrador, que avisa os inscritos). |
| PATCH | `/events/{id}/archive` | ADMIN | Arquiva ou desarquiva um evento encerrado. |
| GET | `/internal/events/{id}` | Interna | Usado por inscrições, orquestrador e certificados. |

**Corpo de POST/PUT /events**

```json
{
  "title": "Palestra: Carreira em TI",
  "description": "Bate-papo sobre mercado de trabalho.",
  "event_type": "LECTURE",
  "location": "Auditório Central",
  "campus": "Salinas",
  "start_at": "2027-04-20T19:00:00",
  "end_at": "2027-04-20T21:00:00",
  "capacity": 30,
  "parent_event": "Semana de SI",
  "speaker_name": "Profa. Ana Souza",
  "speaker_email": "ana@ifnmg.edu.br"
}
```

- Obrigatórios: `title`, `description`, `event_type`, `location`, `start_at`, `end_at`, `capacity`.
- `event_type`: `LECTURE`, `WORKSHOP`, `COURSE`, `ACADEMIC_WEEK` ou `OTHER`.
- `campus`: um dos 11 campi do IFNMG (Almenara, Araçuaí, Arinos, Diamantina, Janaúba, Januária, Montes Claros, Pirapora, Porteirinha, Salinas, Teófilo Otoni). Padrão: **Januária**.
- `speaker_name` e `speaker_email` são opcionais; o e-mail é validado.
- Erros de validação (400): `MISSING_FIELDS`, `INVALID_EVENT_TYPE`, `INVALID_CAMPUS`, `INVALID_DATETIME`, `INVALID_DATE_RANGE`, `INVALID_CAPACITY`, `INVALID_SPEAKER`, `INVALID_SPEAKER_EMAIL`.

**Regras de edição (PUT)**

| Situação | Organizador | Admin |
| :--- | :--- | :--- |
| Evento de outra pessoa | 403 `FORBIDDEN` | Pode editar |
| Evento cancelado | 409 `EVENT_CANCELLED` | Pode editar |
| Evento já encerrado | 409 `EVENT_FINISHED` | Pode editar |
| Evento `APPROVED` ou `REJECTED` | Pode editar, e o evento **volta para `PENDING`** (nova aprovação) | Status não muda |

**Situações (`status`)**: `PENDING` → `APPROVED` ou `REJECTED`; `APPROVED` → `CANCELLED`. Recusa e cancelamento gravam o motivo em `status_reason`. Erros de transição (409): `EVENT_NOT_PENDING`, `ALREADY_APPROVED`, `ALREADY_REJECTED`, `ALREADY_CANCELLED`. Reject e cancel sem motivo: 400 `MISSING_REASON`.

---

## 4. Orchestrator Service — fluxos com mais de um serviço

| Método | Rota (via Gateway) | Quem acessa | Descrição |
| :--- | :--- | :--- | :--- |
| POST | `/registrations` | PARTICIPANT | Valida o evento, cria a inscrição e envia a notificação. |
| PATCH | `/events/{id}/cancel` | ADMIN | Cancela o evento, cancela as inscrições e avisa os inscritos. |

**POST /registrations** — corpo `{"event_id": "..."}` → 201 com a inscrição e o status da notificação.
Erros: 400 `MISSING_FIELDS`, 404 `EVENT_NOT_FOUND`, 409 `EVENT_NOT_APPROVED`, 409 `EVENT_ENDED`, 409 `EVENT_FULL`, 409 `DUPLICATE_REGISTRATION`, 502/503 quando outro serviço falha.

**PATCH /events/{id}/cancel** — corpo `{"reason": "texto"}`. Erro: 400 `MISSING_REASON`.

---

## 5. Registrations Service — inscrições e check-in

| Método | Rota | Quem acessa | Descrição |
| :--- | :--- | :--- | :--- |
| GET | `/registrations/me` | PARTICIPANT | Minhas inscrições. |
| DELETE | `/registrations/{id}` | PARTICIPANT (dono), ADMIN | Cancela a inscrição. |
| GET | `/registrations/counts` | Público | Vagas ocupadas por evento. |
| GET | `/registrations/stats` | ADMIN | Totais para os relatórios. |
| GET | `/registrations/lookup?code=` | ORGANIZER, ADMIN | Encontra a inscrição pelo código curto do QR. |
| GET | `/events/{id}/registrations` | ORGANIZER (dono), ADMIN | Inscritos de um evento. |
| PATCH | `/registrations/{id}/attendance` | ORGANIZER (dono), ADMIN | Confirmação manual de presença. |
| GET | `/registrations/{id}/qr` | Todos logados | Participante: gera o próprio QR. Organizador/admin: consulta a inscrição lida. |
| POST | `/registrations/{id}/qr/confirm` | ORGANIZER (dono), ADMIN | Confirma a presença pelo QR. |
| POST | `/internal/registrations` | Interna | Criação da inscrição (chamada pelo orquestrador). |
| GET | `/internal/registrations/check-attendance` | Interna | Diz se a pessoa esteve presente (usado pelo certificado). |

**DELETE /registrations/{id}** — não é possível cancelar depois que a presença foi confirmada: 409 `ALREADY_PRESENT`. Já cancelada: 409 `ALREADY_CANCELLED`.

**GET /registrations/counts?event_ids=id1,id2** — resposta `{"<event_id>": 12, ...}` (só inscrições confirmadas; até 200 eventos por chamada).

**GET /registrations/stats** — resposta:

```json
{
  "totals": {"confirmed": 3, "cancelled": 1, "present": 2, "unique_participants": 2},
  "by_event": {"<event_id>": {"confirmed": 2, "cancelled": 0, "present": 1}}
}
```

**GET /registrations/lookup?code=AA3DE4EF** — aceita o código curto que aparece embaixo do QR. Erros: 400 `INVALID_CODE`, 404 `REGISTRATION_NOT_FOUND`, 409 `AMBIGUOUS_CODE`.

**Check-in pelo QR**

- `GET /registrations/{id}/qr?event_id=<evento aberto no check-in>` devolve a inscrição e os dados do participante, **incluindo a foto**, para o organizador conferir quem está na frente dele.
- `POST /registrations/{id}/qr/confirm` com corpo `{"event_id": "<evento aberto no check-in>"}` confirma a presença.
- Se o QR for de outro evento: 409 `WRONG_EVENT` ("This QR Code belongs to a registration for another event.").
- Outros erros: 409 `REGISTRATION_NOT_CONFIRMED`, 409 `ATTENDANCE_ALREADY_CONFIRMED`, 403 `FORBIDDEN` (evento de outro organizador).

**PATCH /registrations/{id}/attendance** — corpo `{"attendance_status": "PRESENT"}` (ou `ABSENT`). Erro: 400 `INVALID_ATTENDANCE_STATUS`.

---

## 6. Certificates Service — certificados

| Método | Rota | Quem acessa | Descrição |
| :--- | :--- | :--- | :--- |
| POST | `/certificates/issue` | PARTICIPANT | Emite o certificado de participação. |
| GET | `/certificates/my` | Todos logados | Meus certificados (participação e palestrante). |
| GET | `/certificates/{id}` | Dono, ADMIN | Detalhe do certificado. |
| GET | `/certificates/{id}/pdf` | Dono, ADMIN | PDF do certificado. |
| GET | `/certificates/validate/{codigo}` | Público | Confere a autenticidade pelo código. |
| POST | `/certificates/speaker` | ADMIN | Emite o certificado de palestrante. |
| GET | `/certificates/speakers` | ADMIN | Lista os certificados de palestrante emitidos. |

**POST /certificates/issue** — corpo `{"event_id": "...", "participant_name": "..."}`. Só emite se o evento já terminou e a presença foi confirmada. Se já existir, devolve 200 com o certificado existente. Erros: 400 `VALIDATION_ERROR`, 403 `ATTENDANCE_NOT_CONFIRMED`, 409 `EVENT_NOT_FINISHED`.

**POST /certificates/speaker** — corpo `{"event_id": "..."}`. Regras:
- o evento precisa estar `APPROVED` e já encerrado (409 `EVENT_NOT_APPROVED` / `EVENT_NOT_FINISHED`);
- precisa ter `speaker_name` preenchido (400 `SPEAKER_NOT_INFORMED`);
- um por evento (409 `ALREADY_ISSUED`).

O serviço procura o `speaker_email` no identity: se existir conta, o certificado aparece em "Meus certificados" da palestrante. A resposta traz `has_account` (true/false). O PDF diz "Certificado de palestrante" e "ministrou" no lugar de "participou".

Cada certificado guarda `role` (`PARTICIPANT` ou `SPEAKER`), `holder_name`, `holder_email` e `validation_code`.

---

## 7. Notification Service

| Método | Rota | Quem acessa | Descrição |
| :--- | :--- | :--- | :--- |
| POST | `/internal/notifications` | Interna | Registra uma notificação (inscrição, cancelamento…). |
| GET | `/internal/notifications` | Interna | Lista as notificações registradas. |

---

## 8. Resumo de permissões por perfil

| Ação | Participante | Organizador | Admin |
| :--- | :---: | :---: | :---: |
| Ver eventos aprovados | ✅ | ✅ | ✅ |
| Inscrever-se / cancelar inscrição | ✅ | — | cancelar ✅ |
| Gerar o próprio QR Code | ✅ | — | — |
| Pedir para ser organizador | ✅ | — | — |
| Foto do perfil | ✅ | ✅ | ✅ |
| Criar e editar os próprios eventos | — | ✅ | — |
| Fazer check-in (QR ou manual) dos próprios eventos | — | ✅ | ✅ |
| Aprovar, recusar, cancelar e arquivar eventos | — | — | ✅ |
| Gerenciar usuários e pedidos | — | — | ✅ |
| Relatórios | — | — | ✅ |
| Certificado de participação | ✅ | — | — |
| Certificado de palestrante | emitir — / ver o seu ✅ | ver o seu ✅ | emitir ✅ |
