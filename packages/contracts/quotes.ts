import {getDocFromServer,runTransaction,serverTimestamp,type Firestore,type Timestamp} from 'firebase/firestore';
import {maxBasketLines,storeDoc,type Basket,type Product} from './model.ts';

export type QuoteLine={product:string;name:string;quantity:number;price:number;productVersion:number};
export type Quote={id:string;actor:string;store:string;customerId:string;customer:string;customerPhone:string;currency:string;total:number;proposedDeposit:number;lines:QuoteLine[];createdAt:Timestamp};
export async function saveQuote(db:Firestore,bid:string,actor:string,store:string,currency:string,basket:Basket,proposedDeposit:number){
  if(!basket.customerId||!basket.customer)throw Error('Select or create a customer for this quote.');
  if(!basket.lines.length||basket.lines.length>maxBasketLines)throw Error('Check the items in this basket.');
  const ref=storeDoc(db,bid,'quotes',basket.id);
  await runTransaction(db,async tx=>{
    const previous=(await tx.get(ref)).data() as Quote|undefined;
    if(previous){
      if(previous.actor!==actor||previous.store!==store||previous.customerId!==basket.customerId||previous.proposedDeposit!==proposedDeposit
        ||previous.lines.length!==basket.lines.length||previous.lines.some((line,index)=>line.product!==basket.lines[index].product||
          line.quantity!==basket.lines[index].quantity||line.price!==basket.lines[index].price||line.productVersion!==basket.lines[index].version))
        throw Error('This reference already belongs to a different quote.');
      return;
    }
    const lines=await Promise.all(basket.lines.map(async line=>{
      const product=(await tx.get(storeDoc(db,bid,'products',line.product))).data() as Product|undefined;
      if(!product?.active||product.version!==line.version||product.price!==line.price)throw Error('Price or product changed. Re-add the item.');
      return {product:line.product,name:product.name,quantity:line.quantity,price:line.price,productVersion:line.version};
    }));
    const total=lines.reduce((sum,line)=>sum+line.quantity*line.price,0);
    if(!Number.isSafeInteger(proposedDeposit)||proposedDeposit<0||proposedDeposit>total)throw Error('Check the proposed deposit.');
    tx.set(ref,{actor,store,customerId:basket.customerId,customer:basket.customer,customerPhone:basket.customerPhone??'',currency,
      lines,total,proposedDeposit,createdAt:serverTimestamp()});
  });
  return {...(await getDocFromServer(ref)).data(),id:ref.id} as Quote;
}
