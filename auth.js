/**
 * auth.js — Client-side auth + document management for wxpost
 * Depends on: app.html DOM structure, fetch API, app.js (already loaded)
 */
(function () {
  "use strict";

  // ── State ──────────────────────────────────────────────────────────────────
  let currentUser = null;
  let currentDocId = null; // ID of the currently loaded document (for update vs create)
  let _gating = false;     // true = modal is mandatory (guest trying to access the app)

  // ── DOM refs ───────────────────────────────────────────────────────────────
  const authModal       = document.getElementById("authModal");
  const authBackdrop    = document.getElementById("authBackdrop");
  const authTabLogin    = document.getElementById("authTabLogin");
  const authTabRegister = document.getElementById("authTabRegister");
  const loginForm       = document.getElementById("loginForm");
  const registerForm    = document.getElementById("registerForm");
  const loginEmail      = document.getElementById("loginEmail");
  const loginPassword   = document.getElementById("loginPassword");
  const loginError      = document.getElementById("loginError");
  const registerEmail   = document.getElementById("registerEmail");
  const registerPassword = document.getElementById("registerPassword");
  const registerName    = document.getElementById("registerName");
  const registerError   = document.getElementById("registerError");
  const loginBtn        = document.getElementById("navLoginBtn");
  const userMenu        = document.getElementById("navUserMenu");
  const userMenuEmail   = document.getElementById("navUserEmail");
  const userMenuBtn     = document.getElementById("navUserMenuBtn");
  const userDropdown    = document.getElementById("navUserDropdown");
  const logoutBtn       = document.getElementById("navLogoutBtn");
  const saveDocBtn      = document.getElementById("saveDocBtn");
  const saveDocStatus   = document.getElementById("saveDocStatus");
  const historyList     = document.getElementById("historyList");
  const historyEmpty    = document.getElementById("historyEmpty");
  const historyLoading  = document.getElementById("historyLoading");
  const tabHistory      = document.getElementById("tab-history");
  const panelHistory    = document.getElementById("panel-history");

  // ── Helpers ────────────────────────────────────────────────────────────────
  async function apiFetch(url, opts = {}) {
    const res = await fetch(url, {
      headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
      credentials: "same-origin",
      ...opts,
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  }

  function fmtDate(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    const ymd = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
    const hm = `${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`;
    return `${ymd} ${hm}`;
  }

  // ── Auth state display ─────────────────────────────────────────────────────
  function renderAuthState() {
    if (currentUser) {
      const label = currentUser.displayName || currentUser.email.split("@")[0];
      const initial = label.charAt(0).toUpperCase();
      if (loginBtn) loginBtn.style.display = "none";
      if (userMenu) userMenu.style.display = "flex";
      if (userMenuEmail) userMenuEmail.textContent = label;
      const avatarEl = document.getElementById("navUserAvatar");
      if (avatarEl) avatarEl.textContent = initial;
      const fullEmail = document.getElementById("navUserEmailFull");
      if (fullEmail) fullEmail.textContent = currentUser.email;
      if (saveDocBtn) saveDocBtn.style.display = "flex";
      if (tabHistory) tabHistory.style.display = "";
    } else {
      if (loginBtn) loginBtn.style.display = "";
      if (userMenu) userMenu.style.display = "none";
      if (saveDocBtn) saveDocBtn.style.display = "none";
      if (tabHistory) tabHistory.style.display = "none";
      currentDocId = null;
      updateSaveStatus("");
    }
  }

  // ── Load current user (on page load) ──────────────────────────────────────
  async function checkMe() {
    const { ok, data } = await apiFetch("/api/auth/me");
    if (ok) {
      currentUser = data.user;
      _gating = false;
    } else {
      currentUser = null;
      // Guest visiting the app — enforce login before use
      _gating = true;
      openAuthModal("login");
    }
    renderAuthState();
  }

  // ── Modal open/close ───────────────────────────────────────────────────────
  function openAuthModal(tab = "login") {
    if (!authModal) return;
    authModal.style.display = "flex";
    switchAuthTab(tab);
    clearErrors();
    // Show / hide the gating notice
    const notice = document.getElementById("authGateNotice");
    if (notice) notice.style.display = _gating ? "" : "none";
    // Prevent scroll on body while modal is open
    document.body.style.overflow = "hidden";
    setTimeout(() => {
      if (tab === "login" && loginEmail) loginEmail.focus();
      else if (registerEmail) registerEmail.focus();
    }, 100);
  }

  function closeAuthModal() {
    if (_gating) return; // cannot dismiss while gating
    if (authModal) authModal.style.display = "none";
    document.body.style.overflow = "";
  }

  function forceCloseAuthModal() {
    _gating = false;
    if (authModal) authModal.style.display = "none";
    document.body.style.overflow = "";
  }

  function switchAuthTab(tab) {
    if (tab === "login") {
      if (loginForm) loginForm.style.display = "";
      if (registerForm) registerForm.style.display = "none";
      authTabLogin?.classList.add("auth-tab-active");
      authTabRegister?.classList.remove("auth-tab-active");
    } else {
      if (loginForm) loginForm.style.display = "none";
      if (registerForm) registerForm.style.display = "";
      authTabLogin?.classList.remove("auth-tab-active");
      authTabRegister?.classList.add("auth-tab-active");
    }
  }

  function clearErrors() {
    if (loginError) loginError.textContent = "";
    if (registerError) registerError.textContent = "";
  }

  // ── Login ──────────────────────────────────────────────────────────────────
  async function doLogin(e) {
    e.preventDefault();
    if (loginError) loginError.textContent = "";
    const email = loginEmail?.value.trim();
    const password = loginPassword?.value;
    if (!email || !password) { if (loginError) loginError.textContent = "请填写邮箱和密码"; return; }
    const btn = loginForm?.querySelector("button[type=submit]");
    if (btn) { btn.disabled = true; btn.textContent = "登录中…"; }
    const { ok, data } = await apiFetch("/api/auth/login", {
      method: "POST", body: JSON.stringify({ email, password })
    });
    if (btn) { btn.disabled = false; btn.textContent = "登录"; }
    if (ok) {
      currentUser = data.user;
      _gating = false;
      renderAuthState();
      forceCloseAuthModal();
    } else {
      if (loginError) loginError.textContent = data.error || "登录失败，请重试";
    }
  }

  // ── Register ───────────────────────────────────────────────────────────────
  async function doRegister(e) {
    e.preventDefault();
    if (registerError) registerError.textContent = "";
    const email = registerEmail?.value.trim();
    const password = registerPassword?.value;
    const displayName = registerName?.value.trim();
    if (!email || !password) { if (registerError) registerError.textContent = "请填写邮箱和密码"; return; }
    if (password.length < 8) { if (registerError) registerError.textContent = "密码至少 8 位"; return; }
    const btn = registerForm?.querySelector("button[type=submit]");
    if (btn) { btn.disabled = true; btn.textContent = "注册中…"; }
    const { ok, data } = await apiFetch("/api/auth/register", {
      method: "POST", body: JSON.stringify({ email, password, displayName })
    });
    if (btn) { btn.disabled = false; btn.textContent = "创建账户"; }
    if (ok) {
      currentUser = data.user;
      _gating = false;
      renderAuthState();
      forceCloseAuthModal();
    } else {
      if (registerError) registerError.textContent = data.error || "注册失败，请重试";
    }
  }

  // ── Logout ─────────────────────────────────────────────────────────────────
  async function doLogout() {
    await apiFetch("/api/auth/logout", { method: "POST" });
    currentUser = null;
    currentDocId = null;
    renderAuthState();
    if (userDropdown) userDropdown.style.display = "none";
  }

  // ── User dropdown toggle ───────────────────────────────────────────────────
  function toggleDropdown(e) {
    e.stopPropagation();
    if (!userDropdown) return;
    const shown = userDropdown.style.display === "block";
    userDropdown.style.display = shown ? "none" : "block";
  }

  document.addEventListener("click", () => {
    if (userDropdown) userDropdown.style.display = "none";
  });

  // ── Save document ──────────────────────────────────────────────────────────
  function updateSaveStatus(msg) {
    if (saveDocStatus) saveDocStatus.textContent = msg;
  }

  async function doSaveDocument() {
    if (!currentUser) { openAuthModal("login"); return; }
    const title = document.getElementById("titleInput")?.value.trim() || "未命名稿件";
    const contentInput = document.getElementById("contentInput")?.value || "";
    const htmlOutput = document.getElementById("htmlOutput")?.value || "";
    const engine = document.getElementById("engineSelect")?.value || "";
    const templateName = document.querySelector(".template-card.selected")?.dataset?.name || "";

    if (!htmlOutput && !contentInput) {
      updateSaveStatus("内容为空，无需保存");
      setTimeout(() => updateSaveStatus(""), 3000);
      return;
    }

    saveDocBtn.disabled = true;
    updateSaveStatus("保存中…");

    const payload = { title, contentInput, htmlOutput, engine, templateName, metadata: {} };

    let res;
    if (currentDocId) {
      res = await apiFetch(`/api/documents/${currentDocId}`, {
        method: "PUT", body: JSON.stringify(payload)
      });
    } else {
      res = await apiFetch("/api/documents", {
        method: "POST", body: JSON.stringify(payload)
      });
    }

    saveDocBtn.disabled = false;
    if (res.ok) {
      currentDocId = res.data.document?.id || currentDocId;
      updateSaveStatus("✓ 已保存 " + fmtDate(new Date().toISOString()));
      setTimeout(() => updateSaveStatus(""), 5000);
    } else {
      updateSaveStatus("保存失败: " + (res.data.error || "未知错误"));
    }
  }

  // ── Load history ───────────────────────────────────────────────────────────
  async function loadHistory() {
    if (!currentUser) return;
    if (historyLoading) historyLoading.style.display = "";
    if (historyEmpty) historyEmpty.style.display = "none";
    if (historyList) historyList.innerHTML = "";

    const { ok, data } = await apiFetch("/api/documents?limit=50");
    if (historyLoading) historyLoading.style.display = "none";
    if (!ok) { if (historyEmpty) { historyEmpty.style.display = ""; historyEmpty.textContent = "加载失败，请重试"; } return; }

    const docs = data.documents || [];
    if (!docs.length) { if (historyEmpty) historyEmpty.style.display = ""; return; }
    if (historyEmpty) historyEmpty.style.display = "none";

    const fragment = document.createDocumentFragment();
    docs.forEach(doc => {
      const card = document.createElement("div");
      card.className = "history-card";
      card.innerHTML = `
        <div class="history-card-body">
          <div class="history-title">${escHtml(doc.title || "未命名稿件")}</div>
          <div class="history-meta">${fmtDate(doc.updated_at)} · ${escHtml(doc.template_name || doc.engine || "")}</div>
        </div>
        <div class="history-actions">
          <button class="history-load-btn" title="载入此稿件" data-id="${doc.id}">载入</button>
          <button class="history-del-btn" title="删除" data-id="${doc.id}">
            <span class="material-symbols-outlined" style="font-size:16px;">delete</span>
          </button>
        </div>
      `;
      fragment.appendChild(card);
    });
    if (historyList) historyList.appendChild(fragment);
  }

  function escHtml(s) {
    return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  }

  // ── Load a document into the editor ──────────────────────────────────────
  async function loadDocument(docId) {
    const { ok, data } = await apiFetch(`/api/documents/${docId}`);
    if (!ok) { alert("加载失败: " + (data.error || "未知错误")); return; }
    const doc = data.document;
    const titleEl = document.getElementById("titleInput");
    const contentEl = document.getElementById("contentInput");
    if (titleEl) titleEl.value = doc.title || "";
    if (contentEl) contentEl.value = doc.content_input || "";
    const engineEl = document.getElementById("engineSelect");
    if (engineEl && doc.engine) engineEl.value = doc.engine;
    currentDocId = doc.id;
    updateSaveStatus("已载入稿件 · " + fmtDate(doc.updated_at));
    // Switch to editor tab
    const editorTab = document.getElementById("tab-editor");
    if (editorTab) editorTab.click();
    // If html_output exists, restore into canvas
    if (doc.html_output) {
      const canvas = document.getElementById("wechatCanvas");
      if (canvas) canvas.innerHTML = doc.html_output;
      const htmlOut = document.getElementById("htmlOutput");
      if (htmlOut) htmlOut.value = doc.html_output;
    }
  }

  // ── Delete a document ──────────────────────────────────────────────────────
  async function deleteDocument(docId) {
    if (!confirm("确定删除这篇稿件？此操作不可撤销。")) return;
    const { ok, data } = await apiFetch(`/api/documents/${docId}`, { method: "DELETE" });
    if (!ok) { alert("删除失败: " + (data.error || "未知错误")); return; }
    if (currentDocId === docId) { currentDocId = null; updateSaveStatus(""); }
    await loadHistory();
  }

  // ── Event delegation for history list ────────────────────────────────────
  if (historyList) {
    historyList.addEventListener("click", (e) => {
      const loadBtn = e.target.closest(".history-load-btn");
      const delBtn = e.target.closest(".history-del-btn");
      if (loadBtn) { const id = parseInt(loadBtn.dataset.id); if (id) loadDocument(id); }
      if (delBtn) { const id = parseInt(delBtn.dataset.id); if (id) deleteDocument(id); }
    });
  }

  // ── Tab history: load on activate ────────────────────────────────────────
  if (tabHistory) {
    tabHistory.addEventListener("click", () => {
      loadHistory();
    });
  }

  // ── Wire events ────────────────────────────────────────────────────────────
  if (loginBtn) loginBtn.addEventListener("click", () => openAuthModal("login"));
  if (authBackdrop) authBackdrop.addEventListener("click", closeAuthModal);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && authModal?.style.display === "flex") closeAuthModal();
  });
  if (authTabLogin) authTabLogin.addEventListener("click", () => switchAuthTab("login"));
  if (authTabRegister) authTabRegister.addEventListener("click", () => switchAuthTab("register"));
  if (loginForm) loginForm.addEventListener("submit", doLogin);
  if (registerForm) registerForm.addEventListener("submit", doRegister);
  if (logoutBtn) logoutBtn.addEventListener("click", doLogout);
  if (userMenuBtn) userMenuBtn.addEventListener("click", toggleDropdown);
  if (saveDocBtn) saveDocBtn.addEventListener("click", doSaveDocument);

  const sw2reg = document.getElementById("switchToRegister");
  const sw2log = document.getElementById("switchToLogin");
  if (sw2reg) sw2reg.addEventListener("click", () => switchAuthTab("register"));
  if (sw2log) sw2log.addEventListener("click", () => switchAuthTab("login"));

  const refreshHistoryBtn = document.getElementById("refreshHistoryBtn");
  if (refreshHistoryBtn) refreshHistoryBtn.addEventListener("click", loadHistory);

  // Also expose openAuthModal for any inline usage
  window.wxAuth = { openAuthModal, loadHistory };

  // ── Init ───────────────────────────────────────────────────────────────────
  checkMe();
})();
