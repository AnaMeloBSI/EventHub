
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
  document.getElementById("btn-criar-evento")?.addEventListener("click", () => {
    if (canCreateEvents) switchTab("tab-criar-evento");
  });

  document.getElementById("btn-voltar-eventos")?.addEventListener("click", () => {
    switchTab("tab-eventos");
  });

  document.getElementById("btn-cancelar-evento")?.addEventListener("click", () => {
    switchTab("tab-eventos");
  });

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

      const created = await apiRequest("/events", {
        method: "POST",
        body: JSON.stringify({
          title,
          description,
          location,
          campus,
          event_type,
          capacity,
          start_at: start.toISOString(),
          end_at: end.toISOString()
        })
      });

      form.reset();

      formFeedback(
        "evento-feedback",
        `Evento criado com sucesso! ID: ${created.event_id}. Aguardando aprovação do administrador (PENDING).`,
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
    if (["tab-aprovacoes", "tab-cadastrar-organizador"].includes(targetId)) return isAdmin;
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
    "tab-cadastrar-organizador": "Organizadores",
    "tab-organizador": "Meus eventos",
    "tab-criar-evento": "Novo evento",
    "tab-programacao": "Programação",
    "tab-detalhe": "Detalhes da atividade",
    "tab-inscricoes": "Inscrições",
    "tab-certificados": "Certificados",
    "tab-perfil": "Meu perfil"
  };

  function switchTab(targetId) {
    if (!canAccessTab(targetId)) {
      showFeedback("Esta área não está disponível para o seu perfil.", "danger");
      targetId = "tab-eventos";
    }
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

    if (targetId === "tab-certificados" && isParticipant) {
      closeCertificate();
      await loadCertificates();
    }

    if (targetId === "tab-perfil") {
      updateProfileStats();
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
    LECTURE: ["palestra", "da", "realizada"],
    WORKSHOP: ["minicurso", "do", "realizado"],
    COURSE: ["curso", "do", "realizado"],
    ACADEMIC_WEEK: ["apresentação", "da", "realizada"],
    SEMINAR: ["seminário", "do", "realizado"],
    OTHER: ["atividade", "da", "realizada"]
  };

  function certificatePhrase(eventType, title) {
    const [word, article, done] = CERT_ACTIVITY_WORDS[String(eventType || "").toUpperCase()] || CERT_ACTIVITY_WORDS.OTHER;
    const lower = String(title || "").toLowerCase();
    if (lower.startsWith(`${word}:`)) {
      return { phrase: `${article} ${word}`, title: title.slice(word.length + 1).trim(), done };
    }
    if (lower.startsWith(`${word} `)) {
      return { phrase: article, title, done };
    }
    return { phrase: `${article} ${word}`, title, done };
  }

  function longDateBR(isoStr) {
    const d = new Date(isoStr);
    if (!isoStr || isNaN(d.getTime())) return "";
    return d.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
  }

  function certificateData(cert) {
    const ev = allActivities.find((e) => e.event_id === cert.event_id);
    const { macroName, cleanTitle } = parseActivityMeta(ev || { title: cert.event_title });
    const wording = certificatePhrase(ev?.event_type, cleanTitle || cert.event_title);
    return {
      cert,
      ev,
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
            <div class="cert-subtitle">de participação</div>

            <p class="cert-lead">Certificamos que</p>
            <div class="cert-name">${escapeHtml(info.name)}</div>

            <p class="cert-text">
              participou ${escapeHtml(info.phrase)}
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
      await loadRegistrations();
      await fetchMyCertificates();
      if (await issueMissingCertificates()) await fetchMyCertificates();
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

    const waiting = getActiveRegistrations()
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
          <p class="text-muted small mb-0">Participe de uma atividade, mostre seu QR Code na entrada e, quando ela terminar, o certificado aparece aqui.</p>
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
      organizerParticipantsPanelEl?.classList.add("d-none");
    }

    try {
      const data = await apiRequest("/events/mine");
      const events = Array.isArray(data) ? data : (data.events || []);
      const signature = JSON.stringify(events);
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

  function renderOrganizerEvents(events) {
    if (!organizerEventsListEl) return;
    if (!events.length) {
      organizerEventsListEl.innerHTML = '<p class="text-muted small py-4 text-center">Você ainda não cadastrou eventos.</p>';
      return;
    }

    organizerEventsListEl.innerHTML = events.map((ev) => {
      const status = String(ev.status || "").toUpperCase();
      const badgeClass = status === "APPROVED" ? "badge-soft-green" : (status === "REJECTED" ? "badge bg-danger" : (status === "CANCELLED" ? "badge bg-secondary" : "badge bg-warning text-dark"));
      const reasonHtml = (status === "REJECTED" || status === "CANCELLED") && ev.status_reason
        ? `<div class="small mb-3 p-2 rounded-3 ${status === "REJECTED" ? "bg-danger-subtle text-danger-emphasis" : "bg-light border"}"><strong>Motivo informado pelo administrador:</strong> ${escapeHtml(ev.status_reason)}</div>`
        : "";
      const canViewParticipants = status === "APPROVED";
      return `
        <article class="event-item mb-3">
          <div class="d-flex justify-content-between align-items-center gap-2 mb-2">
            <span class="${badgeClass}">${escapeHtml(eventStatusLabel(status))}</span>
            <span class="small text-muted">${escapeHtml(translateType(ev.event_type))}</span>
          </div>
          <h2 class="h6 fw-bold mb-2">${escapeHtml(ev.title || "Evento sem título")}</h2>
          <p class="small text-muted mb-2">${escapeHtml(ev.description || "Sem descrição.")}</p>
          <div class="small text-muted mb-3">
            <div><strong>Campus:</strong> ${escapeHtml(ev.campus || "Januária")}</div>
            <div><strong>Local:</strong> ${escapeHtml(ev.location || "Não informado")}</div>
            <div><strong>Início:</strong> ${escapeHtml(formatDateBR(ev.start_at))}</div>
            <div><strong>Término:</strong> ${escapeHtml(formatDateBR(ev.end_at))}</div>
            <div><strong>Vagas:</strong> ${Number(ev.capacity) || "Não informado"}</div>
          </div>
          ${reasonHtml}
          ${canViewParticipants ? `<button type="button" class="btn btn-primary btn-sm btn-view-event-participants" data-event-id="${escapeHtml(ev.event_id)}" data-event-title="${escapeHtml(ev.title || "Evento")}">Ver participantes inscritos</button>` : `<p class="small text-muted mb-0">A lista de inscrições ficará disponível após a aprovação do evento.</p>`}
        </article>
      `;
    }).join("");

    organizerEventsListEl.querySelectorAll(".btn-view-event-participants").forEach((btn) => {
      btn.addEventListener("click", () => loadEventParticipants(btn.dataset.eventId, btn.dataset.eventTitle));
    });
  }

  async function loadEventParticipants(eventId, eventTitle) {
    if (!isOrganizer || !organizerParticipantsListEl) return;
    organizerParticipantsPanelEl?.classList.remove("d-none");
    if (organizerParticipantsTitleEl) organizerParticipantsTitleEl.textContent = `Inscritos: ${eventTitle}`;
    organizerParticipantsListEl.innerHTML = '<p class="text-muted small py-3 text-center">Carregando participantes...</p>';

    try {
      const data = await apiRequest(`/events/${encodeURIComponent(eventId)}/registrations`);
      const registrations = Array.isArray(data) ? data : (data.registrations || []);
      renderEventParticipants(registrations, eventId, eventTitle);
    } catch (err) {
      organizerParticipantsListEl.innerHTML = `<p class="text-danger small py-3">Não foi possível carregar os participantes: ${escapeHtml(err.message)}</p>`;
    }
  }

  function renderEventParticipants(registrations, eventId, eventTitle) {
    if (!organizerParticipantsListEl) return;
    if (!registrations.length) {
      organizerParticipantsListEl.innerHTML = '<p class="text-muted small py-3 text-center">Ainda não há participantes inscritos neste evento.</p>';
      return;
    }

    organizerParticipantsListEl.innerHTML = registrations.map((reg) => {
      const attended = String(reg.attendance_status || "").toUpperCase() === "PRESENT" || reg.attended === true || String(reg.status || "").toUpperCase() === "ATTENDED";
      const participantName = reg.participant_name || reg.name || "Participante";
      const participantEmail = reg.participant_email || reg.email || "E-mail não informado";
      return `
        <article class="event-item mb-2">
          <div class="d-flex justify-content-between align-items-start gap-2">
            <div>
              <div class="fw-semibold text-dark">${escapeHtml(participantName)}</div>
              <div class="small text-muted">${escapeHtml(participantEmail)}</div>
            </div>
            <span class="${attended ? "badge-soft-green" : "badge-soft-blue"}">${attended ? "Presença confirmada" : "Inscrição confirmada"}</span>
          </div>
          <div class="small text-muted mt-2">Inscrição: ${escapeHtml(reg.registration_id || "—")}</div>
          ${attended ? "" : `<button type="button" class="btn btn-success btn-sm mt-2 btn-confirm-attendance" data-registration-id="${escapeHtml(reg.registration_id || "")}">Confirmar presença</button>`}
        </article>
      `;
    }).join("");

    organizerParticipantsListEl.querySelectorAll(".btn-confirm-attendance").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const registrationId = btn.dataset.registrationId;
        if (!registrationId || !confirm("Deseja confirmar a presença deste participante?")) return;
        btn.disabled = true;
        btn.textContent = "Confirmando...";
        try {
          await apiRequest(`/registrations/${encodeURIComponent(registrationId)}/qr/confirm`, { method: "POST" });
          showFeedback("Presença confirmada com sucesso.");
          await loadEventParticipants(eventId, eventTitle);
        } catch (err) {
          showFeedback(err.message, "danger");
          btn.disabled = false;
          btn.textContent = "Confirmar presença";
        }
      });
    });
  }

  document.getElementById("btn-atualizar-meus-eventos")?.addEventListener("click", loadOrganizerEvents);
  document.getElementById("btn-fechar-participantes")?.addEventListener("click", () => organizerParticipantsPanelEl?.classList.add("d-none"));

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

    document.getElementById("scan-participant-avatar").textContent = name.charAt(0).toUpperCase();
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
      const data = await apiRequest(`/registrations/${encodeURIComponent(id)}/qr`);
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
      await apiRequest(`/registrations/${encodeURIComponent(scannedRegistrationId)}/qr/confirm`, { method: "POST" });
      document.getElementById("scan-attendance-status").textContent = "Presente";
      document.getElementById("scan-registration-badge").textContent = "Presente";
      scanConfirmBtn.classList.add("d-none");
      showScanFeedback("Presença confirmada com sucesso!", "success");
      loadOrganizerEvents();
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
    if (scanInputEl) scanInputEl.value = checkinId;
    await lookupScannedRegistration(checkinId);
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
    document.querySelectorAll(".adm-ev-tab").forEach((tab) => {
      tab.classList.toggle("active", tab.dataset.status === status);
    });
  }

  document.querySelectorAll(".adm-ev-tab").forEach((tab) => {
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

  async function fetchAdminEvents() {
    const data = await apiRequest("/events/all");
    adminEvents = Array.isArray(data) ? data : data.events || [];
    await loadSpotCounts(adminEvents.filter((ev) => String(ev.status || "").toUpperCase() === "APPROVED"));
    updateAdminCounts();
    return adminEvents;
  }

  async function refreshAdminCounters() {
    if (!isAdmin) return;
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
      return `
        <button type="button" class="btn-outline-clean btn-sm-clean" data-action="participants" data-id="${id}">👥 Inscritos e presenças</button>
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

      if (tab === "tab-certificados" && isParticipant) {
        await refreshActivities();
        await loadCertificates(true);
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
        const panelOpen = organizerParticipantsPanelEl && !organizerParticipantsPanelEl.classList.contains("d-none");
        const scanning = Boolean(html5Scanner) || (scanResultEl && !scanResultEl.classList.contains("d-none"));
        if (!panelOpen && !scanning) await loadOrganizerEvents(true);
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
