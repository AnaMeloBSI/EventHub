
const API_BASE_URL = "http://localhost:5000/api";

const Storage = {
  getToken: () => localStorage.getItem("eventhub_token"),

  getUser: () => {
    try {
      return JSON.parse(localStorage.getItem("eventhub_user") || "null");
    } catch {
      return null;
    }
  },

  setSession: (token, user) => {
    localStorage.setItem("eventhub_token", token);
    localStorage.setItem("eventhub_user", JSON.stringify(user));
  },

  clear: () => {
    localStorage.removeItem("eventhub_token");
    localStorage.removeItem("eventhub_user");
  },

  getNotifyPref: () => localStorage.getItem("eventhub_notify") !== "false",

  setNotifyPref: (val) =>
    localStorage.setItem("eventhub_notify", val ? "true" : "false")
};

async function apiRequest(endpoint, options = {}) {
  const token = Storage.getToken();

  const headers = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {})
  };

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers
  });

  if (response.status === 204) return null;

  const data = await response.json().catch(() => ({}));

  // Encerra a sessão somente quando uma requisição autenticada recebe 401.
  // Erros de login ou senha incorreta não provocam redirecionamento.
  if (response.status === 401 && token) {
    Storage.clear();
    alert("Sua sessão expirou. Entre novamente no EventHub.");
    window.location.replace("index.html");
    throw new Error("Sessão expirada. Faça login novamente.");
  }

  if (!response.ok) {
    const errMsg =
      data.message ||
      data.error?.message ||
      `Erro ${response.status}`;

    throw new Error(errMsg);
  }

  return data;
}
