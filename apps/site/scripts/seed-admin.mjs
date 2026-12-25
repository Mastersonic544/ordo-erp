// Run only against the isolated Website Auth emulator. The initial PIN is the
// requested six-digit value, stored as the admin account's Firebase password.
const endpoint='http://127.0.0.1:9199/identitytoolkit.googleapis.com/v1/projects/demo-ordo-website/accounts';
const response=await fetch(endpoint,{method:'POST',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify({localId:'ordo-site-admin',email:'admin@ordo.test',password:'123456',emailVerified:true})});
if(!response.ok)throw Error('Website admin could not be initialized (HTTP '+response.status+').');
console.log('Website Auth emulator admin created.');
