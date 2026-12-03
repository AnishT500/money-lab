import { questions } from './quiz.js';
import { routePaths, pathFor, routeFor } from './routes.js';
let pendingProgressSave=Promise.resolve();
export function queueProgressSave(uid,readUser,write,progress){
 const snapshot=structuredClone(progress);
 const request=pendingProgressSave.catch(()=>{}).then(()=>readUser()?.uid===uid?write(snapshot):undefined);
 pendingProgressSave=request;
 return request;
}
export function waitForProgressSave(){return pendingProgressSave.catch(()=>{});}
export function mountMoneyLab({navigate, api, getUser, signIn, signOut, onRender = () => {}}) {
const controller = new AbortController();
const listen = (target, type, fn) => target.addEventListener(type, fn, {signal:controller.signal});
let cloudPosts = [], cloudReplies = {}, syncTimer, stopped = false, accountUid = null, syncStatus = "local", localSaved = true, saveRevision = 0, iconRevision = 0, revealObserver;
const localKey = 'money-lab-v1';
accountUid=getUser()?.uid||null;
let storageKey=accountUid?localKey+':'+accountUid:localKey;

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cash = n => new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(n);
const key = 'money-lab-v1';
const defaults = {completed:[],budget:{needs:400,wants:200,savings:160},checks:[],posts:[],replies:{},scenario:null,quizResult:null};
let state = structuredClone(defaults);
try {
  const saved = JSON.parse(localStorage.getItem(storageKey) || (!accountUid&&localStorage.getItem('boiler-finance-v1')) || 'null');
  if(saved && typeof saved === 'object') {
    state.completed = Array.isArray(saved.completed) ? saved.completed.filter(v=>['lesson','quiz','lab','scenarios','saving','credit','emergency'].includes(v)) : [];
    for(const k of ['needs','wants','savings']) if(Number.isFinite(saved.budget?.[k])) state.budget[k] = Math.max(0,Math.min(800,Math.round(saved.budget[k]/10)*10));
    if(Array.isArray(saved.checks)) state.checks = [...new Set(saved.checks.filter(v=>Number.isInteger(v)&&v>=0&&v<9))];
    if(Array.isArray(saved.posts)) state.posts = saved.posts.filter(p=>p && typeof p.id==='string' && typeof p.title==='string' && typeof p.body==='string');
    if(saved.replies && typeof saved.replies==='object' && !Array.isArray(saved.replies)) for(const [id,replies] of Object.entries(saved.replies)) if(Array.isArray(replies)) state.replies[id]=replies.filter(v=>typeof v==='string');
    if(['save','split','spend'].includes(saved.scenario)) state.scenario=saved.scenario;
    if(saved.scenarioBase && ['needs','wants','savings'].every(k=>Number.isFinite(saved.scenarioBase[k])&&saved.scenarioBase[k]>=0&&saved.scenarioBase[k]<=800) && Object.values(saved.scenarioBase).reduce((a,v)=>a+v,0)===800) state.scenarioBase={needs:saved.scenarioBase.needs,wants:saved.scenarioBase.wants,savings:saved.scenarioBase.savings};
    if(saved.quizResult && Number.isInteger(saved.quizResult.score) && saved.quizResult.score>=0 && saved.quizResult.score<=5) state.quizResult=saved.quizResult;
  }
} catch { /* Continue with a fresh notebook when browser data is unavailable. */ }
function saveMessage(){
 if(syncStatus==='loading')return 'Loading your saved progress…';
 if(syncStatus==='saving')return 'Saving to your account…';
 if(syncStatus==='error')return localSaved?'Couldn’t sync. Saved on this device.':'Couldn’t save your progress. Please try again.';
 if(!getUser())return localSaved?'Your progress stays on this device.':'Couldn’t save on this device.';
 return syncStatus==='saved'?'Your progress is saved to your account.':'Your progress syncs to your account.';
}
function saveStatus(status){syncStatus=status;document.querySelectorAll('.save-status').forEach(el=>{el.textContent=saveMessage();});}
function save(){
 localSaved=true;
 try { localStorage.setItem(storageKey,JSON.stringify(state)); } catch { localSaved=false;toast('Your browser could not save your progress.'); }
 const user=getUser(),revision=++saveRevision;
 clearTimeout(syncTimer);
 if(!user){saveStatus('local');return;}
 saveStatus('saving');
 syncTimer=setTimeout(async()=>{
  syncTimer=null;
  if(stopped||getUser()?.uid!==user.uid)return;
  try{await persistProgress(user);if(!stopped&&accountUid===user.uid&&saveRevision===revision)saveStatus('saved');}
  catch{if(!stopped&&accountUid===user.uid&&saveRevision===revision){saveStatus('error');toast(localSaved?'Cloud save failed. Your progress is still saved on this device.':'Could not save your progress. Please try again.');}}
 },800);
}
function persistProgress(user){return queueProgressSave(user.uid,getUser,progress=>api('/api/me/progress',{method:'PUT',body:progress}),privateProgress());}
function flushProgress(){
 if(!syncTimer)return;
 clearTimeout(syncTimer);syncTimer=null;
 const user=getUser();
 if(user&&user.uid===accountUid)persistProgress(user).catch(()=>{});
}
function privateProgress(){const {completed,budget,checks,scenario,scenarioBase,quizResult}=state;return {completed,budget,checks,scenario,scenarioBase:scenarioBase||null,quizResult};}

function finish(step){if(!state.completed.includes(step))state.completed.push(step);save();}
const routes = {home:'Home',lessons:'Activities',lesson:'Your first paycheck',quiz:'Paycheck check',results:'Your results',practice:'Practice',lab:'Build your budget',scenarios:'Handle an expense',outcome:'What changed',internship:'Internship checklist',community:'Community',ask:'Ask a question',thread:'Discussion',notebook:'Your progress',overview:'Your first paycheck',summary:'Activity summary',saving:'Saving for a goal',credit:'Understanding credit',emergency:'Plan for a surprise'};
const route = () => routeFor(location.pathname);
const path = [['lesson','Read your paycheck','4 min'],['quiz','Check your understanding','5 questions'],['lab','Build your budget','3 min'],['scenarios','Handle an expense','2 min']];
const stepIcons=['receipt','book','wallet','flag'];
const complete=()=>path.every(([r])=>state.completed.includes(r));
const completedCount=()=>path.filter(([r])=>state.completed.includes(r)).length;

let quiz={index:0,selected:null,checked:false,answers:[]};
let lessonFilter='All',stubSelection='net',decision=null,search='',topic='All topics';
const samplePosts=[
  {id:'sample-1',title:'How do you budget when your shifts change every week?',body:'My campus job gives me different hours each week. How would you plan spending without knowing exactly what the next paycheck will be?',topic:'Budgeting',author:'Maya',time:'Sample discussion'},
  {id:'sample-2',title:'What should I look at on my very first pay stub?',body:'There are a lot of numbers on it. What is a good place to start when trying to understand what I earned and what I actually received?',topic:'First paycheck',author:'Jordan',time:'Sample discussion'},
  {id:'sample-3',title:'How do you save for a laptop without giving up every small thing?',body:'I want to put money toward a laptop, but I still want a realistic plan for food and spending time with friends. How do you think through that tradeoff?',topic:'Saving',author:'Sofia',time:'Sample discussion'}
];
const sampleReplies={
  'sample-1':[['Alex','I would start by writing down the costs that repeat, then compare a quieter week with a busier week. That helps me see how much flexibility I need.']],
  'sample-2':[['Sam','The paycheck lesson breaks it into gross pay, deductions and take-home pay. Comparing those three numbers helped me understand the rest.']],
  'sample-3':[['Riley','I would turn the laptop price into a smaller amount per paycheck. Then I could try a few different timelines and see which plan feels workable.']]
};
const icons={flask:'<path d="M9 3h6M10 3v7l-6 9a1.3 1.3 0 0 0 1.1 2h13.8a1.3 1.3 0 0 0 1.1-2l-6-9V3M7 15h10"/>',arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',back:'<path d="M20 12H4m6-6-6 6 6 6"/>',chevron:'<path d="m9 5 7 7-7 7"/>',book:'<path d="M12 7C9 5 6 5 3 5v15c3 0 6 0 9 2 3-2 6-2 9-2V5c-3 0-6 0-9 2Zm0 0v15"/>',wallet:'<path d="M20 8V5H5a2 2 0 0 0 0 4h16v11H5a2 2 0 0 1-2-2V7m18 5h-6v5h6"/><path d="M17 14.5h.01"/>',chat:'<path d="M21 15a2 2 0 0 1-2 2H7l-5 4V5a2 2 0 0 1 2-2h15a2 2 0 0 1 2 2Z"/>',briefcase:'<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V3h8v4M3 12h18M10 12v3h4v-3"/>',check:'<path d="m5 12 4 4L19 6"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',notebook:'<rect x="5" y="3" width="16" height="18" rx="2"/><path d="M9 3v18M3 7h4M3 12h4M3 17h4M13 8h4M13 12h4"/>',receipt:'<path d="M4 3l2 1 2-1 2 1 2-1 2 1 2-1 2 1 2-1v18l-2-1-2 1-2-1-2 1-2-1-2 1-2-1-2 1ZM8 8h8M8 12h5M8 16h8"/>',flag:'<path d="M5 21V3m0 0c5-3 9 3 14 0v10c-5 3-9-3-14 0"/>',search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/>',menu:'<path d="M4 7h16M4 12h16M4 17h16"/>',target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',shield:'<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z"/><path d="m8 12 3 3 5-6"/>'};
function icon(name,cls=''){
 const svg=`<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true">${icons[name]||icons.flask}</svg>`;
 return ['arrow','book','notebook','wallet','chat','flask','receipt'].includes(name)?`<span class="icon ${cls}" data-animated-icon="${name}" aria-hidden="true">${svg}</span>`:svg;
}
function logo(){return `<a class="brand" href="#home" aria-label="Money Lab home"><svg class="brand-mark" viewBox="0 0 34 38" fill="none" aria-hidden="true"><path d="M12 3h10m-8 0v12L4 30c-1.4 2.4.3 4 2.7 4h20.6c2.4 0 4.1-1.6 2.7-4L20 15V3M8.5 24h17" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M15 28h4m-2-2v4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg><span>money<span class="brand-lab"> lab</span></span></a>`;}
function btn(to,label,secondary=false,extra=''){return `<a class="btn${secondary?' secondary':''}" href="#${to}" ${extra}>${label}${icon('arrow')}</a>`;}
function textLink(to,label){return `<a class="text-link" href="#${to}">${label}${icon('arrow')}</a>`;}
function nextStep(){return path.find(([r])=>!state.completed.includes(r))?.[0]||'summary';}
function shell(page,body){const active=['overview','lesson','quiz','results','lab','scenarios','outcome','summary','lessons','practice','saving','credit','emergency','internship'].includes(page)?'lessons':page==='notebook'?'notebook':['community','ask','thread'].includes(page)?'community':'';return `<header class="site-header"><div class="wrap nav-inner">${logo()}<nav class="main-nav" id="main-nav" aria-label="Main navigation">${[['lessons','Activities'],['notebook','Your progress'],['community','Community']].map(([r,n])=>`<a href="#${r}" aria-label="${n}${state.completed.includes(r)?', completed':''}" ${active===r?'class="active" aria-current="page"':''}>${n}</a>`).join('')}</nav><div class="nav-note">${authControl()}</div><button class="menu" data-action="menu" aria-label="Open navigation" aria-expanded="false" aria-controls="main-nav">${icon('menu')}</button></div></header><main class="wrap page-enter" id="main" tabindex="-1">${body}</main><footer class="wrap footer"><span class="footer-logo">money lab <span class="muted">· Financial literacy for students</span></span><div class="footer-links"><button data-info="About">About</button><button data-info="Privacy">Privacy</button></div></footer>`;}
function bread(parent,label){return `<nav class="breadcrumb" aria-label="Breadcrumb"><a href="#${parent}">${routes[parent]}</a>${icon('chevron')}<span aria-current="page">${label}</span></nav>`;}
function steps(active){return `<aside class="path-sidebar" aria-label="Paycheck activity steps"><a class="course-back" href="#overview">${icon('back')} Activity overview</a><h2>Your first paycheck</h2><p class="path-caption">${completedCount()} of 4 steps complete</p><div class="progress-track"><span style="width:${completedCount()*25}%"></span></div><ol class="step-list">${path.map(([r,n,t],i)=>`<li><a class="path-step ${active===r?'active':state.completed.includes(r)?'done':''}" href="#${r}" aria-label="${n}${state.completed.includes(r)?', completed':''}" ${active===r?'aria-current="step"':''}><span class="step-dot">${icon(state.completed.includes(r)?'check':stepIcons[i])}</span><span>${n}<small class="path-time">${state.completed.includes(r)?'Completed':t}</small></span></a></li>`).join('')}<li><a class="path-step ${active==='summary'?'active':''}" href="#summary" aria-label="Activity summary" ${active==='summary'?'aria-current="step"':''}><span class="step-dot">${icon('flag')}</span><span>Activity summary</span></a></li></ol><div class="sidebar-stub">${mascot('reading')}<span>One paycheck.<br>A plan you can follow.</span></div></aside>`;}
function learning(page, body) {
  const current = page === 'results' ? 'quiz' : page === 'outcome' ? 'scenarios' : page;
  const index = path.findIndex(([route]) => route === current);
  const completed = completedCount();
  return shell(page, `<div class="learning-layout">
    ${steps(current)}
    <div class="lesson-content">
      <div class="activity-progress">
        <div><strong>${index < 0 ? 'Activity summary' : `Step ${index + 1} of ${path.length}`}</strong><span>${completed} of ${path.length} complete</span></div>
        <progress aria-label="Paycheck activity completion" value="${completed}" max="${path.length}"></progress>
      </div>
      ${body}
    </div>
  </div>`);
}
function mascot(pose='wave'){const arms=pose==='celebrate'?'M30 69 9 43m75 27 18-25':pose==='reading'?'M30 69 43 79m41-9L68 80':pose==='thinking'?'M30 69 14 80m70-10-12-19':'M30 69C8 77 12 55 8 55m76 15c12 4 15-8 16-14';const prop=pose==='reading'?'<path d="m35 75 22 5 22-5v25l-22 5-22-5Z" fill="#e9eee4" stroke="currentColor" stroke-width="2"/><path d="M57 80v25M40 84l11 3m12 0 10-3M40 91l11 3m12 0 10-3" stroke="currentColor"/>':pose==='thinking'?'<path d="M78 9q0-10 9-9c10 1 8 10 2 12v5m0 5v1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>':pose==='celebrate'?'<path d="m12 9 2 8m-9-2 6 2M92 19l7-6m-1 15 8-1M14 34l-8-2" stroke="#8eaa96" stroke-width="3" stroke-linecap="round"/>':'';return `<svg class="mascot mascot-${pose}" viewBox="0 0 110 140" fill="none" aria-hidden="true"><path d="m23 13 55 4 9 11-6 78-8-6-8 7-8-7-8 6-8-7-8 5Z" fill="#fffefa" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="m78 17-1 13 10-2M44 68l22 1M43 77l24 1M42 86l20 1M42 106l-5 19-10 2m35-22 1 19 10 3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path class="stub-arms" d="${arms}" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="47" cy="46" r="2.3" fill="currentColor"/><circle cx="65" cy="47" r="2.3" fill="currentColor"/><path d="${pose==='thinking'?'M51 57h9':'M49 55q6 8 12 0'}" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>${prop}</svg>`;}
function art(name, className = '') {
  return `<img class="${className}" src="/art/${name}.webp" alt="" decoding="async">`;
}

function home() {
  const started = completedCount() > 0;
  const finished = complete();
  const destination = finished ? 'summary' : started ? nextStep() : 'lesson';
  const action = finished ? 'View your summary' : started ? 'Continue activity' : 'Start the paycheck activity';
  const cards = [
    ['Read a pay stub', 'See what comes out before payday.', 'paycheck'],
    ['Take the quiz', 'Test what you know in five questions.', 'quiz'],
    ['Build a budget', 'Split your take-home pay three ways.', 'wallet'],
    ['Handle a repair', 'Decide how to cover a cracked screen.', null],
  ];
  return shell('home', `
    <section class="payday-cover">
      <div class="cover-copy">
        <h1>Money Lab</h1>
        <p>Practice budgeting, saving, and getting paid before your first payday.</p>
        <div class="cover-actions">${btn(destination, action)}${textLink('lessons','Browse lessons')}</div>
        <div class="cover-details">${icon('clock')} About 12 minutes <span>·</span> No account needed</div>
      </div>
      <div class="budget-preview-wrap">
        ${art('payday', 'budget-preview-stub')}
        <a class="budget-preview" href="#lab" aria-label="Open the budget simulator">
          <div class="budget-preview-title">${icon('wallet')}<strong>Budget simulator</strong></div>
          <p>Sample take-home pay <strong>$800</strong></p>
          <div class="budget-preview-bar" aria-hidden="true"><span></span><span></span><span></span></div>
          <div class="budget-preview-row"><span><i></i>Essentials</span><b>$400</b></div>
          <div class="budget-preview-row"><span><i></i>Extras</span><b>$200</b></div>
          <div class="budget-preview-row"><span><i></i>Savings</span><b>$200</b></div>
          <div class="budget-preview-link">Try the simulator ${icon('arrow')}</div>
        </a>
      </div>
    </section>
    <section class="payday-index" aria-labelledby="payday-steps">
      <div class="index-heading"><h2 id="payday-steps">The paycheck activity</h2><span>4 steps</span></div>
      <div class="activity-tiles">${cards.map(([name, description, image], index) => {
        const [route, , duration] = path[index];
        return `<a class="activity-tile tile-${route}" href="#${route}">
          <div class="tile-art">${image ? art(image) : '<div class="repair-bill"><span>Phone repair</span><b>$80.00</b></div>'}</div>
          <div class="tile-copy"><span>${state.completed.includes(route) ? 'Completed' : duration}</span>
          <h3>${name}</h3><p>${description}</p></div>${icon('arrow')}
        </a>`;
      }).join('')}</div>
    </section>
    <section class="home-extras"><div><h2>Beyond your paycheck</h2><p>Explore saving, credit, and getting ready for an internship.</p></div>${textLink('saving','Try the savings planner')}</section>`);
}
function overview(){const done=complete(),n=completedCount();return shell('overview',`${bread('lessons','Your first paycheck')}<section class="overview-head"><div><p class="intro-label">Guided activity · About 12 minutes</p><h1>Your first paycheck</h1><p class="lede">You earned $1,000. After $200 in deductions, you have $800 to plan with. Follow that money from your pay stub to your budget.</p><div class="overview-skills"><span>${icon('receipt')} Read a pay stub</span><span>${icon('wallet')} Plan your spending</span><span>${icon('flag')} Compare tradeoffs</span></div></div><div class="overview-mascot">${art(done?'payday':'paycheck','overview-stub')}</div></section><div class="overview-layout"><section class="activity-steps" aria-label="Activity contents"><h2>What you’ll do</h2>${path.map(([r,n,t],i)=>`<a class="activity-step ${state.completed.includes(r)?'is-complete':''}" href="#${r}"><span class="step-dot">${icon(state.completed.includes(r)?'check':stepIcons[i])}</span><div><span class="small muted">Step ${i+1} · ${t}</span><h3>${n}</h3><p>${['Explore gross pay, deductions, and take-home pay.','Answer five questions with explanations after each answer.','Divide your $800 between essentials, extras, and savings.','Choose how to cover an $80 repair and compare the result.'][i]}</p></div><span class="step-state">${state.completed.includes(r)?'Completed':nextStep()===r?'Up next':icon('chevron')}</span></a>`).join('')}</section><aside class="activity-start"><h2>${done?'Activity completed':n?'Continue where you stopped':'Ready to start?'}</h2><p>${done?'Review your quiz result, budget, and repair decision.':n?`Next: ${path.find(([r])=>r===nextStep())?.[1]}.`:'Start by exploring the three numbers on a sample pay stub.'}</p><div class="progress-track"><span style="width:${n*25}%"></span></div><p class="small muted">${n} of 4 steps complete</p>${btn(done?'summary':nextStep(),done?'View your summary':n?'Continue activity':'Start step 1')}<p class="small muted save-status" role="status">${saveMessage()}</p></aside></div>`);}
function summary(){if(!complete())return shell('summary',`${bread('overview','Activity summary')}<section class="summary-pending">${mascot('reading')}<h1>Your activity is in progress</h1><p>Finish the remaining steps to see your paycheck, budget, and expense decision together.</p>${btn(nextStep(),'Continue activity')}</section>`);const b=state.scenarioBase||state.budget,k=state.scenario,w=b.wants-(k==='save'?0:k==='split'?40:80),v=b.savings-(k==='spend'?0:k==='split'?40:80);return learning('summary',`<div class="completion-heading">${mascot('celebrate')}<p class="intro-label">4 of 4 steps complete</p><h1>You’ve completed<br>your paycheck activity.</h1><p>You read a pay stub, planned $800, and covered an unexpected expense.</p></div><div class="summary-cards"><section><span class="resource-icon">${icon('book')}</span><h2>Your quiz</h2><strong>${state.quizResult?.score??0} / 5</strong><p>Questions answered correctly</p>${textLink('results','Review your answers')}</section><section><span class="resource-icon">${icon('wallet')}</span><h2>After the $80 repair</h2><dl><div><dt>Essentials</dt><dd>${cash(b.needs)}</dd></div><div><dt>Extras</dt><dd>${cash(w)}</dd></div><div><dt>Savings</dt><dd>${cash(v)}</dd></div><div><dt>Phone repair</dt><dd>$80</dd></div></dl></section></div><div class="takeaway"><p><strong>What you practiced</strong><br>Budget from take-home pay, account for the full amount, and decide what to adjust when a cost changes.</p></div><p class="save-status small muted" role="status">${saveMessage()}</p><div class="lesson-bottom"><span>Keep building on what you learned.</span>${btn('saving','Next lesson: saving for a goal')}</div>${textLink('overview','Review this activity')}`);}

const quickLessons = [
  ['saving', 'target', 'Saving for a goal', 'Pick a target and see how many paychecks it takes.', '3 min'],
  ['credit', 'shield', 'Understanding credit', 'See what you owe after a purchase on credit.', '3 min'],
  ['emergency', 'wallet', 'Plan for a surprise', 'Start a small cushion for unexpected expenses.', '3 min'],
];

function lessons() {
  const tools = [
    ['quiz', 'book', 'Paycheck quiz', 'Five questions with feedback after each answer.', '5 questions'],
    ['lab', 'wallet', 'Budget simulator', 'Split $800 between essentials, extras, and savings.', '3 min'],
    ['scenarios', 'flag', 'The cracked screen', 'Find $80 in your budget for a surprise repair.', '2 min'],
    ['internship', 'briefcase', 'Internship checklist', 'Get ready for payroll, spending, and your first payday.', '9 checks'],
  ];
  const cards = entries => `<div class="resource-grid library-grid">${entries.map(([route, glyph, name, description, time]) => `
    <a class="resource-card" href="#${route}">
      <span class="resource-icon">${icon(glyph)}</span>
      <span class="small muted">${state.completed.includes(route) ? 'Completed' : time}</span>
      <h3>${name}</h3><p>${description}</p>
      <span class="resource-action">${state.completed.includes(route) ? 'Review' : 'Open'} ${icon('arrow')}</span>
    </a>`).join('')}</div>`;
  return shell('lessons', `
    <header class="library-head"><div><h1>Lesson library</h1><p>Start with a first paycheck or pick a topic you want to practice.</p></div>${art('quiz','library-stub')}</header>
    <a class="activity-feature" href="#overview"><div class="activity-illustration">${art('payday','feature-stub')}<span class="mini-paycheck">Take-home pay<strong>$800</strong></span></div>
    <div><h2>Your first paycheck</h2><p>Read your pay stub, take a short quiz, and use your budget to cover a surprise repair.</p><span class="activity-status">${completedCount()} of 4 steps complete ${icon('arrow')}</span></div></a>
    <div class="section-title"><h2>Quick lessons</h2></div>${cards(quickLessons)}
    <div class="section-title"><h2>Practice and resources</h2></div>${cards(tools)}
    <section class="lesson-previews" aria-labelledby="preview-heading">
      <h2 id="preview-heading">Upcoming lessons</h2>
      <details class="study-card"><summary>Plan your first rent payment <span>Preview lesson</span></summary><p>Estimate the money you need before move-in, including a deposit, first month’s rent, and basic setup costs.</p></details>
      <details class="study-card"><summary>Compare two job offers <span>Preview lesson</span></summary><p>Compare sample offers by looking at take-home pay, commuting costs, and hours. See how those details affect what you have left each month.</p></details>
    </section>`);
}

function emergencyLesson() {
  return shell('emergency', `${bread('lessons','Plan for a surprise')}
    <article class="reading-page">
      <h1>Plan for a surprise</h1>
      <p>Some expenses arrive before you have time to budget for them. Set aside a small amount each payday so a repair or replacement has somewhere to come from.</p>
      <div class="takeaway"><h2>Start with one expense</h2><p>If you set aside $20 per paycheck, four paychecks would cover an $80 repair.</p></div>
      <section class="article-block"><h2>Give it a spot in your budget</h2><p>Decide how much you can spare once your essentials are covered. If you use part of your cushion, resume setting money aside on your next payday.</p></section>
      <div class="lesson-bottom">${textLink('scenarios','Try the $80 repair')}${btn('lessons','Finish lesson',false,'data-finish="emergency"')}</div>
    </article>`);
}
function practice(){return overview();}
const stubDetails={gross:['THE STARTING POINT','Gross pay','Gross pay is everything you earned before anything is taken out. In this sample, that is $1,000.'],deductions:['WHAT COMES OUT','Deductions','Deductions are amounts taken out of gross pay. This sample uses $200; actual deductions vary.'],net:['WHAT YOU CAN PLAN WITH','Take-home pay','Take-home pay is what remains after deductions. The $800 here is the starting point for your budget.']};
function lesson(){const d=stubDetails[stubSelection];return learning('lesson',`<h1>Read your pay stub</h1><p class="lede">Your sample paycheck shows $1,000 earned and $800 received. Select each row to see how the amounts connect.</p><figure class="lesson-figure" style="margin-left:0;margin-right:0"><div class="lesson-stub">${[['gross','Gross pay','$1,000'],['deductions','Deductions','−$200'],['net','Take-home pay','$800']].map(([k,n,v])=>`<button class="stub-option ${stubSelection===k?'chosen':''}" data-stub="${k}" aria-pressed="${stubSelection===k}"><span>${n}</span><b>${v}</b></button>`).join('')}<p class="stub-helper muted">Select a row to take a closer look.</p></div><figcaption class="stub-explainer" aria-live="polite"><p hidden id="stub-kicker">${d[0]}</p><h3 id="stub-heading">${d[1]}</h3><p id="stub-description">${d[2]}</p></figcaption></figure><section class="lesson-section"><h2>Use take-home pay for your budget</h2><p>Gross pay tells you what you earned. Take-home pay tells you what is available. If you plan to spend the full $1,000, you will be counting money that never arrived in your account.</p></section><div class="takeaway"><p><strong>Remember</strong><br>$1,000 earned − $200 deducted = <strong>$800 to plan with.</strong> You’ll use this $800 in the budget step.</p></div><p class="fineprint">Fictional pay and deductions for learning. This is not a tax estimate.</p><div class="lesson-bottom"><p class="small muted">Next: five questions about your paycheck.</p>${btn('quiz','Continue to the quiz',false,'data-finish="lesson"')}</div>`);}
function quizPage(){const q=questions[quiz.index];return learning('quiz',`<div class="quiz-wrap"><div class="quiz-top"><span>02 / CHECK YOUR UNDERSTANDING</span><span>${String(quiz.index+1).padStart(2,'0')} / 05</span></div><div class="progress-track" role="progressbar" aria-label="Quiz progress" aria-valuemin="0" aria-valuemax="5" aria-valuenow="${quiz.index+1}"><span style="width:${(quiz.index+1)*20}%"></span></div><h1>${q.title}</h1><div class="answers" role="group" aria-label="Answer options">${q.answers.map((a,i)=>`<button class="answer ${quiz.selected===i?'selected':''} ${quiz.checked&&i===q.correct?'correct':''} ${quiz.checked&&quiz.selected===i&&i!==q.correct?'wrong':''}" data-answer="${i}" aria-pressed="${quiz.selected===i}" ${quiz.checked?'disabled':''}><span class="answer-key">${String.fromCharCode(65+i)}</span><span>${a}</span>${quiz.checked&&i===q.correct?`<span class="answer-result">${icon('check')}</span>`:''}</button>`).join('')}</div>${quiz.checked?`<div class="feedback ${quiz.selected===q.correct?'':'incorrect'}" role="status"><h3>${quiz.selected===q.correct?'Correct':'Not quite'}</h3><p>${q.explanation}</p></div>`:''}<div class="quiz-actions"><p>${quiz.checked?'Read the explanation, then continue.':quiz.selected===null?'Choose one answer.':'Check your answer to see an explanation.'}</p><button class="btn" data-action="${quiz.checked?'quiz-next':'quiz-check'}" ${quiz.selected===null?'disabled':''}>${quiz.checked?(quiz.index===4?'See your results':'Next question'):'Check answer'}${icon('arrow')}</button></div></div>`);}
function results(){if(!state.quizResult)return learning('results',`<h1>No quiz result yet</h1><p>Answer the five paycheck questions to see your result here.</p>${btn('quiz','Start the quiz')}`);const result=state.quizResult;return learning('results',`<div class="results"><div class="result-seal">${icon('check')}</div><h1>${result.score===5?'Quiz complete':'Quiz complete'}</h1><div class="result-score"><strong>${result.score}<span class="muted">/5</span></strong><span class="small muted">questions correct<br>Review any answer below.</span></div><div class="result-next"><div><h2>Next: build your budget</h2><p>Try balancing your own sample budget.</p></div>${btn('lab','Continue to your budget')}</div><div class="result-review"><p class="eyebrow" style="padding-top:24px">REVISIT YOUR ANSWERS</p>${questions.map((q,i)=>{const selected=result.answers?.[i],has=Number.isInteger(selected);return `<details><summary>${icon(has&&selected!==q.correct?'info':'check')}<span>${q.title}</span></summary><p>${has?`Your answer: ${esc(q.answers[selected])}<br>`:''}Correct answer: ${q.answers[q.correct]}<br><br>${q.explanation}</p></details>`;}).join('')}</div><button class="text-link" data-action="quiz-restart" style="margin-top:18px">Retake the quiz ${icon('arrow')}</button></div>`);}
function invalidateBudget(){state.completed=state.completed.filter(r=>!['lab','scenarios'].includes(r));state.scenario=null;state.scenarioBase=null;}
function remaining(){return 800-state.budget.needs-state.budget.wants-state.budget.savings;}
function lab(){return learning('lab',`<h1>Build your $800 budget</h1><p class="lede">Use the sliders to divide your $800 take-home pay. Assign the full amount before continuing.</p><div class="budget-workbench"><section class="budget-controls" aria-label="Budget allocations"><div class="budget-total"><span>Take-home pay</span><b>$800</b></div>${[['needs','Essentials','The costs you need to cover.'],['wants','Everyday extras','Coffee, a meal out, a little breathing room.'],['savings','Savings','A goal or a cushion for a surprise.']].map(([k,n,d])=>`<div class="allocation-control"><label for="${k}"><span>${n}</span><output id="${k}-value" for="${k}">${cash(state.budget[k])}</output></label><p>${d}</p><input id="${k}" type="range" min="0" max="800" step="10" value="${state.budget[k]}" data-budget="${k}" aria-valuetext="${cash(state.budget[k])}"></div>`).join('')}<div class="budget-note"><span class="eyebrow">Sample budget</span><button data-action="reset-budget">Reset budget</button></div><p class="lab-insight" id="lab-insight">There is no single perfect split. Try one, then see how it handles an unexpected cost.</p></section><aside class="budget-receipt" aria-label="Live budget summary"><div class="receipt-header">${art('wallet','budget-art')}</div><p class="small muted">Left to assign</p><p class="receipt-amount" id="remaining">${cash(remaining())}</p><p class="receipt-status" id="budget-status" role="status"></p><div class="allocation-bar" id="allocation" role="img" aria-label="Budget allocation"></div>${[['needs','Essentials','#214f40'],['wants','Everyday extras','#8eaa96'],['savings','Savings','#c3d0b9']].map(([k,n,col])=>`<div class="summary-line"><span><i class="dot" style="background:${col}"></i>${n}</span><b id="summary-${k}">${cash(state.budget[k])}</b></div>`).join('')}<hr class="receipt-divider"><div class="summary-line"><span>TOTAL TAKE-HOME PAY</span><b>$800</b></div><button class="balance-btn" id="save-remaining" data-action="save-remaining"></button><button class="btn" id="budget-continue" data-action="budget-continue">Continue to the expense ${icon('arrow')}</button><p class="fineprint" id="budget-hint">Assign exactly $800 to continue.</p></aside></div>`);}
function updateBudget(){const rest=remaining();for(const k of ['needs','wants','savings']){$(`#${k}-value`).textContent=cash(state.budget[k]);$(`#summary-${k}`).textContent=cash(state.budget[k]);$(`#${k}`).value=state.budget[k];$(`#${k}`).setAttribute('aria-valuetext',cash(state.budget[k]));}$('#remaining').textContent=cash(rest);$('#remaining').classList.toggle('error-text',rest<0);$('#budget-status').textContent=rest===0?'Your budget is balanced. You can continue.':rest>0?'Assign the remaining amount to a category.':`Your plan is ${cash(-rest)} over. Bring one category down.`;$('#allocation').innerHTML=['needs','wants','savings'].map(k=>`<span class="${k}" style="width:${state.budget[k]/Math.max(800,800-rest)*100}%"></span>`).join('');$('#allocation').setAttribute('aria-label',`Essentials ${cash(state.budget.needs)}, extras ${cash(state.budget.wants)}, savings ${cash(state.budget.savings)}, unassigned ${cash(rest)}.`);$('#save-remaining').hidden=rest<=0;$('#save-remaining').textContent=`Add ${cash(Math.max(rest,0))} to savings ${'→'}`;$('#budget-continue').disabled=rest!==0;$('#budget-hint').textContent=rest===0?'Next: your phone needs an $80 repair.':'Assign exactly $800 to continue.';$('#lab-insight').textContent=state.budget.savings>=80?'Your savings could cover an $80 surprise. Next, see what that changes.':'Try leaving room for an unexpected cost. Your next scenario includes an $80 phone repair.';}
const choices=[['save','Use savings', 'Take $80 from savings. Keep today’s extras as planned.'],['split','Split the cost','Take $40 from everyday extras and $40 from savings.'],['spend','Use extras','Take $80 from everyday extras. Leave savings untouched.']];
function scenarioBudget(){return remaining()===0?{...state.budget}:{needs:400,wants:200,savings:200};}
function canChoose(k,b=scenarioBudget()){return k==='save'?b.savings>=80:k==='split'?b.wants>=40&&b.savings>=40:b.wants>=80;}
function scenarios(){const b=scenarioBudget();return learning('scenarios',`<h1>Cover an $80 phone repair</h1><p class="lede">Your phone screen cracks on the way to class. The repair costs $80. You need the phone. Where does the money come from?</p><div class="scenario-layout"><section><div class="scenario-story">${art('paycheck','story-stub')}<p>${remaining()===0?'You’re working with the budget you just made.':'We’re using a balanced sample plan: $400 for essentials, $200 for extras, and $200 for savings.'} Essentials stay covered. Your next choice shifts the rest.</p></div><div class="decision-list" role="group" aria-label="Phone repair decisions">${choices.map(([k,n,d])=>`<button class="decision ${decision===k?'selected':''}" data-decision="${k}" aria-pressed="${decision===k}" ${canChoose(k,b)?'':'disabled'}><span class="radio-dot"></span><span><strong>${n}</strong><p>${d}${canChoose(k,b)?'':' Not enough in these categories for this choice.'}</p></span></button>`).join('')}</div><button class="btn" data-action="scenario-submit" ${decision&&canChoose(decision,b)?'':'disabled'}>Review your decision ${icon('arrow')}</button><p class="fineprint">Compare how each available option changes extras and savings.</p>${!choices.some(([k])=>canChoose(k,b))?`<div class="takeaway"><p>Your plan needs at least $80 available across extras and savings to cover this repair.</p>${textLink('lab','Adjust your budget')}</div>`:''}</section><aside class="scenario-context"><h3>Your budget before the repair</h3><div class="summary-line"><span>Essentials</span><b>${cash(b.needs)}</b></div><div class="summary-line"><span>Everyday extras</span><b>${cash(b.wants)}</b></div><div class="summary-line"><span>Savings</span><b>${cash(b.savings)}</b></div><hr class="receipt-divider"><div class="summary-line"><span>PHONE REPAIR</span><b>−$80</b></div></aside></div>`);}
function outcome() {
  if (!state.scenario) return scenarios();
  const before = state.scenarioBase || scenarioBudget();
  const [, title, extrasCost, savingsCost] = [
    ['save', 'You used $80 of savings.', 0, 80],
    ['split', 'You split the $80 cost.', 40, 40],
    ['spend', 'You used $80 from extras.', 80, 0],
  ].find(([choice]) => choice === state.scenario);
  const rows = [
    ['Essentials', before.needs, 0],
    ['Extras', before.wants, extrasCost],
    ['Savings', before.savings, savingsCost],
  ];
  return learning('outcome', `<div class="results">
    <h1>${title}</h1>
    <p class="lede">Here’s what’s left in your budget after paying for the repair.</p>
    <section class="repair-comparison">
      <table>
        <caption>Your budget before and after</caption>
        <thead><tr><th scope="col">Category</th><th scope="col">Before</th><th scope="col">After</th></tr></thead>
        <tbody>${rows.map(([category, amount, cost]) => `
          <tr><th scope="row">${category}</th><td>${cash(amount)}</td><td><strong>${cash(amount - cost)}</strong>${cost ? `<span class="repair-delta">−${cash(cost)}</span>` : ''}</td></tr>
        `).join('')}</tbody>
      </table>
    </section>
    <div class="outcome-actions">
      ${btn('summary','View activity summary',false,'data-finish="scenarios"')}
      <button class="text-link" data-action="scenario-retry">Try another choice ${icon('arrow')}</button>
    </div>
  </div>`);
}
function shortLesson(type){const saving=type==='saving';return shell(type,`${bread('lessons',routes[type])}<article class="reading-page"><h1>${saving?'Saving for a goal':'Understanding credit'}</h1><p>${saving?'A goal is easier to work with when you know its cost, your starting point, and how much time you have.':'A credit limit tells you what a lender allows you to borrow. It does not tell you what you can afford to spend.'}</p><section class="article-block"><h2>${saving?'Try a small, specific goal.':'Start with the repayment.'}</h2><p>${saving?'Imagine a $600 laptop goal and $120 already saved. The gap is $480. Over six paychecks, that is $80 per paycheck. The numbers make the tradeoff easier to see.':'If you put a $100 purchase on credit, you still owe that $100. Depending on the account terms and how you repay it, interest and fees can add to the cost. Read the terms before you borrow.'}</p></section><div class="takeaway"><p>${saving?'$600 goal − $120 saved = $480 to go.<br>$480 ÷ 6 paychecks = <strong>$80 each paycheck.</strong>':'Your available credit is <strong>not extra income.</strong> A plan for the purchase needs a plan for paying it back.'}</p></div>${saving?`<section class="savings-calculator" aria-labelledby="savings-heading">
    <h2 id="savings-heading">Try your own savings plan</h2>
    <div class="savings-inputs">
      <label>Goal ($)<input id="savings-goal" type="number" min="1" max="1000000" value="600" data-savings></label>
      <label>Already saved ($)<input id="savings-already" type="number" min="0" max="1000000" value="120" data-savings></label>
      <label>Per paycheck ($)<input id="savings-per-pay" type="number" min="1" max="1000000" value="80" data-savings></label>
    </div>
    <output id="savings-result" for="savings-goal savings-already savings-per-pay">6 paychecks to reach your goal</output>
  </section>`:''}<section class="article-block"><h2>${saving?'Make the plan fit real life.':'Keep the cost visible.'}</h2><p>${saving?'Try a smaller contribution or a longer timeline and compare what changes. Your goal can be important without every paycheck looking the same.':'Before borrowing, look at the amount due, the due date, the interest rate and any fees. In your own budget, account for the repayment instead of treating the limit as money you earned.'}</p></section>${!saving?`<section class="credit-cards" aria-labelledby="credit-review"><h2 id="credit-review">Check what you remember</h2><details class="study-card"><summary>Does a $500 credit limit add $500 to your budget?<span>Reveal answer</span></summary><p>No. The limit is how much you can borrow. Any amount you spend still needs to be repaid.</p></details><details class="study-card"><summary>Which date should you look for on a statement?<span>Reveal answer</span></summary><p>The payment due date tells you when your payment needs to reach the card issuer.</p></details></section>`:''}<p class="fineprint">Illustrative educational examples. Your circumstances and account terms may differ.</p><div class="lesson-bottom">${btn('lessons','Finish lesson',false,`data-finish="${type}"`)}</div></article>`);}
const checklist=[['Before your first day','Get the basics in one place. Ask your employer about anything that is unclear.',['Confirm the pay rate and pay schedule in your offer.','Check the secure process for payroll and onboarding forms.','Estimate commute, meals and other work-related costs.']],['When your first paycheck lands','Compare what arrived with your pay stub. This guide does not calculate taxes or tell you how to complete tax forms.',['Find gross pay, deductions and take-home pay.','Compare the pay period and hours with your own records.','Ask payroll about entries you do not understand.']],['Give the paycheck a plan','Use the amount you actually receive. Revisit the plan when your hours or costs change.',['List the costs this paycheck needs to cover.','Choose an amount for a goal or a cushion.','Keep copies of pay records and employer-provided tax documents.']]];
function internship(){return shell('internship',`${bread('lessons','Internship checklist')}<article class="reading-page"><h1>Your internship checklist</h1><p>Use these nine checks to prepare for your first day and first payday.</p><p class="fineprint" id="check-progress">${state.checks.length} of 9 checked</p><div style="margin-top:30px">${checklist.map(([title,intro,items],i)=>`<details class="guide-detail" ${i===0?'open':''}><summary>${String(i+1).padStart(2,'0')} / ${title}</summary><p>${intro}</p>${items.map((item,j)=>`<label class="check-row"><input type="checkbox" data-check="${i*3+j}" ${state.checks.includes(i*3+j)?'checked':''}><span>${item}</span></label>`).join('')}</details>`).join('')}</div><p class="fineprint">General educational checklist. For tax forms or individual questions, use official instructions and your employer’s payroll resources.</p><div class="lesson-bottom"><span class="small muted">Want to read a sample pay stub first?</span>${btn('overview','View paycheck activity')}</div></article>`);}
function posts(){return [...cloudPosts,...samplePosts];}
function filteredPosts(){return posts().filter(p=>(topic==='All topics'||p.topic===topic)&&`${p.title} ${p.body} ${p.topic}`.toLowerCase().includes(search.toLowerCase()));}
function postRow(p){const count=(sampleReplies[p.id]?.length||0)+(cloudReplies[p.id]?.length||0);return `<a href="#thread?${encodeURIComponent(p.id)}" class="post-row"><div><span class="tag">${esc(p.topic)}</span><h2>${esc(p.title)}</h2><div class="post-meta"><span>${esc(p.author)}</span><span>·</span><span>${esc(p.time)}</span></div></div><span class="post-replies">${icon('chat')}${count}<span class="sr-only" style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)"> replies</span></span></a>`;}
function communityNotice(){return `<div class="community-banner">${icon('info')}<p>Community posts are shared with other learners. Sign in with Google to post or reply. The three sample discussions are labeled examples.</p></div>`;}
function community(){return shell('community',`<header class="page-head"><div><h1>Community questions</h1><p>Ask a question about paychecks, budgeting, saving, or credit.</p></div>${btn('ask','Ask a question')}</header>${communityNotice()}<div class="community-tools"><label class="search">${icon('search')}<input id="community-search" type="search" aria-label="Search discussions" placeholder="Find a question or a topic…" value="${esc(search)}"></label><select id="community-topic" aria-label="Filter discussions by topic">${['All topics','Budgeting','First paycheck','Saving','Credit'].map(t=>`<option ${topic===t?'selected':''}>${t}</option>`).join('')}</select></div><section id="post-list" aria-label="Discussions">${filteredPosts().map(postRow).join('')||'<p class="empty">No matching questions. Try another phrase or ask your own.</p>'}</section><p class="community-guideline">Be curious. Be kind. Share experiences, never account numbers, passwords or other private details.</p>`);}
function ask(){return shell('ask',`${bread('community','Ask a question')}<section class="reading-page"><h1>Ask a question</h1><p>Describe your question and include the details someone needs to answer it.</p>${communityNotice()}<form id="ask-form"><label class="field">Your question<input name="title" required minlength="8" maxlength="160" placeholder="How do I plan around a changing paycheck?"><small>8–160 characters. Keep private details out.</small></label><label class="field">Topic<select name="topic">${['Budgeting','First paycheck','Saving','Credit'].map(t=>`<option>${t}</option>`).join('')}</select></label><label class="field">A little context<textarea name="body" required minlength="10" maxlength="3000" placeholder="What have you tried? What part feels unclear?"></textarea><small>10–3,000 characters. Your question will be visible to other visitors.</small></label><div class="form-actions"><button class="btn" type="submit">Post your question ${icon('arrow')}</button>${textLink('community','Back to discussions')}</div></form></section>`);}
function thread(){const id=decodeURIComponent(location.pathname.split('/').pop()||'sample-1'),p=posts().find(p=>p.id===id);if(!p)return shell('thread',`${bread('community','Discussion')}<p class="empty">This discussion could not be found. <a class="text-link" href="#community">Back to community</a></p>`);const replies=[...(sampleReplies[id]||[]).map(([author,body])=>({author,body,sample:true})),...(cloudReplies[id]||[])];return shell('thread',`${bread('community','Discussion')}<article class="reading-page">${communityNotice()}<div class="thread-post"><span class="tag">${esc(p.topic)}</span><h1 style="font-size:34px;margin-top:20px">${esc(p.title)}</h1><div class="post-meta"><span class="avatar">${esc(p.author[0])}</span><span>${esc(p.author)}</span><span>· ${esc(p.time)}</span></div><div class="thread-body">${esc(p.body)}</div></div><p class="eyebrow" style="margin-top:25px">${replies.length} ${replies.length===1?'REPLY':'REPLIES'}</p>${replies.map(r=>`<section class="reply"><div class="post-meta"><span class="avatar">${esc(r.author[0])}</span><b>${esc(r.author)}</b><span>· ${r.sample?'Sample reply':'Community reply'}</span></div><p>${esc(r.body)}</p></section>`).join('')}<form id="reply-form" data-thread="${esc(id)}"><label class="field">Add your thoughts<textarea name="reply" required minlength="3" maxlength="3000" placeholder="What would you try?"></textarea><small>Your reply will be visible to other visitors.</small></label><button class="btn" type="submit">Post reply ${icon('arrow')}</button></form></article>`);}
function notebook(){const n=completedCount();return shell('notebook',`<header class="page-head"><div><h1>Your progress</h1><p class="save-status" role="status">${saveMessage()}</p></div>${mascot(n===4?'celebrate':'reading')}</header><section class="progress-course"><div class="section-title"><div><span class="small muted">Guided activity</span><h2>Your first paycheck</h2></div><span>${n} of 4 steps complete</span></div><div class="progress-track"><span style="width:${n*25}%"></span></div><p>${complete()?'You completed the activity. Your results are ready to review.':n?`Up next: ${path.find(([r])=>r===nextStep())?.[1]}`:'Your first activity is ready when you are.'}</p>${btn(complete()?'summary':n?nextStep():'overview',complete()?'View completed activity':n?'Continue activity':'View activity')}</section><div class="section-title"><h2>Short lessons</h2></div><div class="notebook-list">${quickLessons.map(([r,,n])=>`<a class="notebook-row" href="#${r}">${icon(state.completed.includes(r)?'check':'book')}<div><h3>${n}</h3><p>${state.completed.includes(r)?'Completed · Review lesson':'3 minute lesson'}</p></div>${icon('chevron')}</a>`).join('')}</div><section class="home-extras"><div><h2>Internship checklist</h2><p>${state.checks.length} of 9 checks completed.</p></div>${textLink('internship','Open checklist')}</section>`);}
function toast(message){$('#toast').textContent=message;$('#toast').hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('#toast').hidden=true,4500);}
function info(name){const content={About:['About Money Lab','Money Lab is an independent student financial literacy project. Short lessons and fictional money experiments help make everyday financial concepts easier to understand. It is not a bank or a financial advisory service.'],Privacy:['Your progress belongs to you.','Google sign-in shares your name, email and profile image with Money Lab. Signed-in progress and quiz results are stored privately in Firebase. Community questions and replies, including your display name, are public. Guests keep progress on this device. Vercel and Firebase process service data. Never post private financial information.']}[name];$('#dialog-content').innerHTML=`<h2 id="dialog-title">${content[0]}</h2><p>${content[1]}</p>`;$('#info-dialog').showModal();}
function authControl(){const u=getUser();return u?`<button class="auth-button" data-action="sign-out" title="Sign out"><span class="account-name">${esc(u.displayName?.split(' ')[0]||'Learner')} · </span>Sign out</button>`:'<button class="auth-button" data-action="sign-in" aria-label="Sign in with Google"><svg width="17" height="17" viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.7-.4-4H24v7.6h11a9.4 9.4 0 0 1-4.1 6.1v5h6.6c3.9-3.6 6.1-8.8 6.1-14.7Z"/><path fill="#34A853" d="M24 44c5.5 0 10.2-1.8 13.5-4.8l-6.6-5c-1.8 1.2-4.1 1.9-6.9 1.9-5.3 0-9.8-3.6-11.4-8.5H5.8v5.2A20 20 0 0 0 24 44Z"/><path fill="#FBBC05" d="M12.6 27.6a12 12 0 0 1 0-7.2v-5.2H5.8a20 20 0 0 0 0 17.6l6.8-5.2Z"/><path fill="#EA4335" d="M24 11.9c3 0 5.6 1 7.7 3l5.8-5.8A19.3 19.3 0 0 0 24 4 20 20 0 0 0 5.8 15.2l6.8 5.2c1.6-4.9 6.1-8.5 11.4-8.5Z"/></svg>Sign in<span class="auth-provider"> with Google</span></button>';}
function addStub(){const heading=$('#main .page-head');if(heading&&!heading.querySelector('.mascot')){const m=document.createElement('div');m.className='stub-companion';m.innerHTML=mascot(route()==='community'?'thinking':'reading');heading.append(m);}}
function observeMotion(){
 revealObserver?.disconnect();
 if(!window.IntersectionObserver)return;
 revealObserver=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){entry.target.classList.add('is-visible');revealObserver.unobserve(entry.target);}},{threshold:.12});
 document.querySelectorAll('.home-preview,.preview-steps li,.resource-card,.activity-step,.summary-cards>section').forEach((el,i)=>{el.classList.add('reveal-on-scroll');el.style.setProperty('--reveal-delay',Math.min(i%4,3)*70+'ms');revealObserver.observe(el);});
}
function render(){const r=route(),pages={home,dashboard:home,lessons,overview,summary,lesson,quizzes:()=>lessons(),quiz:quizPage,results,practice,lab,scenarios,outcome,internship,community,ask,thread,notebook,saving:()=>shortLesson('saving'),credit:()=>shortLesson('credit'),emergency:emergencyLesson};$('#app').innerHTML=(pages[r]||home)().replace(/href="#([^"]*)"/g,(_,v)=>v==='main'?'href="#main"':`href="${pathFor(v)}"`);addStub();document.title=`${routes[r]||'Home'} · Money Lab`;if(r==='lab')updateBudget();const targets=[...document.querySelectorAll('[data-animated-icon]')].map((element,index)=>{element.replaceChildren();return {element,name:element.dataset.animatedIcon,key:iconRevision+':'+index};});iconRevision++;onRender(targets);observeMotion();}
listen(document,'click',e=>{
 const t=e.target.closest('a,button');if(!t)return;
 if(t.getAttribute('href')==='#main'){e.preventDefault();$('#main')?.focus();return;}
 if(t.dataset.info){info(t.dataset.info);return;}
 if(t.dataset.finish)finish(t.dataset.finish);
 if(t.tagName==='A'&&t.getAttribute('href')?.startsWith('/')&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey&&e.button===0){e.preventDefault();flushProgress();navigate(t.getAttribute('href'));return;}
 if(t.dataset.topic){lessonFilter=t.dataset.topic;render();$(`[data-topic="${lessonFilter}"]`)?.focus({preventScroll:true});return;}
 if(t.dataset.stub){stubSelection=t.dataset.stub;const d=stubDetails[stubSelection];document.querySelectorAll('[data-stub]').forEach(b=>{b.classList.toggle('chosen',b.dataset.stub===stubSelection);b.setAttribute('aria-pressed',String(b.dataset.stub===stubSelection));});$('#stub-kicker').textContent=d[0];$('#stub-heading').textContent=d[1];$('#stub-description').textContent=d[2];return;}
 if(t.dataset.answer!==undefined&&!quiz.checked){quiz.selected=Number(t.dataset.answer);render();$(`[data-answer="${quiz.selected}"]`).focus({preventScroll:true});return;}
 if(t.dataset.decision){decision=t.dataset.decision;render();$(`[data-decision="${decision}"]`)?.focus({preventScroll:true});return;}
 switch(t.dataset.action){
  case 'sign-in':signIn().catch(err=>toast(err.message));break;
  case 'sign-out':signOut().catch(()=>toast('Could not sign out. Please try again.'));break;
  case 'menu':{const open=$('#main-nav').classList.toggle('open');t.setAttribute('aria-expanded',String(open));t.setAttribute('aria-label',open?'Close navigation':'Open navigation');t.innerHTML=icon(open?'close':'menu');break;}
  case 'quiz-check':if(quiz.selected!==null&&!quiz.checked){quiz.checked=true;quiz.answers[quiz.index]=quiz.selected;render();$('[data-action="quiz-next"]')?.focus({preventScroll:true});}break;
  case 'quiz-next':if(quiz.checked){if(quiz.index<4){quiz.index++;quiz.selected=null;quiz.checked=false;render();$('#main').focus({preventScroll:true});}else{state.quizResult={score:quiz.answers.filter((a,i)=>a===questions[i].correct).length,answers:[...quiz.answers]};finish('quiz');
 if(getUser())api('/api/quizzes/first-paycheck/attempts',{method:'POST',body:{answers:[...quiz.answers]}}).then(r=>{if(stopped)return;state.quizResult=r;save();if(route()==='results')render();}).catch(()=>toast('Your result is saved on this device. Cloud save failed.'));
 flushProgress();navigate(pathFor('results'));}}break;
  case 'quiz-restart':quiz={index:0,selected:null,checked:false,answers:[]};if(route()==='quiz')render();else navigate(pathFor('quiz'));break;
  case 'save-remaining':if(remaining()>0){state.budget.savings+=remaining();invalidateBudget();save();updateBudget();toast('Your budget is balanced.');}break;
  case 'reset-budget':state.budget={...defaults.budget};invalidateBudget();save();updateBudget();toast('Budget reset.');break;
  case 'budget-continue':if(remaining()===0){finish('lab');decision=null;flushProgress();navigate(pathFor('scenarios'));}break;
  case 'scenario-submit':if(decision&&canChoose(decision)){state.scenario=decision;state.scenarioBase=scenarioBudget();finish('scenarios');flushProgress();navigate(pathFor('outcome'));}break;
  case 'scenario-retry':decision=null;navigate(pathFor('scenarios'));break;
 }
});
listen(document, 'input', event => {
  if (!event.target.hasAttribute('data-savings')) return;
  const inputs = [...document.querySelectorAll('[data-savings]')];
  const result = $('#savings-result');
  if (inputs.some(input => !input.value || !input.validity.valid)) {
    result.textContent = 'Enter a valid dollar amount in each field.';
    return;
  }
  const [goal, saved, perPay] = inputs.map(input => input.valueAsNumber);
  const paychecks = Math.max(0, Math.ceil((goal - saved) / perPay));
  result.textContent = paychecks ? `${paychecks.toLocaleString()} ${paychecks === 1 ? 'paycheck' : 'paychecks'} to reach your goal` : 'You’ve already reached your goal.';
});
listen(document,'input',e=>{const el=e.target;if(el.dataset.budget){state.budget[el.dataset.budget]=Number(el.value);invalidateBudget();save();updateBudget();}if(el.id==='community-search'){search=el.value;$('#post-list').innerHTML=filteredPosts().map(postRow).join('')||'<p class="empty">No matching questions. Try another phrase or ask your own.</p>';}});
listen(document,'change',e=>{const el=e.target;if(el.id==='community-topic'){topic=el.value;$('#post-list').innerHTML=filteredPosts().map(postRow).join('')||'<p class="empty">No matching questions. Try another phrase or ask your own.</p>';}if(el.dataset.check!==undefined){const i=Number(el.dataset.check);state.checks=el.checked?[...new Set([...state.checks,i])]:state.checks.filter(v=>v!==i);save();$('#check-progress').textContent=`${state.checks.length} of 9 checked`;}});
listen(document,'submit',async e=>{
 if(!['ask-form','reply-form'].includes(e.target.id))return;
 e.preventDefault();
 if(!getUser()){toast('Sign in with Google before posting.');return;}
 const form=e.target,button=form.querySelector('button[type="submit"]'),data=new FormData(form);
 if(button)button.disabled=true;
 try {
  if(form.id==='ask-form'){
   const result=await api('/api/forum',{method:'POST',body:{title:data.get('title').trim(),body:data.get('body').trim(),topic:data.get('topic')}});
   cloudPosts.unshift(result);search='';topic='All topics';navigate('/community/discussion/'+result.id);toast('Your question is posted.');
  } else {
   const id=form.dataset.thread;
   const result=await api('/api/forum/'+encodeURIComponent(id)+'/replies',{method:'POST',body:{body:data.get('reply').trim()}});
   cloudReplies[id]=[...(cloudReplies[id]||[]),result];render();toast('Your reply is posted.');
  }
 }catch(err){toast(err.message||'Could not publish. Please try again.');if(button?.isConnected)button.disabled=false;}
});
listen(document,'keydown',e=>{if(e.key==='Escape'&&$('#main-nav')?.classList.contains('open')){$('#main-nav').classList.remove('open');const b=$('[data-action="menu"]');b.setAttribute('aria-expanded','false');b.setAttribute('aria-label','Open navigation');b.innerHTML=icon('menu');b.focus();}});

