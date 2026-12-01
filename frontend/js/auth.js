document.addEventListener("DOMContentLoaded", () => {
  if (Storage.getToken()) {
    window.location.href = "app.html";
    return;
  }

  const viewLogin = document.getElementById("view-login");
  const viewCadastro = document.getElementById("view-cadastro");
  const feedbackBox = document.getElementById("auth-feedback");

  function showFeedback(message, type = "danger") {
    feedbackBox.textContent = message;
    feedbackBox.className = `alert alert-${type} py-2 px-3 small`;
    feedbackBox.classList.remove("d-none");
  }

  function clearFeedback() {
    feedbackBox.classList.add("d-none");
  }

  document.getElementById("btn-ir-cadastro").addEventListener("click", () => {
    clearFeedback();
    viewLogin.classList.add("d-none");
    viewCadastro.classList.remove("d-none");
  });

  document.getElementById("btn-voltar-login").addEventListener("click", () => {
    clearFeedback();
    viewCadastro.classList.add("d-none");
    viewLogin.classList.remove("d-none");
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
