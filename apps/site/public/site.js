const paper = document.querySelector('.paper');
const bin = document.querySelector('.bin');
const cta = document.querySelector('#hero-cta');
const hint = document.querySelector('#throw-hint');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const page = document.documentElement;
let unlocked = false, throwing = false;
let widget;
let session = sessionStorage.getItem('ordo-site-session');
if (!session) {
  session = crypto.randomUUID();
  sessionStorage.setItem('ordo-site-session', session);
}
function event(name) {
  fetch('/api/events', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,session}),keepalive:true}).catch(()=>{});
}
event('visit');
function finish() {
  if (unlocked) return;
  unlocked = true;
  paper.hidden = true;
  bin.disabled = true;
  cta.classList.remove('locked');
  cta.removeAttribute('aria-disabled');
  hint.textContent = "Congratulations! You've ditched the paperwork.";
  page.classList.remove('js-lock');
  page.classList.add('unlocked');
  history.scrollRestoration = 'auto';
  try { sessionStorage.setItem('ordo-site-unlocked','yes'); } catch {}
  if (throwing) event('unlock');
}
async function throwPaper() {
  if (unlocked || throwing) return;
  throwing = true;
  const target = bin.getBoundingClientRect();
  const ball = paper.getBoundingClientRect();
  const x = target.left + target.width / 2 - ball.left - ball.width / 2;
  const y = target.top + target.height * .13 - ball.top - ball.height / 2;
  const currentTransform = paper.style.transform || 'translate(0,0) rotate(0deg) scale(1)';
  if (!reducedMotion.matches) await paper.animate([
    {transform:currentTransform,opacity:1,offset:0},
    {transform:`translate(${x*.48}px,${y*.48-55}px) rotate(105deg) scale(.9)`,opacity:1,offset:.58},
    {transform:`translate(${x}px,${y}px) rotate(210deg) scale(.62)`,opacity:1,offset:.86},
    {transform:`translate(${x}px,${y+ball.height*.45}px) rotate(260deg) scale(.12)`,opacity:0,offset:1},
  ],{duration:680,easing:'cubic-bezier(.25,.7,.25,1)',fill:'forwards'}).finished;
  finish();
}
// A link to a lower section throws the paper first, then goes there.
document.querySelectorAll('.navigation a[href^="#"]').forEach(link => link.addEventListener('click', async e => {
  if (unlocked) return;
  e.preventDefault();
  await throwPaper();
  document.querySelector(link.getAttribute('href'))?.scrollIntoView();
}));
// Never trap anyone: on a screen too small to show the paper, or when the lock is off, the page scrolls.
function release() {
  if (unlocked) return;
  if (!page.classList.contains('js-lock')) return finish();
  const ball = paper.getBoundingClientRect();
  if (ball.bottom > innerHeight || ball.right > innerWidth || ball.top < 0) page.classList.remove('js-lock');
}
addEventListener('load', release);
addEventListener('resize', release);
paper.addEventListener('click',()=>void throwPaper());
bin.addEventListener('click',()=>void throwPaper());
cta.addEventListener('click',e=>{if(!unlocked)e.preventDefault();else event('cta_click')});

const form = document.querySelector('#lead-form');
const status = document.querySelector('#form-status');
const id = crypto.randomUUID();
fetch('/api/config').then(r=>r.json()).then(async data=>{
  if(!data.turnstileSiteKey)return;
  for(let i=0;i<30&&!window.turnstile;i++)await new Promise(r=>setTimeout(r,250));
  if(window.turnstile) widget=window.turnstile.render('#turnstile',{sitekey:data.turnstileSiteKey});
}).catch(()=>{});
form.addEventListener('submit',async e=>{
  e.preventDefault();
  const submit=form.querySelector('button[type="submit"]');
  const data=Object.fromEntries(new FormData(form));
  data.consent=data.consent==='on';data.id=id;data.token=widget!==undefined?window.turnstile.getResponse(widget):'';
  submit.disabled=true;status.textContent='Submitting your request…';
  try{
    const response=await fetch('/api/leads',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    const result=await response.json();if(!response.ok)throw Error(result.error||'Could not submit your request.');
    status.textContent='Your access request has been received.';form.reset();
  }catch(error){status.textContent=error.message;submit.disabled=false;}
  finally{if(widget!==undefined)window.turnstile.reset(widget)}
});
