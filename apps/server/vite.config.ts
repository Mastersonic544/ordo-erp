import {defineConfig} from 'vite';
import {fileURLToPath} from 'node:url';
// The same app as the hosted version, with Firebase replaced by the link to the shop's own server.
const here=(path:string)=>fileURLToPath(new URL(path,import.meta.url));
const setting=(value:string)=>JSON.stringify(value);
export default defineConfig({
  root:here('../web'),envDir:here('.'),
  resolve:{alias:{'firebase/app':here('./client/app.ts'),'firebase/auth':here('./client/auth.ts'),'firebase/firestore':here('./client/firestore.ts')}},
  define:{
    'import.meta.env.VITE_ORDO_FIREBASE_PROJECT_ID':setting('own-server'),
    'import.meta.env.VITE_ORDO_OWN_SERVER':setting('shop'),
  },
  build:{outDir:here('./dist/web'),emptyOutDir:true},
});
