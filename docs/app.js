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
    $("view-form").hidden = true; $("view-research").hidden = true; $("view-review").hidden = true; $("view-list").hidden = false;
    state.editing = null; state.pendingDelete = null;
    setStatus("");
    loadProjects();
  }

  async function loadProjects() {
    var r = await db.from("projects")
      .select("id,name,status,sector_definition,batch_size,small_practice_pct,owner_email,send_from,sectors,countries,firm_types,firm_sizes,offer_description,research_status,created_at,criteria")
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
      el("button", { class: "primary", text: "Research", onclick: function () { showResearch(p); } }),
      el("button", { text: "Review emails", onclick: function () { showReview(p); } }),
      el("button", { text: "Edit", onclick: function () { showForm(p.id); } })
    ]);
    if (p.status === "draft") actions.appendChild(del);
    return el("div", { class: "card" }, [
      el("div", { class: "row" }, [
        el("div", {}, [
          el("h3", { text: p.name }),
          el("div", { class: "meta", text: "Batch of " + p.batch_size + " · " + p.small_practice_pct + "% small practices · sends from " + (p.send_from || "not set") + " · owner " + p.owner_email })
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



  // ---------------------------------------------------------------- review emails
  var rv = { project: null, pendingApprove: false, pendingDiscard: false, paused: true };
  function vmsg(t, bad) { var s = $("vmsg"); s.textContent = t || ""; s.className = "msg" + (bad ? " err" : ""); }

  async function showReview(p) {
    rv.project = p; rv.pendingApprove = false; rv.pendingDiscard = false;
    $("view-list").hidden = true; $("view-form").hidden = true; $("view-research").hidden = true; $("view-review").hidden = false;
    $("vtitle").textContent = "Review emails: " + p.name;
    setStatus(""); vmsg("");
    $("vapprove").textContent = "Approve all drafts"; $("vdiscard").textContent = "Discard all drafts";
    await Promise.all([loadVariants(), loadDrafts(), loadSending(), loadReplies()]);
  }
  $("backlist2").addEventListener("click", showList);

  async function loadVariants() {
    var pid = rv.project.id;
    var r = await db.from("message_variants").select("id,name,subject,body,status").eq("project_id", pid).order("id");
    var box = $("vvariants"); box.textContent = "";
    if (r.error) { vmsg("Could not load variants: " + r.error.message, true); return; }
    var used = r.data.filter(function (v) { return v.status === "approved"; }).length;
    $("vvarnote").textContent = r.data.length
      ? used + " of " + r.data.length + " variants in use. If you use more than one, they are rotated across the batch so you can compare replies."
      : "No drafts yet. They appear after the pain-point research has run for this project (status: " + (rv.project.research_status || "not requested") + ").";
    r.data.forEach(function (v) {
      var on = v.status === "approved";
      var card = el("div", { class: "vcard" });
      function renderView() {
        card.textContent = "";
        var btn = el("button", { class: on ? "ghost" : "primary", text: on ? "Stop using" : "Use this one" });
        btn.addEventListener("click", async function () {
          var u = await db.from("message_variants").update({ status: on ? "draft" : "approved" }).eq("id", v.id);
          if (u.error) vmsg("Could not update: " + u.error.message, true); else loadVariants();
        });
        var edit = el("button", { class: "ghost", text: "Edit" });
        edit.addEventListener("click", renderEdit);
        card.appendChild(el("div", { class: "row" }, [el("h3", { text: v.name }), el("span", { class: "pill", text: on ? "in use" : "not used" })]));
        card.appendChild(el("div", { class: "meta", text: "Subject: " + v.subject }));
        card.appendChild(el("p", { class: "pre", text: v.body }));
        card.appendChild(el("div", { class: "row" }, [btn, edit]));
      }
      function renderEdit() {
        card.textContent = "";
        var name = el("input", { type: "text", maxlength: "120" }); name.value = v.name || "";
        var subj = el("input", { type: "text", maxlength: "300" }); subj.value = v.subject || "";
        var body = el("textarea", { rows: "14", maxlength: "6000" }); body.value = v.body || "";
        var msg = el("span", { class: "msg" });
        var save = el("button", { class: "primary", text: "Save changes" });
        var cancel = el("button", { class: "ghost", text: "Cancel" });
        cancel.addEventListener("click", renderView);
        save.addEventListener("click", async function () {
          if (!subj.value.trim() || !body.value.trim()) { msg.textContent = "Subject and message are required."; msg.className = "msg err"; return; }
          save.disabled = true;
          var u = await db.from("message_variants").update({ name: name.value.trim() || v.name, subject: subj.value.trim(), body: body.value.trim() }).eq("id", v.id);
          if (u.error) { msg.textContent = u.error.message; msg.className = "msg err"; save.disabled = false; return; }
          vmsg("Saved. New batches use the edited version. Drafts already queued keep the old wording, so discard and requeue them to apply the change.");
          loadVariants();
        });
        card.appendChild(el("label", {}, ["Name", name]));
        card.appendChild(el("label", {}, ["Subject", subj]));
        card.appendChild(el("label", {}, ["Message", body]));
        card.appendChild(el("p", { class: "meta", text: "Merge fields: {{first_name}} and {{company}} are replaced with each person's first name and firm name when the batch is queued, so keep them where you want those to appear. Do not add a sign-off: Kind regards, Simon and your signature are added automatically." }));
        card.appendChild(el("div", { class: "row" }, [save, cancel, msg]));
      }
      renderView();
      box.appendChild(card);
    });
  }

  async function loadDrafts() {
    var pid = rv.project.id;
    var ready = await countOf(db.from("contacts").select("id", { count: "exact", head: true }).eq("project_id", pid)
      .in("email_status", ["verified (ZeroBounce)", "published on website (verified)"]).in("status", ["new", "verified"]));
    $("vready").textContent = ready + " contacts have a verified email and have not been emailed. One contact per firm is queued, so the batch may be smaller.";
    var r = await db.from("outbox").select("id,status,subject,body,variant_id,contact_id,sender_mailbox,cc_jason,error,contacts(full_name,email,organisations(name))")
      .eq("project_id", pid).eq("kind", "campaign").order("id", { ascending: false }).limit(300);
    var cnt = { draft: 0, approved: 0, sending: 0, sent: 0, failed: 0, cancelled: 0 };
    var isHeld = function (o) { return o.status === "cancelled" && o.error && o.error.indexOf("Held:") === 0; };
    cnt.held = 0;
    if (!r.error) r.data.forEach(function (o) { if (isHeld(o)) cnt.held++; else cnt[o.status] = (cnt[o.status] || 0) + 1; });
    var stats = $("vcounts"); stats.textContent = "";
    ["draft", "approved", "sent", "failed", "held"].forEach(function (k) {
      if (k === "held" && !cnt.held) return;
      stats.appendChild(el("div", { class: "stat" }, [el("b", { text: String(cnt[k] || 0) }), el("span", { text: k === "draft" ? "drafts to check" : k === "held" ? "Mimecast, hold" : k })]));
    });
    $("vapprove").disabled = !cnt.draft; $("vdiscard").disabled = !cnt.draft;
    var box = $("vdrafts"); box.textContent = "";
    if (r.error) { vmsg("Could not load drafts: " + r.error.message, true); return; }
    var rows = r.data.filter(function (o) { return o.status !== "cancelled" || isHeld(o); });
    if (!rows.length) { box.appendChild(el("p", { class: "meta", text: "No emails queued yet." })); return; }
    var t = el("table", {}, [el("thead", {}, [el("tr", {}, ["Firm", "To", "Subject", "Status", ""].map(function (h) { return el("th", { text: h }); }))])]);
    var tb = el("tbody");
    rows.slice(0, 100).forEach(function (o) {
      var c = o.contacts || {};
      var org = (c.organisations && c.organisations.name) || "";
      var tr = el("tr", {}, [
        el("td", { text: org }),
        el("td", { text: (c.full_name || "") + (c.email ? " <" + c.email + ">" : "") }),
        el("td", { text: o.subject }),
        el("td", { text: isHeld(o) ? "Mimecast, hold" : o.status })
      ]);
      var act = el("td");
      var view = el("button", { class: "ghost", text: "Read" });
      var body = null;
      view.addEventListener("click", function () {
        if (body) { body.remove(); body = null; view.textContent = "Read"; return; }
        body = el("tr", {}, [el("td", { colspan: "5" }, [el("p", { class: "pre", text: o.body })])]);
        tr.after(body); view.textContent = "Hide";
      });
      act.appendChild(view);
      if (o.status === "draft") {
        var rm = el("button", { class: "ghost bad", text: "Remove" });
        rm.addEventListener("click", async function () {
          var u = await db.from("outbox").update({ status: "cancelled", error: "Removed at review" }).eq("id", o.id).eq("status", "draft");
          if (u.error) vmsg(u.error.message, true); else loadDrafts();
        });
        act.appendChild(rm);
      }
      tr.appendChild(act);
      tb.appendChild(tr);
    });
    t.appendChild(tb); box.appendChild(t);
    if (rows.length > 100) box.appendChild(el("p", { class: "meta", text: "Showing the newest 100 of " + rows.length + "." }));
  }


  async function loadReplies() {
    var pid = rv.project.id;
    var r = await db.from("responses").select("id,classification,from_email,subject,snippet,received_at,contacts(full_name,organisations(name))")
      .eq("project_id", pid).order("received_at", { ascending: false }).limit(100);
    var box = $("vreplies"); box.textContent = "";
    if (r.error) { box.appendChild(el("p", { class: "meta", text: "Could not load replies: " + r.error.message })); return; }
    if (!r.data.length) { box.appendChild(el("p", { class: "meta", text: "No replies yet." })); $("vreplydrafts").textContent = ""; return; }
    var order = { positive: 0, neutral: 1, other: 2, out_of_office: 3 };
    var rows = r.data.slice().sort(function (a, b) { return (order[a.classification] === undefined ? 4 : order[a.classification]) - (order[b.classification] === undefined ? 4 : order[b.classification]); });
    var t = el("table", {}, [el("thead", {}, [el("tr", {}, ["Type", "Firm", "From", "Subject", "Message", "Received"].map(function (h) { return el("th", { text: h }); }))])]);
    var tb = el("tbody");
    rows.forEach(function (x) {
      var c = x.contacts || {};
      tb.appendChild(el("tr", {}, [
        el("td", { text: (x.classification || "").replace(/_/g, " ") }),
        el("td", { text: (c.organisations && c.organisations.name) || "" }),
        el("td", { text: (c.full_name || "") + " <" + (x.from_email || "") + ">" }),
        el("td", { text: x.subject || "" }),
        el("td", { text: x.snippet || "" }),
        el("td", { text: x.received_at ? new Date(x.received_at).toLocaleString("en-GB") : "" })
      ]));
    });
    t.appendChild(tb); box.appendChild(t);
    loadReplyDrafts(r.data);
  }

  async function loadReplyDrafts(responses) {
    var pid = rv.project.id;
    var box = $("vreplydrafts"); box.textContent = "";
    var snip = {};
    (responses || []).forEach(function (x) { snip[x.id] = x; });
    var d = await db.from("followup_drafts").select("id,contact_id,response_id,subject,body,body_ai,status,contacts!inner(full_name,email,project_id,organisations(name))")
      .eq("contacts.project_id", pid).order("id", { ascending: false }).limit(50);
    if (d.error) { box.appendChild(el("p", { class: "meta", text: "Could not load drafts: " + d.error.message })); return; }
    if (!d.data.length) { box.appendChild(el("p", { class: "meta", text: "No reply drafts yet. They appear within about 30 minutes of a positive or neutral reply." })); return; }
    var o = await db.from("outbox").select("contact_id,status").eq("project_id", pid).eq("kind", "followup");
    var sentState = {};
    ((o.data) || []).forEach(function (x) { sentState[x.contact_id] = x.status; });
    d.data.forEach(function (x) {
      var c = x.contacts || {};
      var org = (c.organisations && c.organisations.name) || "";
      var orig = snip[x.response_id] || {};
      var card = el("div", { class: "draftcard" });
      card.appendChild(el("div", { class: "meta", text: (c.full_name || "") + " · " + org + " · " + (c.email || "") }));
      if (orig.snippet) card.appendChild(el("blockquote", { class: "meta", text: "Their reply: " + orig.snippet }));
      var msg = el("span", { class: "msg" });
      if (x.status === "draft") {
        var subj = el("input", { type: "text", value: x.subject || "" });
        var body = el("textarea", { rows: "9" }); body.value = x.body || "";
        var save = el("button", { class: "ghost", text: "Save edits" });
        var approve = el("button", { class: "primary", text: "Approve and queue" });
        var discard = el("button", { class: "ghost", text: "Discard" });
        var armed = false;
        save.addEventListener("click", async function () {
          var r = await db.from("followup_drafts").update({ subject: subj.value, body: body.value }).eq("id", x.id);
          msg.textContent = r.error ? r.error.message : "Saved."; msg.className = "msg" + (r.error ? " err" : "");
        });
        approve.addEventListener("click", async function () {
          if (!armed) { armed = true; approve.textContent = "Confirm: queue this reply"; return; }
          if (!subj.value.trim() || !body.value.trim()) { msg.textContent = "Subject and message are required."; msg.className = "msg err"; return; }
          approve.disabled = true;
          var ins = await db.from("outbox").insert({ project_id: pid, contact_id: x.contact_id, kind: "followup", subject: subj.value.trim(), body: body.value.trim(), sender_mailbox: rv.project.send_from, status: "approved", approved_by: state.email, approved_at: new Date().toISOString() });
          if (ins.error) { msg.textContent = ins.error.message; msg.className = "msg err"; approve.disabled = false; return; }
          await db.from("followup_drafts").update({ subject: subj.value.trim(), body: body.value.trim(), status: "approved" }).eq("id", x.id);
          loadReplies();
        });
        discard.addEventListener("click", async function () {
          await db.from("followup_drafts").update({ status: "discarded" }).eq("id", x.id);
          loadReplies();
        });
        card.appendChild(subj); card.appendChild(body);
        card.appendChild(el("div", { class: "row" }, [save, approve, discard, msg]));
      } else {
        var st = sentState[x.contact_id];
        var label = x.status === "discarded" ? "Discarded" : (st === "sent" ? "Sent" : (st === "failed" ? "Failed to send" : "Queued, sends while sending is switched on"));
        card.appendChild(el("div", { class: "meta", text: (x.subject || "") + " · " + label }));
        card.appendChild(el("pre", { class: "draftbody", text: x.body || "" }));
      }
      box.appendChild(card);
    });
  }

  async function loadSending() {
    var mb = rv.project.send_from;
    var r = await db.from("sender_settings").select("mailbox,paused,pause_reason,daily_cap,hourly_cap,connected").eq("mailbox", mb).maybeSingle();
    if (r.error || !r.data) { $("vsendnote").textContent = "Could not read the sender settings for " + mb + "."; return; }
    var s = r.data; rv.paused = !!s.paused;
    $("vsendnote").textContent = mb + ": sending is " + (s.paused ? "OFF" + (s.pause_reason ? " (" + s.pause_reason + ")" : "") : "ON") +
      ". Limits: " + s.daily_cap + " a day, " + s.hourly_cap + " an hour, Monday to Friday, 09:30 to 16:00 UK time. The sender workflow in n8n must also be published for emails to go out.";
    $("vsendtoggle").textContent = s.paused ? "Switch sending on" : "Switch sending off";
    $("vsendtoggle").disabled = !s.connected;
  }

  $("vqueue").addEventListener("click", async function () {
    var n = parseInt($("vcount").value, 10) || 0;
    if (n < 1) { vmsg("Enter how many to queue.", true); return; }
    vmsg("Queuing...");
    var r = await db.rpc("queue_batch", { p_project: rv.project.id, p_limit: n });
    if (r.error) { vmsg(r.error.message, true); return; }
    vmsg(r.data + " draft emails queued. Read them below before approving.");
    loadDrafts();
  });
  $("vapprove").addEventListener("click", async function () {
    if (!rv.pendingApprove) { rv.pendingApprove = true; $("vapprove").textContent = "Confirm: approve all drafts"; return; }
    rv.pendingApprove = false; $("vapprove").textContent = "Approve all drafts";
    var r = await db.rpc("approve_batch", { p_project: rv.project.id });
    if (r.error) { vmsg(r.error.message, true); return; }
    vmsg(r.data + " emails approved. They go out only while sending is switched on.");
    loadDrafts();
  });
  $("vdiscard").addEventListener("click", async function () {
    if (!rv.pendingDiscard) { rv.pendingDiscard = true; $("vdiscard").textContent = "Confirm: discard all drafts"; return; }
    rv.pendingDiscard = false; $("vdiscard").textContent = "Discard all drafts";
    var r = await db.from("outbox").delete().eq("project_id", rv.project.id).eq("kind", "campaign").eq("status", "draft");
    if (r.error) { vmsg(r.error.message, true); return; }
    vmsg("Drafts discarded."); loadDrafts();
  });
  $("vsendtoggle").addEventListener("click", async function () {
    var turnOn = rv.paused;
    var patch = turnOn ? { paused: false, pause_reason: null } : { paused: true, pause_reason: "paused from the dashboard" };
    var r = await db.from("sender_settings").update(patch).eq("mailbox", rv.project.send_from);
    if (r.error) { vmsg(r.error.message, true); return; }
    vmsg(turnOn ? "Sending switched on." : "Sending switched off.");
    loadSending();
  });

  // ---------------------------------------------------------------- research
  var PAGE = 100;
  var rs = { project: null, shown: PAGE };

  function countOf(q) { return q.then(function (r) { return r.error ? 0 : (r.count || 0); }); }
  function orgCount(pid, build) {
    var q = db.from("organisations").select("id", { count: "exact", head: true }).eq("project_id", pid);
    return countOf(build ? build(q) : q);
  }

  async function showResearch(p) {
    rs.project = p; rs.shown = PAGE;
    $("view-list").hidden = true; $("view-form").hidden = true; $("view-review").hidden = true; $("view-research").hidden = false;
    $("rtitle").textContent = "Research: " + p.name;
    $("rfilter").value = "usable"; $("rsearch").value = "";
    setStatus("");
    loadSummary(p.id);
    loadProgress(p.id);
    loadActivity(p.id);
    loadFindRequests();
    loadOrgs();
  }
  $("backlist").addEventListener("click", showList);
  $("rfilter").addEventListener("change", function () { rs.shown = PAGE; loadOrgs(); });
  var searchTimer = null;
  $("rsearch").addEventListener("input", function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () { rs.shown = PAGE; loadOrgs(); }, 300);
  });


  function barRow(box, label, n, max, note) {
    var pct = max > 0 ? Math.max(2, Math.round((n / max) * 100)) : 0;
    var fill = el("div", { class: "fill" });
    fill.style.width = (n > 0 ? pct : 0) + "%";
    box.appendChild(el("div", { class: "brow" }, [
      el("div", { class: "blabel", text: label }),
      el("div", { class: "bar" }, [fill]),
      el("div", { class: "bnum", text: String(n) + (note ? " " + note : "") })
    ]));
  }

  function ago(iso) {
    if (!iso) return "none yet";
    var m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (m < 1) return "just now";
    if (m < 60) return m + " min ago";
    if (m < 1440) return Math.round(m / 60) + " h ago";
    return Math.round(m / 1440) + " days ago";
  }

  async function loadProgress(pid) {
    var box = $("rprogress"), ex = $("rexcl"), em = $("remail");
    box.textContent = ""; ex.textContent = ""; em.textContent = "";
    var CH = ["legal form*", "dormant", "named account*", "insolvency*", "status:*"];
    var r = await Promise.all([
      orgCount(pid),
      orgCount(pid, function (q) { return q.eq("status", "excluded").or(CH.map(function (x) { return "excluded_reason.like." + x; }).join(",")); }),
      orgCount(pid, function (q) { return q.eq("status", "found"); }),
      orgCount(pid, function (q) { return q.eq("status", "enriched"); }),
      countOf(db.from("contacts").select("id", { count: "exact", head: true }).eq("project_id", pid)),
      countOf(db.from("contacts").select("id", { count: "exact", head: true }).eq("project_id", pid).not("email", "is", null)),
      db.from("organisations").select("excluded_reason").eq("project_id", pid).eq("status", "excluded").limit(1000),
      db.from("contacts").select("organisation_id,email,email_status").eq("project_id", pid).limit(1000),
      db.from("organisations").select("created_at").eq("project_id", pid).order("created_at", { ascending: false }).limit(1),
      db.from("contacts").select("created_at").eq("project_id", pid).order("created_at", { ascending: false }).limit(1)
    ]);
    var total = r[0], chOut = r[1], waiting = r[2], live = r[3], contacts = r[4], withEmail = r[5];
    var passedCH = total - chOut;
    var checked = passedCH - waiting;
    var firmsWithEmail = {};
    ((r[7].data) || []).forEach(function (c) { if (c.email) firmsWithEmail[c.organisation_id] = true; });
    var nFirms = Object.keys(firmsWithEmail).length;
    barRow(box, "1. Found at Companies House", total, total);
    barRow(box, "2. Passed Companies House checks", passedCH, total);
    barRow(box, "3. Website checked", checked, total, waiting ? "(" + waiting + " still to do)" : "");
    barRow(box, "4. Real practice, live mail domain", live, total);
    barRow(box, "5. Contacts named", contacts, Math.max(contacts, total));
    barRow(box, "6. Contacts with a verified email", withEmail, Math.max(contacts, 1));
    barRow(box, "7. Firms with at least one verified email", nFirms, total, "= ready for messaging");

    var reasons = {};
    ((r[6].data) || []).forEach(function (o) { var k = o.excluded_reason || "unknown"; reasons[k] = (reasons[k] || 0) + 1; });
    var rk = Object.keys(reasons).sort(function (a, b) { return reasons[b] - reasons[a]; });
    if (!rk.length) ex.appendChild(el("p", { class: "meta", text: "Nothing excluded yet." }));
    rk.forEach(function (k) { barRow(ex, k, reasons[k], reasons[rk[0]]); });

    var est = {};
    ((r[7].data) || []).forEach(function (c) { var k = c.email_status || "not checked yet"; est[k] = (est[k] || 0) + 1; });
    var ek = Object.keys(est).sort(function (a, b) { return est[b] - est[a]; });
    if (!ek.length) em.appendChild(el("p", { class: "meta", text: "No contacts yet." }));
    ek.forEach(function (k) { barRow(em, k, est[k], est[ek[0]]); });

    var lastOrg = r[8].data && r[8].data[0] && r[8].data[0].created_at;
    var lastCon = r[9].data && r[9].data[0] && r[9].data[0].created_at;
    var ch = (rs.project && rs.project.criteria && rs.project.criteria.ch_last_run) || null;
    $("ractivity").textContent = "Last activity: firms added " + ago(lastOrg) + " · contacts added " + ago(lastCon) + (ch ? " · last Companies House run " + ago(ch) : "") + ". Counts are read live from the database.";
  }


  async function loadActivity(pid) {
    var box = $("ractlog"), sp = $("rspend");
    box.textContent = ""; sp.textContent = "";
    var r = await db.from("activity_log").select("workflow,finished_at,items_in,items_ok,items_excluded,zerobounce_checks,apollo_credits,note")
      .eq("project_id", pid).order("finished_at", { ascending: false }).limit(200);
    if (r.error) { sp.textContent = "Activity log not available yet (" + r.error.message + ")."; return; }
    if (!r.data.length) { sp.textContent = "No runs logged yet. Each Enrich and Verify run adds a line here."; return; }
    var zb = 0, ap = 0;
    r.data.forEach(function (x) { zb += x.zerobounce_checks || 0; ap += x.apollo_credits || 0; });
    sp.textContent = "Spend so far in this project: " + zb + " ZeroBounce checks, " + ap + " Apollo credits. Runs logged: " + r.data.length + ".";
    var head = el("tr", {}, ["When", "Step", "Handled", "Passed or found", "Left out", "Email checks", "Note"].map(function (t) { return el("th", { text: t }); }));
    var body = r.data.slice(0, 20).map(function (x) {
      return el("tr", {}, [new Date(x.finished_at).toLocaleString("en-GB"), x.workflow, String(x.items_in == null ? "" : x.items_in), String(x.items_ok == null ? "" : x.items_ok), String(x.items_excluded == null ? "" : x.items_excluded), String(x.zerobounce_checks || 0), x.note || ""]
        .map(function (t) { return el("td", { text: t }); }));
    });
    box.appendChild(el("table", {}, [el("thead", {}, [head]), el("tbody", {}, body)]));
  }

  async function loadSummary(pid) {
    var box = $("rsummary");
    box.textContent = "";
    var res = await Promise.all([
      orgCount(pid),
      orgCount(pid, function (q) { return q.neq("status", "excluded"); }),
      orgCount(pid, function (q) { return q.eq("status", "excluded"); }),
      orgCount(pid, function (q) { return q.neq("status", "excluded").eq("size_tier", "small"); }),
      orgCount(pid, function (q) { return q.neq("status", "excluded").eq("size_tier", "mid"); }),
      orgCount(pid, function (q) { return q.neq("status", "excluded").is("size_tier", null); }),
      countOf(db.from("contacts").select("id", { count: "exact", head: true }).eq("project_id", pid))
    ]);
    [["Firms found", res[0]], ["Still in play", res[1]], ["Excluded", res[2]], ["Small", res[3]],
     ["Mid-size", res[4]], ["Size unknown", res[5]], ["Contacts", res[6]]].forEach(function (s) {
      box.appendChild(el("div", { class: "stat" }, [el("b", { text: String(s[1]) }), el("span", { text: s[0] })]));
    });
  }

  async function loadOrgs() {
    var pid = rs.project.id, f = $("rfilter").value, term = $("rsearch").value.trim();
    var q = db.from("organisations")
      .select("id,name,companies_house_no,domain,legal_form,size_tier,region,status,excluded_reason,contacts(id,full_name,job_title,email,email_status,email_source,hold_reason)")
      .eq("project_id", pid).order("id").limit(rs.shown + 1);
    if (f === "usable") q = q.neq("status", "excluded");
    if (f === "excluded") q = q.eq("status", "excluded");
    if (term) q = q.ilike("name", "%" + term.replace(/[%_,()]/g, " ") + "%");
    var r = await q;
    var box = $("rtable");
    box.textContent = "";
    if (r.error) { setStatus("Could not load firms: " + r.error.message, true); return; }
    var rows = r.data;
    if (f === "contacts") rows = rows.filter(function (o) { return o.contacts && o.contacts.length; });
    var more = rows.length > rs.shown;
    rows = rows.slice(0, rs.shown);
    if (!rows.length) { box.appendChild(el("p", { class: "meta", text: "No firms match." })); $("rmore").textContent = ""; return; }
    var head = el("tr", {}, ["Firm", "Companies House", "Form", "Size", "Region", "Website", "Status", "Contacts"].map(function (t) { return el("th", { text: t }); }));
    var body = rows.map(function (o) {
      var st = o.status === "excluded" ? "excluded: " + (o.excluded_reason || "") : o.status;
      var cs = (o.contacts || []).map(function (c) { return c.full_name + (c.job_title ? " (" + c.job_title + ")" : "") + (c.email ? " - " + c.email + (c.email_source === "apollo" ? " [found via Apollo]" : "") : c.email_status ? " - " + c.email_status : "") + (c.hold_reason ? " [Mimecast, hold: contact another way]" : ""); }).join("; ");
      return el("tr", {}, [o.name, o.companies_house_no || "", o.legal_form || "", o.size_tier || "unknown", o.region || "", o.domain || "not found yet", st, cs || "none yet"]
        .map(function (t) { return el("td", { text: t }); }));
    });
    box.appendChild(el("table", {}, [el("thead", {}, [head]), el("tbody", {}, body)]));
    var m = $("rmore");
    m.textContent = "";
    if (more) {
      m.appendChild(el("button", { class: "ghost", text: "Show more", onclick: function () { rs.shown += PAGE; loadOrgs(); } }));
    } else m.textContent = "Showing " + rows.length + " firm" + (rows.length === 1 ? "" : "s") + ".";
  }


  // ---------------------------------------------------------------- find more firms
  function fmsg(t, bad) { var m = $("fmsg"); m.textContent = t || ""; m.className = "msg" + (bad ? " err" : ""); }
  var FIND_LABEL = { requested: "waiting to start", running: "running", done: "done", failed: "failed" };
  async function loadFindRequests() {
    if (!rs.project) return;
    var r = await db.from("find_requests").select("id,requested_at,status,target_new,focus,regions,firms_checked,firms_usable,note")
      .eq("project_id", rs.project.id).order("id", { ascending: false }).limit(10);
    var box = $("frequests"); box.textContent = "";
    if (r.error) { box.appendChild(el("p", { class: "meta", text: "Could not load searches: " + r.error.message })); return; }
    var pending = r.data.some(function (x) { return x.status === "requested" || x.status === "running"; });
    $("findgo").disabled = pending;
    $("fpending").textContent = pending ? "A search is waiting or running. You can ask for another when it finishes." : "";
    if (!r.data.length) { box.appendChild(el("p", { class: "meta", text: "No searches yet." })); return; }
    var head = el("tr", {}, ["Requested", "Wanted", "Focus", "Status", "Result"].map(function (h) { return el("th", { text: h }); }));
    var body = r.data.map(function (x) {
      var res = x.status === "done" ? (x.firms_checked || 0) + " firms checked, " + (x.firms_usable || 0) + " usable" : (x.status === "failed" ? (x.note || "") : "");
      var foc = [x.focus, x.regions].filter(Boolean).join("; ");
      return el("tr", {}, [ago(x.requested_at), String(x.target_new), foc, FIND_LABEL[x.status] || x.status, res].map(function (t) { return el("td", { text: t }); }));
    });
    box.appendChild(el("table", {}, [el("thead", {}, [head]), el("tbody", {}, body)]));
  }
  $("findrefresh").addEventListener("click", function () { fmsg(""); loadFindRequests(); loadSummary(rs.project.id); loadProgress(rs.project.id); loadOrgs(); });
  $("findform").addEventListener("submit", async function (e) {
    e.preventDefault();
    var n = parseInt($("fnum").value, 10);
    if (!(n >= 5 && n <= 40)) { fmsg("Enter a number from 5 to 40.", true); return; }
    var val = function (id) { var v = $(id).value.trim(); return v ? v : null; };
    $("findgo").disabled = true;
    var ins = await db.from("find_requests").insert({ project_id: rs.project.id, requested_by: state.email, target_new: n,
      focus: val("ffocus"), regions: val("fregions"), job_titles: val("froles"), avoid: val("favoid") });
    if (ins.error) { fmsg("Could not save the request: " + ins.error.message, true); $("findgo").disabled = false; return; }
    fmsg("Requested. It starts within about 30 minutes on weekdays between 08:00 and 18:00.");
    ["ffocus", "fregions", "froles", "favoid"].forEach(function (id) { $(id).value = ""; });
    loadFindRequests();
  });

  // ---------------------------------------------------------------- form
  $("newproject").addEventListener("click", function () { showForm(null); });
  $("cancelform").addEventListener("click", showList);

  async function loadMailboxes(f) {
    var r = await db.from("sender_settings").select("mailbox,connected");
    if (r.error || !r.data) return;
    var ok = {};
    r.data.forEach(function (m) { ok[m.mailbox] = !!m.connected; });
    Array.prototype.forEach.call(f.send_from.options, function (o) {
      var working = ok[o.value] === true;
      o.disabled = !working;
      o.textContent = o.value + (working ? "" : " (not working yet)");
    });
  }

  async function showForm(id) {
    setStatus(""); setFormMsg(""); $("view-research").hidden = true; $("view-review").hidden = true;
    var f = $("pform");
    f.reset();
    await loadMailboxes(f);
    state.editing = id;
    $("formtitle").textContent = id ? "Edit project" : "New project";
    if (id) {
      var r = await db.from("projects").select("*").eq("id", id).single();
      if (r.error) { setStatus("Could not load project: " + r.error.message, true); return; }
      var p = r.data;
      f.name.value = p.name;
      f.sectors.value = p.sectors || "";
      f.countries.value = p.countries || "";
      f.firm_types.value = p.firm_types || "";
      f.firm_sizes.value = p.firm_sizes || "";
      f.offer_description.value = p.offer_description || p.messaging_brief || "";
      f.offer_assets.value = p.offer_assets || "";
      f.cc_jason.checked = !!p.cc_jason;
      f.batch_size.value = p.batch_size;
      f.small_practice_pct.value = p.small_practice_pct;
      f.target_roles.value = (p.target_roles || []).join(", ");
      f.ex_sole_trader.checked = (p.exclude_legal_forms || []).indexOf("sole_trader") >= 0;
      f.ex_partnership.checked = (p.exclude_legal_forms || []).indexOf("partnership") >= 0;
      f.messaging_brief.value = p.messaging_brief || "";
      f.excluded_domains.value = p.excluded_domains || "";
      f.send_from.value = p.send_from || "simon.r@softpapaya.com";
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
      sectors: f.sectors.value.trim(),
      countries: f.countries.value.trim(),
      firm_types: f.firm_types.value.trim(),
      firm_sizes: f.firm_sizes.value.trim(),
      sector_definition: "Sectors: " + f.sectors.value.trim() + ". Countries: " + f.countries.value.trim() + ". Firm types: " + f.firm_types.value.trim() + ". Firm sizes: " + f.firm_sizes.value.trim() + ".",
      offer_description: f.offer_description.value.trim(),
      offer_assets: f.offer_assets.value.trim() || null,
      cc_jason: f.cc_jason.checked,
      batch_size: parseInt(f.batch_size.value, 10),
      small_practice_pct: parseInt(f.small_practice_pct.value, 10),
      target_roles: roles,
      exclude_legal_forms: excl,
      messaging_brief: f.messaging_brief.value.trim() || null,
      excluded_domains: f.excluded_domains.value.trim() || null,
      send_from: f.send_from.value,
      updated_at: new Date().toISOString()
    };
    if (!row.name || !row.sectors || !row.countries || !row.firm_types || !row.firm_sizes || !row.offer_description) { setFormMsg("Please fill in the name, sectors, countries, firm types, firm sizes and your offer.", true); return; }
    $("savebtn").disabled = true;
    var r;
    if (state.editing) r = await db.from("projects").update(row).eq("id", state.editing);
    else { row.owner_email = state.email; row.research_status = "requested"; r = await db.from("projects").insert(row); }
    $("savebtn").disabled = false;
    if (r.error) {
      setFormMsg(r.error.code === "23505" ? "A project with that name already exists." : r.error.code === "23514" ? "That mailbox is not working yet. Choose a working mailbox." : "Could not save: " + r.error.message, true);
      return;
    }
    showList();
  });
})();
