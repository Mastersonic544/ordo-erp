import {doc,updateDoc} from 'firebase/firestore';
import {tr} from '../../../packages/contracts/language';
import {salesViews,type SalesView} from '../../../packages/contracts/model';
import {db,useTask,type Session} from '../../../packages/contracts/ui';

const texts:Record<SalesView,[string,string]>={
  compact:['Compact','Name and price only. Fastest for scanning.'],
  detailed:['Detailed','Reference, category and stock, no picture.'],
  photo:['Photo','Large pictures, for picking by eye.'],
};
export function SalesViewCards({session,online}:{session:Session;online:boolean}){
  const chosen=session.business.salesView??'photo',task=useTask();
  return <fieldset className="view-cards"><legend>{tr('Sales screen')}</legend>
    {salesViews.map(view=><button type="button" key={view} aria-pressed={chosen===view} disabled={!online||task.busy}
      onClick={()=>void task.run(()=>updateDoc(doc(db,'businesses',session.bid),{salesView:view}))}>
      <span className={'view-sample view-sample-'+view} aria-hidden="true">{Array.from({length:view==='photo'?3:view==='detailed'?4:6},(_,index)=><i key={index}><b/><u/></i>)}</span>
      <strong>{tr(texts[view][0])}</strong><small>{tr(texts[view][1])}</small></button>)}
    {task.message&&<p className="error" role="alert">{tr(task.message)}</p>}
  </fieldset>;
}