async function refreshCommunity(){
 try {const data=await api('/api/forum');if(stopped)return;cloudPosts=data.posts; if(['community','thread'].includes(route()))render();}
 catch {if(route()==='community')toast('Community is unavailable right now. You can still explore the sample discussions.');}
 if(route()==='thread')await refreshThread();
}
async function refreshThread(){const id=decodeURIComponent(location.pathname.split('/').pop());
 try{const data=await api('/api/forum/'+encodeURIComponent(id)+'/replies');if(stopped)return;cloudReplies[id]=data.replies;if(data.post&&!cloudPosts.some(p=>p.id===id))cloudPosts.unshift(data.post);if(route()==='thread')render();}catch{if(!id.startsWith('sample-'))toast('Could not load this discussion.');}
}
async function accountChanged(user){
 clearTimeout(syncTimer);syncTimer=null;saveRevision++;saveStatus(user?'loading':'local');
 const nextUid=user?.uid||null;
 if(nextUid!==accountUid){
  accountUid=nextUid;storageKey=nextUid?key+':'+nextUid:localKey;
  state=structuredClone(defaults);
  try{const saved=JSON.parse(localStorage.getItem(storageKey)||'null');if(saved&&typeof saved==='object')state={...state,...saved,posts:[],replies:{}};}catch{}
 }
 if(user){
  const loadRevision=saveRevision;
  try{await waitForProgressSave();if(stopped||accountUid!==user.uid)return;const me=await api('/api/me');if(stopped||accountUid!==user.uid)return;
   if(me.progress&&loadRevision===saveRevision)state={...state,...me.progress,posts:[],replies:{}};
   if(loadRevision===saveRevision)saveStatus(me.progress?'saved':'ready');
   try{localStorage.setItem(storageKey,JSON.stringify(state));}catch{localSaved=false;}
  }catch{saveStatus('error');toast('Could not load your saved account progress. Your local progress is available.');}
 }
 render();
}
let lastRoute=route();
function routeChanged(){if(stopped)return;const r=route();if(r==='quiz'&&lastRoute!==r)quiz={index:0,selected:null,checked:false,answers:[]};lastRoute=r;render();window.scrollTo(0,0);$('#main')?.focus({preventScroll:true});if(['community','thread'].includes(r))refreshCommunity();}
render();refreshCommunity();
return {routeChanged,accountChanged,destroy(){revealObserver?.disconnect();flushProgress();stopped=true;controller.abort();clearTimeout(syncTimer);clearTimeout(toast.timer);}};
}
