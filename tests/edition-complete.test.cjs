const assert = require("node:assert/strict");
const { randomUUID,randomBytes } = require("node:crypto");
const { test } = require("node:test");
const { createAppsScript } = require("./fixtures/apps-script.cjs");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");

const year = 2027, credential = "vedeni-test", observer = "pozorovatel-test";
function fixture() {
  const ids = Array.from({length:8},(_,n) => "u" + n);
  const stations = ["studna","scored","scored","scored","standby","scored","scored","quiz"]
    .map((kind,i) => ({id:"s" + i,kind,name:"Stanoviště " + i}));
  const codes = Object.fromEntries(stations.map(s => [s.name,"test-" + s.id]));
  const app = createAppsScript({ORGANIZER_PIN:credential,EDITION_OBSERVER_CODE:observer,
    ASSESSMENT_STATION_TOKENS:JSON.stringify(codes)});
  const model = {
    year,name:"Test ročníku",status:"preparation",
    units:[...ids.slice(0,7),"a","b"].map(id => ({id,name:"Jednotka " + id})),
    merges:[{id:"u7",unitIds:["a","b"]}],commanders:[],observers:[],
    stations,draw:ids.map((unitId,n) => ({id:"d"+n,unitId,stationId:stations[n].id})),
    reviewers:stations.map(s => ({id:"r" + s.id,stationId:s.id,name:"Hodnotitel " + s.id}))
  };
  const post = (action,opts={}) => app.post({action,year,credential,...opts});
  function ok(action,opts) {
    const data = post(action,opts);
    assert.equal(data.ok,true,action+" "+(data.error || ""));
    return data;
  }
  const prep = ok("saveCompetitionEdition",{edition:model,expectedRevision:null}).edition;
  const start = () => ok("saveCompetitionEdition",{edition:{...prep,status:"active"},expectedRevision:prep.revision,
    dispatchChanges:stations.map(s => ({stationId:s.id,message:"SMS " + s.id,expectedMessage:""}))}).edition;
  const review = (stationId,unitId) => ({stationId,unitId,credential:"test-"+stationId,reviewerId:"r"+stationId});
  return {app,ids,model,stations,post,ok,prep,start,review};
}

test("všech 8 týmů projde osm kol, 56 průchodů dá 63 samostatných výsledků bez pohotovosti", () => {
  const {app,ids,stations,ok,post,start,review} = fixture();
  const tokens = ids.map(unitId => {
    const token = randomBytes(32).toString("hex");
    ok("issueUnitAccess",{unitId,token});
    assert.equal(ok("readUnitDashboard",{token}).dashboard.station,null);
    return token;
  });
  const active = start();
  for (let round=0;round<8;round++) {
    const visits = [];
    for (const [i,id] of ids.entries()) {
      const station = stations[(round+i)%8];
      const visit = review(station.id,id);
      const token = tokens[i];
      const before = ok("readUnitDashboard",{token}).dashboard;
      assert.deepEqual(before.station,{number:(round+i)%8+1});
      assert.equal(before.dispatch.message,"SMS "+station.id);
      assert.equal(post("openEditionStation",visit).ok,false);
      assert.equal(post("startEditionAssessment",{...visit,credential}).ok,false);
      if (station.kind === "standby") {
        ok("confirmEditionStandbyArrival",visit);
        ok("confirmEditionStandbyArrival",visit);
        ok("completeEditionPassage",visit);
      } else if (station.kind === "quiz") {
        const session = ok("startEditionQuiz",visit);
        for (const member of id === "u7" ? ["a","b"] : [id]) {
          const attempt = {quizYear:year,unit:member,name:"Účastník "+member,attemptId:randomUUID(),
            token:session.token,role:"Velitel",answers:[],durationSeconds:64};
          const result = ok("submit",attempt);
          assert.deepEqual(ok("submit",attempt),result);
          assert.equal(post("submit",{...attempt,attemptId:randomUUID()}).ok,false);
        }
        const state = ok("readEditionProgress",visit).units.find(unit => unit.id === id);
        assert.equal(state.quizCounts.length,id === "u7" ? 2 : 1);
        assert.ok(state.quizCounts.every(group => group.submitted === 1));
        assert.ok(!JSON.stringify(state).includes("Účastník"));
        ok("closeEditionQuiz",visit);
        assert.equal(post("saveEditionMemberQuiz",{...visit,unitId:id === "u7" ? "a" : id,percentage:10,expectedPercentage:0}).ok,false);
      } else {
        ok("startEditionAssessment",visit);
        if (station.kind === "studna") ok("completeEditionPassage",visit);
        ok("saveEditionAssessment",{...visit,submissionId:randomUUID(),notes:"Test "+id,result:"V pořádku"});
      }
      visits.push(visit);
      const after = ok("readUnitDashboard",{token}).dashboard;
      assert.equal(after.station,null);
      assert.equal(after.state,round === 7 ? "finished" : "waiting");
      assert.ok(!JSON.stringify(after).includes("waitingFor"));
    }
    const progress = ok("readEditionProgress");
    assert.equal(progress.gates.reduce((n,g) => n + g.waiting.length,0),round === 7 ? 0 : 8);
    if (round !== 7) assert.equal(progress.units[0].waitingFor,stations[(round+1)%8].id);
    const publicView = ok("readEditionObserver",{credential:observer});
    assert.ok(!JSON.stringify(publicView).includes("waitingFor"));
    assert.deepEqual(publicView.gates,[]);
    for (const visit of visits) ok("openEditionStation",visit);
  }
  const lead = ok("readEditionProgress");
  assert.ok(lead.units.every(u => u.state === "finished" && !u.remaining));
  assert.equal(lead.units.reduce((n,u) => n + u.completed.length,0),56);
  assert.equal(ok("readUnitDashboard",{token:tokens[7]}).dashboard.completedCount,7);
  const result = ok("readEditionFinalAssessments");
  assert.equal(result.units.length,9);
  const rows = result.units.flatMap(u => u.assessments);
  assert.equal(rows.length,63);
  assert.ok(rows.every(i => i.completed && i.kind !== "standby"));
  for (const unit of result.units) {
    const item = unit.assessments.find(item => item.kind === "quiz");
    assert.equal(item.percentage,0);
    assert.deepEqual(item.participants.map(p => p.name),["Účastník "+unit.id]);
  }
  const archived = ok("saveCompetitionEdition",{edition:{...active,status:"archived"},expectedRevision:active.revision}).edition;
  assert.equal(post("saveCompetitionEdition",{edition:{...archived,status:"preparation"},expectedRevision:archived.revision}).ok,false);
  assert.deepEqual(ok("readEditionFinalAssessments").units,result.units);
  assert.equal(post("readUnitDashboard",{token:tokens[0]}).code,"INVALID_UNIT_ACCESS");
  assert.equal(app.sheets.has("Výsledky"),false);
});

