const form=document.querySelector('#setup'),problem=document.querySelector('#problem');
form.code.value=location.hash.slice(1);
const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
if(zone&&zone!=='UTC')form.timezone.value=zone;
form.addEventListener('submit',async event=>{
  event.preventDefault();
  const {again,...entry}=Object.fromEntries(new FormData(form)),button=form.querySelector('button');
  problem.textContent='';
  if(again!==entry.password){problem.textContent='The two passwords are different.';return;}
  button.disabled=true;
  try{
    const reply=await fetch('/api/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...entry,advanced:entry.advanced==='on'})});
    const account=await reply.json();
    if(!reply.ok)throw Error(account.error);
    localStorage.setItem('ordo-session',JSON.stringify(account));
    location.replace('/');
  }catch(error){problem.textContent=error.message;button.disabled=false;}
});
