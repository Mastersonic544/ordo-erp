// Runs before the page paints, so it never scrolls away before the paper is thrown.
try{
  if(!location.hash&&sessionStorage.getItem('ordo-site-unlocked')!=='yes'){
    history.scrollRestoration='manual';
    document.documentElement.classList.add('js-lock');
  }else document.documentElement.classList.add('unlocked');
}catch{}
