(() => {
  const el = id => document.getElementById(id);
  const observer = new URLSearchParams(location.search).get("observer") === "1";
  const readAction = observer ? "readEditionObserver" : "readEditionProgress";
  if (observer) {
    el("progressTitle").textContent = "Náhled pro pozorovatele";
    el("credentialLabel").textContent = "Kód pozorovatele";
    document.title = "Pozorovatel · Hasičská revue";
  }
  const states = { preparation:"Příprava", waiting:"Čeká na uvolnění dalšího stanoviště", active:"Na stanovišti", enroute:"Na cestě", standby:"Pohotovost · pauza na zbrojnici", paused:"Mimořádná pauza", evaluating:"PRÁVĚ HODNOTÍ", finished:"Dokončeno", closed:"Uzavřeno" };
  let login, overview, overviewSignature, selected, draftKey, submission, pendingNotice, busy = false, reading = false;
  el("version").textContent = "Verze " + APP_VERSION;
  el("year").value = new URLSearchParams(location.search).get("rok") || new Date().getFullYear() + 1;

  async function api(action, payload = {}, session = login) {
    const response = await fetch(revueApiUrl(), {
      method:"POST", headers:{"Content-Type":"text/plain;charset=UTF-8"},
      body:JSON.stringify({action, ...session, ...payload}),
      signal:AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error("Server je nedostupný.");
    const data = await response.json();
    if (!data.ok) throw Object.assign(new Error(data.error),{code:data.code});
    return data;
  }

  function options(control, label, items) {
    const value = control.value;
    control.replaceChildren(new Option(label,""), ...items.map(item => new Option(item.name,item.id)));
    if (items.some(item => item.id === value)) control.value = value;
  }

  function render() {
    const stationFilter = el("stationFilter").value;
    const unitFilter = el("unitFilter").value;
    const stateFilter = el("stateFilter").value;
    renderStats(stationFilter);
    renderHistory(stationFilter,unitFilter);
    const gates = el("gates");
    const gateCount = overview.gates.filter(g => g.canOpen && (!stationFilter || stationFilter === g.stationId)).length;
    el("gatePanel").querySelector("summary").textContent = "Uvolnění stanovišť" + (gateCount ? " (" + gateCount + ")" : "");
    gates.replaceChildren();
    el("gatePanel").hidden = overview.organizer || overview.status !== "active" || !overview.gates.length;
    if (!el("gatePanel").hidden) {
      for (const gate of [...overview.gates].sort((a,b) => Number(b.canOpen) - Number(a.canOpen))) {
        if (stationFilter && stationFilter !== gate.stationId) continue;
        const station = overview.stations.find(item => item.id === gate.stationId);
        const row = document.createElement("article");
        const title = document.createElement("strong");
        title.textContent = station.name;
        const detail = document.createElement("p");
        detail.textContent = gate.ready ? "Připraveno přijmout jednotku."
          : gate.unitName ? (gate.canOpen ? "Dokončeno · " : "Obsazeno · ") + gate.unitName : "Stanoviště čeká na otevření.";
        row.append(title, detail);
        if (gate.canOpen) {
          row.className = "ready-card";
          const button = document.createElement("button");
          button.textContent = gate.unitId ? "Můžeme poslat novou jednotku" : "Otevřít volné stanoviště";
          button.onclick = async () => {
            if (busy) return;
            busy = true;
            button.disabled = true;
            try {
              await api("openEditionStation",{stationId:gate.stationId,unitId:gate.unitId});
              el("message").textContent = station.name + " · Stanoviště uvolněno.";
            } catch (error) {
              el("message").textContent = error.message;
            } finally {
              button.disabled = false;
              busy = false;
              refresh();
            }
          };
          row.append(button);
        }
        gates.append(row);
      }
    }
    const list = el("units");
    list.replaceChildren();
    for (const unit of overview.units) {
      const station = overview.stations.find(item => item.id === unit.stationId);
      if (unitFilter && unit.id !== unitFilter) continue;
      if (stateFilter && unit.state !== stateFilter) continue;
      if (stationFilter && station?.id !== stationFilter && unit.waitingFor !== stationFilter && !unit.delayed.includes(stationFilter)) continue;
      const row = document.createElement("article");
      const name = document.createElement("strong");
      name.textContent = unit.name;
      const detail = document.createElement("p");
      row.dataset.state = unit.state;
      const state = unit.quizCounts ? "Probíhá kvíz" : states[unit.state];
      detail.append(label("span",state,"state-tag"));
      if (station) detail.append(" ",station.name);
      if (overview.organizer && unit.waitingFor) {
        const target = overview.stations.find(s => s.id === unit.waitingFor);
        if (target) detail.append(" ",target.name,unit.waitingSince ? " · od " + time(unit.waitingSince) : "");
      }
      detail.classList.toggle("evaluating",unit.state === "evaluating");
      row.append(name,detail);
      if (overview.observer && station?.location) {
        const address = document.createElement("p");
        address.className = "muted";
        address.textContent = station.location;
        row.append(address);
      }
      if (overview.organizer && station) {
        const receipts = document.createElement("p");
        const format = time => new Date(time).toLocaleTimeString("cs-CZ",{hour:"2-digit",minute:"2-digit"});
        receipts.textContent = [
          unit.receivedAt ? "Pokyn přijat v " + format(unit.receivedAt) : "Přijetí pokynu nepotvrzeno",
          unit.arrivedAt ? "Příjezd potvrzen v " + format(unit.arrivedAt) : null
        ].filter(Boolean).join(" · ");
        row.append(receipts);
      }
      if (overview.organizer || (overview.observer && unit.remaining !== null)) {
        const progress = document.createElement("p");
        const completed = unit.completed.length ? unit.completed.join(", ") : "zatím žádné";
        const done = unit.completed.length;
        progress.className = "course-progress";
        const meter = document.createElement("progress");
        meter.max = Math.max(1,done + unit.remaining);
        meter.value = done;
        meter.setAttribute("aria-label","Absolvovaná soutěžní stanoviště");
        progress.append(meter," ",done + " / " + (done + unit.remaining));
        row.append(progress);
        if (done || unit.delayed.length) {
          const info = document.createElement("details");
          info.append(label("summary","Absolvovaná stanoviště"),label("p",completed));
          row.append(info);
        }
        if (unit.delayed.length) row.append(label("p","Chybí dodatečné hodnocení · " +
          unit.delayed.map(id => overview.stations.find(s => s.id === id)?.name).join(", "),"attention"));
      }
      const available = !overview.organizer && !overview.observer && overview.status === "active" ? [station, ...unit.delayed.map(id => overview.stations.find(item => item.id === id))] : [];
      for (const choice of available.filter(Boolean)) {
        if (stationFilter && choice.id !== stationFilter) continue;
        if (choice.kind === "standby" && !unit.arrivedAt && unit.state === "paused") continue;
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = choice.id !== unit.stationId ? "Dodatečně vyhodnotit · " + choice.name
          : choice.kind === "standby" ? (unit.arrivedAt ? "Ukončit pohotovost" : "Příjezd na zbrojnici") : choice.kind === "quiz" ? "Spravovat kvíz" : "Otevřít hodnocení";
        button.onclick = () => open(unit, choice);
        row.append(button);
      }
      list.append(row);
    }
    el("unitsTitle").textContent = "Jednotky (" + list.children.length + ")";
    if (!list.children.length) list.textContent = stationFilter || stateFilter || unitFilter ? "Žádné jednotky pro vybraný filtr." : "Nyní nečeká žádná jednotka.";
  }

  async function sendNotice(details) {
    if (busy) return;
    const signature = JSON.stringify([login.year, details]);
    if (pendingNotice?.signature !== signature) pendingNotice = {signature,eventId:crypto.randomUUID()};
    busy = true;
    el("organization").inert = true;
    try {
      await api("sendEditionNotice",{eventId:pendingNotice.eventId,...details});
      pendingNotice = null;
      el("noticeText").value = "";
      el("message").textContent = "Server změnu potvrdil.";
    } catch (error) {
      el("message").textContent = error.message;
    } finally {
      busy = false;
      el("organization").inert = false;
      refresh();
    }
  }

  function renderOrganization(data) {
    const visible = data.organizer && data.status === "active";
    el("organization").hidden = !visible;
    if (!visible) return;
    const select = el("noticeRecipient");
    const current = select.value;
    select.replaceChildren(new Option("Všechny jednotky","*"), ...data.units.map(unit => new Option(unit.name,unit.id)));
    if ([...select.options].some(option => option.value === current)) select.value = current;
    const list = el("activePauses");
    list.replaceChildren();
    for (const pause of data.pauses) {
      const row = document.createElement("article");
      const unit = data.units.find(item => item.id === pause.unitId);
      const detail = document.createElement("p");
      const end = new Date(pause.endsAt).toLocaleTimeString("cs-CZ",{hour:"2-digit",minute:"2-digit"});
      detail.textContent = (unit?.name || "Všechny jednotky") + " · Pauza do " + end;
      row.append(detail);
      list.append(row);
    }
  }

  el("sendNotice").onclick = () => {
    const text = el("noticeText").value.trim();
    if (!text) {
      el("message").textContent = "Napiš text zprávy.";
      el("noticeText").focus();
      return;
    }
    sendNotice({unitId:el("noticeRecipient").value,text});
  };

  const reports = editionReports(api, text => { el("message").textContent = text; });
  const time = stamp => new Date(stamp).toLocaleTimeString("cs-CZ",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Prague"});
  const label = (tag,text,cls = "") => {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = cls;
    return node;
  };
  function renderStats(stationFilter) {
    const stats = el("totals");
    stats.hidden = !overview.organizer && !overview.observer || overview.status === "preparation";
    stats.replaceChildren();
    if (!stats.hidden) {
      const units = overview.units;
      const count = (...keys) => units.filter(item => keys.includes(item.state)).length;
      const total = units.reduce((n,u) => n + u.completed.length,0);
      const maximum = units.reduce((n,u) => n + u.remaining,total);
      for (const [text,number] of [["Na cestě",count("enroute")],["Čeká na přesun",count("waiting")],
        ["V cíli",count("finished") + " / " + units.length],["Průchody", total + " / " + maximum]]) {
        const card = document.createElement("div");
        card.append(label("span",text),label("strong",number));
        stats.append(card);
      }
    }
    const board = el("stationRows");
    board.replaceChildren();
    el("stationBoard").hidden = !overview.organizer || overview.status !== "active";
    if (!el("stationBoard").hidden) {
      for (const gate of overview.gates) {
        if (stationFilter && gate.stationId !== stationFilter) continue;
        const station = overview.stations.find(item => item.id === gate.stationId);
        const unit = overview.units.find(u => u.id === gate.unitId);
        const ready = gate.ready ? "Volné pro další jednotku" : !unit ? "Čeká na otevření" :
          unit.stationId !== station.id ? "Dokončeno, čeká na uvolnění" : states[unit.state];
        const card = document.createElement("article");
        card.append(label("strong",station.name), label("p",[gate.unitName,ready].filter(Boolean).join(" · ")));
        if (gate.waiting?.length) card.append(label("p","Na přesun čeká " + gate.waiting.join(", "),"attention"));
        board.append(card);
      }
    }
  }

  function renderHistory(stationFilter,unitFilter) {
    const history = el("reviewHistory");
    const reviews = (overview.reviews || []).filter(r => (!stationFilter || stationFilter === r.stationId) && (!unitFilter || unitFilter === r.unitId));
    history.hidden = !reviews.length || overview.organizer || observer;
    const rows = el("reviewRows");
    rows.replaceChildren();
    if (history.hidden) return;
    history.querySelector("summary").textContent = "Uložená hodnocení (" + reviews.length + ")";
    for (const review of reviews) {
      const station = overview.stations.find(s => s.id === review.stationId);
      const reviewer = overview.reviewers.find(r => r.id === review.reviewerId);
      const card = document.createElement("article");
      card.append(label("strong",review.unitName + " · " + station.name),label("p",review.result),
        label("p",review.notes,"report-notes"),label("p",[reviewer?.name,time(review.completedAt)].filter(Boolean).join(" · "),"muted"));
      if (reviewer && overview.status === "active") {
        const edit = label("button","Upravit zápis","secondary");
        edit.type = "button";
        edit.onclick = () => open({id:review.unitId,name:review.unitName,delayed:[]},station,review);
        card.append(edit);
      }
      rows.append(card);
    }
  }

  function showQuizCounts(unit) {
    const counts = unit?.quizCounts || [];
    const panel = el("editionQuizCounts");
    panel.replaceChildren();
    if (!counts.length) return;
    panel.append(label("strong","Odevzdané kvízy"));
    for (const group of counts) panel.append(label("p",group.name + " · " + group.submitted));
  }

  function syncStatus(ok) {
    const field = el("syncProgress");
    field.textContent = ok ? "Aktualizováno v " + new Date().toLocaleTimeString("cs-CZ") :
      "Spojení přerušeno. Zobrazené údaje mohou být starší.";
    field.classList.toggle("attention",!ok);
  }

  function showOverview(data) {
    syncStatus(true);
    const signature = JSON.stringify(data);
    if (overviewSignature === signature) return;
    const first = !overview;
    overviewSignature = signature;
    overview = data;
    if (first) el("gatePanel").open = !data.organizer && (data.gates.length === 1 || data.gates.some(gate => gate.canOpen));
    document.body.dataset.role = data.organizer ? "lead" : observer ? "observer" : "review";
    el("progressTitle").textContent = observer ? "Pozorovatel" : !data.organizer ? "Hodnocení stanoviště" :
      data.status === "archived" ? "Archiv ročníku" : "Průběh soutěže";
    el("edition").textContent = data.edition;
    const preparation = data.observer ? data.preparation : null;
    el("observerPreparation").hidden = !preparation;
    if (preparation) {
      const {startsAt,venue,meetingPlace} = preparation;
      const date = startsAt ? new Date(startsAt) : null;
      const fields = {
        observerEventWhen:date && !Number.isNaN(date.getTime())
          ? "Termín: " + date.toLocaleString("cs-CZ",{dateStyle:"long",timeStyle:"short"}) : "",
        observerEventWhere:venue ? "Místo: " + venue : "",
        observerMeeting:meetingPlace ? "Sraz: " + meetingPlace : ""
      };
      for (const [id,text] of Object.entries(fields)) {
        el(id).textContent = text;
        el(id).hidden = !text;
      }
      el("observerPreparationTitle").textContent = Object.values(fields).some(Boolean)
        ? "Informace před startem" : "Pořadatel zatím nezveřejnil údaje o akci.";
    }
    reports.show(data);
    options(el("stateFilter"),"Všechny stavy",Object.entries(states).map(([id,name]) => ({id,name})));
    for (const option of el("stateFilter").options) {
      option.hidden = Boolean(option.value && !data.units.some(u => u.state === option.value) && !option.selected);
    }
    el("stateFilter").parentElement.hidden = data.status === "preparation";
    el("stationFilter").parentElement.hidden = data.status === "preparation";
    if (selected) showQuizCounts(data.units.find(unit => unit.id === selected.unitId));
    options(el("stationFilter"),"Všechna dostupná stanoviště",data.stations);
    options(el("unitFilter"),"Všechny dostupné jednotky",data.units);
    el("overview").hidden = Boolean(selected);
    render();
    renderOrganization(data);
  }

  let refreshNeeded = false;
  let mutation = 0;
  async function refresh() {
    if (!login || document.hidden) return;
    if (reading) { refreshNeeded = true; return; }
    if (busy) return;
    const version = mutation;
    reading = true;
    const session = login;
    try {
      const data = await api(readAction, {}, session);
      if (login === session && version === mutation) {
        showOverview(data);
      }
    } catch (error) {
      if (login === session && error.code === "EDITION_CLOSED") {
        if (selected) {
          stopDictation();
          selected = null;
          el("assessment").hidden = true;
        }
        el("switchEdition").click();
        el("message").textContent = error.message;
      } else if (login === session) syncStatus(false);
    } finally {
      reading = false;
      if (refreshNeeded) { refreshNeeded = false; refresh(); }
    }
  }

  function open(unit, station, review = null) {
    selected = { unitId:unit.id, stationId:station.id, arrived:Boolean(unit.arrivedAt) };
    if (review) selected.replaceSubmissionId = review.submissionId;
    el("saveReview").textContent = review ? "Uložit opravu" : "Uložit hodnocení";
    const delayed = unit.delayed.includes(station.id);
    const passes = ["standby","quiz"].includes(station.kind);
    el("overview").hidden = true;
    el("assessment").hidden = false;
    el("assessmentTitle").textContent = unit.name + " · " + station.name;
    options(el("reviewer"),"Vyber hodnotitele",overview.reviewers.filter(item => item.stationId === station.id));
    if (el("reviewer").options.length === 2) el("reviewer").selectedIndex = 1;
    el("reviewer").parentElement.hidden = passes;
    el("reviewer").required = !passes;
    el("reviewer").disabled = false;
    if (review) {
      el("reviewer").value = review.reviewerId;
      el("reviewer").disabled = true;
    }
    el("start").hidden = delayed || passes || Boolean(review);
    el("standbyArrival").hidden = station.kind !== "standby" || selected.arrived;
    el("start").textContent = unit.arrivedAt ? "Zahájit hodnocení" : "Potvrdit příjezd a zahájit hodnocení";
    el("assessmentFields").hidden = !delayed && !review;
    el("editionQuiz").hidden = station.kind !== "quiz";
    el("startEditionQuiz").hidden = false;
    el("startEditionQuiz").textContent = unit.arrivedAt ? "Otevřít kvíz a zobrazit QR" : "Potvrdit příjezd a otevřít kvíz";
    el("editionQuizQr").hidden = true;
    el("editionQuizQr").replaceChildren();
    el("editionQuizLink").hidden = true;
    el("editionQuizLink").removeAttribute("href");
    el("closeEditionQuiz").hidden = true;
    el("passage").hidden = delayed || !unit.arrivedAt || !["studna","standby"].includes(station.kind);
    el("passage").textContent = station.kind === "standby" ? "Ukončit pohotovost"
      : "Potvrdit průchod stanovištěm";
    el("message").textContent = "";
    el("dictationStatus").textContent = "";
    showQuizCounts(unit);
    loadDraft(review);
    el("progressTitle").scrollIntoView({block:"start"});
    if (selected.arrived && !delayed && !passes && el("reviewer").value) beginAssessment();
  }

  function loadDraft(review = null) {
    draftKey = "hasicskaRevueEditionDraft:" + JSON.stringify([login.year, selected.unitId, selected.stationId, el("reviewer").value]);
    if (review) draftKey += ":edit:" + review.submissionId;
    submission = null;
    let draft;
    try { draft = JSON.parse(localStorage.getItem(draftKey)); } catch (error) {}
    el("notes").value = draft?.notes ?? review?.notes ?? "";
    const result = resultOptions.find(option => option.value === (draft?.result ?? review?.result)) || resultOptions[0];
    result.checked = true;
    submission = draft?.submission || null;
    el("draftStatus").textContent = draft ? "Koncept obnoven." : "";
  }

  function storeDraft() {
    try {
      localStorage.setItem(draftKey, JSON.stringify({ notes:el("notes").value, result:selectedResult(), submission }));
      el("draftStatus").textContent = "Koncept uložen v zařízení.";
    } catch (error) {
      el("draftStatus").textContent = "Koncept se nepodařilo uložit do zařízení.";
    }
  }

  async function update(action, extra = {}) {
    if (busy) return false;
    busy = true;
    mutation++;
    el("assessment").inert = true;
    el("message").textContent = "Ukládám…";
    try {
      await api(action,{...selected,reviewerId:el("reviewer").value,...extra});
      el("message").textContent = "Server změnu potvrdil.";
      return true;
    } catch (error) {
      el("message").textContent = error.message;
      return false;
    } finally {
      el("assessment").inert = false;
      busy = false;
    }
  }

  function closeAssessment() {
    stopDictation();
    selected = null;
    el("assessment").hidden = true;
    el("overview").hidden = false;
    el("overview").scrollIntoView({block:"nearest"});
    refresh();
  }

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const microphone = el("dictateNotes");
  const voiceStatus = el("dictationStatus");
  const notes = el("notes");
  let recognition = null;

  function stopDictation() {
    if (!recognition) return;
    const speech = recognition;
    recognition = null;
    speech.abort();
    notes.readOnly = false;
    microphone.textContent = "🎙 Diktovat poznámku";
  }

  microphone.onclick = () => {
    if (recognition) {
      recognition.stop();
      return;
    }
    if (!SpeechRecognition) {
      voiceStatus.textContent = "Tento prohlížeč nepodporuje webové diktování. Použij mikrofon na klávesnici telefonu.";
      notes.focus();
      return;
    }
    const speech = new SpeechRecognition();
    recognition = speech;
    const original = notes.value.trimEnd();
    const key = draftKey;
    let hadError = false;
    speech.lang = "cs-CZ";
    speech.continuous = true;
    speech.interimResults = true;
    notes.readOnly = true;
    microphone.textContent = "Zastavit diktování";
    voiceStatus.textContent = "Poslouchám…";
    speech.onresult = event => {
      if (recognition !== speech || draftKey !== key) return;
      const transcript = liveDictationText(event.results,/Android/i.test(navigator.userAgent));
      if (!transcript) return;
      const next = [original,transcript].filter(Boolean).join(" ").slice(0,notes.maxLength);
      if (next !== notes.value) {
        notes.value = next;
        submission = null;
        storeDraft();
      }
    };
    speech.onerror = () => {
      if (recognition !== speech) return;
      hadError = true;
      voiceStatus.textContent = "Diktování se nepodařilo. Zkontroluj oprávnění mikrofonu nebo použij diktování klávesnice.";
    };
    speech.onend = () => {
      if (recognition !== speech) return;
      recognition = null;
      notes.readOnly = false;
      microphone.textContent = "🎙 Diktovat poznámku";
      if (!hadError) voiceStatus.textContent = "Diktování ukončeno. Zkontroluj přepis před uložením.";
    };
    try { speech.start(); }
    catch (error) {
      stopDictation();
      voiceStatus.textContent = "Diktování se nepodařilo spustit.";
    }
  };

  el("login").onsubmit = async event => {
    event.preventDefault();
    if (busy || selected) return;
    const session = { year:Number(el("year").value), credential:el("credential").value.trim() };
    el("overview").hidden = true;
    login = null;
    overview = null;
    overviewSignature = null;
    el("organization").open = false;
    busy = true;
    try {
      showOverview(await api(readAction,{},session));
      login = session;
      el("login").hidden = true;
      el("credential").value = "";
      el("edition").focus({preventScroll:true});
      el("message").textContent = "";
    } catch (error) {
      el("message").textContent = error.message;
    } finally { busy = false; }
  };
  el("switchEdition").onclick = () => {
    if (busy) return;
    login = null;
    overview = null;
    overviewSignature = null;
    pendingNotice = null;
    reports.reset();
    for (const id of ["units","gates","reviewRows","stationRows","reviewer","stationFilter","unitFilter","stateFilter","noticeRecipient"]) {
      el(id).replaceChildren();
    }
    el("notes").value = "";
    el("editionQuizQr").replaceChildren();
    el("editionQuizLink").removeAttribute("href");
    el("reviewHistory").open = el("stationBoard").open = false;
    delete document.body.dataset.role;
    el("noticeText").value = "";
    el("overview").hidden = true;
    el("message").textContent = "";
    el("login").hidden = false;
    el("year").focus();
  };
  el("stateFilter").onchange = render;
  el("reloadProgress").onclick = refresh;
  window.addEventListener("offline", () => syncStatus(false));
  el("stationFilter").onchange = render;
  el("unitFilter").onchange = render;
  el("reviewer").onchange = () => {
    stopDictation();
    loadDraft();
    if (selected.arrived && !el("start").hidden && el("reviewer").value) beginAssessment();
  };
  const resultOptions = [...document.querySelectorAll('input[name="assessmentResult"]')];
  function selectedResult() {
    return resultOptions.find(option => option.checked).value;
  }
  for (const field of [...resultOptions,notes]) {
    field.oninput = () => { submission = null; storeDraft(); };
  }
  async function beginAssessment() {
    if (!el("reviewer").reportValidity()) return;
    if (await update("startEditionAssessment")) {
      el("reviewer").disabled = true;
      el("start").hidden = true;
      el("assessmentFields").hidden = false;
      el("passage").hidden = overview.stations.find(station => station.id === selected.stationId)?.kind !== "studna";
      el("notes").focus({preventScroll:true});
    }
  }
  el("start").onclick = beginAssessment;
  async function editionQuizAction(action, payload = {}) {
    if (busy || !selected) return null;
    busy = true;
    el("assessment").inert = true;
    try {
      mutation++;
      return await api(action,{...selected,...payload});
    } catch (error) {
      el("message").textContent = error.message;
      return null;
    } finally {
      busy = false;
      el("assessment").inert = false;
    }
  }
  el("startEditionQuiz").onclick = async () => {
    const result = await editionQuizAction("startEditionQuiz");
    if (!result) return;
    const url = new URL("index.html",location.href);
    url.search = new URLSearchParams({quizYear:login.year,quizToken:result.token});
    const qr = el("editionQuizQr");
    qr.replaceChildren();
    new QRCode(qr,{text:url.href,width:208,height:208});
    qr.hidden = false;
    el("editionQuizLink").href = url.href;
    el("editionQuizLink").hidden = false;
    el("startEditionQuiz").hidden = true;
    el("closeEditionQuiz").hidden = false;
    el("message").textContent = "Kvíz je otevřený. Účastníci mohou načíst QR kód.";
    refresh();
  };
  el("closeEditionQuiz").onclick = async () => {
    const counts = overview.units.find(unit => unit.id === selected.unitId)?.quizCounts || [];
    const skipped = counts.filter(group => !group.submitted).map(group => group.name);
    const warning = skipped.length ? "Bez odpovědí · " + skipped.join(", ") + ". " : "";
    if (!confirm(warning + "Uzavřít příjem odpovědí a dokončit stanoviště?")) return;
    let result = await editionQuizAction("closeEditionQuiz");
    if (result?.needsConfirmation) {
      if (!confirm("Zatím nikdo neodevzdal odpovědi. Dokončit stanoviště bez výsledku?")) return;
      result = await editionQuizAction("closeEditionQuiz",{confirmEmpty:true});
    }
    if (!result) return;
    el("gatePanel").open = true;
    closeAssessment();
    el("message").textContent = result.summary.map(item => item.unit + " · " +
      (item.percentage === null ? "bez odevzdaného kvízu" : item.percentage + " %")).join(" | ");
  };
  el("standbyArrival").onclick = async () => {
    if (await update("confirmEditionStandbyArrival")) {
      el("standbyArrival").hidden = true;
      el("passage").hidden = false;
      el("message").textContent = "Příjezd potvrzen. Jednotka je na pohotovosti.";
    }
  };
  el("passage").onclick = async () => {
    if (recognition) { recognition.stop(); return; }
    if (el("reviewer").required && !el("reviewer").reportValidity()) return;
    if (await update("completeEditionPassage")) {
      el("gatePanel").open = true;
      closeAssessment();
    }
  };
  el("assessment").onsubmit = async event => {
    event.preventDefault();
    if (busy || el("assessmentFields").hidden) return;
    if (recognition) {
      recognition.stop();
      voiceStatus.textContent = "Po dokončení přepisu zkontroluj poznámku a ulož hodnocení.";
      return;
    }
    submission ||= crypto.randomUUID();
    storeDraft();
    if (await update("saveEditionAssessment",{ result:selectedResult(), notes:el("notes").value, submissionId:submission })) {
      try {
        const savedDraft = JSON.parse(localStorage.getItem(draftKey));
        if (savedDraft?.submission === submission) localStorage.removeItem(draftKey);
      } catch (error) {}
      if (!selected.replaceSubmissionId) el("gatePanel").open = true;
      el("message").textContent = selected.replaceSubmissionId ? "Oprava uložena. Průchod se nezměnil." : "Hodnocení uloženo.";
      closeAssessment();
    }
  };
  el("back").onclick = closeAssessment;
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("online", refresh);
  setInterval(refresh, 5000);

function liveDictationText(results, removeAndroidOverlap) {
  const words = [];
  const normalized = [];
  const normalize = word => word.toLocaleLowerCase("cs-CZ").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu,"");
  for (const result of Array.from(results)) {
    const fragment = (result[0]?.transcript || "").trim();
    if (!fragment) continue;
    const incoming = fragment.split(/\s+/);
    if (!removeAndroidOverlap) {
      words.push(...incoming);
      continue;
    }
    const keys = incoming.map(normalize);
    let overlap = Math.min(normalized.length,keys.length);
    while (overlap > 0 && !keys.slice(0,overlap).every((key,index) =>
      key && key === normalized[normalized.length - overlap + index])) overlap--;
    if (overlap === keys.length && !result.isFinal) continue;
    words.push(...incoming.slice(overlap));
    normalized.push(...keys.slice(overlap));
  }
  return words.join(" ");
}
})();
