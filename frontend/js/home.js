
document.addEventListener("DOMContentLoaded", () => {
  const eventsContainer = document.getElementById("events-container");
  const searchInput = document.getElementById("event-search");

  let events = [];

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[char]);
  }

  function formatDate(dateString) {
    if (!dateString) return "Data a definir";

    const date = new Date(dateString);

    if (isNaN(date.getTime())) return "Data a definir";

    return date.toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "long",
      year: "numeric"
    });
  }

  function formatTime(dateString) {
    if (!dateString) return "Horário a definir";

    const date = new Date(dateString);

    if (isNaN(date.getTime())) return "Horário a definir";

    return date.toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function translateType(type) {
    const types = {
      LECTURE: "Palestra",
      WORKSHOP: "Minicurso",
      ACADEMIC_WEEK: "Evento acadêmico",
      COURSE: "Curso",
      SEMINAR: "Seminário",
      OTHER: "Outro"
    };

    return types[type] || "Evento";
  }

  function renderEvents(list) {
    if (!list.length) {
      eventsContainer.innerHTML = `
        <div class="empty-events">
          <h3>Nenhum evento encontrado</h3>
          <p>Tente pesquisar por outro nome ou local.</p>
        </div>
      `;
      return;
    }

    eventsContainer.innerHTML = list.map(event => `
      <article class="event-card">
        <div class="event-card-top">
          <span class="event-type">
            ${escapeHtml(translateType(event.event_type))}
          </span>

          <span class="event-status">
            Inscrições disponíveis
          </span>
        </div>

        <h3>${escapeHtml(event.title)}</h3>

        <p class="event-description">
          ${escapeHtml(event.description || "Mais informações em breve.")}
        </p>

        <div class="event-info">
          <p>Data: ${formatDate(event.start_at)}</p>
          <p>Horário: ${formatTime(event.start_at)}</p>
          <p>Local: ${escapeHtml(event.location || "Local a definir")}</p>
        </div>

        <button
          class="event-button"
          type="button"
          onclick="window.location.href='login.html'">
          Entrar para participar
        </button>
      </article>
    `).join("");
  }

  async function loadEvents() {
    try {
      const response = await fetch(`${API_BASE_URL}/events`);

      if (!response.ok) {
        throw new Error("Não foi possível carregar os eventos.");
      }

      const data = await response.json();
      const now = new Date();

      events = data.filter(event =>
        event.status === "APPROVED" &&
        event.end_at &&
        new Date(event.end_at) >= now
      );

      events.sort((a, b) =>
        new Date(a.start_at) - new Date(b.start_at)
      );

      renderEvents(events);

    } catch (error) {
      eventsContainer.innerHTML = `
        <div class="empty-events">
          <h3>Não foi possível carregar os eventos</h3>
          <p>Verifique se o EventHub está conectado ao servidor.</p>
        </div>
      `;

      console.error("Erro ao carregar eventos:", error);
    }
  }

  searchInput.addEventListener("input", () => {
    const term = searchInput.value.toLowerCase().trim();

    const filteredEvents = events.filter(event => {
      const searchable = [
        event.title,
        event.description,
        event.location,
        event.event_type
      ].join(" ").toLowerCase();

      return searchable.includes(term);
    });

    renderEvents(filteredEvents);
  });

  loadEvents();
});
