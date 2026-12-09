
document.addEventListener("DOMContentLoaded", () => {
  const token = Storage.getToken();
  let user = Storage.getUser();

  window.addEventListener("storage", (e) => {
    if (e.key === null || e.key === "eventhub_token") {
      window.location.reload();
    }
  });

  // Confere se o token guardado ainda vale (o login dura 1 hora).
  function isTokenStillValid(jwt) {
    try {
      const part = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      const payload = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, "=")));
      return !payload.exp || payload.exp * 1000 > Date.now() + 5000;
    } catch {
      return false;
    }
  }

  if (!token || !user || !isTokenStillValid(token)) {
    // Se a pessoa chegou por um link de QR Code, guarda o destino para voltar depois do login.
    const checkinFromLink = new URLSearchParams(window.location.search).get("checkin");
    if (checkinFromLink) {
      sessionStorage.setItem("eventhub_next", `app.html?checkin=${encodeURIComponent(checkinFromLink)}`);
    }
    Storage.clear();
    window.location.href = checkinFromLink ? "login.html" : "index.html";
    return;
  }

  // Verificar permissões do usuário
  const isAdmin = user.role === "ADMIN";
  const isOrganizer = user.role === "ORGANIZER";
  const isParticipant = user.role === "PARTICIPANT";
  const canCreateEvents = isOrganizer;

  // Mostrar/esconder elementos baseado no role
  document.querySelectorAll("[data-role-admin-only]").forEach(el => {
    el.hidden = !isAdmin;
    el.style.display = isAdmin ? "" : "none";
  });
  document.querySelectorAll("[data-role-organizer-only]").forEach(el => {
    el.hidden = !isOrganizer;
    el.style.display = isOrganizer ? "" : "none";
  });
  document.querySelectorAll("[data-role-create-events]").forEach(el => {
    el.hidden = !canCreateEvents;
    el.style.display = canCreateEvents ? "" : "none";
  });
  document.querySelectorAll("[data-role-cert-holder]").forEach(el => {
    const canHaveCertificates = isParticipant || isOrganizer;
    el.hidden = !canHaveCertificates;
    el.style.display = canHaveCertificates ? "" : "none";
  });

  document.querySelectorAll("[data-role-participant-only]").forEach(el => {
    el.hidden = !isParticipant;
    el.style.display = isParticipant ? "" : "none";
  });

  const adminDashboardEl = document.getElementById("admin-dashboard");
  const publicEventsViewEl = document.getElementById("public-events-view");
  if (adminDashboardEl) adminDashboardEl.hidden = !isAdmin;
  if (publicEventsViewEl) publicEventsViewEl.hidden = isAdmin;

  let allActivities = [];
  let myRegistrations = [];
  let selectedMacroName = null;
  let activeFilter = "ALL";
  let macroSearch = "";
  let activitySearch = "";
  let previousSectionBeforeDetail = "tab-programacao";

  const feedbackBox = document.getElementById("app-feedback");
  const macroListEl = document.getElementById("macro-events-list");
  const activitiesListEl = document.getElementById("activities-list");
  const registrationsListEl = document.getElementById("registrations-list");
  const certificatesListEl = document.getElementById("certificates-list");
  const certificateViewerEl = document.getElementById("certificate-viewer");
  const pendingEventsListEl = document.getElementById("pending-events-list");

  function translateErrorMsg(msg) {
    if (!msg) return "Não foi possível concluir a operação.";
    const lower = String(msg).toLowerCase();
    if (lower.includes("already registered")) return "Você já está inscrito nesta atividade.";
    if (lower.includes("already cancelled")) return "Esta inscrição já foi cancelada.";
    if (lower.includes("already been confirmed")) return "A presença deste participante já foi confirmada.";
    if (lower.includes("do not own this event")) return "Esta inscrição não é de um evento seu.";
    if (lower.includes("not confirmed")) return "Esta inscrição não está confirmada (pode ter sido cancelada).";
    if (lower.includes("not found")) return "Registro não encontrado.";
    if (lower.includes("capacity") || lower.includes("full")) return "As vagas para esta atividade esgotaram.";
    if (lower.includes("already ended")) return "Este evento já foi encerrado.";
    if (lower.includes("no registration with this code")) return "Nenhuma inscrição com este código nos seus eventos.";
    if (lower.includes("belongs to a registration for another event")) return "Este QR Code é de uma inscrição de outro evento. Confira se você abriu o check-in do evento certo.";
    if (lower.includes("cancelled event cannot be edited")) return "Um evento cancelado não pode ser editado.";
    if (lower.includes("finished event cannot be edited")) return "Um evento que já terminou não pode ser editado.";
    if (lower.includes("has no speaker")) return "Este evento não tem palestrante informado.";
    if (lower.includes("speaker certificate was already issued")) return "O certificado do palestrante já foi emitido.";
    if (lower.includes("speaker_email must be")) return "Informe um e-mail válido para o palestrante.";
    if (lower.includes("photo is too large")) return "A foto é grande demais. Escolha outra imagem.";
    if (lower.includes("photo must be")) return "Escolha uma imagem JPEG, PNG ou WEBP.";
    if (lower.includes("already a pending organizer request")) return "Você já tem um pedido aguardando o administrador.";
    if (lower.includes("cannot change their own account")) return "Você não pode alterar a sua própria conta por aqui.";
    if (lower.includes("no pending organizer request")) return "Este usuário não tem pedido pendente.";
    if (lower.includes("more than one registration matches")) return "Mais de uma inscrição tem esse código. Use o código completo do QR Code.";
    if (lower.includes("at least 8 characters")) return "O código precisa ter pelo menos 8 caracteres.";
    if (lower.includes("after attendance is confirmed")) return "Sua presença já foi confirmada, então a inscrição não pode mais ser cancelada.";
    if (lower.includes("not open for registration")) return "Este evento não está aberto para inscrições.";
    return String(msg);
  }

  let feedbackTimer = null;

  function showFeedback(message, type = "success", undo = null) {
    if (!feedbackBox) return;
    clearTimeout(feedbackTimer);
    feedbackBox.textContent = translateErrorMsg(message);
    feedbackBox.className = `alert alert-${type} py-2 px-3 small`;

    if (undo) {
      const undoBtn = document.createElement("button");
      undoBtn.type = "button";
      undoBtn.className = "feedback-undo";
      undoBtn.textContent = "Desfazer";
      undoBtn.addEventListener("click", () => {
        feedbackBox.classList.add("d-none");
        undo();
      });
      feedbackBox.appendChild(undoBtn);
    }

    feedbackBox.classList.remove("d-none");
    feedbackTimer = setTimeout(() => feedbackBox.classList.add("d-none"), undo ? 7000 : 4500);
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[c]));
  }

  function formatDateBR(isoStr) {
    if (!isoStr) return "Data a definir";
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return isoStr;
    return d.toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function calcDurationLabel(startIso, endIso) {
    if (!startIso || !endIso) return "2 horas";
    const s = new Date(startIso);
    const e = new Date(endIso);
    const diffMins = Math.round((e - s) / 60000);
    if (isNaN(diffMins) || diffMins <= 0) return "2 horas";
    const hrs = Math.floor(diffMins / 60);
    const mins = diffMins % 60;
    if (mins === 0) return `${hrs} hora${hrs > 1 ? "s" : ""}`;
    return `${hrs}h${String(mins).padStart(2, "0")}`;
  }

  function translateType(type) {
    const map = {
      LECTURE: "Palestra",
      WORKSHOP: "Minicurso",
      ACADEMIC_WEEK: "Apresentação",
      COURSE: "Curso",
      OTHER: "Outro",
      SEMINAR: "Seminário"
    };
    return map[(type || "").toUpperCase()] || type || "Atividade";
  }

  function parseActivityMeta(ev) {
    const rawTitle = ev.title || "";
    const match = rawTitle.match(/^\[([^\]]+)\]\s*(.+)$/);
    if (match) {
      return {
        macroName: match[1].trim(),
        cleanTitle: match[2].trim()
      };
    }
    return {
      macroName: "Eventos Gerais — IFNMG",
      cleanTitle: rawTitle
    };
  }

  function isEventEnded(ev) {
    return Boolean(ev?.end_at) && new Date(ev.end_at) < new Date();
  }

  function upcomingActivities() {
    return allActivities.filter((ev) => !isEventEnded(ev));
  }

  function isPresent(reg) {
    return String(reg?.attendance_status || "").toUpperCase() === "PRESENT";
  }

  function dayMonth(isoStr) {
    const d = new Date(isoStr);
    if (!isoStr || isNaN(d.getTime())) return { day: "--", month: "---" };
    return {
      day: String(d.getDate()).padStart(2, "0"),
      month: d.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "")
    };
  }

  function hourRange(startIso, endIso) {
    const opts = { hour: "2-digit", minute: "2-digit" };
    const st = new Date(startIso);
    const en = new Date(endIso);
    if (isNaN(st.getTime())) return "Horário a definir";
    return `${st.toLocaleTimeString("pt-BR", opts)}${isNaN(en.getTime()) ? "" : ` às ${en.toLocaleTimeString("pt-BR", opts)}`}`;
  }

  function getActiveRegistrations() {
    const validEventIds = new Set(allActivities.map((e) => e.event_id));
    return myRegistrations.filter((r) => {
      const status = (r.status || "CONFIRMED").toUpperCase();
      return status !== "CANCELLED" &&
        status !== "CANCELED" &&
        validEventIds.has(r.event_id);
    });
  }

  let spotsTaken = {};

  async function loadSpotCounts(events = allActivities) {
    const ids = events.map((ev) => ev.event_id).filter(Boolean);
    if (!ids.length) return;
    try {
      const counts = await apiRequest(`/registrations/counts?event_ids=${ids.map(encodeURIComponent).join(",")}`);
      spotsTaken = { ...spotsTaken, ...counts };
    } catch (_) {}
  }

  function getRemainingSpots(ev) {
    const total = Number(ev.capacity) || 0;
    if (ev.event_id in spotsTaken) {
      return Math.max(0, total - Number(spotsTaken[ev.event_id] || 0));
    }
    const userRegisteredHere = getActiveRegistrations()
      .some((r) => r.event_id === ev.event_id);
    return Math.max(0, total - (userRegisteredHere ? 1 : 0));
  }

  // Carregar a biblioteca de geração de QR Code.
  let qrCodeLibraryPromise = null;

  function loadQrCodeLibrary() {
    if (window.QRCode) {
      return Promise.resolve(window.QRCode);
    }

    if (!qrCodeLibraryPromise) {
      qrCodeLibraryPromise = new Promise((resolve, reject) => {
        const script = document.createElement("script");

        script.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js";

        script.onload = () => {
          if (window.QRCode) {
            resolve(window.QRCode);
          } else {
            reject(new Error("Não foi possível carregar a biblioteca de QR Code."));
          }
        };

        script.onerror = () => {
          qrCodeLibraryPromise = null;
          reject(new Error("Falha ao carregar a biblioteca de QR Code."));
        };

        document.head.appendChild(script);
      });
    }

    return qrCodeLibraryPromise;
  }

  // Consultar a API e gerar o QR Code da inscrição.
  async function renderRegistrationQr(registrationId, ids = {}) {
    const container = document.getElementById(ids.container || "qr-code-container");
    const statusEl = document.getElementById(ids.status || "qr-code-status");
    const labelEl = document.getElementById(ids.label || "qr-code-label");
    const size = ids.size || 200;

    if (!container) return;

    try {
      if (statusEl) {
        statusEl.textContent = "Carregando QR Code...";
      }

      const data = await apiRequest(
        `/registrations/${encodeURIComponent(registrationId)}/qr`
      );

      if (!data.registration_id) {
        throw new Error("A API não retornou o código da inscrição.");
      }

      const QRCodeLibrary = await loadQrCodeLibrary();

      // Evita desenhar o QR Code em uma tela que já foi fechada.
      if (!document.body.contains(container)) return;

      container.innerHTML = "";

      // O QR Code guarda um link: ao ser lido pelo organizador, abre a tela de validação.
      const checkinUrl = new URL("app.html", window.location.href);
      checkinUrl.searchParams.set("checkin", String(data.registration_id));

      new QRCodeLibrary(container, {
        text: checkinUrl.toString(),
        width: size,
        height: size,
        colorDark: "#0f172a",
        colorLight: "#ffffff",
        correctLevel: QRCodeLibrary.CorrectLevel.M
      });

      if (statusEl) {
        statusEl.textContent = "";
      }

      if (labelEl) {
        labelEl.textContent = ids.label
          ? data.registration_id.slice(0, 8).toUpperCase()
          : `Cód.: ${data.registration_id.slice(0, 8).toUpperCase()}`;
      }

      return data;

    } catch (err) {
      if (!document.body.contains(container)) return;

      container.innerHTML = "";

      if (statusEl) {
        statusEl.textContent =
          `Não foi possível gerar o QR Code: ${err.message}`;
      }
    }
  }

  function renderUserProfileInfo() {
    const currentName = user.name || "Estudante";
    const firstName = currentName.split(" ")[0];
    const headerEl = document.getElementById("header-user-name");
    const nomeEl = document.getElementById("perfil-nome");
    const emailEl = document.getElementById("perfil-email");
    const roleEl = document.getElementById("perfil-role");

    if (headerEl) headerEl.textContent = `Olá, ${firstName}`;
    if (nomeEl) nomeEl.textContent = currentName;
    if (emailEl) emailEl.textContent = user.email || "—";
    const avatarEl = document.getElementById("perfil-avatar");
    if (avatarEl) avatarEl.textContent = (currentName.trim()[0] || "?").toUpperCase();

    // Exibir role do usuário
    if (roleEl) {
      const roleText = {
        "ADMIN": "Administrador",
        "ORGANIZER": "Organizador",
        "PARTICIPANT": "Participante"
      }[user.role] || user.role;

      roleEl.textContent = roleText;
    }
  }

  function updateProfileStats() {
    const statInscEl = document.getElementById("perfil-stat-inscricoes");
    if (statInscEl) {
      statInscEl.textContent = isParticipant
        ? String(getActiveRegistrations().length)
        : "—";
    }
  }

  renderUserProfileInfo();

  const profileViewMode = document.getElementById("profile-view-mode");
  const formEditProfile = document.getElementById("form-edit-profile");
  const btnToggleEdit = document.getElementById("btn-toggle-edit-profile");

  if (btnToggleEdit && formEditProfile && profileViewMode) {
    btnToggleEdit.addEventListener("click", () => {
      document.getElementById("edit-perfil-nome").value = user.name || "";
      document.getElementById("edit-perfil-email").value = user.email || "";
      profileViewMode.classList.add("d-none");
      btnToggleEdit.classList.add("d-none");
      formEditProfile.classList.remove("d-none");
    });

    document.getElementById("btn-cancel-edit-profile").addEventListener("click", () => {
      formEditProfile.classList.add("d-none");
      profileViewMode.classList.remove("d-none");
      btnToggleEdit.classList.remove("d-none");
    });

    formEditProfile.addEventListener("submit", (e) => {
      e.preventDefault();
      const newName = document.getElementById("edit-perfil-nome").value.trim();
      const newEmail = document.getElementById("edit-perfil-email").value.trim();

      if (!newName || !newEmail) return;

      user = { ...user, name: newName, email: newEmail };
      Storage.setSession(Storage.getToken(), user);
      renderUserProfileInfo();

      formEditProfile.classList.add("d-none");
      profileViewMode.classList.remove("d-none");
      btnToggleEdit.classList.remove("d-none");

      showFeedback("Perfil atualizado com sucesso.");
    });
  }

  const notifySwitch = document.getElementById("perfil-notificacoes");

  if (notifySwitch) {
    notifySwitch.checked = Storage.getNotifyPref();

    notifySwitch.addEventListener("change", () => {
      Storage.setNotifyPref(notifySwitch.checked);
      showFeedback(
        notifySwitch.checked
          ? "Avisos de novos eventos ativados."
          : "Avisos desativados.",
        "info"
      );
    });
  }

  // Botões de navegação de eventos
  document.getElementById("btn-criar-evento")?.addEventListener("click", () => openEventForm());

  let editingEvent = null;

  function toLocalInput(isoStr) {
    const d = new Date(isoStr);
    if (!isoStr || isNaN(d.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function openEventForm(ev = null) {
    if (!canCreateEvents) return;
    editingEvent = ev;
    const form = document.getElementById("form-criar-evento");
    form?.reset();
    document.getElementById("evento-feedback")?.classList.add("d-none");

    const status = String(ev?.status || "").toUpperCase();
    document.getElementById("evento-form-titulo").textContent = ev ? "Editar evento" : "Criar novo evento";
    document.getElementById("evento-form-subtitulo").textContent = ev
      ? "Altere o que precisar e salve."
      : "Preencha as informações abaixo para enviar o evento para aprovação.";
    document.getElementById("btn-salvar-evento").textContent = ev ? "Salvar alterações" : "Criar evento";
    document.getElementById("evento-edit-aviso")?.classList.toggle("d-none", !(ev && ["APPROVED", "REJECTED"].includes(status)));

    if (ev) {
      document.getElementById("evento-nome").value = ev.title || "";
      document.getElementById("evento-descricao").value = ev.description || "";
      document.getElementById("evento-tipo").value = ev.event_type || "";
      document.getElementById("evento-capacidade").value = ev.capacity || "";
      document.getElementById("evento-campus").value = ev.campus || "";
      document.getElementById("evento-local").value = ev.location || "";
      document.getElementById("evento-data-inicio").value = toLocalInput(ev.start_at);
      document.getElementById("evento-data-termino").value = toLocalInput(ev.end_at);
      document.getElementById("evento-palestrante-nome").value = ev.speaker_name || "";
      document.getElementById("evento-palestrante-email").value = ev.speaker_email || "";
    }

    switchTab("tab-criar-evento");
  }

  document.getElementById("btn-novo-evento-org")?.addEventListener("click", () => openEventForm());

  document.getElementById("btn-voltar-eventos")?.addEventListener("click", () => goBack());
  document.getElementById("btn-cancelar-evento")?.addEventListener("click", () => goBack());

  // Integração com as rotas protegidas existentes do API Gateway.
  const field = (id) => document.getElementById(id).value;

  function formFeedback(id, message, type) {
    const box = document.getElementById(id);
    box.textContent = message;
    box.className = `alert alert-${type} small`;
  }

  document.getElementById("btn-cadastrar-organizador")?.addEventListener("click", () => {
    if (isAdmin) openTab("tab-cadastrar-organizador");
  });

  document.getElementById("btn-voltar-organizador")?.addEventListener("click", () => {
    openTab("tab-eventos");
  });

  document.getElementById("form-cadastrar-organizador").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!isAdmin) return;

    const form = e.currentTarget;
    const btn = form.querySelector('[type="submit"]');

    if (btn.disabled) return;
    btn.disabled = true;

    try {
      const name = field("organizador-nome").trim();
      const email = field("organizador-email").trim().toLowerCase();
      const password = field("organizador-senha");

      if (!name || !email || !password.trim()) {
        throw new Error("Preencha todos os campos.");
      }

      const created = await apiRequest("/auth/users", {
        method: "POST",
        body: JSON.stringify({ name, email, password, role: "ORGANIZER" })
      });

      form.reset();

      formFeedback(
        "organizador-feedback",
        `Organizador cadastrado: ${created.email || email}. A conta já pode entrar no sistema.`,
        "success"
      );

    } catch (err) {
      formFeedback(
        "organizador-feedback",
        err.message.includes("already exists")
          ? "Este e-mail já está cadastrado."
          : err.message,
        "danger"
      );
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById("form-criar-evento").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!canCreateEvents) return;

    const form = e.currentTarget;
    const btn = form.querySelector('[type="submit"]');

    if (btn.disabled) return;
    btn.disabled = true;

    try {
      const title = field("evento-nome").trim();
      const description = field("evento-descricao").trim();
      const location = field("evento-local").trim();
      const campus = field("evento-campus");
      const speaker_name = field("evento-palestrante-nome").trim();
      const speaker_email = field("evento-palestrante-email").trim();
      const event_type = field("evento-tipo");
      const capacity = Number(field("evento-capacidade"));
      const start = new Date(field("evento-data-inicio"));
      const end = new Date(field("evento-data-termino"));

      if (!title || !description || !location || !event_type) {
        throw new Error("Preencha todos os campos.");
      }

      if (!campus) {
        throw new Error("Escolha o campus do IFNMG onde a atividade vai acontecer.");
      }

      if (!Number.isInteger(capacity) || capacity < 1 || capacity > 2147483647) {
        throw new Error("Informe uma capacidade válida.");
      }

      if (!Number.isFinite(+start) || !Number.isFinite(+end) || end <= start) {
        throw new Error("A data de término deve ser posterior à data de início.");
      }

      if (speaker_email && !speaker_name) {
        throw new Error("Informe também o nome do palestrante.");
      }

      const payload = {
        title,
        description,
        location,
        campus,
        event_type,
        capacity,
        speaker_name: speaker_name || null,
        speaker_email: speaker_email || null,
        start_at: start.toISOString(),
        end_at: end.toISOString()
      };

      if (editingEvent) {
        const saved = await apiRequest(`/events/${encodeURIComponent(editingEvent.event_id)}`, {
          method: "PUT",
          body: JSON.stringify(payload)
        });
        const backToApproval = String(saved.status || "").toUpperCase() === "PENDING" &&
          String(editingEvent.status || "").toUpperCase() !== "PENDING";
        editingEvent = null;
        showFeedback(backToApproval
          ? "Alterações salvas. O evento voltou para a aprovação do administrador."
          : "Alterações salvas.");
        await openTab("tab-organizador");
        return;
      }

      await apiRequest("/events", {
        method: "POST",
        body: JSON.stringify(payload)
      });

      form.reset();

      formFeedback(
        "evento-feedback",
        "Evento criado! Ele aparece em Meus eventos como \"Aguardando aprovação\" até o administrador aprovar.",
        "success"
      );

    } catch (err) {
      formFeedback("evento-feedback", err.message, "danger");
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById("btn-sair")?.addEventListener("click", () => {
    Storage.clear();
    window.location.href = "index.html";
  });

  const sections = [
    "tab-eventos",
    "tab-aprovacoes",
    "tab-organizador",
    "tab-programacao",
    "tab-detalhe",
    "tab-criar-evento",
    "tab-cadastrar-organizador",
    "tab-usuarios",
    "tab-relatorios",
    "tab-inscricoes",
    "tab-certificados",
    "tab-perfil"
  ];

  const navButtons = document.querySelectorAll(".nav-tab-btn");
  const menuToggleBtn = document.getElementById("btn-abrir-menu");

  function setMenuOpen(open) {
    document.body.classList.toggle("nav-open", open);
    menuToggleBtn?.setAttribute("aria-expanded", open ? "true" : "false");
  }

  menuToggleBtn?.addEventListener("click", () => setMenuOpen(true));
  document.getElementById("btn-fechar-menu")?.addEventListener("click", () => setMenuOpen(false));
  document.getElementById("nav-backdrop")?.addEventListener("click", () => setMenuOpen(false));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.body.classList.contains("nav-open")) setMenuOpen(false);
  });

  // Restringe as telas conforme a função de cada perfil.
  function canAccessTab(targetId) {
    if (["tab-aprovacoes", "tab-cadastrar-organizador", "tab-usuarios", "tab-relatorios"].includes(targetId)) return isAdmin;
    if (targetId === "tab-certificados") return isParticipant || isOrganizer;
    if (["tab-organizador", "tab-criar-evento"].includes(targetId)) return isOrganizer;
    if (["tab-inscricoes", "tab-certificados"].includes(targetId)) return isParticipant;
    if (targetId === "tab-programacao" || targetId === "tab-detalhe") return true;
    return ["tab-eventos", "tab-perfil"].includes(targetId);
  }

  navButtons.forEach((btn) => {
    if (btn.id === "btn-sair") return;
    const allowed = canAccessTab(btn.dataset.target);
    btn.hidden = !allowed;
    btn.style.display = allowed ? "" : "none";
  });

  // Não exibe indicadores que a API atual não fornece (quantidade de contas por perfil).
  document.getElementById("admin-organizers")?.closest(".stat-card")?.remove();
  document.getElementById("admin-participants")?.closest(".stat-card")?.remove();

  const adminApprovalShortcut = document.querySelector('[data-admin-target="tab-aprovacoes"]');
  if (adminApprovalShortcut) {
    const title = adminApprovalShortcut.querySelector(".action-title");
    const description = adminApprovalShortcut.querySelector(".action-desc");
    if (title) title.textContent = "Eventos para aprovar";
    if (description) description.textContent = "Consulte os eventos enviados pelos organizadores e aprove os que estiverem corretos.";
  }

  const pageHeadingEl = document.getElementById("page-heading");
  const tabTitles = {
    "tab-eventos": "Visão geral",
    "tab-aprovacoes": "Gerenciar eventos",
    "tab-cadastrar-organizador": "Cadastrar organizador",
    "tab-usuarios": "Usuários",
    "tab-relatorios": "Relatórios",
    "tab-organizador": "Meus eventos",
    "tab-criar-evento": "Novo evento",
    "tab-programacao": "Programação",
    "tab-detalhe": "Detalhes da atividade",
    "tab-inscricoes": "Inscrições",
    "tab-certificados": "Certificados",
    "tab-perfil": "Meu perfil"
  };

  let checkinEvent = null;
  const tabHistory = [];
  let navigatingBack = false;
  const TABS_WITH_OWN_BACK = ["tab-eventos", "tab-programacao", "tab-detalhe", "tab-criar-evento", "tab-cadastrar-organizador"];

  function updateGenericBack(targetId) {
    const btn = document.getElementById("btn-voltar-geral");
    if (!btn) return;
    const inCheckin = targetId === "tab-organizador" && Boolean(checkinEvent);
    btn.classList.toggle("d-none", TABS_WITH_OWN_BACK.includes(targetId) || inCheckin);
  }

  async function goBack() {
    navigatingBack = true;
    try {
      let previous = tabHistory.pop();
      while (previous && !canAccessTab(previous)) previous = tabHistory.pop();
      await openTab(previous || "tab-eventos");
    } finally {
      navigatingBack = false;
    }
  }

  document.getElementById("btn-voltar-geral")?.addEventListener("click", () => goBack());

  function switchTab(targetId) {
    if (!canAccessTab(targetId)) {
      showFeedback("Esta área não está disponível para o seu perfil.", "danger");
      targetId = "tab-eventos";
    }

    const fromTab = currentTabId();
    if (!navigatingBack && fromTab && fromTab !== targetId) {
      tabHistory.push(fromTab);
      if (tabHistory.length > 20) tabHistory.shift();
    }
    updateGenericBack(targetId);
    sections.forEach((id) => {
      document.getElementById(id)?.classList.toggle("d-none", id !== targetId);
    });

    if (pageHeadingEl) pageHeadingEl.textContent = tabTitles[targetId] || "EventHub";

    navButtons.forEach((btn) => {
      const isEventsGroup =
        (targetId === "tab-programacao" ||
          targetId === "tab-detalhe" ||
          targetId === "tab-criar-evento") &&
        btn.dataset.target === "tab-eventos";

      btn.classList.toggle(
        "active",
        btn.dataset.target === targetId || isEventsGroup
      );
    });

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function openTab(targetId, adminStatus) {
    if (!canAccessTab(targetId)) {
      showFeedback("Esta área não está disponível para o seu perfil.", "danger");
      return;
    }
    switchTab(targetId);

    if (targetId === "tab-eventos") {
      await loadSpotCounts();
      renderMacroEvents();
      if (isAdmin) await refreshAdminCounters();
    }

    if (targetId === "tab-aprovacoes" && isAdmin) {
      if (adminStatus) setAdminFilter(adminStatus);
      await loadAdminEvents();
    }

    if (targetId === "tab-usuarios" && isAdmin) {
      await loadUsers();
    }

    if (targetId === "tab-relatorios" && isAdmin) {
      await loadReports();
    }

    if (targetId === "tab-cadastrar-organizador" && isAdmin) {
      const box = document.getElementById("organizador-feedback");
      box?.classList.add("d-none");
    }

    if (targetId === "tab-organizador" && isOrganizer) {
      await loadOrganizerEvents();
    }

    if (targetId === "tab-inscricoes" && isParticipant) {
      await loadRegistrations();
      renderRegistrations();
    }

    if (targetId === "tab-certificados" && (isParticipant || isOrganizer)) {
      closeCertificate();
      await loadCertificates();
    }

    if (targetId === "tab-perfil") {
      updateProfileStats();
      await loadProfileExtras();
    }
  }

  navButtons.forEach((btn) => {
    if (btn.id === "btn-sair") return;
    btn.addEventListener("click", () => {
      setMenuOpen(false);
      openTab(btn.dataset.target);
    });
  });

  document.querySelectorAll("[data-admin-target]").forEach((button) => {
    button.addEventListener("click", () => openTab(
      button.dataset.adminTarget,
      button.dataset.adminTarget === "tab-aprovacoes" ? "PENDING" : undefined
    ));
  });

  document.getElementById("btn-admin-ver-vitrine")?.addEventListener("click", () => {
    openTab("tab-aprovacoes", "APPROVED");
  });

  document.getElementById("btn-voltar-macro")?.addEventListener("click", () => {
    selectedMacroName = null;
    switchTab("tab-eventos");
  });

  document.getElementById("btn-voltar-programacao")?.addEventListener("click", () => {
    switchTab(previousSectionBeforeDetail);
  });

  document.getElementById("btn-close-alert")?.addEventListener("click", () => {
    document.getElementById("schedule-alert")?.classList.add("d-none");
  });

  document.getElementById("search-macro")?.addEventListener("input", (e) => {
    macroSearch = e.target.value.trim().toLowerCase();
    renderMacroEvents();
  });

  document.getElementById("search-activities")?.addEventListener("input", (e) => {
    activitySearch = e.target.value.trim().toLowerCase();
    renderActivities();
  });

  document.querySelectorAll(".filter-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      document.querySelectorAll(".filter-pill").forEach((p) => p.classList.remove("active"));
      pill.classList.add("active");
      activeFilter = pill.dataset.filter;
      renderActivities();
    });
  });

  function renderMacroEvents() {
    const groupsMap = new Map();

    upcomingActivities().forEach((ev) => {
      const { macroName } = parseActivityMeta(ev);

      if (!groupsMap.has(macroName)) {
        groupsMap.set(macroName, {
          name: macroName,
          items: [],
          earliestStart: ev.start_at,
          location: ev.location,
          campi: new Set()
        });
      }

      const g = groupsMap.get(macroName);
      g.items.push(ev);
      g.campi.add(ev.campus || "Januária");

      if (ev.start_at && (!g.earliestStart || ev.start_at < g.earliestStart)) {
        g.earliestStart = ev.start_at;
      }
    });

    const groups = Array.from(groupsMap.values())
      .filter((g) => !macroSearch || g.name.toLowerCase().includes(macroSearch));

    if (!groups.length) {
      macroListEl.innerHTML =
        `<div class="adm-ev-empty"><div class="big">📅</div><p class="fw-semibold mb-1">Nenhum evento com inscrições abertas no momento.</p><p class="text-muted small mb-0">Volte em breve: novos eventos aparecem aqui assim que forem aprovados.</p></div>`;
      return;
    }

    macroListEl.innerHTML = groups
      .map((g) => {
        const palestras = g.items.filter((i) => i.event_type === "LECTURE").length;
        const minicursos = g.items.filter((i) => i.event_type === "WORKSHOP").length;

        const resumo = [
          palestras ? `${palestras} palestra(s)` : "",
          minicursos ? `${minicursos} minicurso(s)` : "",
          `${g.items.length} atividade(s) no total`
        ].filter(Boolean).join(" • ");

        const { day, month } = dayMonth(g.earliestStart);
        return `
          <div class="macro-card" data-macro="${escapeHtml(g.name)}">
            <div class="macro-head">
              <div class="adm-ev-date macro-date">
                <span class="day">${day}</span>
                <span class="month">${escapeHtml(month)}</span>
              </div>
              <div class="flex-fill">
                <span class="badge-soft-blue">IFNMG • ${g.campi.size > 1 ? "Vários campi" : `Campus ${escapeHtml([...g.campi][0] || "Januária")}`}</span>
                <h2 class="macro-title">${escapeHtml(g.name)}</h2>
              </div>
            </div>
            <div class="macro-chips">
              ${palestras ? `<span class="macro-chip">🎤 ${palestras} palestra(s)</span>` : ""}
              ${minicursos ? `<span class="macro-chip">🛠️ ${minicursos} minicurso(s)</span>` : ""}
              <span class="macro-chip">📋 ${g.items.length} atividade(s)</span>
            </div>
            <div class="macro-foot">
              <span>📍 ${escapeHtml(g.location || "Local a definir")}</span>
              <span class="macro-link">Ver programação →</span>
            </div>
          </div>
        `;
      })
      .join("");

    macroListEl.querySelectorAll(".macro-card").forEach((card) => {
      card.addEventListener("click", () => {
        selectedMacroName = card.dataset.macro;
        activeFilter = "ALL";
        activitySearch = "";

        document.getElementById("search-activities").value = "";

        document.querySelectorAll(".filter-pill").forEach((p) => {
          p.classList.toggle("active", p.dataset.filter === "ALL");
        });

        document.getElementById("macro-header-info").innerHTML = `
          <span class="badge-soft-blue">Programação Oficial</span>
          <h1 class="h5 fw-bold mt-2 mb-1">${escapeHtml(selectedMacroName)}</h1>
          <p class="text-muted small mb-0">Escolha uma palestra ou minicurso abaixo para ver os detalhes e fazer sua inscrição.</p>
        `;

        renderActivities();
        switchTab("tab-programacao");
      });
    });
  }

  function renderActivities() {
    const filtered = upcomingActivities().filter((ev) => {
      const { macroName, cleanTitle } = parseActivityMeta(ev);
      const matchMacro = !selectedMacroName || macroName === selectedMacroName;
      const matchType =
        activeFilter === "ALL" ||
        (ev.event_type || "").toUpperCase() === activeFilter;

      const matchText =
        !activitySearch ||
        cleanTitle.toLowerCase().includes(activitySearch) ||
        (ev.location || "").toLowerCase().includes(activitySearch);

      return matchMacro && matchType && matchText;
    });

    if (!filtered.length) {
      activitiesListEl.innerHTML =
        `<p class="text-muted small py-4 text-center">Nenhuma atividade encontrada nesta categoria.</p>`;
      return;
    }

    const regEventIds = new Set(
      getActiveRegistrations().map((r) => r.event_id)
    );

    activitiesListEl.innerHTML = filtered
      .map((ev) => {
        const { cleanTitle } = parseActivityMeta(ev);
        const isRegistered = regEventIds.has(ev.event_id);
        const restantes = getRemainingSpots(ev);

        const { day, month } = dayMonth(ev.start_at);
        return `
          <div class="event-item act-card" data-event-id="${ev.event_id}">
            <div class="adm-ev-date act-date">
              <span class="day">${day}</span>
              <span class="month">${escapeHtml(month)}</span>
            </div>
            <div class="flex-fill" style="min-width:0">
              <div class="d-flex justify-content-between align-items-center gap-2 mb-1">
                <span class="badge-soft-blue">${translateType(ev.event_type)}</span>
                ${isRegistered
                  ? '<span class="badge-soft-green">✓ Inscrito</span>'
                  : restantes === 0
                    ? '<span class="badge bg-secondary">Esgotado</span>'
                    : `<span class="small text-muted">${restantes} de ${Number(ev.capacity) || 0} vagas</span>`}
              </div>
              <div class="fw-bold text-dark">${escapeHtml(cleanTitle)}</div>
              <div class="small text-muted mt-1">🕒 ${hourRange(ev.start_at, ev.end_at)} • 📍 ${escapeHtml(ev.location)}</div>
            </div>
          </div>
        `;
      })
      .join("");

    activitiesListEl.querySelectorAll(".event-item").forEach((item) => {
      item.addEventListener("click", () => {
        openEventDetail(item.dataset.eventId, "tab-programacao");
      });
    });
  }

  let detailPollTimer = null;

  function watchDetailAttendance(ev, reg, fromSection) {
    clearInterval(detailPollTimer);
    detailPollTimer = setInterval(async () => {
      const detailEl = document.getElementById("tab-detalhe");
      const stillHere = detailEl && !detailEl.classList.contains("d-none") &&
        detailEl.dataset.eventId === ev.event_id;
      if (!stillHere) {
        clearInterval(detailPollTimer);
        return;
      }
      try {
        const data = await apiRequest(`/registrations/${encodeURIComponent(reg.registration_id)}/qr`);
        if (String(data.attendance_status || "").toUpperCase() === "PRESENT") {
          clearInterval(detailPollTimer);
          await loadRegistrations();
          renderRegistrations();
          updateProfileStats();
          openEventDetail(ev.event_id, fromSection);
          showFeedback("Presença confirmada! Aproveite a atividade.");
        }
      } catch (_) {}
    }, 4000);
  }

  function openEventDetail(eventId, fromSection = "tab-programacao") {
    const ev = allActivities.find((e) => e.event_id === eventId);
    if (!ev) return;
    clearInterval(detailPollTimer);

    previousSectionBeforeDetail = fromSection;

    const { macroName, cleanTitle } = parseActivityMeta(ev);
    const reg = getActiveRegistrations().find((r) => r.event_id === eventId);
    const detalheEl = document.getElementById("detalhe-conteudo");
    const duracao = calcDurationLabel(ev.start_at, ev.end_at);
    const restantes = getRemainingSpots(ev);

    detalheEl.innerHTML = `
      <div class="d-flex gap-2 align-items-center mb-2">
        <span class="badge-soft-blue">${translateType(ev.event_type)}</span>
        <span class="small text-muted">${escapeHtml(macroName)}</span>
      </div>

      <h2 class="h5 fw-bold mb-2">${escapeHtml(cleanTitle)}</h2>

      <p class="small text-muted mb-3">
        Início: ${formatDateBR(ev.start_at)} • Carga horária: ${duracao}<br/>
        Campus: IFNMG — ${escapeHtml(ev.campus || "Januária")}<br/>
        Local: ${escapeHtml(ev.location)}<br/>
        Vagas disponíveis: <strong>${restantes}</strong> de ${ev.capacity}
      </p>

      <p class="small text-dark mb-4" style="max-width: 720px;">
        ${escapeHtml(ev.description || "Sem descrição adicional.")}
      </p>

      ${
        isParticipant && reg && isPresent(reg)
          ? `<div class="presence-ok-box">
               <span class="presence-ok-icon">✓</span>
               <div>
                 <div class="fw-bold">Presença confirmada</div>
                 <div class="small">O organizador já validou sua entrada nesta atividade.</div>
               </div>
             </div>`
          : isParticipant && !reg && isEventEnded(ev)
          ? `<div style="max-width: 340px;"><button type="button" class="btn-primary-clean" disabled>Evento encerrado</button></div>`
          : isParticipant
          ? (reg
              ? `<div class="qr-box">
                   <div class="fw-semibold small mb-1">QR Code de Presença</div>
                   <p class="text-muted small mb-3">Mostre este código no início ou final da atividade para validar sua presença.</p>
                   <div class="d-flex justify-content-center mb-2"><div id="qr-code-container"></div></div>
                   <div id="qr-code-status" class="small text-muted mb-2">Carregando QR Code...</div>
                   <div id="qr-code-label" class="small text-muted mb-3"></div>
                   <button type="button" id="btn-cancelar-inscricao" class="btn btn-outline-secondary btn-sm rounded-3">Cancelar inscrição</button>
                 </div>`
              : `<div style="max-width: 340px;">
                   <button type="button" id="btn-inscrever-evento" class="btn-primary-clean" ${restantes === 0 ? "disabled" : ""}>
                     ${restantes === 0 ? "Vagas esgotadas" : "Inscrever-se nesta atividade"}
                   </button>
                 </div>`)
          : `<p class="small text-muted mt-3">${isAdmin ? "O administrador aprova os eventos enviados pelos organizadores. A inscrição é exclusiva dos participantes." : "A inscrição é exclusiva dos participantes."}</p>`
      }
    `;

    // Gera o QR Code somente para o participante inscrito.
    const detailSectionEl = document.getElementById("tab-detalhe");
    if (detailSectionEl) detailSectionEl.dataset.eventId = ev.event_id;

    if (reg && isParticipant && !isPresent(reg)) {
      renderRegistrationQr(reg.registration_id);
      watchDetailAttendance(ev, reg, fromSection);
    }

    document.getElementById("btn-inscrever-evento")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = "Inscrevendo...";

      try {
        await apiRequest("/registrations", {
          method: "POST",
          body: JSON.stringify({ event_id: ev.event_id })
        });

        await loadSpotCounts();
        await loadRegistrations();
        updateProfileStats();
        renderActivities();
        renderRegistrations();

        openEventDetail(ev.event_id, fromSection);

        showFeedback("Inscrição confirmada! Seu QR Code já está disponível.");

      } catch (err) {
        showFeedback(err.message, "danger");
        btn.disabled = false;
        btn.textContent = "Inscrever-se nesta atividade";
      }
    });

    document.getElementById("btn-cancelar-inscricao")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = "Cancelando...";

      try {
        await apiRequest(`/registrations/${reg.registration_id}`, {
          method: "DELETE"
        });

        myRegistrations = myRegistrations.filter(
          (r) => r.registration_id !== reg.registration_id
        );

        await loadSpotCounts();
        await loadRegistrations();
        updateProfileStats();
        renderActivities();
        renderRegistrations();

        showFeedback("Inscrição cancelada com sucesso.", "info");
        switchTab(fromSection);

      } catch (err) {
        showFeedback(err.message, "danger");
        btn.disabled = false;
        btn.textContent = "Cancelar inscrição";
      }
    });

    switchTab("tab-detalhe");
  }

  function renderRegistrations() {
    if (!isParticipant) return;
    const activeRegs = getActiveRegistrations()
      .map((reg) => ({ reg, ev: allActivities.find((e) => e.event_id === reg.event_id) }))
      .filter((item) => item.ev)
      .sort((a, b) => new Date(a.ev.start_at) - new Date(b.ev.start_at));

    if (!activeRegs.length) {
      registrationsListEl.innerHTML = `
        <div class="adm-ev-empty">
          <div class="big">🎟️</div>
          <p class="fw-semibold mb-1">Você ainda não tem inscrições.</p>
          <p class="text-muted small mb-3">Escolha uma atividade na Visão geral e faça sua inscrição.</p>
          <button type="button" id="btn-ir-vitrine" class="btn-primary-clean btn-sm-clean">Ver eventos</button>
        </div>
      `;
      document.getElementById("btn-ir-vitrine")?.addEventListener("click", () => openTab("tab-eventos"));
      return;
    }

    const upcoming = activeRegs.filter((item) => !isEventEnded(item.ev));
    const pastCount = activeRegs.length - upcoming.length;

    const cardHtml = ({ reg, ev }) => {
      const { macroName, cleanTitle } = parseActivityMeta(ev);
      const { day, month } = dayMonth(ev.start_at);
      const present = isPresent(reg);
      const ended = isEventEnded(ev);
      const badge = present
        ? '<span class="badge-soft-green">✓ Presença confirmada</span>'
        : ended
          ? '<span class="badge bg-secondary">Presença não registrada</span>'
          : '<span class="badge-soft-blue">Inscrição confirmada</span>';
      const state = present ? "is-present" : ended ? "is-past" : "";

      return `
        <article class="reg-card ${state}">
          <div class="adm-ev-date">
            <span class="day">${day}</span>
            <span class="month">${escapeHtml(month)}</span>
          </div>
          <div class="reg-body">
            <div class="adm-ev-tags">
              ${badge}
              <span class="adm-ev-macro">${escapeHtml(macroName)}</span>
            </div>
            <h3 class="adm-ev-title">${escapeHtml(cleanTitle)}</h3>
            <div class="adm-ev-meta">
              <span><span class="ico">🕒</span>${escapeHtml(hourRange(ev.start_at, ev.end_at))}</span>
              <span><span class="ico">📍</span>${escapeHtml(ev.location || "Local a definir")}</span>
            </div>
          </div>
          <div class="reg-actions">
            ${!present && !ended
              ? `<button type="button" class="btn-primary-clean btn-sm-clean" data-reg-action="qr" data-reg-id="${escapeHtml(reg.registration_id)}">▦ Mostrar QR Code</button>`
              : ""}
            <button type="button" class="btn-outline-clean btn-sm-clean" data-reg-action="detail" data-event-id="${escapeHtml(ev.event_id)}">Ver detalhes</button>
          </div>
        </article>
      `;
    };

    registrationsListEl.innerHTML = `
      ${upcoming.length
        ? `<h3 class="reg-group-title">Próximas atividades <span class="adm-ev-count">${upcoming.length}</span></h3>
           ${upcoming.map(cardHtml).join("")}`
        : ""}
      ${!upcoming.length
        ? `<div class="adm-ev-empty"><div class="big">🎟️</div><p class="fw-semibold mb-1">Nenhuma atividade por vir.</p><p class="text-muted small mb-0">Escolha uma nova atividade na Visão geral.</p></div>`
        : ""}
      ${pastCount
        ? `<div class="reg-past-note">
             <span>🎓</span>
             <div class="flex-fill">${pastCount} atividade(s) já terminaram e saíram desta lista. Se sua presença foi confirmada, o certificado está guardado em <strong>Certificados</strong>.</div>
             <button type="button" id="btn-ir-certificados" class="btn-outline-clean btn-sm-clean">Ver certificados</button>
           </div>`
        : ""}
    `;

    document.getElementById("btn-ir-certificados")?.addEventListener("click", () => openTab("tab-certificados"));

    registrationsListEl.querySelectorAll("[data-reg-action]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.dataset.regAction === "qr") {
          const reg = myRegistrations.find((r) => r.registration_id === btn.dataset.regId);
          if (reg) openQrModal(reg);
        } else {
          openEventDetail(btn.dataset.eventId, "tab-inscricoes");
        }
      });
    });
  }

  const qrModalEl = document.getElementById("qr-modal");
  let qrPollTimer = null;

  function closeQrModal() {
    clearInterval(qrPollTimer);
    qrPollTimer = null;
    qrModalEl?.classList.add("d-none");
  }

  function showQrDone() {
    document.getElementById("qr-modal-pending")?.classList.add("d-none");
    document.getElementById("qr-modal-done")?.classList.remove("d-none");
  }

  async function openQrModal(reg) {
    if (!qrModalEl) return;
    const ev = allActivities.find((e) => e.event_id === reg.event_id);
    const { cleanTitle } = ev ? parseActivityMeta(ev) : { cleanTitle: "Atividade" };

    document.getElementById("qr-modal-title").textContent = cleanTitle;
    document.getElementById("qr-modal-info").textContent = ev
      ? `${formatDateBR(ev.start_at)} • ${ev.location || "Local a definir"}`
      : "";
    document.getElementById("qr-modal-code").innerHTML = "";
    document.getElementById("qr-modal-label").textContent = "—";
    document.getElementById("qr-modal-pending")?.classList.remove("d-none");
    document.getElementById("qr-modal-done")?.classList.add("d-none");
    qrModalEl.classList.remove("d-none");

    await renderRegistrationQr(reg.registration_id, {
      container: "qr-modal-code",
      status: "qr-modal-status",
      label: "qr-modal-label",
      size: 230
    });

    clearInterval(qrPollTimer);
    qrPollTimer = setInterval(async () => {
      if (qrModalEl.classList.contains("d-none")) {
        clearInterval(qrPollTimer);
        return;
      }
      try {
        const data = await apiRequest(`/registrations/${encodeURIComponent(reg.registration_id)}/qr`);
        if (String(data.attendance_status || "").toUpperCase() === "PRESENT") {
          clearInterval(qrPollTimer);
          showQrDone();
          await loadRegistrations();
          renderRegistrations();
          updateProfileStats();
        }
      } catch (_) {}
    }, 4000);
  }

  document.getElementById("qr-modal-close")?.addEventListener("click", closeQrModal);
  qrModalEl?.addEventListener("click", (e) => {
    if (e.target === qrModalEl) closeQrModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && qrModalEl && !qrModalEl.classList.contains("d-none")) closeQrModal();
  });

  let myCertificates = [];
  let viewingCertificate = null;

  const CERT_ACTIVITY_WORDS = {
    LECTURE: ["palestra", "da", "realizada", "a"],
    WORKSHOP: ["minicurso", "do", "realizado", "o"],
    COURSE: ["curso", "do", "realizado", "o"],
    ACADEMIC_WEEK: ["apresentação", "da", "realizada", "a"],
    SEMINAR: ["seminário", "do", "realizado", "o"],
    OTHER: ["atividade", "da", "realizada", "a"]
  };

  function certificatePhrase(eventType, title, isSpeaker = false) {
    const [word, article, done, objArticle] = CERT_ACTIVITY_WORDS[String(eventType || "").toUpperCase()] || CERT_ACTIVITY_WORDS.OTHER;
    const lead = isSpeaker ? `ministrou ${objArticle}` : `participou ${article}`;
    const lower = String(title || "").toLowerCase();
    if (lower.startsWith(`${word}:`)) {
      return { phrase: `${lead} ${word}`, title: title.slice(word.length + 1).trim(), done };
    }
    if (lower.startsWith(`${word} `)) {
      return { phrase: lead, title, done };
    }
    return { phrase: `${lead} ${word}`, title, done };
  }

  function longDateBR(isoStr) {
    const d = new Date(isoStr);
    if (!isoStr || isNaN(d.getTime())) return "";
    return d.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
  }

  function certificateData(cert) {
    const ev = allActivities.find((e) => e.event_id === cert.event_id) ||
      adminEvents.find((e) => e.event_id === cert.event_id);
    const isSpeaker = String(cert.role || "").toUpperCase() === "SPEAKER";
    const { macroName, cleanTitle } = parseActivityMeta(ev || { title: cert.event_title });
    const wording = certificatePhrase(ev?.event_type, cleanTitle || cert.event_title, isSpeaker);
    return {
      cert,
      ev,
      isSpeaker,
      subtitle: isSpeaker ? "de palestrante" : "de participação",
      name: cert.participant_name || user.name || "Participante",
      title: cleanTitle || cert.event_title,
      sheetTitle: wording.title,
      done: wording.done,
      macroName: macroName !== "Eventos Gerais — IFNMG" ? macroName : "",
      phrase: wording.phrase,
      typeLabel: ev ? translateType(ev.event_type) : "Atividade",
      date: longDateBR(ev?.start_at || cert.issued_at),
      location: ev?.location || "",
      campus: ev?.campus || "Januária",
      hours: Number(cert.workload_hours) || 1,
      issued: longDateBR(cert.issued_at),
      code: cert.validation_code || "—"
    };
  }

  function certificateSheetHtml(info) {
    const hoursLabel = `${info.hours} hora${info.hours > 1 ? "s" : ""}`;
    return `
      <div class="cert-paper">
        <div class="cert-frame">
          <span class="cert-corner tl"></span>
          <span class="cert-corner tr"></span>
          <span class="cert-corner bl"></span>
          <span class="cert-corner br"></span>

          <div class="cert-content">
            <div class="cert-header">
              <div class="cert-brand">Event<span>Hub</span></div>
              <div class="cert-institution">
                Instituto Federal do Norte de Minas Gerais
                <small>Campus ${escapeHtml(info.campus)}</small>
              </div>
            </div>

            <div class="cert-title">Certificado</div>
            <div class="cert-ornament"><span></span>✦<span></span></div>
            <div class="cert-subtitle">${escapeHtml(info.subtitle)}</div>

            <p class="cert-lead">Certificamos que</p>
            <div class="cert-name">${escapeHtml(info.name)}</div>

            <p class="cert-text">
              ${escapeHtml(info.phrase)}
              <strong>“${escapeHtml(info.sheetTitle)}”</strong>${info.macroName ? `, integrante do evento <strong>${escapeHtml(info.macroName)}</strong>` : ""},
              ${escapeHtml(info.done)} em <strong>${escapeHtml(info.date)}</strong>${info.location ? ` (${escapeHtml(info.location)})` : ""},
              com carga horária total de <strong>${escapeHtml(hoursLabel)}</strong>.
            </p>

            <div class="cert-bottom">
              <div class="cert-sign">
                <span class="cert-sign-line"></span>
                <strong>Organização do Evento</strong>
                <span>EventHub — IFNMG</span>
              </div>

              <div class="cert-seal" aria-hidden="true">
                <span class="cert-ribbon left"></span>
                <span class="cert-ribbon right"></span>
                <div class="cert-seal-disc">
                  <div class="cert-seal-inner">
                    <span class="cert-seal-stars">★ ★ ★</span>
                    <span class="cert-seal-eh">EH</span>
                    <span class="cert-seal-year">${new Date(info.cert.issued_at || Date.now()).getFullYear()}</span>
                  </div>
                </div>
              </div>

              <div class="cert-sign">
                <span class="cert-sign-line"></span>
                <strong>Coordenação de Extensão</strong>
                <span>IFNMG — Campus ${escapeHtml(info.campus)}</span>
              </div>
            </div>

            <div class="cert-footer">
              ${escapeHtml(info.campus)}, ${escapeHtml(info.issued)}
              <span class="cert-dot">•</span>
              Código de autenticidade: <strong>${escapeHtml(info.code)}</strong>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function fitCertificateSheet() {
    const stage = document.getElementById("cert-stage");
    const sheet = document.getElementById("cert-sheet");
    if (!stage || !sheet) return;
    const scale = Math.min(
      (stage.clientWidth - 32) / 1123,
      (stage.clientHeight - 32) / 794,
      1
    );
    sheet.style.setProperty("--cert-scale", String(Math.max(scale, 0.2)));
  }

  function openCertificate(certId, autoPrint = false) {
    const cert = myCertificates.find((c) => c.certificate_id === certId);
    openCertificateObject(cert, autoPrint);
  }

  function openCertificateObject(cert, autoPrint = false) {
    if (!cert || !certificateViewerEl) return;
    viewingCertificate = cert;
    document.getElementById("cert-sheet").innerHTML = certificateSheetHtml(certificateData(cert));
    certificateViewerEl.classList.remove("d-none");
    document.body.classList.add("cert-open");
    fitCertificateSheet();
    if (autoPrint) setTimeout(printCertificate, 350);
  }

  function closeCertificate() {
    certificateViewerEl?.classList.add("d-none");
    document.body.classList.remove("cert-open");
    viewingCertificate = null;
  }

  function printCertificate() {
    const previousTitle = document.title;
    if (viewingCertificate) {
      const info = certificateData(viewingCertificate);
      document.title = `Certificado - ${info.title} - ${info.name}`;
    }
    window.print();
    setTimeout(() => { document.title = previousTitle; }, 500);
  }

  document.getElementById("cert-close")?.addEventListener("click", closeCertificate);
  document.getElementById("cert-print")?.addEventListener("click", printCertificate);
  window.addEventListener("resize", () => {
    if (certificateViewerEl && !certificateViewerEl.classList.contains("d-none")) fitCertificateSheet();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.body.classList.contains("cert-open")) closeCertificate();
  });

  async function fetchMyCertificates() {
    const data = await apiRequest("/certificates/my");
    myCertificates = Array.isArray(data) ? data : data.certificates || [];
    return myCertificates;
  }

  async function issueMissingCertificates() {
    const issuedEvents = new Set(myCertificates.map((c) => c.event_id));
    const ready = getActiveRegistrations().filter((r) => {
      const ev = allActivities.find((e) => e.event_id === r.event_id);
      return isPresent(r) && ev && isEventEnded(ev) && !issuedEvents.has(r.event_id);
    });

    if (!ready.length) return false;

    await Promise.all(ready.map((r) => apiRequest("/certificates/issue", {
      method: "POST",
      body: JSON.stringify({
        event_id: r.event_id,
        participant_name: user.name || "Participante"
      })
    }).catch(() => null)));

    return true;
  }

  let lastCertificatesSignature = "";

  async function loadCertificates(silent = false) {
    if (!certificatesListEl) return;
    if (!silent) {
      certificatesListEl.innerHTML = '<p class="text-muted small py-4 text-center">Carregando seus certificados...</p>';
    }

    try {
      if (isParticipant) await loadRegistrations();
      await fetchMyCertificates();
      if (isParticipant && await issueMissingCertificates()) await fetchMyCertificates();
    } catch (err) {
      certificatesListEl.innerHTML = `
        <div class="adm-ev-empty">
          <div class="big">⚠️</div>
          <p class="fw-semibold mb-1">Não foi possível carregar os certificados.</p>
          <p class="text-muted small mb-0">${escapeHtml(err.message)}</p>
        </div>
      `;
      return;
    }

    const statEl = document.getElementById("perfil-stat-certificados");
    if (statEl) statEl.textContent = String(myCertificates.length);

    const waiting = (isParticipant ? getActiveRegistrations() : [])
      .filter((r) => isPresent(r))
      .map((r) => allActivities.find((e) => e.event_id === r.event_id))
      .filter((ev) => ev && !isEventEnded(ev));

    const certificatesSignature = JSON.stringify([
      myCertificates.map((c) => c.certificate_id),
      waiting.map((ev) => ev.event_id)
    ]);
    if (silent && certificatesSignature === lastCertificatesSignature) return;
    lastCertificatesSignature = certificatesSignature;

    const certsHtml = myCertificates.map((cert) => {
      const info = certificateData(cert);
      return `
        <article class="cert-card">
          <div class="cert-thumb" aria-hidden="true">
            <span class="cert-thumb-title">Certificado</span>
            <span class="cert-thumb-line"></span>
            <span class="cert-thumb-name">${escapeHtml(info.name.split(" ")[0])}</span>
            <span class="cert-thumb-seal">EH</span>
          </div>
          <div class="cert-card-body">
            <div class="adm-ev-tags">
              <span class="badge-soft-green">✓ Disponível</span>
              ${info.isSpeaker ? '<span class="badge-soft-amber">🎤 Palestrante</span>' : ""}
              <span class="badge-soft-blue">${escapeHtml(info.typeLabel)}</span>
              ${info.macroName ? `<span class="adm-ev-macro">${escapeHtml(info.macroName)}</span>` : ""}
            </div>
            <h3 class="adm-ev-title">${escapeHtml(info.title)}</h3>
            <div class="adm-ev-meta">
              <span><span class="ico">📅</span>${escapeHtml(info.date)}</span>
              <span><span class="ico">⏱️</span>${info.hours} hora${info.hours > 1 ? "s" : ""}</span>
              <span><span class="ico">🔑</span>${escapeHtml(info.code)}</span>
            </div>
          </div>
          <div class="reg-actions">
            <button type="button" class="btn-primary-clean btn-sm-clean" data-cert-open="${escapeHtml(cert.certificate_id)}">Ver certificado</button>
            <button type="button" class="btn-outline-clean btn-sm-clean" data-cert-print="${escapeHtml(cert.certificate_id)}">🖨 Imprimir / PDF</button>
          </div>
        </article>
      `;
    }).join("");

    const waitingHtml = waiting.map((ev) => {
      const { cleanTitle } = parseActivityMeta(ev);
      return `
        <div class="cert-waiting">
          <span class="cert-waiting-icon">⏳</span>
          <div>
            <strong>${escapeHtml(cleanTitle)}</strong>
            <div class="small text-muted">Presença confirmada. O certificado será liberado quando a atividade terminar (${escapeHtml(formatDateBR(ev.end_at))}).</div>
          </div>
        </div>
      `;
    }).join("");

    if (!myCertificates.length && !waiting.length) {
      certificatesListEl.innerHTML = `
        <div class="adm-ev-empty">
          <div class="big">🎓</div>
          <p class="fw-semibold mb-1">Você ainda não tem certificados.</p>
          <p class="text-muted small mb-0">${isParticipant
            ? "Participe de uma atividade, mostre seu QR Code na entrada e, quando ela terminar, o certificado aparece aqui."
            : "Quando você for palestrante de um evento e o administrador emitir o certificado, ele aparece aqui."}</p>
        </div>
      `;
      return;
    }

    certificatesListEl.innerHTML = `
      ${waitingHtml ? `<h3 class="reg-group-title">Aguardando liberação</h3>${waitingHtml}` : ""}
      ${certsHtml ? `<h3 class="reg-group-title ${waitingHtml ? "mt-4" : ""}">Meus certificados <span class="adm-ev-count">${myCertificates.length}</span></h3>${certsHtml}` : ""}
    `;

    certificatesListEl.querySelectorAll("[data-cert-open]").forEach((btn) => {
      btn.addEventListener("click", () => openCertificate(btn.dataset.certOpen));
    });
    certificatesListEl.querySelectorAll("[data-cert-print]").forEach((btn) => {
      btn.addEventListener("click", () => openCertificate(btn.dataset.certPrint, true));
    });
  }

  async function loadRegistrations() {
    if (!isParticipant) {
      myRegistrations = [];
      return;
    }
    try {
      const data = await apiRequest("/registrations/me");
      myRegistrations = Array.isArray(data)
        ? data
        : data.registrations || [];
    } catch (_) {
      myRegistrations = [];
    }
  }


  // Painel do organizador: eventos cadastrados pela conta autenticada.
  const organizerEventsListEl = document.getElementById("organizer-events-list");
  const organizerParticipantsPanelEl = document.getElementById("organizer-participants-panel");
  const organizerParticipantsListEl = document.getElementById("organizer-participants-list");
  const organizerParticipantsTitleEl = document.getElementById("organizer-participants-title");

  let lastOrganizerSignature = "";

  async function loadOrganizerEvents(silent = false) {
    if (!isOrganizer || !organizerEventsListEl) return;
    if (!silent) {
      organizerEventsListEl.innerHTML = '<p class="text-muted small py-4 text-center">Carregando seus eventos...</p>';
      }

    try {
      const data = await apiRequest("/events/mine");
      const events = Array.isArray(data) ? data : (data.events || []);
      await loadSpotCounts(events.filter((ev) => String(ev.status || "").toUpperCase() === "APPROVED"));
      const signature = JSON.stringify([events, events.map((ev) => spotsTaken[ev.event_id])]);
      if (silent && signature === lastOrganizerSignature) return;
      lastOrganizerSignature = signature;
      renderOrganizerEvents(events);
    } catch (err) {
      organizerEventsListEl.innerHTML = `<p class="text-danger small py-4 text-center">Não foi possível carregar seus eventos: ${escapeHtml(err.message)}</p>`;
    }
  }

  function eventStatusLabel(status) {
    const labels = {
      PENDING: "Aguardando aprovação",
      APPROVED: "Aprovado",
      REJECTED: "Rejeitado",
      CANCELLED: "Cancelado"
    };
    return labels[String(status || "").toUpperCase()] || status || "Status não informado";
  }

  let organizerEvents = [];

  function organizerStatusOf(ev) {
    const st = String(ev.status || "").toUpperCase();
    if (st === "APPROVED" && isEventEnded(ev)) return "ENDED";
    return st;
  }

  const ORG_STATUS_INFO = {
    PENDING: { label: "Aguardando aprovação", badge: "badge-soft-amber" },
    APPROVED: { label: "Aprovado", badge: "badge-soft-green" },
    ENDED: { label: "Encerrado", badge: "badge bg-dark" },
    REJECTED: { label: "Rejeitado", badge: "badge-soft-red" },
    CANCELLED: { label: "Cancelado", badge: "badge bg-secondary" }
  };

  function renderOrganizerEvents(events) {
    if (!organizerEventsListEl) return;
    organizerEvents = events;

    if (!events.length) {
      organizerEventsListEl.innerHTML = `
        <div class="adm-ev-empty">
          <div class="big">🗓️</div>
          <p class="fw-semibold mb-1">Você ainda não cadastrou eventos.</p>
          <p class="text-muted small mb-0">Clique em "+ Novo Evento" para enviar a primeira atividade para aprovação.</p>
        </div>
      `;
      return;
    }

    const order = { APPROVED: 0, PENDING: 1, REJECTED: 2, ENDED: 3, CANCELLED: 4 };
    const sorted = [...events].sort((a, b) =>
      (order[organizerStatusOf(a)] - order[organizerStatusOf(b)]) ||
      (new Date(a.start_at) - new Date(b.start_at))
    );

    organizerEventsListEl.innerHTML = sorted.map((ev) => {
      const status = organizerStatusOf(ev);
      const info = ORG_STATUS_INFO[status] || { label: status, badge: "badge-soft-blue" };
      const { macroName, cleanTitle } = parseActivityMeta(ev);
      const { day, month } = dayMonth(ev.start_at);
      const id = escapeHtml(ev.event_id);
      const taken = spotsTaken[ev.event_id];

      let actions = "";
      if (status === "APPROVED") {
        actions = `
          <button type="button" class="btn-primary-clean btn-sm-clean" data-org-action="checkin" data-id="${id}">▦ Fazer check-in</button>
          <button type="button" class="btn-outline-clean btn-sm-clean" data-org-action="edit" data-id="${id}">✎ Editar</button>`;
      } else if (status === "ENDED") {
        actions = `<button type="button" class="btn-outline-clean btn-sm-clean" data-org-action="checkin" data-id="${id}">👥 Ver presenças</button>`;
      } else if (status === "PENDING") {
        actions = `<button type="button" class="btn-outline-clean btn-sm-clean" data-org-action="edit" data-id="${id}">✎ Editar</button>`;
      } else if (status === "REJECTED") {
        actions = `<button type="button" class="btn-primary-clean btn-sm-clean" data-org-action="edit" data-id="${id}">✎ Corrigir e reenviar</button>`;
      }

      return `
        <article class="adm-ev-card status-${status}">
          <div class="adm-ev-date">
            <span class="day">${day}</span>
            <span class="month">${escapeHtml(month)}</span>
          </div>
          <div class="adm-ev-body">
            <div class="adm-ev-tags">
              <span class="${info.badge}">${info.label}</span>
              <span class="badge-soft-blue">${escapeHtml(translateType(ev.event_type))}</span>
              ${macroName !== "Eventos Gerais — IFNMG" ? `<span class="adm-ev-macro">${escapeHtml(macroName)}</span>` : ""}
            </div>
            <h3 class="adm-ev-title">${escapeHtml(cleanTitle || "Evento sem título")}</h3>
            <p class="adm-ev-desc">${escapeHtml(ev.description || "Sem descrição.")}</p>
            <div class="adm-ev-meta">
              <span><span class="ico">🕒</span>${escapeHtml(hourRange(ev.start_at, ev.end_at))}</span>
              <span><span class="ico">🏫</span>Campus ${escapeHtml(ev.campus || "Januária")}</span>
              <span><span class="ico">📍</span>${escapeHtml(ev.location || "Local não informado")}</span>
              <span><span class="ico">👥</span>${taken !== undefined ? `${taken} de ${Number(ev.capacity) || 0} inscritos` : `${Number(ev.capacity) || 0} vagas`}</span>
              ${ev.speaker_name ? `<span><span class="ico">🎤</span>${escapeHtml(ev.speaker_name)}</span>` : ""}
            </div>
            ${status === "PENDING" ? '<div class="adm-ev-hint">O administrador ainda vai analisar este evento. Enquanto isso, ele não aparece para os participantes.</div>' : ""}
            ${(status === "REJECTED" || status === "CANCELLED") && ev.status_reason
              ? `<div class="adm-ev-reason"><strong>Motivo informado pelo administrador:</strong> ${escapeHtml(ev.status_reason)}</div>`
              : ""}
          </div>
          <div class="adm-ev-actions">${actions}</div>
        </article>
      `;
    }).join("");

    organizerEventsListEl.querySelectorAll("[data-org-action]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ev = organizerEvents.find((e) => e.event_id === btn.dataset.id);
        if (!ev) return;
        if (btn.dataset.orgAction === "edit") openEventForm(ev);
        if (btn.dataset.orgAction === "checkin") openCheckin(ev);
      });
    });
  }

  async function openCheckin(ev) {
    checkinEvent = ev;
    const { cleanTitle } = parseActivityMeta(ev);
    document.getElementById("org-events-view")?.classList.add("d-none");
    document.getElementById("org-checkin-view")?.classList.remove("d-none");
    document.getElementById("btn-novo-evento-org")?.classList.add("d-none");
    document.getElementById("checkin-event-title").textContent = cleanTitle || ev.title;
    document.getElementById("checkin-event-meta").textContent =
      `${formatDateBR(ev.start_at)} • Campus ${ev.campus || "Januária"} • ${ev.location || ""}`;
    updateGenericBack("tab-organizador");
    resetScanResult();
    clearScanFeedback();
    if (scanInputEl) scanInputEl.value = "";
    window.scrollTo({ top: 0, behavior: "smooth" });
    await loadCheckinParticipants();
  }

  async function closeCheckin() {
    await stopScanner();
    checkinEvent = null;
    document.getElementById("org-checkin-view")?.classList.add("d-none");
    document.getElementById("org-events-view")?.classList.remove("d-none");
    document.getElementById("btn-novo-evento-org")?.classList.remove("d-none");
    updateGenericBack("tab-organizador");
    if (window.location.search) window.history.replaceState({}, "", "app.html");
    await loadOrganizerEvents();
  }

  document.getElementById("btn-sair-checkin")?.addEventListener("click", () => closeCheckin());

  let lastCheckinSignature = "";

  async function loadCheckinParticipants(silent = false) {
    if (!checkinEvent || !organizerParticipantsListEl) return;
    if (!silent) {
      organizerParticipantsListEl.innerHTML = '<p class="text-muted small py-3 text-center">Carregando inscritos...</p>';
    }

    try {
      const data = await apiRequest(`/events/${encodeURIComponent(checkinEvent.event_id)}/registrations`);
      const regs = (Array.isArray(data) ? data : data.registrations || [])
        .filter((r) => String(r.status || "").toUpperCase() === "CONFIRMED");
      const signature = JSON.stringify(regs.map((r) => [r.registration_id, r.attendance_status]));
      if (silent && signature === lastCheckinSignature) return;
      lastCheckinSignature = signature;
      renderCheckinParticipants(regs);
    } catch (err) {
      organizerParticipantsListEl.innerHTML = `<p class="text-danger small py-3">Não foi possível carregar os inscritos: ${escapeHtml(err.message)}</p>`;
    }
  }

  function renderCheckinParticipants(regs) {
    const present = regs.filter((r) => String(r.attendance_status || "").toUpperCase() === "PRESENT").length;
    document.getElementById("checkin-present").textContent = String(present);
    document.getElementById("checkin-total").textContent = String(regs.length);
    const fill = document.getElementById("checkin-bar-fill");
    if (fill) fill.style.width = regs.length ? `${Math.round((present / regs.length) * 100)}%` : "0%";

    if (!regs.length) {
      organizerParticipantsListEl.innerHTML = '<p class="text-muted small py-3 text-center mb-0">Ainda não há inscritos neste evento.</p>';
      return;
    }

    const sorted = [...regs].sort((a, b) => (a.participant_name || "").localeCompare(b.participant_name || ""));
    organizerParticipantsListEl.innerHTML = `<ul class="checkin-list">${sorted.map((r) => {
      const name = r.participant_name || "Participante";
      const isHere = String(r.attendance_status || "").toUpperCase() === "PRESENT";
      return `
        <li class="${isHere ? "is-present" : ""}">
          <span class="adm-ev-avatar">${escapeHtml(name.charAt(0).toUpperCase())}</span>
          <span class="flex-fill text-truncate">
            <strong>${escapeHtml(name)}</strong><br/>
            <span class="text-muted small">${escapeHtml(r.participant_email || "")} • código ${escapeHtml(String(r.registration_id || "").slice(0, 8).toUpperCase())}</span>
          </span>
          ${isHere
            ? '<span class="badge-soft-green">✓ Presente</span>'
            : `<button type="button" class="btn-outline-clean btn-sm-clean" data-manual-confirm="${escapeHtml(r.registration_id)}" data-name="${escapeHtml(name)}">Confirmar manualmente</button>`}
        </li>
      `;
    }).join("")}</ul>`;

    organizerParticipantsListEl.querySelectorAll("[data-manual-confirm]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const answer = await askAdmin({
          icon: "✓",
          tone: "",
          title: "Confirmar presença sem QR Code?",
          text: "Use só se o participante estiver na sua frente e não conseguir mostrar o QR Code. Confira um documento com foto.",
          eventTitle: btn.dataset.name,
          confirmLabel: "Confirmar presença",
          confirmClass: "btn-success-clean"
        });
        if (!answer?.confirmed) return;
        btn.disabled = true;
        try {
          await apiRequest(`/registrations/${encodeURIComponent(btn.dataset.manualConfirm)}/qr/confirm`, {
            method: "POST",
            body: JSON.stringify({ event_id: checkinEvent?.event_id })
          });
          showFeedback("Presença confirmada.");
          await loadCheckinParticipants(true);
        } catch (err) {
          showFeedback(err.message, "danger");
          btn.disabled = false;
        }
      });
    });
  }

  document.getElementById("btn-atualizar-inscritos")?.addEventListener("click", () => loadCheckinParticipants());

  // =========================================================
  // LEITOR DE QR CODE (ORGANIZADOR)
  // O QR Code do participante é um link: app.html?checkin=<id da inscrição>.
  // =========================================================
  const scanFeedbackEl = document.getElementById("qr-scan-feedback");
  const scanResultEl = document.getElementById("qr-scan-result");
  const scanConfirmBtn = document.getElementById("btn-confirmar-presenca-qr");
  const scanStartBtn = document.getElementById("btn-iniciar-scanner");
  const scanStopBtn = document.getElementById("btn-parar-scanner");
  const scanWrapperEl = document.getElementById("qr-scanner-wrapper");
  const scanInputEl = document.getElementById("input-qr-uuid");
  const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  let scannedRegistrationId = null;
  let html5Scanner = null;
  let scannerLibraryPromise = null;

  function showScanFeedback(message, type = "danger") {
    if (!scanFeedbackEl) return;
    scanFeedbackEl.textContent = translateErrorMsg(message);
    scanFeedbackEl.className = `alert alert-${type} py-2 px-3 small mt-3 mb-0`;
  }

  function clearScanFeedback() {
    scanFeedbackEl?.classList.add("d-none");
    if (scanFeedbackEl) scanFeedbackEl.textContent = "";
  }

  function resetScanResult() {
    scannedRegistrationId = null;
    scanResultEl?.classList.add("d-none");
    scanConfirmBtn?.classList.remove("d-none");
    if (scanConfirmBtn) scanConfirmBtn.disabled = false;
  }

  // Aceita o link do QR Code ou só o código da inscrição.
  function extractRegistrationId(text) {
    const raw = String(text || "").trim();
    try {
      const fromLink = new URL(raw).searchParams.get("checkin");
      if (fromLink) return fromLink.trim();
    } catch {
      // Não era um link: segue com o texto como veio.
    }
    return raw;
  }

  function fillScanResult(data) {
    const reg = data.registration || {};
    const name = data.participant?.name || "Participante";
    const present = String(reg.attendance_status || "").toUpperCase() === "PRESENT";

    const photoBox = document.getElementById("scan-participant-photo");
    const photo = data.participant?.photo;
    document.getElementById("scan-participant-avatar").textContent = photo ? "" : name.charAt(0).toUpperCase();
    if (photoBox) {
      photoBox.style.backgroundImage = photo ? `url("${photo}")` : "";
      photoBox.classList.toggle("has-photo", Boolean(photo));
    }
    const hint = document.getElementById("scan-photo-hint");
    if (hint) {
      hint.textContent = photo
        ? "Confira se a pessoa na sua frente é a mesma da foto antes de confirmar. Se não for, clique em Recusar."
        : "Este participante não cadastrou foto. Peça um documento com foto antes de confirmar.";
    }
    document.getElementById("scan-participant-name").textContent = name;
    document.getElementById("scan-participant-email").textContent = data.participant?.email || "—";
    document.getElementById("scan-event-name").textContent = data.event?.name || "—";
    document.getElementById("scan-registration-status").textContent =
      String(reg.status || "").toUpperCase() === "CONFIRMED" ? "Confirmada" : (reg.status || "—");
    document.getElementById("scan-attendance-status").textContent = present ? "Presente" : "Aguardando confirmação";
    document.getElementById("scan-registration-badge").textContent = present ? "Presente" : "Confirmada";

    scannedRegistrationId = reg.registration_id || null;
    scanConfirmBtn?.classList.toggle("d-none", present);
    scanResultEl?.classList.remove("d-none");
  }

  async function lookupScannedRegistration(rawText) {
    let id = extractRegistrationId(rawText);
    resetScanResult();

    if (!UUID_PATTERN.test(id)) {
      const shortCode = id.replace(/^c[oó]d\.?:?/i, "").replace(/[^0-9a-f]/gi, "");
      if (shortCode.length < 8) {
        showScanFeedback("Este código não é de uma inscrição do EventHub. Use o QR Code ou as 8 letras que aparecem embaixo dele.");
        return;
      }
      try {
        const found = await apiRequest(`/registrations/lookup?code=${encodeURIComponent(shortCode)}`);
        id = found.registration_id;
      } catch (err) {
        showScanFeedback(err.message);
        return;
      }
    }

    clearScanFeedback();
    try {
      const eventParam = checkinEvent ? `?event_id=${encodeURIComponent(checkinEvent.event_id)}` : "";
      const data = await apiRequest(`/registrations/${encodeURIComponent(id)}/qr${eventParam}`);
      fillScanResult(data);
    } catch (err) {
      showScanFeedback(err.message);
    }
  }

  function loadScannerLibrary() {
    if (window.Html5Qrcode) return Promise.resolve(window.Html5Qrcode);
    if (scannerLibraryPromise) return scannerLibraryPromise;

    scannerLibraryPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://cdnjs.cloudflare.com/ajax/libs/html5-qrcode/2.3.8/html5-qrcode.min.js";
      script.onload = () => (window.Html5Qrcode
        ? resolve(window.Html5Qrcode)
        : reject(new Error("Leitor de QR Code indisponível.")));
      script.onerror = () => {
        scannerLibraryPromise = null;
        reject(new Error("Não foi possível carregar o leitor (verifique a internet)."));
      };
      document.head.appendChild(script);
    });

    return scannerLibraryPromise;
  }

  async function stopScanner() {
    try {
      if (html5Scanner) {
        await html5Scanner.stop();
        html5Scanner.clear();
      }
    } catch {
      // A câmera já estava parada.
    }
    html5Scanner = null;
    scanWrapperEl?.classList.add("d-none");
    scanStartBtn?.classList.remove("d-none");
    scanStopBtn?.classList.add("d-none");
  }

  async function startScanner() {
    clearScanFeedback();
    try {
      const Html5Qrcode = await loadScannerLibrary();
      scanWrapperEl?.classList.remove("d-none");
      scanStartBtn?.classList.add("d-none");
      scanStopBtn?.classList.remove("d-none");

      html5Scanner = new Html5Qrcode("qr-reader");
      await html5Scanner.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        async (decodedText) => {
          await stopScanner();
          await lookupScannedRegistration(decodedText);
        },
        () => {}
      );
    } catch (err) {
      await stopScanner();
      showScanFeedback(`Não foi possível abrir a câmera: ${err?.message || err}. Você pode colar o link ou o código no campo abaixo.`);
    }
  }

  scanStartBtn?.addEventListener("click", startScanner);
  scanStopBtn?.addEventListener("click", stopScanner);

  document.getElementById("form-validar-qr-manual")?.addEventListener("submit", (e) => {
    e.preventDefault();
    lookupScannedRegistration(scanInputEl?.value);
  });

  scanConfirmBtn?.addEventListener("click", async () => {
    if (!scannedRegistrationId) return;
    scanConfirmBtn.disabled = true;
    try {
      await apiRequest(`/registrations/${encodeURIComponent(scannedRegistrationId)}/qr/confirm`, {
        method: "POST",
        body: JSON.stringify({ event_id: checkinEvent?.event_id })
      });
      document.getElementById("scan-attendance-status").textContent = "Presente";
      document.getElementById("scan-registration-badge").textContent = "Presente";
      scanConfirmBtn.classList.add("d-none");
      showScanFeedback("Presença confirmada com sucesso!", "success");
      if (scanInputEl) scanInputEl.value = "";
      await loadCheckinParticipants(true);
    } catch (err) {
      showScanFeedback(err.message);
      scanConfirmBtn.disabled = false;
    }
  });

  document.getElementById("btn-limpar-leitura-qr")?.addEventListener("click", () => {
    resetScanResult();
    clearScanFeedback();
    if (scanInputEl) scanInputEl.value = "";
    if (window.location.search) window.history.replaceState({}, "", "app.html");
  });

  // Chegou por um link de QR Code (por exemplo, lido com a câmera do celular).
  async function openCheckinFromLink() {
    const checkinId = new URLSearchParams(window.location.search).get("checkin");
    if (!checkinId) return;

    if (!isOrganizer) {
      showFeedback(
        isParticipant
          ? "Este QR Code deve ser lido pelo organizador do evento. Mostre-o a ele."
          : "Somente o organizador do evento valida a presença.",
        "danger"
      );
      return;
    }

    switchTab("tab-organizador");
    await loadOrganizerEvents();

    try {
      const data = await apiRequest(`/registrations/${encodeURIComponent(checkinId)}/qr`);
      const ev = organizerEvents.find((e) => e.event_id === data.event?.event_id);
      if (ev) await openCheckin(ev);
      if (scanInputEl) scanInputEl.value = checkinId;
      fillScanResult(data);
    } catch (err) {
      showFeedback(err.message, "danger");
    }
  }

  // Buscar eventos que aguardam aprovação do administrador.
  let adminEvents = [];
  let adminFilter = "PENDING";
  let adminSearch = "";
  let showArchived = false;
  const ARCHIVABLE = ["ENDED", "REJECTED", "CANCELLED"];
  const archivedToggleEl = document.getElementById("adm-ev-archived-toggle");

  function adminStatusOf(ev) {
    const st = String(ev.status || "").toUpperCase();
    if (st === "APPROVED" && ev.end_at && new Date(ev.end_at) < new Date()) return "ENDED";
    return st;
  }

  const ADMIN_STATUS_INFO = {
    PENDING: { label: "Aguardando aprovação", badge: "badge-soft-amber" },
    APPROVED: { label: "Aprovado", badge: "badge-soft-green" },
    ENDED: { label: "Encerrado", badge: "badge bg-dark" },
    REJECTED: { label: "Rejeitado", badge: "badge-soft-red" },
    CANCELLED: { label: "Cancelado", badge: "badge bg-secondary" }
  };

  const ADMIN_EMPTY_TEXT = {
    PENDING: ["🎉", "Nenhum evento esperando aprovação.", "Quando um organizador enviar um evento, ele aparece aqui."],
    APPROVED: ["📅", "Nenhum evento aprovado para os próximos dias.", "Os eventos que você aprovar aparecem aqui até acontecerem."],
    ENDED: ["🏁", "Nenhum evento encerrado.", "Quando passar a data de um evento aprovado, ele vem para cá."],
    REJECTED: ["📭", "Nenhum evento rejeitado.", "Os eventos rejeitados ficam guardados aqui com o motivo."],
    CANCELLED: ["📭", "Nenhum evento cancelado.", "Se você cancelar um evento aprovado, ele aparece aqui."]
  };

  function setAdminFilter(status) {
    adminFilter = status;
    showArchived = false;
    document.querySelectorAll(".adm-ev-tab[data-status]").forEach((tab) => {
      tab.classList.toggle("active", tab.dataset.status === status);
    });
  }

  document.querySelectorAll(".adm-ev-tab[data-status]").forEach((tab) => {
    tab.addEventListener("click", () => {
      setAdminFilter(tab.dataset.status);
      renderAdminEvents();
    });
  });

  document.getElementById("adm-ev-search")?.addEventListener("input", (e) => {
    adminSearch = e.target.value.trim().toLowerCase();
    renderAdminEvents();
  });

  function updateAdminCounts() {
    const counts = { PENDING: 0, APPROVED: 0, ENDED: 0, REJECTED: 0, CANCELLED: 0 };
    adminEvents.forEach((ev) => {
      const st = adminStatusOf(ev);
      if (ev.archived) return;
      if (st in counts) counts[st] += 1;
    });

    document.querySelectorAll("[data-count]").forEach((el) => {
      el.textContent = String(counts[el.dataset.count] || 0);
    });

    const totalEl = document.getElementById("admin-total-events");
    const published = adminEvents.filter((ev) => String(ev.status || "").toUpperCase() === "APPROVED").length;
    if (totalEl) totalEl.textContent = String(published);

    const pendingEl = document.getElementById("admin-pending-events");
    if (pendingEl) pendingEl.textContent = String(counts.PENDING);

    const navBadge = document.getElementById("nav-pending-badge");
    if (navBadge) {
      navBadge.textContent = String(counts.PENDING);
      navBadge.classList.toggle("d-none", counts.PENDING === 0);
    }
  }

  let speakerCertificates = [];

  async function fetchAdminEvents() {
    const data = await apiRequest("/events/all");
    adminEvents = Array.isArray(data) ? data : data.events || [];
    try {
      const certs = await apiRequest("/certificates/speakers");
      speakerCertificates = Array.isArray(certs) ? certs : [];
    } catch (_) {
      speakerCertificates = [];
    }
    await loadSpotCounts(adminEvents.filter((ev) => String(ev.status || "").toUpperCase() === "APPROVED"));
    updateAdminCounts();
    return adminEvents;
  }

  async function refreshAdminCounters() {
    if (!isAdmin) return;
    refreshRequestsBadge();
    try {
      await fetchAdminEvents();
    } catch (_) {
      ["admin-total-events", "admin-pending-events"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.textContent = "—";
      });
    }
  }

  async function loadAdminEvents() {
    if (!isAdmin || !pendingEventsListEl) return;

    pendingEventsListEl.innerHTML =
      '<p class="text-muted small py-4 text-center">Carregando eventos...</p>';

    try {
      await fetchAdminEvents();
      renderAdminEvents();
    } catch (err) {
      pendingEventsListEl.innerHTML = `
        <div class="adm-ev-empty">
          <div class="big">⚠️</div>
          <p class="fw-semibold mb-1">Não foi possível carregar os eventos.</p>
          <p class="text-muted small mb-0">${escapeHtml(err.message)}</p>
        </div>
      `;
    }
  }

  function dateParts(isoStr) {
    const d = new Date(isoStr);
    if (!isoStr || isNaN(d.getTime())) return { day: "--", month: "---" };
    return {
      day: String(d.getDate()).padStart(2, "0"),
      month: d.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "")
    };
  }

  function timeRange(startIso, endIso) {
    const opts = { hour: "2-digit", minute: "2-digit" };
    const s = new Date(startIso);
    const e = new Date(endIso);
    if (isNaN(s.getTime())) return "Horário a definir";
    const start = s.toLocaleTimeString("pt-BR", opts);
    const end = isNaN(e.getTime()) ? "" : ` às ${e.toLocaleTimeString("pt-BR", opts)}`;
    return `${start}${end}`;
  }

  function adminActionsHtml(ev, status) {
    const id = escapeHtml(ev.event_id);
    if (status === "PENDING") {
      return `
        <button type="button" class="btn-success-clean btn-sm-clean" data-action="approve" data-id="${id}">✓ Aprovar</button>
        <button type="button" class="btn-outline-danger-clean btn-sm-clean" data-action="reject" data-id="${id}">✕ Rejeitar</button>
      `;
    }
    if (ev.archived) {
      return `
        <button type="button" class="btn-outline-clean btn-sm-clean" data-action="unarchive" data-id="${id}">↩ Restaurar na lista</button>
      `;
    }
    if (status === "APPROVED") {
      return `
        <button type="button" class="btn-outline-clean btn-sm-clean" data-action="participants" data-id="${id}">👥 Ver inscritos</button>
        <button type="button" class="btn-outline-danger-clean btn-sm-clean" data-action="cancel" data-id="${id}">Cancelar evento</button>
      `;
    }
    if (status === "ENDED") {
      const speakerCert = speakerCertificates.find((c) => c.event_id === ev.event_id);
      const speakerButton = !ev.speaker_name
        ? '<span class="small text-muted text-center">Sem palestrante informado</span>'
        : speakerCert
          ? `<button type="button" class="btn-outline-clean btn-sm-clean" data-action="speaker-view" data-id="${id}">🎓 Certificado do palestrante</button>`
          : `<button type="button" class="btn-primary-clean btn-sm-clean" data-action="speaker-issue" data-id="${id}">🎤 Emitir certificado do palestrante</button>`;
      return `
        <button type="button" class="btn-outline-clean btn-sm-clean" data-action="participants" data-id="${id}">👥 Inscritos e presenças</button>
        ${speakerButton}
      `;
    }
    if (status === "REJECTED") {
      return `
        <button type="button" class="btn-outline-clean btn-sm-clean" data-action="approve" data-id="${id}">Reconsiderar e aprovar</button>
      `;
    }
    return "";
  }

  function renderAdminEvents() {
    if (!pendingEventsListEl) return;

    const inTab = adminEvents.filter((ev) => adminStatusOf(ev) === adminFilter);
    const archivedCount = inTab.filter((ev) => ev.archived).length;

    if (archivedToggleEl) {
      const canToggle = ARCHIVABLE.includes(adminFilter) && archivedCount > 0;
      archivedToggleEl.classList.toggle("d-none", !canToggle);
      archivedToggleEl.textContent = showArchived
        ? "Esconder arquivados"
        : `Ver arquivados (${archivedCount})`;
    }

    const list = inTab.filter((ev) => {
      if (ev.archived && !showArchived) return false;
      if (!adminSearch) return true;
      return [ev.title, ev.location, ev.description]
        .join(" ")
        .toLowerCase()
        .includes(adminSearch);
    });

    if (!list.length) {
      const [icon, title, desc] = adminSearch
        ? ["🔎", "Nenhum evento encontrado.", "Tente buscar por outro título ou local."]
        : ADMIN_EMPTY_TEXT[adminFilter];
      pendingEventsListEl.innerHTML = `
        <div class="adm-ev-empty">
          <div class="big">${icon}</div>
          <p class="fw-semibold mb-1">${title}</p>
          <p class="text-muted small mb-0">${desc}</p>
        </div>
      `;
      return;
    }

    pendingEventsListEl.innerHTML = list.map((ev) => {
      const status = adminStatusOf(ev);
      const info = ADMIN_STATUS_INFO[status] || { label: status, badge: "badge-soft-blue" };
      const { macroName, cleanTitle } = parseActivityMeta(ev);
      const { day, month } = dateParts(ev.start_at);
      const closable = ARCHIVABLE.includes(status) && !ev.archived;
      const reasonLabel = status === "REJECTED" ? "Motivo da rejeição" : "Motivo do cancelamento";

      return `
        <article class="adm-ev-card status-${status}${ev.archived ? " is-archived" : ""}" data-card-id="${escapeHtml(ev.event_id)}">
          ${closable ? `<button type="button" class="adm-ev-close" data-action="archive" data-id="${escapeHtml(ev.event_id)}" title="Tirar da lista (arquivar)" aria-label="Arquivar evento">✕</button>` : ""}
          <div class="adm-ev-date">
            <span class="day">${day}</span>
            <span class="month">${escapeHtml(month)}</span>
          </div>

          <div class="adm-ev-body">
            <div class="adm-ev-tags">
              <span class="${info.badge}">${info.label}</span>
              ${ev.archived ? '<span class="badge bg-light text-secondary border">Arquivado</span>' : ""}
              <span class="badge-soft-blue">${escapeHtml(translateType(ev.event_type))}</span>
              ${macroName !== "Eventos Gerais — IFNMG" ? `<span class="adm-ev-macro">${escapeHtml(macroName)}</span>` : ""}
            </div>
            <h3 class="adm-ev-title">${escapeHtml(cleanTitle || "Evento sem título")}</h3>
            <p class="adm-ev-desc">${escapeHtml(ev.description || "Sem descrição.")}</p>
            <div class="adm-ev-meta">
              <span><span class="ico">🕒</span>${escapeHtml(timeRange(ev.start_at, ev.end_at))}</span>
              <span><span class="ico">🏫</span>Campus ${escapeHtml(ev.campus || "Januária")}</span>
              <span><span class="ico">📍</span>${escapeHtml(ev.location || "Local não informado")}</span>
              ${ev.speaker_name ? `<span><span class="ico">🎤</span>${escapeHtml(ev.speaker_name)}</span>` : ""}
              <span><span class="ico">👥</span>${ev.event_id in spotsTaken ? `${spotsTaken[ev.event_id]} de ${Number(ev.capacity) || 0} inscritos` : `${Number(ev.capacity) || 0} vagas`}</span>
            </div>
            ${(status === "REJECTED" || status === "CANCELLED") && ev.status_reason
              ? `<div class="adm-ev-reason"><strong>${reasonLabel}:</strong> ${escapeHtml(ev.status_reason)}</div>`
              : ""}
          </div>

          <div class="adm-ev-actions">${adminActionsHtml(ev, status)}</div>
        </article>
      `;
    }).join("");

    pendingEventsListEl.querySelectorAll("[data-action]").forEach((btn) => {
      btn.addEventListener("click", () => handleAdminAction(btn));
    });
  }

  const modalEl = document.getElementById("adm-modal");
  const modalIconEl = document.getElementById("adm-modal-icon");
  const modalTitleEl = document.getElementById("adm-modal-title");
  const modalTextEl = document.getElementById("adm-modal-text");
  const modalEventEl = document.getElementById("adm-modal-event");
  const modalReasonWrapEl = document.getElementById("adm-modal-reason-wrap");
  const modalReasonLabelEl = document.getElementById("adm-modal-reason-label");
  const modalReasonEl = document.getElementById("adm-modal-reason");
  const modalReasonErrorEl = document.getElementById("adm-modal-reason-error");
  const modalConfirmEl = document.getElementById("adm-modal-confirm");
  const modalCancelEl = document.getElementById("adm-modal-cancel");

  modalReasonEl?.addEventListener("input", () => {
    if (modalReasonEl.value.trim()) modalReasonErrorEl.classList.add("d-none");
  });

  function askAdmin({ icon, tone, title, text, eventTitle, reason, confirmLabel, confirmClass }) {
    return new Promise((resolve) => {
      modalIconEl.textContent = icon;
      modalIconEl.className = `adm-modal-icon ${tone || ""}`;
      modalTitleEl.textContent = title;
      modalTextEl.textContent = text;
      modalEventEl.textContent = eventTitle;

      modalReasonWrapEl.classList.toggle("d-none", !reason);
      modalReasonErrorEl.classList.add("d-none");
      modalReasonEl.value = "";
      if (reason) {
        modalReasonLabelEl.textContent = reason.label;
        modalReasonEl.placeholder = reason.placeholder || "";
      }

      modalConfirmEl.textContent = confirmLabel;
      modalConfirmEl.className = confirmClass;
      modalEl.classList.remove("d-none");
      (reason ? modalReasonEl : modalConfirmEl).focus();

      function close(result) {
        modalEl.classList.add("d-none");
        modalConfirmEl.removeEventListener("click", onConfirm);
        modalCancelEl.removeEventListener("click", onCancel);
        modalEl.removeEventListener("click", onBackdrop);
        document.removeEventListener("keydown", onKey);
        resolve(result);
      }

      function onConfirm() {
        const value = modalReasonEl.value.trim();
        if (reason?.required && !value) {
          modalReasonErrorEl.classList.remove("d-none");
          modalReasonEl.focus();
          return;
        }
        close({ confirmed: true, reason: value });
      }

      function onCancel() {
        close({ confirmed: false });
      }

      function onBackdrop(e) {
        if (e.target === modalEl) close({ confirmed: false });
      }

      function onKey(e) {
        if (e.key === "Escape") close({ confirmed: false });
      }

      modalConfirmEl.addEventListener("click", onConfirm);
      modalCancelEl.addEventListener("click", onCancel);
      modalEl.addEventListener("click", onBackdrop);
      document.addEventListener("keydown", onKey);
    });
  }

  async function handleAdminAction(btn) {
    const ev = adminEvents.find((e) => e.event_id === btn.dataset.id);
    if (!ev) return;

    const action = btn.dataset.action;
    const eventTitle = parseActivityMeta(ev).cleanTitle || ev.title;

    if (action === "participants") {
      await toggleAdminParticipants(ev, btn);
      return;
    }

    if (action === "speaker-view") {
      const cert = speakerCertificates.find((c) => c.event_id === ev.event_id);
      if (cert) openCertificateObject(cert);
      return;
    }

    if (action === "speaker-issue") {
      const confirmSpeaker = await askAdmin({
        icon: "🎤",
        tone: "",
        title: "Emitir certificado do palestrante?",
        text: `O certificado sai no nome de ${ev.speaker_name}${ev.speaker_email ? ` (${ev.speaker_email})` : ""}, com a carga horária da atividade.`,
        eventTitle,
        confirmLabel: "Emitir certificado",
        confirmClass: "btn-primary-clean"
      });
      if (!confirmSpeaker?.confirmed) return;
      btn.disabled = true;
      try {
        const cert = await apiRequest("/certificates/speaker", {
          method: "POST",
          body: JSON.stringify({ event_id: ev.event_id })
        });
        showFeedback(cert.has_account
          ? "Certificado emitido! Ele já aparece em Certificados na conta do palestrante."
          : "Certificado emitido! O palestrante não tem conta no EventHub: use Imprimir / Salvar PDF e envie para ele.");
        await fetchAdminEvents();
        renderAdminEvents();
        openCertificateObject(cert);
      } catch (err) {
        showFeedback(err.message, "danger");
        btn.disabled = false;
      }
      return;
    }

    if (action === "archive" || action === "unarchive") {
      await setArchived(ev, action === "archive", btn);
      return;
    }

    let answer;
    let request;

    if (action === "approve") {
      answer = await askAdmin({
        icon: "✓",
        tone: "",
        title: "Aprovar evento?",
        text: "O evento será publicado na vitrine e os participantes poderão se inscrever.",
        eventTitle,
        confirmLabel: "Aprovar evento",
        confirmClass: "btn-success-clean"
      });
      request = () => apiRequest(`/events/${encodeURIComponent(ev.event_id)}/approve`, { method: "PATCH" });
    }

    if (action === "reject") {
      answer = await askAdmin({
        icon: "✕",
        tone: "danger",
        title: "Rejeitar evento?",
        text: "O organizador verá que o evento foi rejeitado. Explique o motivo para ele poder corrigir.",
        eventTitle,
        reason: {
          label: "Motivo da rejeição (opcional)",
          placeholder: "Ex.: faltou informar o público-alvo e a carga horária.",
          required: false
        },
        confirmLabel: "Rejeitar evento",
        confirmClass: "btn-danger-clean"
      });
      request = (reason) => apiRequest(`/events/${encodeURIComponent(ev.event_id)}/reject`, {
        method: "PATCH",
        body: JSON.stringify({ reason })
      });
    }

    if (action === "cancel") {
      answer = await askAdmin({
        icon: "!",
        tone: "warning",
        title: "Cancelar este evento?",
        text: "O evento sai da vitrine, ninguém mais consegue se inscrever e todos os inscritos recebem um aviso com o motivo.",
        eventTitle,
        reason: {
          label: "Motivo do cancelamento",
          placeholder: "Ex.: o palestrante não poderá comparecer.",
          required: true
        },
        confirmLabel: "Cancelar evento",
        confirmClass: "btn-danger-clean"
      });
      request = (reason) => apiRequest(`/events/${encodeURIComponent(ev.event_id)}/cancel`, {
        method: "PATCH",
        body: JSON.stringify({ reason })
      });
    }

    if (!answer?.confirmed) return;

    btn.disabled = true;

    try {
      const result = await request(answer.reason);

      if (action === "approve") {
        showFeedback("Evento aprovado! Ele já aparece na vitrine.");
      } else if (action === "reject") {
        showFeedback("Evento rejeitado. O organizador verá o motivo no painel dele.", "info");
      } else {
        const total = result?.participants_total;
        const sent = result?.participants_notified || 0;
        showFeedback(
          total === null || total === undefined
            ? "Evento cancelado, mas não foi possível avisar os inscritos agora."
            : total === 0
              ? "Evento cancelado. Não havia inscritos para avisar."
              : `Evento cancelado. ${sent} de ${total} inscrito(s) foram avisados.`,
          "info"
        );
      }

      await fetchAdminEvents();
      renderAdminEvents();

      try {
        const evData = await apiRequest("/events");
        allActivities = Array.isArray(evData) ? evData : evData.events || [];
      } catch (_) {}
    } catch (err) {
      showFeedback(err.message, "danger");
      btn.disabled = false;
    }
  }

  async function setArchived(ev, archived, btn, fromUndo = false) {
    if (btn) btn.disabled = true;
    try {
      await apiRequest(`/events/${encodeURIComponent(ev.event_id)}/archive`, {
        method: "PATCH",
        body: JSON.stringify({ archived })
      });
      await fetchAdminEvents();
      renderAdminEvents();

      if (fromUndo) {
        showFeedback("Pronto, o evento voltou para a lista.", "info");
      } else if (archived) {
        showFeedback("Evento tirado da lista. Ele continua guardado em \"Ver arquivados\".", "info", () => setArchived(ev, false, null, true));
      } else {
        showFeedback("Evento restaurado na lista.", "info");
      }
    } catch (err) {
      showFeedback(err.message, "danger");
      if (btn) btn.disabled = false;
    }
  }

  archivedToggleEl?.addEventListener("click", () => {
    showArchived = !showArchived;
    renderAdminEvents();
  });

  async function toggleAdminParticipants(ev, btn) {
    const card = btn.closest(".adm-ev-card");
    if (!btn.dataset.label) btn.dataset.label = btn.textContent.trim();
    const existing = card.querySelector(".adm-ev-participants");
    if (existing) {
      existing.remove();
      btn.textContent = btn.dataset.label;
      return;
    }

    const box = document.createElement("div");
    box.className = "adm-ev-participants";
    box.innerHTML = '<p class="text-muted small mb-0">Carregando inscritos...</p>';
    card.appendChild(box);
    btn.textContent = "Fechar inscritos";

    try {
      const data = await apiRequest(`/events/${encodeURIComponent(ev.event_id)}/registrations`);
      const regs = (Array.isArray(data) ? data : data.registrations || [])
        .filter((r) => String(r.status || "").toUpperCase() === "CONFIRMED");

      if (!regs.length) {
        box.innerHTML = '<p class="text-muted small mb-0">Ainda não há inscritos neste evento.</p>';
        return;
      }

      const present = regs.filter((r) => String(r.attendance_status || "").toUpperCase() === "PRESENT").length;

      box.innerHTML = `
        <p class="small fw-semibold mb-2">${regs.length} inscrito(s) • ${present} presença(s) confirmada(s)</p>
        <ul>
          ${regs.map((r) => {
            const name = r.participant_name || "Participante";
            const isPresent = String(r.attendance_status || "").toUpperCase() === "PRESENT";
            return `
              <li>
                <span class="adm-ev-avatar">${escapeHtml(name.charAt(0).toUpperCase())}</span>
                <span class="flex-fill text-truncate">
                  <strong>${escapeHtml(name)}</strong><br/>
                  <span class="text-muted">${escapeHtml(r.participant_email || "")}</span>
                </span>
                <span class="${isPresent ? "badge-soft-green" : "badge-soft-blue"}">${isPresent ? "Presente" : "Inscrito"}</span>
              </li>
            `;
          }).join("")}
        </ul>
      `;
    } catch (err) {
      box.innerHTML = `<p class="text-danger small mb-0">Não foi possível carregar os inscritos: ${escapeHtml(err.message)}</p>`;
    }
  }

  let usersCache = [];
  let usrFilter = "ALL";
  let usrSearch = "";
  const ROLE_LABELS = { ADMIN: "Administrador", ORGANIZER: "Organizador", PARTICIPANT: "Participante" };

  async function refreshRequestsBadge() {
    if (!isAdmin) return;
    try {
      const pending = await apiRequest("/auth/users?request=PENDING");
      const badge = document.getElementById("nav-requests-badge");
      if (badge) {
        badge.textContent = String(pending.length);
        badge.classList.toggle("d-none", pending.length === 0);
      }
    } catch (_) {}
  }

  async function loadUsers(silent = false) {
    const listEl = document.getElementById("users-list");
    if (!listEl) return;
    if (!silent) listEl.innerHTML = '<p class="text-muted small py-4 text-center">Carregando usuários...</p>';
    try {
      const data = await apiRequest("/auth/users");
      const signature = JSON.stringify(data);
      if (silent && signature === JSON.stringify(usersCache)) return;
      usersCache = Array.isArray(data) ? data : [];
      renderUsers();
      refreshRequestsBadge();
    } catch (err) {
      listEl.innerHTML = `<div class="adm-ev-empty"><div class="big">⚠️</div><p class="fw-semibold mb-1">Não foi possível carregar os usuários.</p><p class="text-muted small mb-0">${escapeHtml(err.message)}</p></div>`;
    }
  }

  document.querySelectorAll(".usr-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      usrFilter = tab.dataset.usrFilter;
      document.querySelectorAll(".usr-tab").forEach((t) => t.classList.toggle("active", t === tab));
      renderUsers();
    });
  });

  document.getElementById("usr-search")?.addEventListener("input", (e) => {
    usrSearch = e.target.value.trim().toLowerCase();
    renderUsers();
  });

  document.getElementById("btn-novo-organizador")?.addEventListener("click", () => openTab("tab-cadastrar-organizador"));

  function renderUsers() {
    const listEl = document.getElementById("users-list");
    if (!listEl) return;

    const counts = { ALL: usersCache.length, REQUESTS: 0, PARTICIPANT: 0, ORGANIZER: 0, ADMIN: 0 };
    usersCache.forEach((u) => {
      if (u.role in counts) counts[u.role] += 1;
      if (u.organizer_request_status === "PENDING") counts.REQUESTS += 1;
    });
    document.querySelectorAll("[data-usr-count]").forEach((el) => {
      el.textContent = String(counts[el.dataset.usrCount] || 0);
    });

    const list = usersCache.filter((u) => {
      if (usrFilter === "REQUESTS" && u.organizer_request_status !== "PENDING") return false;
      if (["PARTICIPANT", "ORGANIZER", "ADMIN"].includes(usrFilter) && u.role !== usrFilter) return false;
      if (!usrSearch) return true;
      return `${u.name} ${u.email}`.toLowerCase().includes(usrSearch);
    });

    if (!list.length) {
      listEl.innerHTML = `<div class="adm-ev-empty"><div class="big">${usrFilter === "REQUESTS" ? "📭" : "🔎"}</div><p class="fw-semibold mb-1">${usrFilter === "REQUESTS" ? "Nenhum pedido para ser organizador." : "Nenhum usuário encontrado."}</p></div>`;
      return;
    }

    listEl.innerHTML = list.map((u) => {
      const isMe = u.user_id === user.user_id || u.email === user.email;
      const pending = u.organizer_request_status === "PENDING";
      const id = escapeHtml(u.user_id);
      return `
        <article class="usr-card ${u.is_active ? "" : "is-inactive"}">
          <span class="usr-avatar">${escapeHtml((u.name || "?").charAt(0).toUpperCase())}</span>
          <div class="usr-body">
            <div class="adm-ev-tags">
              <span class="${u.role === "ADMIN" ? "badge bg-dark" : u.role === "ORGANIZER" ? "badge-soft-amber" : "badge-soft-blue"}">${ROLE_LABELS[u.role] || u.role}</span>
              ${u.is_active ? "" : '<span class="badge bg-secondary">Desativado</span>'}
              ${pending ? '<span class="badge-soft-red">Pediu para ser organizador</span>' : ""}
              ${u.has_photo ? '<span class="small text-muted">📷 com foto</span>' : ""}
              ${isMe ? '<span class="small text-muted">(você)</span>' : ""}
            </div>
            <div class="fw-bold">${escapeHtml(u.name)}</div>
            <div class="small text-muted">${escapeHtml(u.email)}</div>
            ${pending ? `<div class="usr-request"><strong>Motivo do pedido:</strong> ${escapeHtml(u.organizer_request_reason || "—")} <span class="text-muted">• ${escapeHtml(formatDateBR(u.organizer_request_at))}</span></div>` : ""}
          </div>
          <div class="adm-ev-actions">
            ${isMe ? "" : pending ? `
              <button type="button" class="btn-success-clean btn-sm-clean" data-usr-action="approve-request" data-id="${id}">✓ Aprovar como organizador</button>
              <button type="button" class="btn-outline-danger-clean btn-sm-clean" data-usr-action="reject-request" data-id="${id}">✕ Recusar pedido</button>
            ` : `
              <select class="form-control-clean usr-role-select" data-usr-role="${id}">
                ${["PARTICIPANT", "ORGANIZER", "ADMIN"].map((r) => `<option value="${r}" ${r === u.role ? "selected" : ""}>${ROLE_LABELS[r]}</option>`).join("")}
              </select>
              <button type="button" class="${u.is_active ? "btn-outline-danger-clean" : "btn-outline-clean"} btn-sm-clean" data-usr-action="${u.is_active ? "deactivate" : "activate"}" data-id="${id}">${u.is_active ? "Desativar conta" : "Reativar conta"}</button>
            `}
          </div>
        </article>
      `;
    }).join("");

    listEl.querySelectorAll("[data-usr-action]").forEach((btn) => {
      btn.addEventListener("click", () => handleUserAction(btn.dataset.usrAction, btn.dataset.id, btn));
    });
    listEl.querySelectorAll("[data-usr-role]").forEach((sel) => {
      sel.addEventListener("change", () => handleUserAction("role", sel.dataset.usrRole, sel, sel.value));
    });
  }

  async function handleUserAction(action, userId, control, value) {
    const target = usersCache.find((u) => u.user_id === userId);
    if (!target) return;

    const configs = {
      "approve-request": {
        icon: "✓", tone: "", title: "Aprovar como organizador?",
        text: "A conta passa a ser de organizador. A pessoa precisa sair e entrar de novo para ver as novas opções.",
        confirmLabel: "Aprovar", confirmClass: "btn-success-clean",
        request: () => apiRequest(`/auth/users/${encodeURIComponent(userId)}/organizer-request`, { method: "PATCH", body: JSON.stringify({ approve: true }) }),
        done: "Pedido aprovado. A pessoa agora é organizadora."
      },
      "reject-request": {
        icon: "✕", tone: "danger", title: "Recusar o pedido?",
        text: "A conta continua como participante. A pessoa pode enviar outro pedido depois.",
        confirmLabel: "Recusar pedido", confirmClass: "btn-danger-clean",
        request: () => apiRequest(`/auth/users/${encodeURIComponent(userId)}/organizer-request`, { method: "PATCH", body: JSON.stringify({ approve: false }) }),
        done: "Pedido recusado."
      },
      deactivate: {
        icon: "!", tone: "warning", title: "Desativar esta conta?",
        text: "A pessoa não consegue mais entrar no EventHub até você reativar a conta. Nada é apagado.",
        confirmLabel: "Desativar", confirmClass: "btn-danger-clean",
        request: () => apiRequest(`/auth/users/${encodeURIComponent(userId)}`, { method: "PATCH", body: JSON.stringify({ is_active: false }) }),
        done: "Conta desativada."
      },
      activate: {
        icon: "✓", tone: "", title: "Reativar esta conta?",
        text: "A pessoa volta a conseguir entrar no EventHub.",
        confirmLabel: "Reativar", confirmClass: "btn-success-clean",
        request: () => apiRequest(`/auth/users/${encodeURIComponent(userId)}`, { method: "PATCH", body: JSON.stringify({ is_active: true }) }),
        done: "Conta reativada."
      },
      role: {
        icon: "⇄", tone: "warning", title: `Mudar para ${ROLE_LABELS[value] || value}?`,
        text: "O tipo de acesso muda na hora. A pessoa precisa sair e entrar de novo para ver as novas opções.",
        confirmLabel: "Mudar acesso", confirmClass: "btn-primary-clean",
        request: () => apiRequest(`/auth/users/${encodeURIComponent(userId)}`, { method: "PATCH", body: JSON.stringify({ role: value }) }),
        done: "Tipo de acesso alterado."
      }
    };

    const cfg = configs[action];
    if (!cfg) return;
    const answer = await askAdmin({ ...cfg, eventTitle: `${target.name} — ${target.email}` });
    if (!answer?.confirmed) {
      if (action === "role") control.value = target.role;
      return;
    }

    control.disabled = true;
    try {
      await cfg.request();
      showFeedback(cfg.done);
      await loadUsers(true);
    } catch (err) {
      showFeedback(err.message, "danger");
      control.disabled = false;
      if (action === "role") control.value = target.role;
    }
  }

  const IFNMG_CAMPI = ["Almenara", "Araçuaí", "Arinos", "Diamantina", "Janaúba", "Januária", "Montes Claros", "Pirapora", "Porteirinha", "Salinas", "Teófilo Otoni"];
  let reportData = null;

  const repCampusEl = document.getElementById("rep-campus");
  if (repCampusEl && repCampusEl.options.length === 1) {
    IFNMG_CAMPI.forEach((c) => repCampusEl.insertAdjacentHTML("beforeend", `<option value="${c}">Campus ${c}</option>`));
  }
  repCampusEl?.addEventListener("change", () => renderReports());

  async function loadReports(silent = false) {
    const body = document.getElementById("reports-body");
    if (!body) return;
    if (!silent) body.innerHTML = '<p class="text-muted small py-4 text-center">Carregando relatórios...</p>';
    try {
      const [events, stats] = await Promise.all([apiRequest("/events/all"), apiRequest("/registrations/stats")]);
      const next = { events: Array.isArray(events) ? events : [], stats };
      if (silent && reportData && JSON.stringify(next) === JSON.stringify(reportData)) return;
      reportData = next;
      renderReports();
    } catch (err) {
      body.innerHTML = `<div class="adm-ev-empty"><div class="big">⚠️</div><p class="fw-semibold mb-1">Não foi possível carregar os relatórios.</p><p class="text-muted small mb-0">${escapeHtml(err.message)}</p></div>`;
    }
  }

  function barsHtml(rows, emptyText) {
    const max = Math.max(1, ...rows.map((r) => r.value));
    if (!rows.some((r) => r.value > 0)) return `<p class="small text-muted mb-0">${emptyText}</p>`;
    return `<div class="rep-bars">${rows.map((r) => `
      <div class="rep-bar-row" title="${escapeHtml(`${r.label}: ${r.value}${r.suffix || ""}`)}">
        <span class="rep-bar-label">${escapeHtml(r.label)}</span>
        <span class="rep-bar-track"><span class="rep-bar-fill" style="width:${Math.max(r.value > 0 ? 2 : 0, (r.value / max) * 100)}%"></span></span>
        <span class="rep-bar-value">${r.value}${r.suffix || ""}</span>
      </div>`).join("")}</div>`;
  }

  function renderReports() {
    const body = document.getElementById("reports-body");
    if (!body || !reportData) return;
    const campus = repCampusEl?.value || "";
    const events = reportData.events.filter((ev) => !campus || (ev.campus || "Januária") === campus);
    const byEvent = reportData.stats?.by_event || {};
    const statusOf = (ev) => adminStatusOf(ev);

    const published = events.filter((ev) => String(ev.status).toUpperCase() === "APPROVED");
    const ended = published.filter((ev) => statusOf(ev) === "ENDED");
    const sum = (list, key) => list.reduce((acc, ev) => acc + ((byEvent[ev.event_id] || {})[key] || 0), 0);
    const confirmed = sum(published, "confirmed");
    const presentEnded = sum(ended, "present");
    const confirmedEnded = sum(ended, "confirmed");
    const rate = confirmedEnded ? Math.round((presentEnded / confirmedEnded) * 100) : null;
    const capacity = published.reduce((acc, ev) => acc + (Number(ev.capacity) || 0), 0);

    const kpis = [
      ["Eventos publicados", published.length, `${ended.length} já encerrado(s)`],
      ["Aguardando aprovação", events.filter((ev) => statusOf(ev) === "PENDING").length, "enviados pelos organizadores"],
      ["Inscrições", confirmed, capacity ? `${Math.round((confirmed / capacity) * 100)}% das vagas ocupadas` : "nenhuma vaga ofertada"],
      ["Presenças confirmadas", sum(published, "present"), "pelo QR Code ou manualmente"],
      ["Comparecimento", rate === null ? "—" : `${rate}%`, "presentes ÷ inscritos nos eventos encerrados"],
      ["Participantes diferentes", campus ? "—" : (reportData.stats?.totals?.unique_participants ?? 0), campus ? "disponível só em \"Todos os campi\"" : "com pelo menos uma inscrição"]
    ];

    const statusRows = [
      ["Aguardando aprovação", "PENDING"], ["Aprovados (próximos)", "APPROVED"], ["Encerrados", "ENDED"],
      ["Rejeitados", "REJECTED"], ["Cancelados", "CANCELLED"]
    ].map(([label, key]) => ({ label, value: events.filter((ev) => statusOf(ev) === key).length }));

    const typeRows = ["LECTURE", "WORKSHOP", "COURSE", "ACADEMIC_WEEK", "OTHER"]
      .map((t) => ({ label: translateType(t), value: published.filter((ev) => ev.event_type === t).length }));

    const campusRows = IFNMG_CAMPI
      .map((c) => ({ label: c, value: published.filter((ev) => (ev.campus || "Januária") === c).length }))
      .filter((r) => r.value > 0)
      .sort((a, b) => b.value - a.value);

    const top = [...published]
      .map((ev) => ({ ev, n: (byEvent[ev.event_id] || {}).confirmed || 0, p: (byEvent[ev.event_id] || {}).present || 0 }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 8);

    body.innerHTML = `
      <div class="rep-kpis">
        ${kpis.map(([label, value, note]) => `
          <div class="stat-card rep-kpi">
            <div class="stat-number">${value}</div>
            <div class="fw-semibold small">${label}</div>
            <div class="small text-muted">${note}</div>
          </div>`).join("")}
      </div>

      <div class="rep-grid">
        <div class="admin-panel">
          <h3 class="rep-title">Eventos por situação</h3>
          ${barsHtml(statusRows, "Nenhum evento cadastrado.")}
        </div>
        <div class="admin-panel">
          <h3 class="rep-title">Eventos publicados por tipo</h3>
          ${barsHtml(typeRows, "Nenhum evento publicado.")}
        </div>
        ${campus ? "" : `
        <div class="admin-panel">
          <h3 class="rep-title">Eventos publicados por campus</h3>
          ${barsHtml(campusRows, "Nenhum evento publicado.")}
        </div>`}
      </div>

      <div class="admin-panel mt-3">
        <h3 class="rep-title">Eventos mais procurados</h3>
        ${top.length ? `
        <div class="table-responsive">
          <table class="rep-table">
            <thead><tr><th>Evento</th><th>Campus</th><th>Data</th><th>Ocupação</th><th class="text-end">Inscritos</th><th class="text-end">Presentes</th></tr></thead>
            <tbody>
              ${top.map(({ ev, n, p }) => {
                const cap = Number(ev.capacity) || 0;
                const pct = cap ? Math.round((n / cap) * 100) : 0;
                return `<tr>
                  <td><strong>${escapeHtml(parseActivityMeta(ev).cleanTitle || ev.title)}</strong><div class="small text-muted">${escapeHtml(translateType(ev.event_type))}${statusOf(ev) === "ENDED" ? " • encerrado" : ""}</div></td>
                  <td>${escapeHtml(ev.campus || "Januária")}</td>
                  <td>${escapeHtml(formatDateBR(ev.start_at))}</td>
                  <td><span class="rep-occ" title="${pct}% das vagas"><span style="width:${Math.min(100, pct)}%"></span></span> <span class="small">${pct}%</span></td>
                  <td class="text-end">${n} / ${cap}</td>
                  <td class="text-end">${p}</td>
                </tr>`;
              }).join("")}
            </tbody>
          </table>
        </div>` : '<p class="small text-muted mb-0">Nenhum evento publicado ainda.</p>'}
      </div>
    `;
  }

  async function loadProfileExtras() {
    let me;
    try {
      me = await apiRequest("/auth/me");
    } catch (_) {
      return;
    }
    renderProfilePhoto(me.photo);
    renderOrganizerRequest(me);
  }

  function renderProfilePhoto(photo) {
    const box = document.getElementById("perfil-foto");
    const letter = document.getElementById("perfil-foto-letra");
    if (!box) return;
    box.style.backgroundImage = photo ? `url("${photo}")` : "";
    box.classList.toggle("has-photo", Boolean(photo));
    if (letter) letter.textContent = photo ? "" : (user.name || "?").charAt(0).toUpperCase();
    document.getElementById("btn-remover-foto")?.classList.toggle("d-none", !photo);
  }

  function resizeImage(file, maxSize = 320) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Não foi possível ler a imagem."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Este arquivo não é uma imagem válida."));
        img.onload = () => {
          const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL("image/jpeg", 0.85));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  document.getElementById("perfil-foto-input")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const photo = await resizeImage(file);
      const me = await apiRequest("/auth/me/photo", { method: "PUT", body: JSON.stringify({ photo }) });
      renderProfilePhoto(me.photo);
      showFeedback("Foto atualizada! O organizador vai ver essa foto no check-in.");
    } catch (err) {
      showFeedback(err.message, "danger");
    }
  });

  document.getElementById("btn-remover-foto")?.addEventListener("click", async () => {
    try {
      await apiRequest("/auth/me/photo", { method: "DELETE" });
      renderProfilePhoto(null);
      showFeedback("Foto removida.", "info");
    } catch (err) {
      showFeedback(err.message, "danger");
    }
  });

  function renderOrganizerRequest(me) {
    const box = document.getElementById("organizer-request-box");
    if (!box || !isParticipant) return;
    box.classList.remove("d-none");
    const status = me.organizer_request_status;

    if (me.role === "ORGANIZER") {
      box.innerHTML = `
        <div class="fw-bold mb-1">🎉 Seu pedido foi aprovado!</div>
        <p class="small mb-2">Agora você é organizador. Saia e entre de novo para ver as opções de organizador.</p>
        <button type="button" id="btn-relogin" class="btn-primary-clean btn-sm-clean">Sair e entrar de novo</button>`;
      document.getElementById("btn-relogin")?.addEventListener("click", () => {
        Storage.clear();
        window.location.href = "login.html";
      });
      return;
    }

    if (status === "PENDING") {
      box.innerHTML = `
        <div class="fw-bold mb-1">⏳ Pedido para ser organizador enviado</div>
        <p class="small mb-0">Enviado em ${escapeHtml(formatDateBR(me.organizer_request_at))}. Agora é só aguardar o administrador analisar.</p>`;
      return;
    }

    box.innerHTML = `
      <div class="fw-bold mb-1">Quer organizar eventos?</div>
      <p class="small text-muted mb-2">${status === "REJECTED"
        ? "Seu pedido anterior foi recusado. Se quiser, explique melhor e envie de novo."
        : "Professores, servidores e alunos que vão organizar uma atividade podem pedir acesso de organizador. O administrador analisa o pedido."}</p>
      <textarea id="organizer-request-reason" class="form-control-clean" rows="2" maxlength="500" placeholder="Ex.: Sou professora de SI e vou organizar a semana acadêmica."></textarea>
      <button type="button" id="btn-pedir-organizador" class="btn-outline-clean btn-sm-clean mt-2">Enviar pedido</button>`;

    document.getElementById("btn-pedir-organizador")?.addEventListener("click", async (e) => {
      const reason = document.getElementById("organizer-request-reason").value.trim();
      if (!reason) {
        showFeedback("Conte rapidamente por que você quer ser organizador.", "danger");
        return;
      }
      e.currentTarget.disabled = true;
      try {
        const updated = await apiRequest("/auth/me/organizer-request", { method: "POST", body: JSON.stringify({ reason }) });
        showFeedback("Pedido enviado! O administrador vai analisar.");
        renderOrganizerRequest(updated);
      } catch (err) {
        showFeedback(err.message, "danger");
        e.currentTarget.disabled = false;
      }
    });
  }

  let autoRefreshRunning = false;

  function currentTabId() {
    return sections.find((id) => {
      const el = document.getElementById(id);
      return el && !el.classList.contains("d-none");
    });
  }

  function userIsBusy() {
    if (document.hidden) return true;
    if (document.body.classList.contains("nav-open") || document.body.classList.contains("cert-open")) return true;
    if ([...document.querySelectorAll(".adm-modal-backdrop")].some((m) => !m.classList.contains("d-none"))) return true;
    const active = document.activeElement;
    if (active && ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)) return true;
    return false;
  }

  function activitiesSignature() {
    return JSON.stringify([
      allActivities.map((ev) => [ev.event_id, ev.status, ev.title, ev.start_at, ev.end_at, ev.capacity, ev.location]),
      spotsTaken
    ]);
  }

  async function refreshActivities() {
    const before = activitiesSignature();
    const evData = await apiRequest("/events");
    allActivities = Array.isArray(evData) ? evData : evData.events || [];
    await loadSpotCounts();
    return before !== activitiesSignature();
  }

  function registrationsSignature() {
    return JSON.stringify(myRegistrations.map((r) => [r.registration_id, r.status, r.attendance_status]));
  }

  async function autoRefresh() {
    if (autoRefreshRunning || userIsBusy()) return;
    autoRefreshRunning = true;

    try {
      const tab = currentTabId();

      if (isAdmin && tab !== "tab-eventos") refreshRequestsBadge();

      if (tab === "tab-eventos") {
        if (isAdmin) {
          await refreshAdminCounters();
        } else if (await refreshActivities()) {
          renderMacroEvents();
        }
      }

      if (tab === "tab-programacao" && await refreshActivities()) {
        renderActivities();
      }

      if (tab === "tab-inscricoes" && isParticipant) {
        const before = registrationsSignature();
        const activitiesChanged = await refreshActivities();
        await loadRegistrations();
        if (activitiesChanged || before !== registrationsSignature()) {
          renderRegistrations();
          updateProfileStats();
        }
      }

      if (tab === "tab-certificados" && (isParticipant || isOrganizer)) {
        await refreshActivities();
        await loadCertificates(true);
      }

      if (tab === "tab-usuarios" && isAdmin) {
        await loadUsers(true);
      }

      if (tab === "tab-relatorios" && isAdmin) {
        await loadReports(true);
      }

      if (tab === "tab-perfil") {
        if (isParticipant) await loadRegistrations();
        updateProfileStats();
      }

      if (tab === "tab-aprovacoes" && isAdmin) {
        const participantsOpen = document.querySelector("#tab-aprovacoes .adm-ev-participants");
        const before = JSON.stringify([adminEvents, spotsTaken]);
        await fetchAdminEvents();
        if (!participantsOpen && before !== JSON.stringify([adminEvents, spotsTaken])) {
          renderAdminEvents();
        }
      }

      if (tab === "tab-organizador" && isOrganizer) {
        const scanning = Boolean(html5Scanner) || (scanResultEl && !scanResultEl.classList.contains("d-none"));
        if (checkinEvent) {
          if (!scanning) await loadCheckinParticipants(true);
        } else {
          await loadOrganizerEvents(true);
        }
      }
    } catch (_) {
    } finally {
      autoRefreshRunning = false;
    }
  }

  setInterval(autoRefresh, 15000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) autoRefresh();
  });
  window.addEventListener("focus", autoRefresh);

  async function init() {
    try {
      const evData = await apiRequest("/events");
      allActivities = Array.isArray(evData) ? evData : evData.events || [];
      await loadSpotCounts();
      if (isAdmin) await refreshAdminCounters();

    } catch (err) {
      allActivities = [];
      showFeedback(`Erro ao buscar eventos: ${err.message}`, "danger");

    } finally {
      if (isParticipant) {
        await loadRegistrations();
      }
      updateProfileStats();
      renderMacroEvents();
    }

    const activeRegs = isParticipant ? getActiveRegistrations() : [];

    if (activeRegs.length > 0 && allActivities.length > 0) {
      const firstRegEvent = activeRegs
        .filter((r) => !isPresent(r))
        .map((r) => allActivities.find((e) => e.event_id === r.event_id))
        .filter((e) => e && !isEventEnded(e))
        .sort((x, y) => new Date(x.start_at) - new Date(y.start_at))[0];

      if (firstRegEvent) {
        const { cleanTitle } = parseActivityMeta(firstRegEvent);
        const alertBanner = document.getElementById("schedule-alert");
        const alertText = document.getElementById("schedule-alert-text");

        if (alertText) {
          alertText.textContent =
            `Lembrete: sua próxima atividade é "${cleanTitle}", em ${formatDateBR(firstRegEvent.start_at)} • ${firstRegEvent.location}.`;
        }

        alertBanner?.classList.remove("d-none");
      }
    }
  }

  init().then(openCheckinFromLink);
});
