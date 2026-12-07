import { createRoot } from 'react-dom/client';
import { Workspace } from './Workspace';
const local=['localhost','127.0.0.1','[::1]'].includes(location.hostname);
const root=createRoot(document.getElementById('root')!);
if(local||import.meta.env.VITE_ORDO_FIREBASE_PROJECT_ID){
  root.render(<Workspace/>);
}else{
  root.render(<main><h1>ORDO</h1><p>This deployment needs its Firebase web app configuration.</p></main>);
}
if(import.meta.env.PROD&&'serviceWorker' in navigator)void navigator.serviceWorker.register('/sw.js');
