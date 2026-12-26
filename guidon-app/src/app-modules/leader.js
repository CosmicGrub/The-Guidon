/* ==== js/leader.js ==== */
/* GUIDON - leader.js : squad roster and leader duties (G.leader)

   Every other section of this app serves one Soldier: the person holding the
   phone. This app is named for leader development, and until now a squad leader
   with four Soldiers had no way to use any of it FOR them.

   The duty this targets is the one leaders are most often gigged on and least
   often reminded about: monthly developmental counselling. Not because leaders
   do not know the requirement - because nobody is tracking who is overdue.

   PRIVACY IS THE DESIGN CONSTRAINT, not a footnote. This is the first feature
   in GUIDON that stores information about OTHER people, on a device that
   belongs to one of them. So:
     - it never leaves the device, like everything else here
     - it defaults to initials and asks for nothing sensitive
     - it holds dates and a counselling cadence, not performance narrative,
       not medical, not legal, not anything that belongs in a real system
     - clearing the roster is one obvious button, not buried
   A leader tool that quietly became a shadow personnel file would be worse
   than no leader tool.
*/
window.G = window.G || {};
(function () {
  "use strict";
  const util = G.util, el = util.el;

  const KEY = "guidon:leader:roster:v1";
  const DAY = 86400000;

  // Squad MOI Briefing Tracker (Phase 2 of the MOI Import overhaul). A
  // DELIBERATELY small snapshot the leader creates via an explicit action -
  // { name, importedAt, dueDate, topicCount, savedAt }, 5 scalars, nothing
  // else. No citation list, no topic names, no coverage counts: GUIDON has
  // no account system, no sync layer, no cross-device channel of any kind,
  // so a Soldier's own guidon:moi:plans:v1 data physically cannot and must
  // not appear on a leader's device. This is a SNAPSHOT, not a live link -
  // it does not update itself if the Soldier's own MOI plan changes later
  // (there is no channel for that anyway); a leader who wants a fresh one
  // takes a new explicit action (see attachFamily()/the "Replace" flow
  // below). What this key answers is the narrow, honest question leader.js
  // was already built to answer for counselling/AFT/weapons/NCOER: has this
  // Soldier been walked through the MOI, as a dated fact the LEADER
  // personally records - never a performance narrative, never a synced fact
  // from the Soldier's own device.
  const MOI_KEY = "guidon:leader:roster:moi:v1";
  // Rendered list is capped the same way buildList()'s own LIST_CAP is
  // (see its comment above) - a per-Soldier date input + hint + Remind
  // button is 3+ live DOM nodes with their own listeners, and this panel
  // renders one row per roster entry regardless of the text filter above.
  const MOI_LIST_CAP = 25;

  /* Tracked per Soldier. Dates only - deliberately no free-text assessment. */
  // Enhancement backlog round 4, "Isolated feature-parity gaps across
  // study and career tools" bucket: added remindKind/remindLabel to all
  // four entries - see the FIELDS.forEach() render loop below, where
  // "Remind me" used to be gated to f.key === "counseled" only, leaving
  // aft/wpn/ncoer (each just as overdue-tracked as counseling, per
  // overdueFor() above) with no reminder path at all. remindKind maps each
  // field to the closest existing reminders.js KINDS id (acft/weapons
  // already exist there; ncoer has no dedicated kind, so it falls back to
  // "other" rather than inventing a new kind id reminders.js's editor
  // doesn't know about); remindLabel is the same short action phrase
  // "counseled" already used ("Counsel " + who), generalized per field so
  // the reminder list reads as an action, not a restated field name.
  //
  // Roadmap audit round 4, "UX: cross-links and action feedback" bucket:
  // buildSummary()'s cross-link button used to build its own text as
  // "Open " + f.link.replace("#/", "") - i.e. whatever the hash slug
  // happened to be ("Open counsel", "Open fitness", "Open board", "Open
  // records"), not a real nav label. Every other cross-link in the app
  // spells out an actual label. linkLabel gives each entry the label its
  // button should say, same shape as the rest of this table rather than
  // deriving UI text from a routing detail.
  const FIELDS = [
    { key: "counseled", label: "Last counselling", days: 30, remindKind: "counseling", remindLabel: "Counsel",
      note: "Monthly developmental counselling. The most commonly missed leader duty.", link: "#/counsel", linkLabel: "Counsel" },
    { key: "aft", label: "Last AFT", days: 365, remindKind: "acft", remindLabel: "Schedule AFT for",
      note: "Feeds their promotion points and their readiness.", link: "#/fitness", linkLabel: "Fitness" },
    { key: "wpn", label: "Last weapons qual", days: 730, remindKind: "weapons", remindLabel: "Schedule weapons qual for",
      note: "Past 24 months it is worth zero promotion points to them.", link: "#/board", linkLabel: "Board" },
    { key: "ncoer", label: "Last NCOER thru-date", days: 365, remindKind: "other", remindLabel: "Update NCOER thru-date for",
      note: "NCOs only. A gap in the record is a gap a board sees.", link: "#/records", linkLabel: "Records" },
  ];

  function todayMid() {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate());
  }
  // Shared with calendar.js as util.parseISODate() - see its definition in
  // src/index.html for why this delegates rather than building the Date
  // itself (the multi-argument Date constructor this used to use directly
  // triggers JS's legacy 2-digit-year rule for year values 0-99).
  function parseDate(s) { return util.parseISODate(s); }
  function daysSince(d) { return Math.round((todayMid().getTime() - d.getTime()) / DAY); }

  /** Returns the overdue items for one Soldier, worst first. */
  function overdueFor(sol) {
    const out = [];
    FIELDS.forEach(function (f) {
      const d = parseDate(sol[f.key]);
      if (!d) { out.push({ f: f, over: null, label: f.label + ": not recorded" }); return; }
      const since = daysSince(d);
      const over = since - f.days;
      if (over > 0) out.push({ f: f, over: over, label: f.label + ": " + over + " days overdue" });
    });
    return out;
  }

  async function render(mount) {
    util.clear(mount);
    mount.appendChild(el("div.section-title", {}, [
      el("h2", { text: "Squad Roster" }), el("div.rule") ]));

    let roster = [];
    try { const r = await G.db.get("kv", KEY); roster = (r && r.v) || []; } catch (e) { /* offline-safe */ }
    // Reminders made from this roster before they were stamped carry only their
    // label, which stops matching the moment a rank, a name or an entry here
    // changes - and then they would ride every default backup. Stamp them now,
    // while the roster is as they were made and before it can be edited.
    try { if (G.reminders && G.reminders.stampLeaderLegacy) await G.reminders.stampLeaderLegacy(); } catch (e) { /* the stamp is a safeguard; the screen opens without it */ }

    async function persist() {
      try { await G.db.put("kv", { k: KEY, v: roster }); } catch (e) { /* offline-safe */ }
    }

    // ---- Squad MOI Briefing Tracker: load the leader's own snapshot (if
    // any) and the list of MOI plan families G.moiImport has saved on THIS
    // device (if that module is even present in this build - guarded, like
    // every other cross-module read this file does). Neither read touches
    // the Soldier's own citations/coverage - loadMoiFamilies() only needs
    // family.current.name/importedAt/topics.length for the attach picker
    // below.
    let moiSnapshot = null;
    try { const mr = await G.db.get("kv", MOI_KEY); moiSnapshot = (mr && mr.v) || null; } catch (e) { /* offline-safe */ }
    // G.moiImport.loadFamilies(), not a raw read of PLANS_KEY: it also folds in
    // a plan still sitting in the older single-plan row.
    async function loadMoiFamilies() {
      try { return (G.moiImport && G.moiImport.loadFamilies) ? await G.moiImport.loadFamilies() : []; } catch (e) { return []; }
    }
    // A briefed date belongs to one MOI. moiBriefedFor holds that MOI's import
    // time (the snapshot already carries it; it names no plan and no topic). A
    // date recorded for another MOI is kept, shown as history, and not counted.
    // A date from before this field existed was entered against whatever was
    // attached at the time, so it is stamped with that before anything changes.
    function briefedNow(sol) {
      return !!sol.moiBriefed && !!moiSnapshot && sol.moiBriefedFor === moiSnapshot.importedAt;
    }
    function stampBriefedFor() {
      let n = 0;
      if (moiSnapshot) roster.forEach(function (sol) {
        if (sol.moiBriefed && sol.moiBriefedFor === undefined) { sol.moiBriefedFor = moiSnapshot.importedAt; n++; }
      });
      return n;
    }
    if (stampBriefedFor()) await persist();
    // The briefing reminders are stamped "leader-moi:<roster position>".
    // fn(position) returns the position the row belongs to now, or null to drop it.
    async function remapMoiReminders(fn) {
      if (!G.reminders || !G.reminders.remapManaged) return;
      await G.reminders.remapManaged(function (source) {
        const m = /^leader-moi:(\d+)$/.exec(source);
        if (!m) return source;
        const to = fn(Number(m[1]));
        return to === null ? null : "leader-moi:" + to;
      });
    }
    let moiFamilies = await loadMoiFamilies();
    let moiPicking = false; // true while "Replace shared MOI" is mid-flow
    let moiListExpanded = false;

    /* ---- the privacy statement, first, not buried ---- */
    const priv = el("div.panel", { style: "margin-bottom:10px;border-left:3px solid var(--amber)" });
    priv.appendChild(el("div.eyebrow", { text: "Read this before you put anyone in here" }));
    priv.appendChild(el("p", { text:
      "This is the only part of GUIDON that holds information about other people. It stays on this device, it is never uploaded, and it is not a system of record - IPPS-A and your unit's tracker are." }));
    priv.appendChild(el("p", { text:
      "Use initials, a callsign, or a roster number — not full legal names. Keep it to dates. Do not enter CUI, classified information, UICs, DoD IDs, SSNs, phone numbers, email/address data, or medical, legal, SHARP, financial, or performance narrative. Those belong only in authorized systems and processes." }));
    priv.appendChild(el("p.hint", { text:
      "If this device is shared, issued, or you are about to hand it to someone, clear the roster." }));
    priv.appendChild(el("p.hint", { text:
      "The roster, and the reminders you make from it, are LEFT OUT of GUIDON backup files by default, so exporting your study data will not quietly carry other people's information with it. Moving to a new device? Backup & restore has an \"Also include the leader roster (and the reminders made from it), any saved Risk Worksheets and your saved form drafts\" checkbox next to Export backup - check it only for that export, then leave it unchecked again." }));
    mount.appendChild(priv);

    // Roadmap audit round 4, "Accessibility: missing accessible names, live
    // regions, and toggle state" bucket: buildSummary() below fully clears
    // and rebuilds this "Needs attention" panel (util.clear(summary)) on
    // every roster date-field edit, including flipping cards in/out of the
    // "over 30 days" red-vs-amber threshold - with no live-region wiring a
    // screen-reader user editing a Soldier's date heard nothing about the
    // triage list changing. role="status" aria-live="polite" announces the
    // rebuilt content, same pattern as calendar.js's "What is next" panel.
    const summary = el("div.panel", { style: "margin-bottom:10px", role: "status", "aria-live": "polite" });
    // tabindex:-1: programmatically focusable (not in the Tab order) so the
    // roster-Remove focus-restore fallback below has somewhere real to
    // land when the last visible entry is removed - matching reminders.js's
    // own listMount, the reference implementation this fix follows.
    const list = el("div", { tabindex: "-1" });
    // List-detail left pane (Fold5/tablet fidelity wave 1): a real roster
    // list at >=1024px (.list-detail, see index.html) that jumps to and
    // highlights a Soldier's existing edit card rather than replacing the
    // "all cards" view with a single-selection one - a leader scanning a
    // real roster still sees every Soldier's data at a glance, they just no
    // longer have to scroll to find the one they came here for, and this
    // needed zero changes to persist()/buildSummary()/the data model itself.
    const rosterList = el("div.list-detail-list", { role: "listbox", "aria-label": "Jump to Soldier" });
    function jumpToSoldier(idx) {
      if (listExpanded === false) {
        const stillCapped = !Array.from(list.querySelectorAll("[data-roster-idx]"))
          .some(function (n) { return Number(n.getAttribute("data-roster-idx")) === idx; });
        if (stillCapped) { listExpanded = true; buildList(); }
      }
      const card = list.querySelector('[data-roster-idx="' + idx + '"]');
      if (!card) return;
      let reduceMotion = false;
      try { reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) {}
      card.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
      card.classList.add("list-detail-jumped");
      setTimeout(function () { card.classList.remove("list-detail-jumped"); }, 1600);
      const first = card.querySelector("input");
      if (first) first.focus({ preventScroll: true });
    }

    function buildSummary() {
      util.clear(summary);
      summary.appendChild(el("div.eyebrow", { text: "Needs attention" }));
      if (!roster.length) {
        summary.appendChild(el("p.hint", { text: "No one on the roster yet." }));
        return;
      }
      const flagged = [];
      roster.forEach(function (sol) {
        const od = overdueFor(sol).filter(function (x) { return x.over !== null; });
        if (od.length) {
          od.sort(function (a, b) { return b.over - a.over; });
          flagged.push({ sol: sol, worst: od[0], count: od.length });
        }
      });
      if (!flagged.length) {
        summary.appendChild(el("p.hint", { text: "Nothing overdue against the dates you have recorded. Blank fields are not the same as current - fill them in to know." }));
        return;
      }
      flagged.sort(function (a, b) { return b.worst.over - a.worst.over; });
      // "Needs attention" is meant to be an at-a-glance triage list, not a
      // second copy of the full roster - at real unit scale (~400 Soldiers)
      // it previously printed every single flagged entry (379 cards in the
      // measured case), exactly as long as the full roster below it and
      // defeating the whole point of a quick-scan summary. Show the worst
      // SUMMARY_CAP by days-overdue, with an explicit "show all" expander
      // rather than a silent truncation.
      const SUMMARY_CAP = 15;
      let expanded = false;
      function renderFlagged() {
        Array.prototype.slice.call(summary.querySelectorAll(".card, .lead-more")).forEach(function (n) { n.remove(); });
        const shown = expanded ? flagged : flagged.slice(0, SUMMARY_CAP);
        shown.forEach(function (x) {
          const c = el("div.card", { style: "margin-top:8px;border-left:3px solid " + (x.worst.over > 30 ? "var(--red)" : "var(--amber)") });
          const head = el("div", { style: "display:flex;justify-content:space-between;gap:8px;align-items:baseline" });
          head.appendChild(el("span.k", { text: (x.sol.rank ? x.sol.rank + " " : "") + (x.sol.name || "(unnamed)"), style: "min-width:0;flex:1 1 auto" }));
          head.appendChild(el("span.v", { text: x.count + (x.count === 1 ? " item" : " items"), style: "flex:0 0 auto;white-space:nowrap" }));
          c.appendChild(head);
          c.appendChild(el("div.hint", { text: x.worst.label }));
          if (x.worst.f.link) {
            const b = el("button.btn.sm.ghost", { type: "button", text: "Open " + x.worst.f.linkLabel, style: "margin-top:6px" });
            b.addEventListener("click", function () { location.hash = x.worst.f.link; });
            c.appendChild(b);
          }
          summary.appendChild(c);
        });
        if (!expanded && flagged.length > SUMMARY_CAP) {
          const more = el("button.btn.sm.ghost.lead-more", { type: "button",
            text: "Show all " + flagged.length + " (" + (flagged.length - SUMMARY_CAP) + " more)", style: "margin-top:8px" });
          more.addEventListener("click", function () { expanded = true; renderFlagged(); });
          summary.appendChild(more);
        }
      }
      renderFlagged();
    }

    // ---- Squad MOI Briefing Tracker --------------------------------------
    // A leader-entered date against a fixed, one-time due date - not the
    // "N days since X" recurring cadence FIELDS/overdueFor() model above.
    // Deliberately NOT folded into FIELDS: overdueFor() would either treat
    // moiBriefed as perpetually re-due every `days` (wrong - an MOI
    // briefing is a one-time completion, not a recurring requirement) or
    // need its own special case bolted onto a table whose one job is
    // representing a single shared shape. A separate small panel, matching
    // its own real shape, is more honest than forcing a second shape into
    // FIELDS.
    function moiHintFor(sol) {
      const briefed = briefedNow(sol) ? sol.moiBriefed : "";
      const earlier = sol.moiBriefed && !briefed ? " (Briefed " + sol.moiBriefed + " on an earlier MOI.)" : "";
      const due = moiSnapshot.dueDate ? parseDate(moiSnapshot.dueDate) : null;
      if (!briefed) {
        if (!due) return "Not yet briefed." + earlier;
        const since = daysSince(due);
        return (since > 0
          ? "Not yet briefed - " + since + " day" + (since === 1 ? "" : "s") + " past the due date."
          : "Not yet briefed. Due in " + (-since) + " day" + (since === -1 ? "" : "s") + ".") + earlier;
      }
      let text = "Briefed " + briefed + ".";
      const bd = parseDate(briefed);
      if (bd && due) text += bd.getTime() <= due.getTime() ? " On time." : " After the due date.";
      return text;
    }

    // The "Attach an MOI" / "Squad MOI coverage" panel - one panel, two
    // states. role="status" aria-live="polite" only on the coverage state
    // (same convention `summary` above already establishes): that state
    // rebuilds itself as a tally changes, the same reason buildSummary()
    // wired it up in the first place. The attach/pick state is a one-time
    // action, not a live status, so it carries neither attribute.
    const moiPanel = el("div.panel", { id: "leader-moi-panel", style: "margin-bottom:10px" });

    async function attachFamily(family) {
      const plan = (family && family.current) || {};
      // A previous snapshot's per-Soldier reminders (if any) are tied to
      // ITS due date, which this new snapshot may not share - clear them
      // before writing the new one, the same "clear before you add" order
      // moi-import.js's own board-date reminder already follows on Replace.
      // Best-effort and never fatal: a reminder cleanup failure must not
      // block attaching the MOI itself.
      await remapMoiReminders(function () { return null; });
      moiSnapshot = {
        name: plan.name || "Your MOI",
        importedAt: plan.importedAt || null,
        dueDate: plan.dueDate || "",
        topicCount: (plan.topics || []).length,
        savedAt: Date.now(),
      };
      try { await G.db.put("kv", { k: MOI_KEY, v: moiSnapshot }); } catch (e) { /* offline-safe */ }
      moiPicking = false;
      try { util.toast && util.toast("MOI attached to the roster."); } catch (e) {}
      try { if (util.announce) util.announce("MOI attached: " + moiSnapshot.name + "."); } catch (e) {}
      buildMoiPanel();
    }

    function moiWho(sol) { return (sol.rank ? sol.rank + " " : "") + (sol.name || "(unnamed)"); }
    // A rank or name edit changes only this text. The panel is not rebuilt: the
    // edit is committed as focus leaves the box, often for a date in this panel.
    function refreshMoiWho(idx) {
      const n = moiPanel.querySelector('[data-moi-who="' + idx + '"]');
      if (n) n.textContent = moiWho(roster[idx]);
    }

    function buildMoiPanel() {
      util.clear(moiPanel);
      // Nothing attached and nothing available to attach - the panel is
      // absent/inert, not just visually collapsed (no interactive controls
      // in it at all).
      if (!moiSnapshot && !moiFamilies.length) {
        moiPanel.style.display = "none";
        moiPanel.removeAttribute("role"); moiPanel.removeAttribute("aria-live");
        return;
      }
      moiPanel.style.display = "";

      if (!moiSnapshot || moiPicking) {
        moiPanel.removeAttribute("role"); moiPanel.removeAttribute("aria-live");
        moiPanel.appendChild(el("div.eyebrow", { text: "Attach an MOI" }));
        if (!moiFamilies.length) {
          moiPanel.appendChild(el("p.hint", { text: "No saved MOI plans are available to attach right now." }));
        } else {
          moiPanel.appendChild(el("p.hint", { text:
            "Attach one of your saved MOI plans to the roster so you can record, as a leader, whether each Soldier has been walked through it. This copies only the MOI's name, import date, due date and topic count - never the Soldier's own citations or coverage - and it will NOT update itself later if the Soldier's own plan changes. Want a fresh copy? Attach again." }));
          const sorted = moiFamilies.slice().sort((a, b) => ((b.current && b.current.importedAt) || 0) - ((a.current && a.current.importedAt) || 0));
          if (sorted.length === 1) {
            const only = sorted[0];
            const btn = el("button.btn.sm", { type: "button", text: "Attach “" + ((only.current && only.current.name) || "your MOI") + "”" });
            btn.addEventListener("click", () => attachFamily(only));
            moiPanel.appendChild(btn);
          } else {
            // More than one saved plan family: the SAME picker convention
            // moi-import.js's own menu() already uses to let a Soldier pick
            // among several saved plans (card-results-grid of panel
            // buttons, name + import date) - not a new pattern.
            moiPanel.appendChild(el("p.hint", { text: "Pick which one:" }));
            const grid = el("div.card-results-grid", { style: "margin-top:6px" });
            sorted.forEach((family) => {
              const plan = family.current || {};
              const topicCount = (plan.topics || []).length;
              const card = el("div.panel", { style: "margin-bottom:0" });
              const fbtn = el("button", { type: "button",
                "aria-label": "Attach " + (plan.name || "your MOI") + ", " + topicCount + " topic" + (topicCount === 1 ? "" : "s"),
                style: "width:100%;text-align:left;background:none;border:none;cursor:pointer;padding:0;color:inherit;font:inherit" });
              fbtn.appendChild(el("div.eyebrow", { text: plan.name || "Your MOI" }));
              const dateStr = plan.importedAt ? new Date(plan.importedAt).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "";
              fbtn.appendChild(el("p.hint", { style: "margin:4px 0 0", text: (dateStr ? "Imported " + dateStr + " · " : "") + topicCount + " topic" + (topicCount === 1 ? "" : "s") }));
              fbtn.addEventListener("click", () => attachFamily(family));
              card.appendChild(fbtn);
              grid.appendChild(card);
            });
            moiPanel.appendChild(grid);
          }
        }
        if (moiSnapshot) {
          // Mid-"Replace" - offer a way back to the coverage view without
          // picking a new one.
          const cancelBtn = el("button.btn.sm.ghost", { type: "button", text: "Cancel", style: "margin-top:8px" });
          cancelBtn.addEventListener("click", () => { moiPicking = false; buildMoiPanel(); });
          moiPanel.appendChild(cancelBtn);
        }
        return;
      }

      // ---- Coverage state: moiSnapshot exists and we are not mid-Replace.
      moiPanel.setAttribute("role", "status"); moiPanel.setAttribute("aria-live", "polite");
      moiPanel.appendChild(el("div.eyebrow", { text: "Squad MOI coverage" }));
      const dueStr = moiSnapshot.dueDate ? new Date(moiSnapshot.dueDate + "T00:00:00").toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "no due date set";
      moiPanel.appendChild(el("p", { text: (moiSnapshot.name || "Your MOI") + " · due " + dueStr }));

      const tallyEl = el("p.hint");
      function refreshTally() {
        const briefedCount = roster.filter(briefedNow).length;
        tallyEl.textContent = briefedCount + " of " + roster.length + (roster.length === 1 ? " Soldier" : " Soldiers") + " briefed";
      }
      refreshTally();
      moiPanel.appendChild(tallyEl);

      if (!roster.length) {
        moiPanel.appendChild(el("p.hint", { text: "No Soldiers on the roster yet." }));
      } else {
        const rowsWrap = el("div");
        const indexed = roster.map((sol, idx) => ({ sol: sol, idx: idx }));
        const shown = moiListExpanded ? indexed : indexed.slice(0, MOI_LIST_CAP);
        shown.forEach((entry) => {
          const sol = entry.sol, idx = entry.idx;
          const row = el("div", { "data-moi-row-idx": String(idx), style: "margin-top:8px;padding-top:8px;border-top:1px solid var(--line)" });
          row.appendChild(el("div.k", { "data-moi-who": String(idx), text: moiWho(sol) }));
          // Same per-field date-input + persist() + hint-refresh shape as
          // every FIELDS row above (grep refreshHint()/inp.addEventListener
          // there) - just for one field, across every Soldier, in one place,
          // instead of once per Soldier's own card.
          const inp = el("input.ob-input", { type: "date", value: briefedNow(sol) ? sol.moiBriefed : "",
            "aria-label": "MOI briefed for roster entry " + (idx + 1), style: "width:100%;margin-top:4px" });
          row.appendChild(inp);
          const hintEl = el("div.hint");
          function refreshHint() { hintEl.textContent = moiHintFor(sol); }
          refreshHint();
          row.appendChild(hintEl);

          const rb = el("button.btn.sm.ghost", { type: "button", text: "Remind me", style: "margin-top:6px" });
          function refreshRemindVisibility() { rb.style.display = (briefedNow(sol) || !moiSnapshot.dueDate) ? "none" : ""; }
          refreshRemindVisibility();
          if (G.reminders && G.reminders.addManaged) {
            rb.addEventListener("click", async function () {
              const who = (sol.rank ? sol.rank + " " : "") + (sol.name || "Soldier " + (idx + 1));
              // No dedicated Reminders kind for an MOI briefing (same
              // no-kind-for-this gap NCOER already has above - remindKind:
              // "other") - "other" is the established fallback, not a new
              // one invented for this feature.
              const updated = await G.reminders.addManaged({ kind: "other", label: "Brief " + who + " on " + (moiSnapshot.name || "the MOI"), date: moiSnapshot.dueDate, source: "leader-moi:" + idx });
              if (!updated) { try { util.toast && util.toast("You've reached the " + G.reminders.MAX + "-reminder limit — remove an old one first."); } catch (e) {} return; }
              try { if (G.notify) await G.notify.scheduleForReminder(updated[updated.length - 1]); } catch (e) {}
              try { if (util.announce) util.announce("Reminder set: Brief " + who + "."); } catch (e) {}
              rb.disabled = true; rb.textContent = "Reminder set";
            });
            row.appendChild(rb);
          }

          inp.addEventListener("change", function () {
            sol.moiBriefed = inp.value;
            if (inp.value) sol.moiBriefedFor = moiSnapshot.importedAt; else delete sol.moiBriefedFor;
            persist();
            // Briefed: nothing left to remind about, so the reminder and its
            // scheduled notification go too.
            if (sol.moiBriefed) remapMoiReminders(function (n) { return n === idx ? null : n; });
            rb.disabled = false; rb.textContent = "Remind me"; // hidden while briefed; offered again if the date is cleared
            refreshHint(); refreshTally(); refreshRemindVisibility();
          });
          rowsWrap.appendChild(row);
        });
        moiPanel.appendChild(rowsWrap);
        if (!moiListExpanded && roster.length > MOI_LIST_CAP) {
          const more = el("button.btn.sm.ghost", { type: "button",
            text: "Show all " + roster.length + " (" + (roster.length - MOI_LIST_CAP) + " more)", style: "margin-top:8px" });
          more.addEventListener("click", function () { moiListExpanded = true; buildMoiPanel(); });
          moiPanel.appendChild(more);
        }
      }

      const actionsRow = el("div.btn-row", { style: "gap:8px;flex-wrap:wrap;margin-top:10px" });
      const replaceBtn = el("button.btn.sm.ghost", { type: "button", text: "Replace shared MOI" });
      replaceBtn.addEventListener("click", () => { moiPicking = true; buildMoiPanel(); });
      actionsRow.appendChild(replaceBtn);
      // Destructive-action confirm, mirroring this file's own "Clear
      // roster" pattern below (G.modal.confirm + danger:true) - deletes
      // ONLY the shared snapshot. Every Soldier's own moiBriefed date is
      // left exactly as recorded: it is the leader's own completed-action
      // record, not a live sync flag tied to the snapshot's existence.
      const detachBtn = el("button.btn.sm.ghost", { type: "button", text: "Detach shared MOI" });
      detachBtn.addEventListener("click", async () => {
        const yes = await G.modal.confirm(
          "Detach the shared MOI from this roster? Each Soldier's briefed date stays exactly as recorded - only the shared MOI snapshot goes.",
          { okText: "Detach", danger: true });
        if (!yes) return;
        await remapMoiReminders(function () { return null; });
        moiSnapshot = null; moiPicking = false;
        try { await G.db.del("kv", MOI_KEY); } catch (e) { /* offline-safe */ }
        try { util.toast && util.toast("Shared MOI detached."); } catch (e) {}
        try { if (util.announce) util.announce("Shared MOI detached."); } catch (e) {}
        buildMoiPanel();
      });
      actionsRow.appendChild(detachBtn);
      moiPanel.appendChild(actionsRow);
    }

    let filterTerm = "";
    // Each roster card below renders 2 text inputs, 4 date inputs, and 4
    // computed hint strings with their own change listeners - at real unit
    // scale (buildSummary's own comment above measured ~400 Soldiers) that
    // is 400 full card rebuilds on every keystroke into the filter box,
    // with no debounce to collapse a fast typist's keystrokes into one
    // rebuild and no cap to bound a single rebuild's size (task #231).
    // Same CAP value and "show all N (M more)" expander shape as
    // buildSummary's own SUMMARY_CAP just above - one file, one pattern.
    const LIST_CAP = 25;
    let listExpanded = false;
    // Roadmap Tier 5 (width-utilization audit, "(latent)" - only visible
    // once a roster is actually populated): every Soldier card used to be
    // appended straight to `list`, one full-width row after another, on
    // every viewport including a 1500px desktop. `cardsGrid` reuses the
    // same .card-results-grid utility career.js's NCOES ladder and half a
    // dozen other routes already share (see that class's own comment in
    // the CSS) rather than inventing a leader.js-specific grid - auto-fill/
    // minmax(260px,1fr) needs no media query of its own: it collapses to a
    // single column below ~530px of available width on its own (measured:
    // 375px viewport unchanged, still one column) and opens to 2-3 up once
    // the roster's own panel actually has the room (measured: 2-up at
    // 768-1023px and 1200-1499px, 3-up at >=1500px; it dips back to one
    // column at 1024-1199px because .list-detail's own >=1024px split
    // narrows this panel to ~464-580px there - real, honest available
    // space, not a bug). The "Show all N (M more)" expander button is
    // appended to `list` itself, OUTSIDE cardsGrid, so it naturally spans
    // full width instead of sitting inside a grid cell sized for a card.
    // A card this narrow (as little as 268px at 3-up) is exactly what made
    // fieldsGrid's own inline grid-template-columns override necessary
    // below - see that override's comment for the real overflow it fixed.
    const cardsGrid = el("div.card-results-grid");
    function buildList() {
      util.clear(list);
      util.clear(rosterList);
      util.clear(cardsGrid);
      // Filter by rank/initials substring, preserving each entry's REAL
      // index in `roster` (not its position in the filtered subset) - the
      // Remove button and every field's change handler below index into
      // the full roster array by that index, so filtering first without
      // tracking the real index would edit/remove the wrong entry.
      const term = filterTerm.trim().toLowerCase();
      const visible = term
        ? roster.map(function (sol, idx) { return { sol: sol, idx: idx }; })
                .filter(function (x) { return ((x.sol.rank || "") + " " + (x.sol.name || "")).toLowerCase().indexOf(term) !== -1; })
        : roster.map(function (sol, idx) { return { sol: sol, idx: idx }; });
      if (term && !visible.length) {
        list.appendChild(el("p.hint", { text: "No roster entries match “" + filterTerm.trim() + "”." }));
        return;
      }
      const shown = listExpanded ? visible : visible.slice(0, LIST_CAP);
      shown.forEach(function (entry, visiblePos) {
        const sol = entry.sol, idx = entry.idx;
        const worst = overdueFor(sol).filter(function (x) { return x.over !== null; }).sort(function (a, b) { return b.over - a.over; })[0];
        const row = el("button.list-detail-row", { type: "button", role: "option" }, [
          el("span.ldr-name", { text: (sol.rank ? sol.rank + " " : "") + (sol.name || "(unnamed)") }),
          worst ? el("span.ldr-badge", { text: worst.over + "d over" }) : null,
        ]);
        row.addEventListener("click", function () { jumpToSoldier(idx); });
        // Enhancement backlog round 4, "Keyboard Navigation & Semantic Roles"
        // bucket: rosterList declares role="listbox" with role="option" rows
        // (below) but never attached a keydown listener anywhere in this
        // file, so a keyboard user tabbed into the first row and then had
        // no way to move between the rest without leaving the listbox and
        // re-tabbing through the whole roster - every sibling list-detail-list
        // in the app (Doctrine/Dictionary/Resources's entryList, Money's
        // navList, Board Drill's catList) implements ArrowUp/ArrowDown row
        // navigation. Copies Money's navList keydown shape exactly (see its
        // own comment, index.html ~line 26628): no filter/search input sits
        // immediately above rosterList in this two-pane layout (filterInp is
        // part of the right-hand controls, not this left jump pane), so
        // ArrowUp from row 0 simply clamps rather than handing focus off.
        row.addEventListener("keydown", function (e) {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            const next = row.nextElementSibling;
            if (next) next.focus();
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            const prev = row.previousElementSibling;
            if (prev) prev.focus();
          }
        });
        rosterList.appendChild(row);

        // No margin-bottom here (unlike other .panel usages in this file) -
        // cardsGrid's own .card-results-grid gap:10px now provides the
        // spacing between cards, in both the stacked (narrow-width,
        // one-column) and side-by-side (gridded) cases, so a hand-set
        // margin would just double up on top of the grid gap.
        const card = el("div.panel", { "data-roster-idx": String(idx) });
        const head = el("div", { style: "display:flex;gap:8px;align-items:center;flex-wrap:wrap" });
        // Audit finding (rank/MOS scoping pass): rank was free text with no
        // link to the app's own canonical RANKS list (G.rankUtils, shared
        // with onboarding) - a "rank" that can't resolve to a tier can't
        // drive anything tier-aware elsewhere in the app. list= keeps this
        // a real text input (an existing hand-typed value still displays
        // and edits fine) rather than swapping in a <select> that could
        // silently reject data already saved before this change.
        const ranksListId = "roster-ranks-list";
        if (!document.getElementById(ranksListId) && G.rankUtils && G.rankUtils.RANKS) {
          const dl = el("datalist", { id: ranksListId });
          G.rankUtils.RANKS.forEach(function (r) { dl.appendChild(el("option", { value: r })); });
          document.body.appendChild(dl);
        }
        const rankIn = el("input.ob-input", { type: "text", value: sol.rank || "", placeholder: "Rank",
          list: (G.rankUtils && G.rankUtils.RANKS) ? ranksListId : null,
          "aria-label": "Rank for roster entry " + (idx + 1), style: "width:90px" });
        const nameIn = el("input.ob-input", { type: "text", value: sol.name || "", placeholder: "Initials",
          "aria-label": "Initials or roster number for entry " + (idx + 1), style: "flex:1;min-width:120px" });
        // Same MOS <datalist> pattern the onboarding role step and
        // career.js's own lookup already use - unlike rank, MOS never
        // existed on a roster entry at all, so a squad leader had no way
        // to see which of their Soldiers were in a shortage MOS or open
        // the Career Center for one of them specifically.
        const mosListId = "roster-mos-list";
        if (!document.getElementById(mosListId) && G.store && G.store.career) {
          const career = G.store.career() || { mos: [] };
          const mdl = el("datalist", { id: mosListId });
          (career.mos || []).forEach(function (m) { mdl.appendChild(el("option", { value: m.code, text: m.code + " — " + m.title })); });
          document.body.appendChild(mdl);
        }
        const mosIn = el("input.ob-input", { type: "text", value: sol.mos || "", placeholder: "MOS",
          list: mosListId, maxlength: 6,
          "aria-label": "MOS for roster entry " + (idx + 1), style: "width:80px" });
        // Sensitive-text check on ALL THREE of the roster card's free-text
        // boxes - Rank, MOS and Initials. (It used to run on Initials alone, on
        // the belief that was the roster's one free-text field; an SSN typed
        // into Rank was saved as typed.) The check used to put the old value
        // back and flash a two-second toast written for MOI import ("GUIDON
        // stopped this import...", "redacted ... before use") - the Soldier
        // watched their typing vanish, the words described something that had
        // not happened, and nothing stayed on screen to explain it. Now the
        // typed text stays exactly as typed (the check never edits anything),
        // the entry is simply not saved, and a plain message sits under the
        // field until the entry is fixed. Rank and MOS are saved in upper case,
        // so the upper-case form is checked too: marking syntax is only
        // recognised in capitals, and "secret//noforn" typed here would be
        // stored as "SECRET//NOFORN". A saved row is never re-checked when the
        // card draws, so an entry saved before this check existed still shows.
        function guardedField(input, msgId, msgAttr, instead, upper, save) {
          const msg = el("p.feedback.warn", { id: msgId, style: "margin:6px 0 0;display:none" });
          msg.setAttribute(msgAttr, String(idx));
          input.addEventListener("change", function () {
            const candidate = input.value.trim();
            const found = (G.opsecGuard && G.opsecGuard.screen)
              ? G.opsecGuard.screen(candidate).findings.concat(upper ? G.opsecGuard.screen(candidate.toUpperCase()).findings : [])
              : [];
            if (found.length) {
              msg.textContent = "Not saved — that looks like " + G.opsecGuard.listWhat(found) + ". " + instead;
              msg.style.display = "";
              input.setAttribute("aria-invalid", "true");
              input.setAttribute("aria-describedby", msg.id);
              try { if (util.announce) util.announce(msg.textContent); } catch (e) {}
              return;
            }
            msg.textContent = ""; msg.style.display = "none";
            input.removeAttribute("aria-invalid"); input.removeAttribute("aria-describedby");
            save(upper ? candidate.toUpperCase() : candidate);
          });
          return msg;
        }
        const rankMsg = guardedField(rankIn, "roster-rank-msg-" + idx, "data-roster-rank-msg", "Type a rank such as SGT or SFC instead.", true, function (v) { sol.rank = v; persist(); buildSummary(); refreshMoiWho(idx); });
        const mosMsg = guardedField(mosIn, "roster-mos-msg-" + idx, "data-roster-mos-msg", "Type an MOS code such as 11B instead.", true, function (v) { sol.mos = v; persist(); });
        const nameMsg = guardedField(nameIn, "roster-name-msg-" + idx, "data-roster-name-msg", "Use initials, a callsign, or a roster number instead.", false, function (v) { sol.name = v; persist(); buildSummary(); refreshMoiWho(idx); });
        head.appendChild(rankIn); head.appendChild(mosIn); head.appendChild(nameIn);

        const del = el("button.btn.sm.ghost", { type: "button", text: "Remove", "aria-label": "Remove roster entry " + (idx + 1), "data-visible-pos": String(visiblePos) });
        del.addEventListener("click", async function () {
          const label = (sol.rank ? sol.rank + " " : "") + (sol.name || "this entry");
          const yes = await G.modal.confirm("Remove " + label + " from the roster?", { okText: "Remove", danger: true });
          if (!yes) return;
          roster.splice(idx, 1); await persist();
          // Everyone below moved up one, so their briefing reminders do too.
          await remapMoiReminders(function (n) { return n === idx ? null : (n > idx ? n - 1 : n); });
          buildSummary(); buildList(); buildMoiPanel();
          // Deep-gap follow-up ("Screen-Reader Announcements" bucket): same
          // fix reminders.js's own row-remove handler already applies (see
          // its own "redraw() clears and rebuilds every row" comment,
          // index.html) - buildList() rebuilds every card fresh, so the
          // just-clicked Remove button no longer exists and keyboard focus
          // falls through to document.body. Land it on the Remove button
          // now at this same visible position, or the list container if
          // nothing remains.
          const buttons = cardsGrid.querySelectorAll("button[data-visible-pos]");
          const nextBtn = buttons[Math.min(visiblePos, buttons.length - 1)];
          if (nextBtn) nextBtn.focus(); else list.focus();
        });
        head.appendChild(del);
        card.appendChild(head);
        card.appendChild(rankMsg);
        card.appendChild(mosMsg);
        card.appendChild(nameMsg);

        // .panel-grid-2 (>=600px, see index.html) lays the 4 date fields out
        // 2x2 on a Fold5/tablet-class screen instead of 4 full-width rows -
        // roughly halves each card's height once a roster is actually
        // populated, without changing anything about the fields themselves.
        //
        // Roadmap Tier 5 (width-utilization audit) follow-up: .panel-grid-2's
        // own "1fr 1fr" is a fixed 2-column split with no minimum, sized off
        // VIEWPORT width - fine when this card was always the full detail-pane
        // width, but now that cardsGrid (below) can put 2-3 roster cards side
        // by side, a card's OWN width can drop as low as ~268px while the
        // viewport is still >=600px. A native <input type="date"> has a real,
        // unshrinkable min-content width (measured 151px) that "1fr 1fr" does
        // not respect, so at that card width the second date column measurably
        // overflowed the card by 18-63px (real bounding-rect measurement, not
        // a guess). Overriding grid-template-columns inline - while leaving
        // .panel-grid-2's own media-gated `display:grid` (and every OTHER
        // route's plain "1fr 1fr" usage) completely untouched - swaps just
        // this card's 2 date columns for an auto-fit/minmax(150px,1fr) grid:
        // it still shows 2x2 whenever the card is wide enough, but degrades
        // to a single column instead of overflowing when cardsGrid has
        // squeezed this particular card narrower than that.
        const fieldsGrid = el("div.panel-grid-2", { style: "grid-template-columns:repeat(auto-fit,minmax(150px,1fr))" });
        FIELDS.forEach(function (f) {
          const row = el("div", { style: "margin-top:8px" });
          const lab = el("div.k", { text: f.label });
          const inp = el("input.ob-input", { type: "date", value: sol[f.key] || "",
            "aria-label": f.label + " for roster entry " + (idx + 1), style: "width:100%;margin-top:4px" });
          row.appendChild(lab); row.appendChild(inp);
          const hintEl = el("div.hint");
          // Was computed once at render time and never touched again - the
          // change handler below only called buildSummary(), so after
          // editing a date the summary panel above correctly reflected the
          // new overdue status but THIS field's own hint text (right under
          // the input the user just edited) kept showing the stale value
          // until some unrelated action forced a full buildList() rebuild.
          // A visible contradiction between the summary and its own detail
          // card, right after the edit that caused it.
          function refreshHint() {
            const d = parseDate(sol[f.key]);
            if (d) {
              const since = daysSince(d), over = since - f.days;
              hintEl.textContent = over > 0
                ? since + " days ago - " + over + " days past the " + f.days + "-day mark. " + f.note
                : since + " days ago. Next due in " + (-over) + " days.";
            } else {
              hintEl.textContent = f.note;
            }
          }
          refreshHint();
          inp.addEventListener("change", function () { sol[f.key] = inp.value; persist(); buildSummary(); refreshHint(); });
          row.appendChild(hintEl);
          // Upgrade-roadmap first wave, item 8: "counseling" is a real,
          // already-defined Reminders kind (reminders.js's own KINDS[0])
          // that had zero integration anywhere in the app, despite THIS
          // being the one module whose stated purpose is tracking
          // counselling overdue-ness. Reuses the exact G.reminders.add() +
          // G.notify.scheduleForReminder() pattern records.js's cutoff
          // reminder already established, one row per Soldier (label names
          // them) rather than one shared reminder for the whole roster.
          //
          // Enhancement backlog round 4, "Isolated feature-parity gaps
          // across study and career tools" bucket: this was gated to
          // f.key === "counseled" only, even though FIELDS tracks four
          // equally time-boxed, equally overdue-tracked items (see
          // overdueFor() above, which already treats all four the same
          // way). Dropping the key check and reading f.remindKind/
          // f.remindLabel (set on every FIELDS entry above) instead of the
          // hardcoded "counseling"/"Counsel " turns this into the same
          // button for aft, wpn and ncoer too, with no other logic change.
          if (G.reminders && G.reminders.add) {
            const rb = el("button.btn.sm.ghost", { type: "button", text: "Remind me", style: "margin-top:6px" });
            rb.addEventListener("click", async function () {
              const last = parseDate(sol[f.key]);
              // Calendar-based (not ms-addition) so a DST transition between
              // `last` and the due date can't drift the result onto the
              // wrong calendar day - same pattern as G.streak's isoDate()/
              // yesterday() helpers in src/index.html. Date's y/m/d
              // constructor normalizes an out-of-range day (e.g. Feb 35)
              // into the correct following month on its own.
              const due = last ? new Date(last.getFullYear(), last.getMonth(), last.getDate() + f.days) : todayMid();
              const p = function (n) { return (n < 10 ? "0" : "") + n; };
              const dueIso = due.getFullYear() + "-" + p(due.getMonth() + 1) + "-" + p(due.getDate());
              const who = (sol.rank ? sol.rank + " " : "") + (sol.name || "Soldier " + (idx + 1));
              // source "leader": the label carries a roster name, so this row is the
              // roster's data under another key - backup.js keeps every row stamped
              // "leader..." out of a default backup, with the roster (the MOI
              // briefing reminder below already stamps "leader-moi:<n>").
              const updated = await G.reminders.add({ kind: f.remindKind, label: f.remindLabel + " " + who, date: dueIso, source: "leader" });
              if (!updated) { try { util.toast && util.toast("You've reached the " + G.reminders.MAX + "-reminder limit — remove an old one first."); } catch (e) {} return; }
              try { if (G.notify) await G.notify.scheduleForReminder(updated[updated.length - 1]); } catch (e) {}
              try { if (util.announce) util.announce("Reminder set: " + f.remindLabel + " " + who + "."); } catch (e) {}
              rb.disabled = true;
              rb.textContent = "Reminder set";
            });
            row.appendChild(rb);
          }
          fieldsGrid.appendChild(row);
        });
        card.appendChild(fieldsGrid);
        cardsGrid.appendChild(card);
      });
      list.appendChild(cardsGrid);
      if (!listExpanded && visible.length > LIST_CAP) {
        const more = el("button.btn.sm.ghost", { type: "button",
          text: "Show all " + visible.length + " (" + (visible.length - LIST_CAP) + " more)", style: "margin-top:8px" });
        more.addEventListener("click", function () { listExpanded = true; buildList(); });
        list.appendChild(more);
      }
    }

    const controls = el("div.panel", { style: "margin-bottom:10px" });
    const addBtn = el("button.btn.primary", { type: "button", text: "+ Add Soldier", style: "margin-right:6px" });
    addBtn.addEventListener("click", async function () {
      // moiBriefed: "" - stored inline exactly like counseled/aft/wpn/ncoer
      // above, a leader-entered date only, default unset. Not one of
      // FIELDS: see moiHintFor()'s own comment on why this field's shape
      // (one-time completion against a fixed due date) doesn't fit
      // overdueFor()'s recurring-cadence model.
      roster.push({ rank: "", name: "", mos: "", counseled: "", aft: "", wpn: "", ncoer: "", moiBriefed: "" });
      await persist(); buildSummary(); buildList(); buildMoiPanel();
    });
    const clrBtn = el("button.btn.sm.ghost", { type: "button", text: "Clear roster" });
    clrBtn.addEventListener("click", async function () {
      if (!roster.length) return;
      const yes = await G.modal.confirm(
        "Delete all " + roster.length + " roster entries from this device? This cannot be undone.",
        { okText: "Delete all", danger: true });
      if (!yes) return;
      roster = []; await persist(); await remapMoiReminders(function () { return null; }); buildSummary(); buildList(); buildMoiPanel();
    });
    controls.appendChild(addBtn); controls.appendChild(clrBtn);

    // Simple text filter for the full roster below - not needed at a
    // handful of entries, but a unit tracking a large number of Soldiers
    // had no way to jump to one without scrolling a list as long as the
    // page itself. Filters by rank or initials substring.
    const filterRow = el("div", { style: "margin-top:8px" });
    const filterInp = el("input.ob-input", { type: "search", placeholder: "Filter by rank or initials…",
      "aria-label": "Filter roster by rank or initials" });
    let filterDeb;
    filterInp.addEventListener("input", function () {
      filterTerm = filterInp.value;
      listExpanded = false; // a new search starts capped again, same as a fresh visit to this view
      clearTimeout(filterDeb);
      filterDeb = setTimeout(buildList, 120);
    });
    filterRow.appendChild(filterInp);
    controls.appendChild(filterRow);

    const rosterDetail = el("div");
    rosterDetail.appendChild(summary);
    rosterDetail.appendChild(moiPanel);
    rosterDetail.appendChild(controls);
    rosterDetail.appendChild(list);
    mount.appendChild(el("div.list-detail", {}, [rosterList, rosterDetail]));

    const foot = el("div.panel");
    foot.appendChild(el("div.eyebrow", { text: "Counselling, properly" }));
    foot.appendChild(el("p.hint", { text:
      "Tracking the date is the easy half. The counselling itself is a DA Form 4856, and GUIDON can build and export a real one." }));
    [["Counselling skill-builder", "#/counsel"], ["DA 4856 form", "#/forms"], ["Army writing", "#/write"]].forEach(function (pair) {
      const b = el("button.btn.sm.ghost", { type: "button", text: pair[0], style: "margin:6px 6px 0 0" });
      b.addEventListener("click", function () { location.hash = pair[1]; });
      foot.appendChild(b);
    });
    mount.appendChild(foot);

    buildSummary();
    buildList();
    buildMoiPanel();
  }

  G.leader = { render: render, FIELDS: FIELDS, KEY: KEY, overdueFor: overdueFor, MOI_KEY: MOI_KEY };
})();
// END leader.js
