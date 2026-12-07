import { signInWithEmailAndPassword } from 'firebase/auth';
import { app,demoPassword,sellBasket } from '../packages/contracts/model.ts';

const {auth,db,ready}=app();
await ready;
await signInWithEmailAndPassword(auth,'cashier2@ordo.test',demoPassword);
const id=crypto.randomUUID();
const lines=[
  {product:'soap',quantity:1,price:4500,version:1},
  {product:'water',quantity:1,price:1200,version:1},
];
await sellBasket(db,'atlas','cashier2','02','main','TND',{id,lines},'cash',5700);
console.log(id);
process.exit(0);