test("konflikt jediné SMS zabrání spuštění i částečnému uložení ostatních zpráv", () => {
  const {post,ok,prep} = fixture();
  ok("saveEditionDispatchMessage",{stationId:"s1",message:"Aktuální",expectedMessage:""});
  const result = post("saveCompetitionEdition",{edition:{...prep,status:"active"},expectedRevision:prep.revision,dispatchChanges:[
    {stationId:"s0",message:"Rozpracováno",expectedMessage:""},
    {stationId:"s1",message:"Starší",expectedMessage:""}
  ]});
  assert.equal(result.ok,false);
  const saved = ok("readEditionProgress");
  assert.equal(saved.status,"preparation");
  assert.equal(saved.stations[0].dispatchMessage,"");
  assert.equal(saved.stations[1].dispatchMessage,"Aktuální");
  assert.equal(ok("listCompetitionEditions").editions[0].revision,prep.revision);
});

test("oprava vyžaduje správné stanoviště, hodnotitele a verzi, nemění čas průchodu", () => {
  const {ok,post,start,review} = fixture();
  start();
  const first = {...review("s1","u1"),result:"V pořádku",notes:"První zápis",submissionId:randomUUID()};
  ok("startEditionAssessment",first);
  ok("saveEditionAssessment",first);
  ok("openEditionStation",first);
  const initial = ok("readEditionProgress",first).reviews[0];
  const edit = {...first,result:"Drobné nedostatky",notes:"Změna",replaceSubmissionId:first.submissionId,submissionId:randomUUID()};
  for (const change of [{reviewerId:"rs2"},{credential:"test-s2"},{credential},{credential:observer},{replaceSubmissionId:randomUUID()}]) {
    assert.equal(post("saveEditionAssessment",{...edit,...change}).ok,false);
  }
  ok("saveEditionAssessment",edit);
  ok("saveEditionAssessment",edit);
  assert.equal(post("saveEditionAssessment",{...edit,notes:"Stará karta",submissionId:randomUUID()}).ok,false);
  const saved = ok("readEditionProgress",first);
  assert.equal(saved.reviews[0].notes,"Změna");
  assert.equal(saved.reviews[0].completedAt,initial.completedAt);
  assert.equal(saved.gates[0].ready,true);
  assert.equal(ok("readEditionProgress",{credential:"test-s2"}).reviews.length,0);
  assert.equal(post("readEditionFinalAssessments",{credential:"test-s2"}).ok,false);
  assert.ok(!JSON.stringify(ok("readEditionObserver",{credential:observer})).includes("Změna"));
  assert.equal(ok("readEditionProgress").units[1].completed.length,1);
});

test("výstupy rozliší nulu, chybějící kvíz a dodatečné hodnocení, CSV ošetří vzorce a uvozovky", () => {
  const context = vm.createContext({});
  vm.runInContext(readFileSync("ostry-provoz/vysledky.js","utf8"),context);
  const data = {units:[
    {id:"a",name:"=A1",assessments:[{stationId:"q",name:"Kvíz",kind:"quiz",percentage:0},
      {stationId:"s",name:"Studna",completed:true,notes:'Poznámka "A";\nDruhý řádek'}]},
    {id:"b",name:"B",assessments:[{stationId:"q",name:"Kvíz",kind:"quiz",percentage:null,completed:true}]}
  ]};
  const groups = context.reportSelection(data,"","",false,true);
  assert.equal(groups.length,2);
  assert.equal(groups[0].rows.length,2);
  assert.equal(context.reportSelection(data,"a","q",true,false).length,0);
  assert.equal(context.reportSelection(data,"","q",true,true)[0].rows[0].unit.id,"b");
  assert.equal(context.reportSelection(data,"a","s",false,true)[0].title,"Studna");
  const csv = context.reportCsv(groups,year);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.match(csv,/""A"";/);
  assert.ok(csv.includes('"\'=A1"'));
  for (const value of ["0 %","Bez odevzdaného kvízu","Čeká na hodnocení"]) assert.ok(csv.includes(value));
});

test("Statické stránky neobsahují soukromá mobilní čísla", () => {
  for (const file of ["index.html","ostry-provoz/index.html"]) {
    const html = readFileSync(require("node:path").resolve(__dirname, "..", file),"utf8");
    assert.equal(/\b[67]\d{2}[ .-]?\d{3}[ .-]?\d{3}\b/.test(html),false,file);
  }
});
