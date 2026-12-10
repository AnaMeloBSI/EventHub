# EventHub

Plataforma de eventos acadêmicos do IFNMG: divulgação de eventos, inscrições com controle de vagas, check-in por QR Code e certificados com código de autenticidade.

## Integrantes

- Ana Clara
- Emília Ribeiro
- Felipe Meireles
- Gabriel Fernandes
- João Victor
- Maísa Ferreira

## Sumário

- [O problema](#o-problema)
- [Funcionalidades](#funcionalidades)
- [Arquitetura](#arquitetura)
- [Tecnologias](#tecnologias)
- [Como executar](#como-executar)
- [Contas de teste](#contas-de-teste)
- [Testes](#testes)
- [Documentação](#documentação)
- [Estrutura do projeto](#estrutura-do-projeto)

## O problema

Em uma semana acadêmica, a divulgação fica espalhada, as inscrições vão para planilhas, a presença é assinada em papel e o certificado é feito à mão, sem forma prática de conferir sua autenticidade. O EventHub reúne esses processos em um único sistema.

## Funcionalidades

O sistema possui três perfis de acesso (RBAC):

| Perfil | O que pode fazer |
| :--- | :--- |
| **Participante** | Ver eventos aprovados, pesquisar, inscrever-se, cancelar inscrição, fazer check-in por QR Code, consultar e baixar certificados, editar o perfil e enviar foto. |
| **Organizador** | Criar e editar eventos (que passam por aprovação), acompanhar inscritos, realizar check-in e emitir certificados de palestrante. |
| **Administrador** | Aprovar, recusar, cancelar e arquivar eventos; gerenciar usuários e perfis; aprovar pedidos de organizador; consultar relatórios. |

Visitantes sem login também podem ver a vitrine de eventos aprovados e pesquisar.

Regras de negócio principais:

- Todo evento nasce **pendente** e só aparece no site após aprovação do administrador.
- Inscrições respeitam a capacidade do evento e impedem inscrição duplicada.
- Eventos cancelados ou já encerrados não aceitam novas inscrições; o cancelamento avisa os inscritos.
- O certificado só é emitido após o término do evento e com presença confirmada, e possui código de autenticidade.
- Os campi cadastráveis são os 11 campi do IFNMG.

## Arquitetura

O EventHub é composto por **sete serviços independentes**, cada um executado em seu próprio contêiner Docker. O site conversa apenas com o **API Gateway**, que é a porta única de entrada.

| Serviço | Porta | Responsabilidade |
| :--- | :--- | :--- |
| `api_gateway` | 5000 | Ponto único de entrada; encaminha as requisições para os serviços e expõe `/health`. |
| `identity_service` | 5001 | Contas, login, emissão de token JWT, perfis e pedidos de organizador. |
| `notification_service` | 5002 | Registro de avisos aos usuários. É chamado apenas por outros serviços. |
| `orchestrator_service` | 5003 | Coordena operações que envolvem mais de um serviço (inscrição e cancelamento de evento). Não guarda dados próprios. |
| `events_service` | 5004 | Eventos, fila de aprovação, edição e status. |
| `registrations_service` | 5005 | Inscrições, lista de presença e check-in. |
| `certificates_service` | 5006 | Verificação de presença e geração de certificados (PDF). |

Princípios adotados:

- **Banco por serviço:** cada serviço tem seu próprio banco (SQLite) e nenhum lê o banco de outro. Informações de outros serviços são obtidas por API.
- **Autenticação com JWT:** o `identity_service` emite o token; os demais serviços validam a assinatura com a chave compartilhada e aplicam as permissões por perfil.
- **Comunicação interna protegida:** rotas `/internal/*` exigem o cabeçalho `X-Internal-Token` e não são expostas pelo Gateway.
- **Erros padronizados:** toda resposta de erro segue o formato `{"error": {"code", "message", "details"}}`.
- **Documentação viva:** cada serviço publica sua API no Swagger, em `/apidocs`.

Os fluxos principais estão ilustrados em `docs/fluxogramas/` (arquitetura, evento e inscrição, check-in e certificado).

## Tecnologias

- **Backend:** Python 3, Flask, Flask-SQLAlchemy, PyJWT, Flasgger (Swagger), python-dotenv
- **Frontend:** HTML, CSS e JavaScript puro
- **Infraestrutura:** Docker e Docker Compose
- **Testes:** pytest

## Como executar

### Pré-requisitos

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) instalado e em execução
- Python 3 (apenas para servir o frontend e rodar os testes)

### 1. Clonar o repositório

```powershell
git clone https://github.com/AnaMeloBSI/EventHub.git
cd EventHub
```

### 2. Configurar as variáveis de ambiente

Copie o arquivo de exemplo e, se quiser, troque os segredos:

```powershell
copy .env.example .env
```

| Variável | Uso |
| :--- | :--- |
| `JWT_SECRET_KEY` | Chave para assinar e validar os tokens JWT. |
| `INTERNAL_SERVICE_TOKEN` | Token da comunicação entre serviços. |

As URLs dos serviços já estão definidas no `docker-compose.yml`.

### 3. Subir os serviços de backend

```powershell
docker compose up -d --build
```

Para verificar se todos estão no ar:

```powershell
docker compose ps
```

Ou acesse `http://localhost:5000/health`, que consulta cada serviço e informa seu estado.

### 4. Subir o frontend

O frontend é um site estático, servido pelo Python na porta 8080:

```powershell
python -m http.server 8080 --directory frontend
```

Abra `http://localhost:8080` no navegador. Se a página parecer desatualizada, use `Ctrl+Shift+R` para recarregar sem cache.

### Endereços úteis

- Site: `http://localhost:8080`
- API Gateway: `http://localhost:5000`
- Swagger (exemplo): `http://localhost:5000/apidocs`

### Parar o sistema

```powershell
docker compose down
```

Use `docker compose down -v` apenas se quiser apagar também os bancos de dados dos serviços.

## Contas de teste

O sistema já vem com contas criadas para testes locais:

| Perfil | E-mail | Senha |
| :--- | :--- | :--- |
| Administrador | admin@eventhub.edu.br | Admin@123 |
| Organizador | organizer@eventhub.edu.br | Org@123 |
| Participante | participant@eventhub.edu.br | Part@123 |

> Use essas contas apenas em ambiente local de desenvolvimento.

## Testes

Os testes unitários estão em `tests/unit`. Com as dependências instaladas (`pip install -r <serviço>/requirements.txt pytest`), execute a partir da raiz do projeto:

```powershell
python -m pytest tests/unit
```

## Documentação

| Arquivo | Conteúdo |
| :--- | :--- |
| `docs/api/api_contracts.md` | Contrato completo da API: rotas, corpos, códigos de erro e permissões por perfil. |
| `docs/fluxogramas/` | Diagramas de arquitetura, inscrição e check-in/certificado. |
| `docs/roteiro_apresentacao.md` | Roteiro da apresentação do projeto. |
| `docs/ai_diary/ai_usage_diary.md` | Diário de uso de ferramentas de IA no desenvolvimento. |

## Estrutura do projeto

```text
EventHub/
├── api_gateway/            # Gateway (porta 5000)
├── identity_service/       # Contas, login e JWT (porta 5001)
├── notification_service/   # Notificações internas (porta 5002)
├── orchestrator_service/   # Fluxos entre serviços (porta 5003)
├── events_service/         # Eventos (porta 5004)
├── registrations_service/  # Inscrições e check-in (porta 5005)
├── certificates_service/   # Certificados (porta 5006)
├── frontend/               # Site (HTML, CSS e JavaScript)
├── tests/unit/             # Testes unitários
├── docs/                   # Documentação, contratos e fluxogramas
├── docker-compose.yml      # Orquestração dos contêineres
└── .env.example            # Modelo de variáveis de ambiente
```
