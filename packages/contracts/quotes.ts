import {getDocFromServer,runTransaction,serverTimestamp,type Firestore,type Timestamp} from 'firebase/firestore';
import {maxBasketLines,priceBasket,sellBasket,storeDoc,type Basket,type PaymentChannel,type Product} from './model.ts';

export type QuoteLine={product:string;name:string;quantity:number;price:number;productVersion:number;discount?:number};
export type Quote={id:string;actor:string;store:string;customerId:string;customer:string;customerPhone:string;currency:string;total:number;proposedDeposit:number;lines:QuoteLine[];createdAt:Timestamp};
export async function convertQuote(db:Firestore,bid:string,actor:string,register:string,quote:Quote,received:number,channel:PaymentChannel){
  const customer=(await getDocFromServer(storeDoc(db,bid,'customers',quote.customerId))).data();
  if(!customer)throw Error('The customer is unavailable.');
  const lines=quote.lines.map(line=>({product:line.product,quantity:line.quantity,price:line.price,version:line.productVersion,itemDiscount:line.discount}));
  return sellBasket(db,bid,actor,register,quote.store,quote.currency,{
    id:quote.id,quoteId:quote.id,lines,customer:customer.name,customerId:quote.customerId,customerPhone:quote.customerPhone,
    ...(received>0&&channel!=='cash'?{channel}:{}),
  },received>=quote.total?'cash':'deposit',received);
}
export async function saveQuote(db:Firestore,bid:string,actor:string,store:string,currency:string,basket:Basket,proposedDeposit:number){
  if(!basket.customerId||!basket.customer)throw Error('Select or create a customer for this quote.');
  if(!basket.lines.length||basket.lines.length>maxBasketLines)throw Error('Check the items in this basket.');
  const ref=storeDoc(db,bid,'quotes',basket.id);
  const {total,discounts}=priceBasket(basket.lines,basket.basketDiscount,basket.basketDiscountBps);
  await runTransaction(db,async tx=>{
    const previous=(await tx.get(ref)).data() as Quote|undefined;
    if(previous){
      if(previous.actor!==actor||previous.store!==store||previous.customerId!==basket.customerId||previous.proposedDeposit!==proposedDeposit
        ||previous.lines.length!==basket.lines.length||previous.lines.some((line,index)=>line.product!==basket.lines[index].product||
          line.quantity!==basket.lines[index].quantity||line.price!==basket.lines[index].price||line.productVersion!==basket.lines[index].version||(line.discount??0)!==discounts[index]))
        throw Error('This reference already belongs to a different quote.');
      return;
    }
    const lines=await Promise.all(basket.lines.map(async (line,index)=>{
      const product=(await tx.get(storeDoc(db,bid,'products',line.product))).data() as Product|undefined;
      if(!product?.active||product.version!==line.version||product.price!==line.price)throw Error('Price or product changed. Re-add the item.');
      return {product:line.product,name:product.name,quantity:line.quantity,price:line.price,productVersion:line.version,
        ...(discounts[index]?{discount:discounts[index]}:{})};
    }));
    if(!Number.isSafeInteger(proposedDeposit)||proposedDeposit<0||proposedDeposit>total)throw Error('Check the proposed deposit.');
    tx.set(ref,{actor,store,customerId:basket.customerId,customer:basket.customer,customerPhone:basket.customerPhone??'',currency,
      lines,total,proposedDeposit,createdAt:serverTimestamp()});
  });
  return {...(await getDocFromServer(ref)).data(),id:ref.id} as Quote;
}
