// Runs the same security tests against the shop server instead of the Firebase emulator.
import {registerHooks} from 'node:module';
const local={'firebase/app':'./client/app.ts','firebase/auth':'./client/auth.ts','firebase/firestore':'./client/firestore.ts','@firebase/rules-unit-testing':'./test-environment.mjs'};
registerHooks({resolve:(name,context,next)=>local[name]?{url:new URL(local[name],import.meta.url).href,shortCircuit:true}:next(name,context)});
