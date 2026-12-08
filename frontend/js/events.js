
document.addEventListener("DOMContentLoaded", () => {
  const token = Storage.getToken();
  let user = Storage.getUser();

  if (!token || !user) {
    window.location.href = "index.html";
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
    if (lower.includes("not found")) return "Registro não encontrado.";
    if (lower.includes("capacity") || lower.includes("full")) return "As vagas para esta atividade esgotaram.";
    return String(msg);
  }

  function showFeedback(message, type = "success") {
    if (!feedbackBox) return;
    feedbackBox.textContent = translateErrorMsg(message);
    feedbackBox.className = `alert alert-${type} py-2 px-3 small`;
    feedbackBox.classList.remove("d-none");
    setTimeout(() => feedbackBox.classList.add("d-none"), 4500);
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

  function getActiveRegistrations() {
    const validEventIds = new Set(allActivities.map((e) => e.event_id));
    return myRegistrations.filter((r) => {
      const status = (r.status || "CONFIRMED").toUpperCase();
      return status !== "CANCELLED" &&
        status !== "CANCELED" &&
        validEventIds.has(r.event_id);
    });
  }

  function getRemainingSpots(ev) {
    const total = Number(ev.capacity) || 0;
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
  async function renderRegistrationQr(registrationId) {
    const container = document.getElementById("qr-code-container");
    const statusEl = document.getElementById("qr-code-status");
    const labelEl = document.getElementById("qr-code-label");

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

      new QRCodeLibrary(container, {
        text: String(data.registration_id),
        width: 180,
        height: 180,
        colorDark: "#0f172a",
        colorLight: "#ffffff",
        correctLevel: QRCodeLibrary.CorrectLevel.M
      });

      if (statusEl) {
        statusEl.textContent = "";
      }

      if (labelEl) {
        labelEl.textContent =
          `Cód.: ${data.registration_id.slice(0, 8).toUpperCase()}`;
      }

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

  document.getElementById("btn-cadastrar-organizador").addEventListener("click", () => {
    if (isAdmin) switchTab("tab-cadastrar-organizador");
  });

  document.getElementById("btn-voltar-organizador")?.addEventListener("click", () => {
    switchTab("tab-eventos");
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
      const event_type = field("evento-tipo");
      const capacity = Number(field("evento-capacidade"));
      const start = new Date(field("evento-data-inicio"));
      const end = new Date(field("evento-data-termino"));

      if (!title || !description || !location || !event_type) {
        throw new Error("Preencha todos os campos.");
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

  // Restringe as telas conforme a função de cada perfil.
  function canAccessTab(targetId) {
    if (["tab-aprovacoes", "tab-cadastrar-organizador"].includes(targetId)) return isAdmin;
    if (["tab-organizador", "tab-criar-evento"].includes(targetId)) return isOrganizer;
    if (["tab-inscricoes", "tab-certificados"].includes(targetId)) return isParticipant;
    if (targetId === "tab-programacao" || targetId === "tab-detalhe") return !isAdmin && !isOrganizer;
    return ["tab-eventos", "tab-perfil"].includes(targetId);
  }

  navButtons.forEach((btn) => {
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
  const approvalSubtitle = document.querySelector("#tab-aprovacoes .admin-section-subtitle");
  if (approvalSubtitle) {
    approvalSubtitle.textContent = "Os eventos enviados pelos organizadores aparecerão aqui para aprovação.";
  }

  // Os atalhos do painel administrativo também precisam carregar a tela escolhida.
  document.querySelectorAll("[data-admin-target]").forEach((button) => {
    button.addEventListener("click", async () => {
      const target = button.dataset.adminTarget;
      if (!canAccessTab(target)) return;
      if (target === "tab-aprovacoes") await loadPendingEvents();
    });
  });

  function switchTab(targetId) {
    if (!canAccessTab(targetId)) {
      showFeedback("Esta área não está disponível para o seu perfil.", "danger");
      targetId = "tab-eventos";
    }
    sections.forEach((id) => {
      document.getElementById(id)?.classList.toggle("d-none", id !== targetId);
    });

    navButtons.forEach((btn) => {
      const isEventsGroup =
        (targetId === "tab-programacao" ||
          targetId === "tab-detalhe" ||
          targetId === "tab-criar-evento" ||
          targetId === "tab-cadastrar-organizador") &&
        btn.dataset.target === "tab-eventos";

      btn.classList.toggle(
        "active",
        btn.dataset.target === targetId || isEventsGroup
      );
    });
  }

  navButtons.forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!canAccessTab(btn.dataset.target)) {
        showFeedback("Esta área não está disponível para o seu perfil.", "danger");
        return;
      }
      switchTab(btn.dataset.target);

      if (btn.dataset.target === "tab-eventos") {
        renderMacroEvents();
      }

      if (btn.dataset.target === "tab-aprovacoes" && isAdmin) {
        await loadPendingEvents();
      }

      if (btn.dataset.target === "tab-organizador" && isOrganizer) {
        await loadOrganizerEvents();
      }

      if (btn.dataset.target === "tab-inscricoes" && isParticipant) {
        await loadRegistrations();
        renderRegistrations();
      }

      if (btn.dataset.target === "tab-certificados" && isParticipant) {
        certificateViewerEl?.classList.add("d-none");
        loadCertificates();
      }

      if (btn.dataset.target === "tab-perfil") {
        updateProfileStats();
      }
    });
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

    allActivities.forEach((ev) => {
      const { macroName } = parseActivityMeta(ev);

      if (!groupsMap.has(macroName)) {
        groupsMap.set(macroName, {
          name: macroName,
          items: [],
          earliestStart: ev.start_at,
          location: ev.location
        });
      }

      const g = groupsMap.get(macroName);
      g.items.push(ev);

      if (ev.start_at && (!g.earliestStart || ev.start_at < g.earliestStart)) {
        g.earliestStart = ev.start_at;
      }
    });

    const groups = Array.from(groupsMap.values())
      .filter((g) => !macroSearch || g.name.toLowerCase().includes(macroSearch));

    if (!groups.length) {
      macroListEl.innerHTML =
        `<p class="text-muted small py-4 text-center">Nenhum evento encontrado no momento.</p>`;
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

        return `
          <div class="macro-card" data-macro="${escapeHtml(g.name)}">
            <div class="d-flex justify-content-between align-items-center mb-2">
              <span class="badge-soft-blue">IFNMG • Campus Januária</span>
              <span class="small text-primary fw-semibold">Ver programação →</span>
            </div>
            <h2 class="h6 fw-bold text-dark mb-1">${escapeHtml(g.name)}</h2>
            <p class="small text-muted mb-2">${resumo}</p>
            <div class="small text-muted">A partir de ${formatDateBR(g.earliestStart)} • ${escapeHtml(g.location)}</div>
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
    const filtered = allActivities.filter((ev) => {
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

        return `
          <div class="event-item" data-event-id="${ev.event_id}">
            <div class="d-flex justify-content-between align-items-center mb-1">
              <span class="badge-soft-blue">${translateType(ev.event_type)}</span>
              ${isRegistered
                ? '<span class="badge-soft-green">Inscrito</span>'
                : `<span class="small text-muted">${restantes} vagas</span>`}
            </div>
            <div class="fw-semibold text-dark">${escapeHtml(cleanTitle)}</div>
            <div class="small text-muted mt-1">${formatDateBR(ev.start_at)} • ${calcDurationLabel(ev.start_at, ev.end_at)} • ${escapeHtml(ev.location)}</div>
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

  function openEventDetail(eventId, fromSection = "tab-programacao") {
    const ev = allActivities.find((e) => e.event_id === eventId);
    if (!ev) return;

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
        Local: ${escapeHtml(ev.location)}<br/>
        Vagas disponíveis: <strong>${restantes}</strong> de ${ev.capacity}
      </p>

      <p class="small text-dark mb-4" style="max-width: 720px;">
        ${escapeHtml(ev.description || "Sem descrição adicional.")}
      </p>

      ${
        isParticipant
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
    if (reg && isParticipant) {
      renderRegistrationQr(reg.registration_id);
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
    const activeRegs = getActiveRegistrations();

    if (!activeRegs.length) {
      registrationsListEl.innerHTML =
        `<p class="text-muted small py-4 text-center">Você ainda não possui inscrições ativas.</p>`;
      return;
    }

    registrationsListEl.innerHTML = activeRegs
      .map((reg) => {
        const ev = allActivities.find((e) => e.event_id === reg.event_id);
        if (!ev) return "";

        const { macroName, cleanTitle } = parseActivityMeta(ev);
        const attended = reg.attended || reg.status === "ATTENDED";

        return `
          <div class="event-item" data-reg-event-id="${reg.event_id}">
            <div class="d-flex justify-content-between align-items-center mb-1">
              <span class="${attended ? "badge-soft-green" : "badge-soft-blue"}">${attended ? "Presença validada" : "Inscrição ativa • Ver QR Code"}</span>
              <span class="small text-muted">${escapeHtml(macroName)}</span>
            </div>
            <div class="fw-semibold text-dark">${escapeHtml(cleanTitle)}</div>
            <div class="small text-muted mt-1">${formatDateBR(ev.start_at)} • ${calcDurationLabel(ev.start_at, ev.end_at)} • ${escapeHtml(ev.location)}</div>
          </div>
        `;
      })
      .join("");

    registrationsListEl.querySelectorAll(".event-item").forEach((item) => {
      item.addEventListener("click", () => {
        openEventDetail(item.dataset.regEventId, "tab-inscricoes");
      });
    });
  }

  function renderDefaultCertificateHtml() {
    const currentName = user.name || "Participante IFNMG";
    const activeRegs = getActiveRegistrations();

    const firstEv = activeRegs.length
      ? allActivities.find((e) => e.event_id === activeRegs[0].event_id)
      : allActivities[0];

    const activityTitle = firstEv
      ? parseActivityMeta(firstEv).cleanTitle
      : "Atividades Acadêmicas IFNMG";

    const macroTitle = firstEv
      ? parseActivityMeta(firstEv).macroName
      : "EventHub — IFNMG";

    const durationLabel = firstEv
      ? calcDurationLabel(firstEv.start_at, firstEv.end_at)
      : "2 horas";

    const dateLabel = firstEv
      ? formatDateBR(firstEv.start_at)
      : "Dezembro de 2026";

    return `
      <div class="cert-preview-card">
        <div class="d-flex justify-content-between align-items-center mb-2">
          <span class="badge-soft-green">Presença validada • Carga horária: ${durationLabel}</span>
          <span class="small text-muted">${escapeHtml(macroTitle)}</span>
        </div>
        <div class="small text-uppercase fw-bold text-primary mb-1" style="letter-spacing: 0.05em;">Certificado de Participação</div>
        <p class="small text-dark mb-2" style="line-height: 1.55;">
          Parabéns, <strong>${escapeHtml(currentName)}</strong>! Certificamos sua participação com êxito na atividade <strong>"${escapeHtml(activityTitle)}"</strong> (${escapeHtml(macroTitle)}), realizada em <strong>${dateLabel}</strong>, com carga horária total de <strong>${durationLabel}</strong>.
        </p>
        <div class="d-flex justify-content-between align-items-center mt-3">
          <span class="small text-muted">Código: EVH-2026-PADRAO</span>
          <button type="button" id="btn-ver-cert-padrao" class="btn btn-sm btn-primary rounded-3">Abrir certificado completo</button>
        </div>
      </div>
    `;
  }

  async function loadCertificates() {
    let realCertsHtml = "";

    try {
      const data = await apiRequest("/certificates/my");
      const list = Array.isArray(data) ? data : data.certificates || [];

      document.getElementById("perfil-stat-certificados").textContent =
        String(1 + list.length);

      if (list.length) {
        realCertsHtml = list
          .map((cert) => `
            <div class="event-item">
              <div class="d-flex justify-content-between align-items-center mb-1">
                <span class="badge-soft-green">Presença validada</span>
                <span class="small text-muted">${cert.validation_code || ""}</span>
              </div>
              <div class="fw-semibold text-dark mb-2">${escapeHtml(cert.event_title || "Certificado de Participação")}</div>
              <button type="button" class="btn btn-sm btn-outline-primary rounded-3 btn-download-cert" data-cert-id="${cert.certificate_id}">Baixar PDF</button>
            </div>
          `)
          .join("");
      }
    } catch (_) {}

    certificatesListEl.innerHTML =
      renderDefaultCertificateHtml() + realCertsHtml;

    document.getElementById("btn-ver-cert-padrao")?.addEventListener("click", () => {
      const currentName = user.name || "Participante IFNMG";
      const activeRegs = getActiveRegistrations();

      const firstEv = activeRegs.length
        ? allActivities.find((e) => e.event_id === activeRegs[0].event_id)
        : allActivities[0];

      const activityTitle = firstEv
        ? parseActivityMeta(firstEv).cleanTitle
        : "Atividades Acadêmicas IFNMG";

      const macroTitle = firstEv
        ? parseActivityMeta(firstEv).macroName
        : "EventHub — IFNMG";

      const dateLabel = firstEv
        ? formatDateBR(firstEv.start_at)
        : "Dezembro de 2026";

      const durationLabel = firstEv
        ? calcDurationLabel(firstEv.start_at, firstEv.end_at)
        : "2 horas";

      certificateViewerEl.innerHTML = `
        <div class="cert-full-sheet">
          <div class="small text-uppercase fw-bold text-primary mb-1">Instituto Federal do Norte de Minas Gerais</div>
          <div class="small text-muted mb-3">Campus Januária • Plataforma EventHub</div>
          <h2 class="h4 fw-bold mb-3">CERTIFICADO DE PARTICIPAÇÃO</h2>
          <p class="mb-3" style="line-height: 1.65;">
            Parabéns, <strong>${escapeHtml(currentName)}</strong>! Certificamos que você participou com êxito da atividade <strong>"${escapeHtml(activityTitle)}"</strong>, integrante do evento <strong>${escapeHtml(macroTitle)}</strong>, realizada em <strong>${dateLabel}</strong>, com carga horária total de <strong>${escapeHtml(durationLabel)}</strong>.
          </p>
          <div class="small text-muted mb-3">Código de autenticação: EVH-2026-PADRAO</div>
          <div class="d-flex justify-content-center gap-2">
            <button type="button" id="btn-fechar-cert-viewer" class="btn btn-sm btn-outline-secondary rounded-3">Fechar visualização</button>
            <button type="button" id="btn-print-cert-inline" class="btn btn-sm btn-primary rounded-3">Imprimir / Salvar PDF</button>
          </div>
        </div>
      `;

      certificateViewerEl.classList.remove("d-none");

      document.getElementById("btn-fechar-cert-viewer")?.addEventListener("click", () => {
        certificateViewerEl.classList.add("d-none");
      });

      document.getElementById("btn-print-cert-inline")?.addEventListener("click", () => {
        window.print();
      });
    });

    certificatesListEl.querySelectorAll(".btn-download-cert").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const certId = btn.dataset.certId;

        try {
          const resp = await fetch(`${API_BASE_URL}/certificates/${certId}/pdf`, {
            headers: {
              Authorization: `Bearer ${Storage.getToken()}`
            }
          });

          if (!resp.ok) {
            throw new Error("Não foi possível baixar o PDF.");
          }

          const blob = await resp.blob();
          window.open(URL.createObjectURL(blob), "_blank");

        } catch (err) {
          showFeedback(err.message, "danger");
        }
      });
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

  async function loadOrganizerEvents() {
    if (!isOrganizer || !organizerEventsListEl) return;
    organizerEventsListEl.innerHTML = '<p class="text-muted small py-4 text-center">Carregando seus eventos...</p>';
    organizerParticipantsPanelEl?.classList.add("d-none");

    try {
      const data = await apiRequest("/events/mine");
      const events = Array.isArray(data) ? data : (data.events || []);
      renderOrganizerEvents(events);
    } catch (err) {
      organizerEventsListEl.innerHTML = `<p class="text-danger small py-4 text-center">Não foi possível carregar seus eventos: ${escapeHtml(err.message)}</p>`;
    }
  }

  function eventStatusLabel(status) {
    const labels = {
      PENDING: "Aguardando aprovação",
      APPROVED: "Aprovado",
      REJECTED: "Rejeitado"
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
      const badgeClass = status === "APPROVED" ? "badge-soft-green" : (status === "REJECTED" ? "badge bg-danger" : "badge bg-warning text-dark");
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
            <div><strong>Local:</strong> ${escapeHtml(ev.location || "Não informado")}</div>
            <div><strong>Início:</strong> ${escapeHtml(formatDateBR(ev.start_at))}</div>
            <div><strong>Término:</strong> ${escapeHtml(formatDateBR(ev.end_at))}</div>
            <div><strong>Vagas:</strong> ${Number(ev.capacity) || "Não informado"}</div>
          </div>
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
      const data = await apiRequest(`/registrations/events/${encodeURIComponent(eventId)}/registrations`);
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

  // Buscar eventos que aguardam aprovação do administrador.
  async function loadPendingEvents() {
    if (!isAdmin || !pendingEventsListEl) return;

    pendingEventsListEl.innerHTML = `
      <p class="text-muted small py-4 text-center">
        Carregando eventos pendentes...
      </p>
    `;

    try {
      const data = await apiRequest("/events/pending");
      const pendingEvents = Array.isArray(data) ? data : data.events || [];
      const pendingCountEl = document.getElementById("admin-pending-events");
      if (pendingCountEl) pendingCountEl.textContent = String(pendingEvents.length);
      renderPendingEvents(pendingEvents);
    } catch (err) {
      pendingEventsListEl.innerHTML = `
        <p class="text-danger small py-4 text-center">
          Não foi possível carregar os eventos: ${escapeHtml(err.message)}
        </p>
      `;
    }
  }

  // Exibir os eventos para análise do administrador.
  function renderPendingEvents(events) {
    if (!pendingEventsListEl) return;

    if (!events.length) {
      pendingEventsListEl.innerHTML = `
        <div class="text-center py-5">
          <p class="fw-semibold mb-1">Nenhum evento para aprovar no momento.</p>
          <p class="text-muted small mb-0">
            Quando um organizador enviar um evento, ele aparecerá aqui para você aprovar ou rejeitar.
          </p>
        </div>
      `;
      return;
    }

    pendingEventsListEl.innerHTML = events.map((ev) => `
      <div class="event-item mb-3">
        <div class="d-flex justify-content-between align-items-center mb-2">
          <span class="badge bg-warning text-dark">Aguardando aprovação</span>
          <span class="small text-muted">${escapeHtml(translateType(ev.event_type))}</span>
        </div>

        <h2 class="h6 fw-bold mb-2">${escapeHtml(ev.title || "Evento sem título")}</h2>

        <p class="small text-muted mb-2">
          ${escapeHtml(ev.description || "Sem descrição.")}
        </p>

        <div class="small text-muted mb-3">
          <div><strong>Local:</strong> ${escapeHtml(ev.location || "Não informado")}</div>
          <div><strong>Início:</strong> ${escapeHtml(formatDateBR(ev.start_at))}</div>
          <div><strong>Término:</strong> ${escapeHtml(formatDateBR(ev.end_at))}</div>
          <div><strong>Vagas:</strong> ${Number(ev.capacity) || "Não informado"}</div>
        </div>

        <div class="d-flex gap-2">
          <button type="button"
            class="btn btn-success btn-sm btn-approve-event"
            data-event-id="${escapeHtml(ev.event_id)}">
            Aprovar
          </button>

          <button type="button"
            class="btn btn-outline-danger btn-sm btn-reject-event"
            data-event-id="${escapeHtml(ev.event_id)}">
            Rejeitar
          </button>
        </div>
      </div>
    `).join("");

    pendingEventsListEl.querySelectorAll(".btn-approve-event").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const eventId = btn.dataset.eventId;
        if (!confirm("Deseja realmente aprovar este evento?")) return;

        btn.disabled = true;

        try {
          await apiRequest(`/events/${encodeURIComponent(eventId)}/approve`, {
            method: "PATCH"
          });

          showFeedback("Evento aprovado com sucesso.");
          await loadPendingEvents();
        } catch (err) {
          showFeedback(err.message, "danger");
          btn.disabled = false;
        }
      });
    });

    pendingEventsListEl.querySelectorAll(".btn-reject-event").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const eventId = btn.dataset.eventId;
        if (!confirm("Deseja realmente rejeitar este evento?")) return;

        btn.disabled = true;

        try {
          await apiRequest(`/events/${encodeURIComponent(eventId)}/reject`, {
            method: "PATCH"
          });

          showFeedback("Evento rejeitado.");
          await loadPendingEvents();
        } catch (err) {
          showFeedback(err.message, "danger");
          btn.disabled = false;
        }
      });
    });
  }

  async function init() {
    try {
      const evData = await apiRequest("/events");

      allActivities = Array.isArray(evData)
        ? evData
        : evData.events || [];

      const totalEventsEl = document.getElementById("admin-total-events");
      if (totalEventsEl && isAdmin) {
        totalEventsEl.textContent = String(allActivities.length);
      }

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
      const firstRegEvent = allActivities.find(
        (e) => e.event_id === activeRegs[0].event_id
      );

      if (firstRegEvent) {
        const { cleanTitle } = parseActivityMeta(firstRegEvent);
        const alertBanner = document.getElementById("schedule-alert");
        const alertText = document.getElementById("schedule-alert-text");

        if (alertText) {
          alertText.textContent =
            `Lembrete: "${cleanTitle}" confirmado em ${firstRegEvent.location}.`;
        }

        alertBanner?.classList.remove("d-none");
      }
    }
  }

  init();
});
