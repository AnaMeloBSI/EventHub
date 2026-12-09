document.addEventListener("DOMContentLoaded", () => {
  function isTokenStillValid(jwt) {
    try {
      const part = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      const payload = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, "=")));
      return !payload.exp || payload.exp * 1000 > Date.now() + 5000;
    } catch {
      return false;
    }
  }

  const savedToken = Storage.getToken();
  if (savedToken && isTokenStillValid(savedToken) && Storage.getUser()) {
    window.location.href = "app.html";
    return;
  }
  Storage.clear();

  const viewLogin = document.getElementById("view-login");
  const viewCadastro = document.getElementById("view-cadastro");
  const feedbackBox = document.getElementById("auth-feedback");

  function showFeedback(message, type = "danger") {
    feedbackBox.textContent = message;
    feedbackBox.className = `feedback feedback-${type}`;
  }

  function clearFeedback() {
    feedbackBox.className = "feedback hidden";
    feedbackBox.textContent = "";
  }

  document.getElementById("btn-ir-cadastro").addEventListener("click", () => {
    clearFeedback();
    viewLogin.classList.add("hidden");
    viewCadastro.classList.remove("hidden");
  });

  document.getElementById("btn-voltar-login").addEventListener("click", () => {
    clearFeedback();
    viewCadastro.classList.add("hidden");
    viewLogin.classList.remove("hidden");
  });

  function normalizeIdentifier(rawValue) {
    const val = rawValue.trim().toLowerCase();
    const digitsOnly = val.replace(/\D/g, "");
    if (!val.includes("@") && digitsOnly.length === 11) {
      return `${digitsOnly}@cpf.eventhub.local`;
    }
    return val;
  }

  document.getElementById("form-login").addEventListener("submit", async (e) => {
    e.preventDefault();
    clearFeedback();

    const identificador = document.getElementById("login-identificador").value;
    const password = document.getElementById("login-senha").value;

    try {
      const result = await apiRequest("/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: normalizeIdentifier(identificador),
          password
        })
      });

      Storage.setSession(result.access_token, result.user);
      window.location.href = "app.html";
    } catch (err) {
      showFeedback("E-mail/CPF ou senha inválidos. Verifique e tente novamente.");
    }
  });

  document.getElementById("form-cadastro").addEventListener("submit", async (e) => {
    e.preventDefault();
    clearFeedback();

    const name = document.getElementById("cad-nome").value.trim();
    const identificador = document.getElementById("cad-identificador").value;
    const password = document.getElementById("cad-senha").value;
    const notifyChecked = document.getElementById("cad-notificacoes").checked;

    const email = normalizeIdentifier(identificador);

    try {
      await apiRequest("/auth/register", {
        method: "POST",
        body: JSON.stringify({ name, email, password })
      });

      const loginResult = await apiRequest("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password })
      });

      Storage.setSession(loginResult.access_token, loginResult.user);
      Storage.setNotifyPref(notifyChecked);
      window.location.href = "app.html";
    } catch (err) {
      if (err.message.includes("already exists")) {
        showFeedback("Este e-mail ou CPF já está cadastrado. Tente entrar na sua conta.");
      } else {
        showFeedback(err.message);
      }
    }
  });

  const handleGoogleMock = () => {
    showFeedback("Login com Google será integrado na etapa final. Por enquanto, use seu e-mail ou CPF.", "info");
  };
  document.getElementById("btn-google-login").addEventListener("click", handleGoogleMock);
  document.getElementById("btn-google-cadastro").addEventListener("click", handleGoogleMock);
});
