ROTEIRO DE APRESENTAÇÃO – EVENTHUB
(6 integrantes, cerca de 3 minutos cada, uns 18 minutos no total)

━━━━━━━━━━━━━━━━━━━━
ANTES DE COMEÇAR (PREPARAÇÃO)
━━━━━━━━━━━━━━━━━━━━
1. Abrir o Docker Desktop, dar pull no main e subir o sistema: docker compose up -d --build
2. Abrir o sistema no navegador (http://localhost:8080) e apertar Ctrl+Shift+R para carregar a versão nova.
3. Deixar abertas em outras abas:
– http://localhost:5000/health (mostra se os serviços estão no ar)
– http://localhost:5000/apidocs (documentação da API)
4. Contas de teste:
– Administrador: admin@eventhub.edu.br / Admin@123
– Organizador: organizer@eventhub.edu.br / Org@123
– Participante: participant@eventhub.edu.br / Part@123
5. Colocar uma foto no perfil do participante (Meu Perfil). Ela aparece no check-in.
6. IMPORTANTE: o certificado só sai depois que o evento termina e com a presença confirmada. Antes da apresentação, deixem pronto um evento já encerrado, com o participante inscrito e a presença confirmada. Esse evento é usado só na hora do certificado.
7. Deixar três janelas já logadas (admin, organizador e participante), uma conta em cada janela anônima ou navegador diferente. Se der, deixem a janela do organizador e a do participante lado a lado para o check-in.

━━━━━━━━━━━━━━━━━━━━
INTEGRANTE 1 – ABERTURA E O PROBLEMA
━━━━━━━━━━━━━━━━━━━━
Na tela: página inicial (localhost:8080).

Fala:
"Boa noite, professor e colegas. Nós somos [nomes] e vamos apresentar o EventHub, uma plataforma de eventos acadêmicos do IFNMG.
Hoje, numa semana acadêmica, a divulgação fica espalhada, as inscrições vão para uma planilha, a presença é assinada em papel e o certificado é feito à mão, sem como conferir se ele é verdadeiro.
O EventHub junta tudo isso: catálogo de eventos, inscrição com controle de vagas, check-in por QR Code e certificado com código de autenticidade.
Esta é a página inicial. Qualquer pessoa, mesmo sem login, vê os eventos aprovados e pode pesquisar. Eventos que já passaram não aparecem aqui."

Na tela: rolar a página e usar a busca.

"O sistema tem três perfis: participante, organizador e administrador. Vamos mostrar cada um ao vivo. Mas antes, o [Integrante 2] vai explicar como o sistema foi construído por dentro, porque o foco do trabalho foi a arquitetura."

━━━━━━━━━━━━━━━━━━━━
INTEGRANTE 2 – A ARQUITETURA
━━━━━━━━━━━━━━━━━━━━
Na tela: terminal com o comando docker compose ps (aparecem os 7 containers).

Fala:
"O EventHub não é um sistema único: são sete serviços independentes, cada um no seu container Docker. Aqui no terminal dá para ver os sete rodando.
– O API Gateway, na porta 5000, é a única porta de entrada. O site só conhece ele.
– O Identity cuida das contas, do login e do token.
– O Events cuida dos eventos e da aprovação.
– O Registrations cuida das inscrições e do check-in.
– O Certificates gera os certificados.
– O Notification guarda os avisos aos usuários e só é chamado pelos outros serviços. Ele nem fica exposto no Gateway.
– O Orchestrator não guarda dados: ele coordena as operações que envolvem vários serviços ao mesmo tempo.
Cada serviço tem o seu próprio banco de dados. Nenhum serviço lê o banco do outro: se precisar de uma informação, pergunta pela API. E quando um serviço ganha uma coluna nova, o banco se atualiza sozinho ao subir, sem apagar dados."

Na tela: aba localhost:5000/health.

"Esta rota do Gateway consulta todos os serviços e mostra quem está no ar. Se um serviço cair, o Gateway não trava: ele responde com um erro claro, o 502."

Na tela (opcional): aba localhost:5000/apidocs.

"Cada serviço publica a documentação da sua API no Swagger, e o contrato completo, com todas as rotas, os erros e as permissões de cada perfil, está em docs/api no projeto.
Agora o [Integrante 3] vai mostrar o sistema funcionando, começando pelo organizador."

━━━━━━━━━━━━━━━━━━━━
INTEGRANTE 3 – ORGANIZADOR CRIA UM EVENTO + SEGURANÇA
━━━━━━━━━━━━━━━━━━━━
Na tela: clicar em Entrar e fazer login como organizador.

Fala:
"Vou entrar como organizador. Quando faço login, o serviço Identity confere a senha, que fica salva só como hash e nunca em texto puro, e me devolve um token JWT. Esse token leva o meu id, o meu perfil e uma validade, e vai junto em toda requisição que o site faz."

Na tela: menu Meus Eventos → + Novo Evento. Preencher título, tipo, campus, datas, vagas e o palestrante (nome e e-mail) e clicar em Criar evento.

"Estou cadastrando um evento. Dá para escolher um dos 11 campi do IFNMG, e o campus aparece depois no evento e no certificado. Também informo o palestrante, que vai poder receber um certificado próprio.
A requisição sai do site, passa pelo Gateway e chega ao serviço Events.
Reparem no cartão do evento: Aguardando aprovação. Todo evento nasce pendente e não aparece no site até o administrador aprovar. Cada cartão mostra as ações certas para a situação do evento: editar, corrigir e reenviar, fazer check-in ou ver presenças. Se eu editar um evento que já foi aprovado ou recusado, ele volta para a aprovação. Evento cancelado ou encerrado não pode ser editado.
E como cada serviço sabe que eu sou organizador? Ele mesmo valida o token, usando uma chave secreta compartilhada, sem precisar perguntar ao Identity. Isso se chama RBAC, controle de acesso por perfil: cada rota diz quais perfis podem usá-la. Se um participante tentar criar um evento, recebe erro 403.
Agora o [Integrante 4] entra como administrador para aprovar esse evento."

━━━━━━━━━━━━━━━━━━━━
INTEGRANTE 4 – ADMINISTRADOR APROVA, USUÁRIOS E RELATÓRIOS
━━━━━━━━━━━━━━━━━━━━
Na tela: janela do administrador → menu Gerenciar eventos.

Fala:
"Como administrador, eu tenho a tela Gerenciar eventos, com as abas Pendentes, Aprovados, Encerrados, Rejeitados e Cancelados, cada uma com seu contador e com busca. Aqui em Pendentes está o evento que o [Integrante 3] acabou de criar."

Na tela: clicar em aprovar e confirmar.

"Aprovado. Agora ele aparece na página inicial e as inscrições estão abertas. Se eu recusasse, informaria o motivo, e o organizador veria esse motivo no painel dele.
Se eu cancelar um evento aprovado, também informo o motivo, e o sistema avisa automaticamente todos os inscritos. Esse cancelamento passa pelo orquestrador: ele cancela no Events, busca os inscritos no Registrations e manda um aviso para cada um pelo Notification.
Eventos rejeitados, cancelados ou encerrados podem ser arquivados neste X, com opção de desfazer."

Na tela: menu Usuários (mostrar o contador de pedidos no menu).

"Aqui eu gerencio as contas: busco, filtro por perfil, troco o perfil, desativo ou reativo uma conta e aprovo ou recuso os pedidos de quem quer virar organizador. O contador no menu mostra quantos pedidos estão esperando. Por segurança, o admin não consegue alterar a própria conta."

Na tela: menu Relatórios.

"E aqui ficam os relatórios: eventos publicados e aguardando aprovação, inscrições, presenças, taxa de comparecimento, gráficos por situação, tipo e campus e o ranking dos eventos mais procurados, com filtro por campus. Esses números vêm de serviços diferentes, cada um respondendo pela sua parte.
Todas as telas se atualizam sozinhas a cada 15 segundos, sem precisar recarregar.
Agora o [Integrante 5] vai se inscrever no evento como participante."

━━━━━━━━━━━━━━━━━━━━
INTEGRANTE 5 – PARTICIPANTE SE INSCREVE + ORQUESTRAÇÃO
━━━━━━━━━━━━━━━━━━━━
Na tela: janela do participante → abrir o evento aprovado e clicar para se inscrever.

Fala:
"Como participante, eu vejo o evento que acabou de ser aprovado e me inscrevo. Reparem que o número de vagas disponíveis diminui.
Esse clique é o melhor exemplo da arquitetura, porque ele passa por quatro serviços:
1. O Gateway recebe e manda para o orquestrador.
2. O orquestrador pergunta ao Events se o evento está aprovado e ainda não terminou. Evento encerrado não aceita inscrição.
3. Ele pede ao Registrations para criar a inscrição, e é o Registrations que garante que há vaga e que eu não estou inscrito duas vezes.
4. Por fim, pede ao Notification para registrar o aviso de inscrição confirmada."

Na tela: menu Inscrições → abrir o QR Code da inscrição.

"Minha inscrição já aparece aqui, com o QR Code, que funciona como um ingresso: vale uma única vez. Embaixo dele tem um código curto, para quando a câmera não conseguir ler."

Na tela (rápido): menu Meu Perfil.

"No perfil eu coloco a minha foto, que vai ser usada no check-in, e posso pedir para virar organizador, explicando o motivo e acompanhando a situação do pedido."

SE DER TEMPO (impressiona o professor):
No terminal, rodar: docker compose stop notification-service
Depois, fazer outra inscrição (em outro evento ou com outra conta).

"Desliguei o serviço de notificação. Mesmo assim, a inscrição funciona: o aviso é tratado como secundário, e a resposta só informa que a notificação falhou. O dado principal nunca depende do serviço secundário."

Depois, religar: docker compose start notification-service

"Agora o [Integrante 6] faz o check-in e mostra o certificado."

━━━━━━━━━━━━━━━━━━━━
INTEGRANTE 6 – CHECK-IN, CERTIFICADO E ENCERRAMENTO
━━━━━━━━━━━━━━━━━━━━
Na tela: janela do organizador → Meus Eventos → fazer check-in no evento. Deixar a janela do participante com o QR Code aberta ao lado.

Fala:
"No dia do evento, o organizador abre a tela de check-in do evento. Ela mostra o contador de presentes, tipo '1 de 30', e uma barra de progresso. Ele pode abrir a câmera e ler o QR Code do participante ou, se a câmera não ajudar, digitar o código curto e clicar em Consultar código."

Na tela: consultar o código → aparece a foto do participante → Confirmar presença. Mostrar a janela do participante mudando sozinha.

"A foto do perfil aparece para o organizador conferir se é a mesma pessoa. O Registrations busca essa foto no Identity por uma rota interna, protegida por um token que só os serviços conhecem.
Confirmo a presença e, olhem a tela do participante: ela mudou sozinha para 'Presença confirmada!'. A partir daqui, a inscrição não pode mais ser cancelada, e esse QR Code não vale de novo. Se alguém tentar usar o QR Code de outro evento, ele é recusado. E quem estiver sem celular pode ser confirmado manualmente na lista de inscritos."

Na tela: janela do participante → menu Certificados → abrir o certificado do evento preparado antes (o que já terminou) → Imprimir / Salvar PDF.

"O certificado só é liberado depois que a atividade termina e com a presença confirmada. O serviço Certificates pergunta isso ao Registrations antes de emitir. Quando o evento termina, ele sai da lista de inscrições e fica só o certificado.
Ele tem estilo de diploma, com moldura, o nome em letra cursiva, o selo, o campus e um código de autenticidade. O botão Imprimir / Salvar PDF gera só o certificado, em A4 deitado.
O administrador também emite o certificado do palestrante, na aba Encerrados. Nele o texto diz 'ministrou' em vez de 'participou', e o certificado aparece na conta do palestrante se o e-mail dele tiver cadastro."

Na tela (opcional): abrir http://localhost:5000/certificates/validate/CODIGO (trocar CODIGO pelo código do certificado).

"E qualquer pessoa pode conferir se um certificado é verdadeiro por esse código, sem login."

Encerramento:
"Para resumir: o EventHub tem sete serviços em containers Docker, que sobem com um único comando. Cada serviço tem o seu banco, a segurança é feita com token JWT e controle por perfil, e as operações que envolvem vários serviços passam pelo orquestrador. O projeto tem 9 testes automáticos passando, além dos testes de tela com os três perfis, e a documentação completa da API.
O maior aprendizado foi justamente sobre a comunicação entre serviços. Por exemplo, a emissão de certificados não funcionava porque um serviço esperava o campo 'attended' e o outro respondia 'eligible'. E a lista de inscritos falhava porque o Gateway mandava o pedido para o serviço errado. Num sistema distribuído, o contrato entre os serviços precisa estar bem combinado.
Como próximos passos, pensamos em usar uma fila de mensagens para as notificações, PostgreSQL em produção e testes de integração.
Obrigado pela atenção! Estamos abertos a perguntas."

━━━━━━━━━━━━━━━━━━━━
DICAS PARA O DIA
━━━━━━━━━━━━━━━━━━━━
– Ensaiem o roteiro inteiro pelo menos uma vez, no computador que vai ser usado.
– Deixem as três janelas (admin, organizador e participante) já logadas.
– Nas perguntas, cada um responde sobre a parte que apresentou.
– Se algo der errado ao vivo, abram o /health e expliquem: isso também mostra a arquitetura funcionando.
– Se uma mudança não aparecer na tela, rodem docker compose up --build e apertem Ctrl+Shift+R.
