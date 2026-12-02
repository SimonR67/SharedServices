(function () {
  "use strict";
  var C = window.SP_CONFIG || {};
  var $ = function (id) { return document.getElementById(id); };

  // All database text is rendered with textContent only (never innerHTML).
  function el(tag, attrs, children) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "text") e.textContent = attrs[k];
      else if (k === "class") e.className = attrs[k];
      else if (k.indexOf("on") === 0) e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function setStatus(msg, isErr) { var s = $("status"); s.textContent = msg || ""; s.className = "msg" + (isErr ? " err" : ""); }
  function setFormMsg(msg, isErr) { var s = $("formmsg"); s.textContent = msg || ""; s.className = "msg" + (isErr ? " err" : ""); }

  if (!C.supabaseUrl || !C.supabaseAnonKey) {
    $("login").hidden = false;
    $("signin").disabled = true;
    $("loginmsg").textContent = "Not configured yet: add the Supabase URL and anon key to config.js.";
    $("loginmsg").className = "msg err";
    return;
  }

  var sb = window.supabase.createClient(C.supabaseUrl, C.supabaseAnonKey, {
    auth: { flowType: "pkce", persistSession: true, detectSessionInUrl: true, autoRefreshToken: true }
  });
  var db = sb.schema("spv2");
  var state = { email: "", editing: null, pendingDelete: null };

  // Authorisation is enforced by the database (row level security). The page only asks it.
  async function isAllowed() {
    var r = await db.from("allowed_users").select("email").limit(1);
    return !r.error && r.data && r.data.length > 0;
  }

  async function route(session) {
    $("login").hidden = true; $("app").hidden = true; $("userbox").hidden = true;
    if (!session) { $("login").hidden = false; return; }
    if (!(await isAllowed())) {
      await sb.auth.signOut();
      $("login").hidden = false;
      $("loginmsg").textContent = "That Google account is not authorised.";
      $("loginmsg").className = "msg err";
      return;
    }
    state.email = (session.user.email || "").toLowerCase();
    $("useremail").textContent = session.user.email;
    $("userbox").hidden = false; $("app").hidden = false;
    showList();
  }

  $("signin").addEventListener("click", function () {
    sb.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: "select_account", login_hint: C.loginHint || "" } }
    });
  });
  $("signout").addEventListener("click", async function () { await sb.auth.signOut(); });
  sb.auth.onAuthStateChange(function (_e, session) { setTimeout(function () { route(session); }, 0); });
  sb.auth.getSession().then(function (r) { route(r.data.session); });

  // ---------------------------------------------------------------- list
  function showList() {
    $("view-form").hidden = true; $("view-list").hidden = false;
    state.editing = null; state.pendingDelete = null;
    setStatus("");
    loadProjects();
  }

  async function loadProjects() {
    var r = await db.from("projects")
      .select("id,name,status,sector_definition,batch_size,small_practice_pct,owner_email,created_at")
      .order("created_at", { ascending: false });
    var box = $("projects");
    box.textContent = "";
    if (r.error) { setStatus("Could not load projects: " + r.error.message, true); return; }
    if (!r.data.length) {
      box.appendChild(el("p", { class: "meta", text: "No projects yet. Create one to define a sector to research." }));
      return;
    }
    r.data.forEach(function (p) { box.appendChild(projectCard(p)); });
  }

  function projectCard(p) {
    var summary = (p.sector_definition || "").replace(/\s+/g, " ").slice(0, 220);
    if ((p.sector_definition || "").length > 220) summary += "...";
    var del = el("button", { class: "ghost bad", text: state.pendingDelete === p.id ? "Confirm delete" : "Delete" });
    del.addEventListener("click", function () { removeProject(p, del); });
    var actions = el("div", { class: "actions" }, [
      el("button", { text: "Edit", onclick: function () { showForm(p.id); } })
    ]);
    if (p.status === "draft") actions.appendChild(del);
    return el("div", { class: "card" }, [
      el("div", { class: "row" }, [
        el("div", {}, [
          el("h3", { text: p.name }),
          el("div", { class: "meta", text: "Batch of " + p.batch_size + " · " + p.small_practice_pct + "% small practices · owner " + p.owner_email })
        ]),
        el("span", { class: "pill", text: p.status })
      ]),
      el("p", { class: "meta", text: summary }),
      actions
    ]);
  }

  async function removeProject(p, btn) {
    if (state.pendingDelete !== p.id) {
      state.pendingDelete = p.id;
      btn.textContent = "Confirm delete";
      return;
    }
    var r = await db.from("projects").delete().eq("id", p.id).eq("status", "draft");
    if (r.error) { setStatus("Could not delete: " + r.error.message, true); return; }
    state.pendingDelete = null;
    loadProjects();
  }

  // ---------------------------------------------------------------- form
  $("newproject").addEventListener("click", function () { showForm(null); });
  $("cancelform").addEventListener("click", showList);

  async function showForm(id) {
    setStatus(""); setFormMsg("");
    var f = $("pform");
    f.reset();
    state.editing = id;
    $("formtitle").textContent = id ? "Edit project" : "New project";
    if (id) {
      var r = await db.from("projects").select("*").eq("id", id).single();
      if (r.error) { setStatus("Could not load project: " + r.error.message, true); return; }
      var p = r.data;
      f.name.value = p.name;
      f.sector_definition.value = p.sector_definition || "";
      f.batch_size.value = p.batch_size;
      f.small_practice_pct.value = p.small_practice_pct;
      f.target_roles.value = (p.target_roles || []).join(", ");
      f.ex_sole_trader.checked = (p.exclude_legal_forms || []).indexOf("sole_trader") >= 0;
      f.ex_partnership.checked = (p.exclude_legal_forms || []).indexOf("partnership") >= 0;
      f.messaging_brief.value = p.messaging_brief || "";
    }
    $("view-list").hidden = true; $("view-form").hidden = false;
  }

  $("pform").addEventListener("submit", async function (ev) {
    ev.preventDefault();
    var f = ev.target;
    var roles = f.target_roles.value.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
    var excl = [];
    if (f.ex_sole_trader.checked) excl.push("sole_trader");
    if (f.ex_partnership.checked) excl.push("partnership");
    var row = {
      name: f.name.value.trim(),
      sector_definition: f.sector_definition.value.trim(),
      batch_size: parseInt(f.batch_size.value, 10),
      small_practice_pct: parseInt(f.small_practice_pct.value, 10),
      target_roles: roles,
      exclude_legal_forms: excl,
      messaging_brief: f.messaging_brief.value.trim() || null,
      updated_at: new Date().toISOString()
    };
    if (!row.name || !row.sector_definition) { setFormMsg("Name and sector are required.", true); return; }
    $("savebtn").disabled = true;
    var r;
    if (state.editing) r = await db.from("projects").update(row).eq("id", state.editing);
    else { row.owner_email = state.email; r = await db.from("projects").insert(row); }
    $("savebtn").disabled = false;
    if (r.error) {
      setFormMsg(r.error.code === "23505" ? "A project with that name already exists." : "Could not save: " + r.error.message, true);
      return;
    }
    showList();
  });
})();
