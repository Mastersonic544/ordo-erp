import type {jsPDF} from 'jspdf';

type PdfPhone={
  savePdf?:(data:string,name:string)=>void;
  sharePdf?:(data:string,name:string)=>void;
};

// The Android shell has no window.print; it prints the page through its own bridge.
export function printPage(){
  const phone=(window as Window&{OrdoPhone?:{printReceipt?:()=>void}}).OrdoPhone;
  if(phone?.printReceipt)phone.printReceipt();else window.print();
}

export async function deliverPdf(pdf:jsPDF,name:string,mode:'save'|'share'){
  const phone=(window as Window&{OrdoPhone?:PdfPhone}).OrdoPhone;
  if(mode==='share'&&phone?.sharePdf){
    phone.sharePdf(pdf.output('datauristring').split(',')[1],name);
    return;
  }
  if(mode==='share'&&navigator.share){
    const file=new File([pdf.output('blob')],name,{type:'application/pdf'});
    if(navigator.canShare?.({files:[file]})){
      try{await navigator.share({files:[file],title:name});return;}
      catch(error){
        if(error instanceof DOMException&&error.name==='AbortError')return;
        if(!(error instanceof DOMException)||error.name!=='NotAllowedError')throw error;
      }
    }
  }
  if(phone?.savePdf){
    phone.savePdf(pdf.output('datauristring').split(',')[1],name);
    return;
  }
  pdf.save(name);
}
