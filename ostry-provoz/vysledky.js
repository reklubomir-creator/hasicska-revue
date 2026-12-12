"use strict";

// Vstupem je výhradně výstup readEditionFinalAssessments pro vedení.
function reportHasScore(item) {
  return item.kind === "quiz" ? Number.isFinite(item.percentage) : Boolean(item.result);
}
function reportScore(item) {
  if (item.kind === "quiz" && reportHasScore(item)) return item.percentage + " %";
  if (item.result) return item.result;
  if (!item.completed) return "Bez záznamu o průchodu";
  return item.kind === "quiz" ? "Bez odevzdaného kvízu" : "Čeká na hodnocení";
}
function reportSelection(data, unitId, stationId, missing, byStation) {
  const groups = new Map();
  for (const unit of data.units) {
    if (unitId && unit.id !== unitId) continue;
    for (const item of unit.assessments) {
      if ((stationId && item.stationId !== stationId) || (missing && reportHasScore(item))) continue;
      const key = byStation ? item.stationId : unit.id;
      if (!groups.has(key)) groups.set(key,{title:byStation ? item.name : unit.name,rows:[]});
      groups.get(key).rows.push({unit,item});
    }
  }
  return [...groups.values()];
}
function quizLine(person) {
  const seconds = Number(person.seconds) || 0;
  return [person.name, person.role, person.correct + "/" + person.total + " (" + person.percentage + " %)",
    Math.floor(seconds/60) + ":" + String(seconds % 60).padStart(2,"0")].join(" · ");
}
function reportTime(stamp) {
  return stamp ? new Date(stamp).toLocaleTimeString("cs-CZ",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Prague"}) : "";
}
function reportCsv(groups,year) {
  const rows = [["Ročník","Jednotka","Společný průjezd","Stanoviště","Výsledek","Dokončeno","Hodnotitel","Poznámka","Účastníci kvízu"]];
  for (const {rows:items} of groups) {
    for (const {unit,item} of items) {
      rows.push([year,unit.name,unit.sharedName,item.name,reportScore(item),reportTime(item.completedAt),item.reviewer,item.notes,
        (item.participants || []).map(quizLine).join("\n")]);
    }
  }
  const cell = value => {
    const raw = String(value ?? "");
    const safe = /^[\s\u0000-\u001f]*[=+@\-]/u.test(raw) ? "'" + raw : raw;
    return '"' + safe.replaceAll('"','""') + '"';
  };
  return "\uFEFF" + rows.map(row => row.map(cell).join(";")).join("\r\n") + "\r\n";
}
function editionReports(read, notify) {
  const el = id => document.getElementById(id);
  const panel = el("finalAssessments");
  const controls = el("reportControls");
  const by = el("reportGroup");
  const singleUnit = el("finalUnit");
  const singleStation = el("finalStation");
  const missing = el("reportMissing");
  const out = el("finalAssessmentRows");
  const status = el("reportStatus");
  const refresh = el("loadFinalAssessments");
  const print = el("reportPrint");
  const download = el("reportCsv");
  let data, generation = 0, groups = [], version, overview, loading = false;
  function choices(select, title, rows) {
    const chosen = select.value;
    select.replaceChildren(new Option(title,""), ...rows.map(([id,text]) => new Option(text,id)));
    if (rows.some(([key]) => key === chosen)) select.value = chosen;
  }
  function line(parent,tag,text,cls = "") {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = cls;
    parent.append(node);
    return node;
  }
  function render() {
    if (!data) return;
    const byStation = by.value === "station";
    groups = reportSelection(data,singleUnit.value,singleStation.value,missing.checked,byStation);
    out.replaceChildren();
    line(out,"h2",data.edition,"report-heading");
    const rows = groups.flatMap(group => group.rows);
    const count = rows.filter(({item}) => reportHasScore(item)).length;
    const summary = rows.length ? count + " z " + rows.length + " vyhodnoceno · " +
      (rows.length-count) + " bez výsledku" : missing.checked ? "Ve výběru nechybí žádné hodnocení." : "Pro výběr nejsou žádné záznamy.";
    const scope = [singleUnit.value && singleUnit.selectedOptions[0].text,
      singleStation.value && singleStation.selectedOptions[0].text,
      missing.checked && "Pouze chybějící výsledky"].filter(Boolean);
    line(out,"p",[...scope,summary].join(" · "),"report-summary");
    for (const group of groups) {
      const section = line(out,"section","","report-section");
      line(section,"h3",group.title);
      if (!byStation && group.rows[0].unit.sharedName) line(section,"p","Společný průjezd · " + group.rows[0].unit.sharedName,"muted");
      for (const {unit,item} of group.rows) {
        const card = line(section,"article","","report-row");
        const header = line(card,"div","","report-head");
        line(header,"strong",byStation ? unit.name : item.name);
        const tone = !reportHasScore(item) ? "incomplete" : item.kind === "quiz" ? "quiz" :
          item.result === "V pořádku" ? "good" : item.result === "Drobné nedostatky" ? "minor" : "major";
        line(header,"span",reportScore(item),"score " + tone);
        const info = [byStation && unit.sharedName, item.reviewer, reportTime(item.completedAt)].filter(Boolean);
        if (info.length) line(card,"p",info.join(" · "),"muted");
        if (item.notes) line(card,"p",item.notes,"report-notes");
        for (const person of item.participants || []) line(card,"p",quizLine(person),"quiz-person");
      }
    }
    print.disabled = download.disabled = !rows.length || loading || version !== overview.changedAt;
  }
  async function load() {
    if (!overview?.organizer || panel.hidden) return;
    const ticket = ++generation;
    loading = true;
    const stamp = overview.changedAt;
    refresh.disabled = print.disabled = download.disabled = true;
    status.textContent = "Načítám hodnocení…";
    try {
      const received = await read("readEditionFinalAssessments");
      if (ticket !== generation) return;
      data = received;
      version = stamp;
      loading = false;
      choices(singleUnit,"Všechny jednotky",data.units.map(unit => [unit.id,unit.name]));
      choices(singleStation,"Všechna stanoviště",(data.units[0]?.assessments || []).map(item => [item.stationId,item.name]));
      controls.hidden = false;
      status.textContent = "Načteno v " + new Date().toLocaleTimeString("cs-CZ") + " · Bez pohotovosti";
      render();
    } catch (error) {
      if (ticket !== generation) return;
      version = null;
      loading = false;
      status.textContent = "Nepodařilo se obnovit výsledky. " + (data ? "Zobrazené údaje mohou být starší." : "");
      notify(error.message);
    } finally { if (ticket === generation) refresh.disabled = false; }
  }
  panel.ontoggle = () => { if (panel.open && (!data || version !== overview?.changedAt)) load(); };
  refresh.onclick = load;
  for (const input of [singleUnit,singleStation,by,missing]) input.onchange = render;
  print.onclick = () => { window.focus(); window.print(); };
  download.onclick = () => {
    const blob = new Blob([reportCsv(groups,data.year)],{type:"text/csv;charset=utf-8"});
    const filename = "Hasicska-revue-" + data.year + "-hodnoceni.csv";
    const event = new CustomEvent("revueDownload",{cancelable:true,detail:{blob,filename}});
    if (document.dispatchEvent(event)) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url),10000);
    }
    status.textContent = "Připraveno pro Excel · " + groups.reduce((n,g) => n + g.rows.length,0) + " řádků.";
  };
  return {
    show(next) {
      overview = next;
      panel.hidden = !next.organizer || next.status === "preparation";
      if (!panel.hidden && panel.open && version !== next.changedAt) load();
    },
    reset() {
      generation++;
      loading = false;
      version = data = overview = null;
      groups = [];
      panel.open = false;
      controls.hidden = true;
      panel.hidden = true;
      out.replaceChildren();
      singleUnit.replaceChildren();
      singleStation.replaceChildren();
      by.value = "unit";
      missing.checked = false;
      status.textContent = "";
      refresh.disabled = false;
    }
  };
}
