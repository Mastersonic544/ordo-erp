import {isTauri} from '@tauri-apps/api/core';

const workerBase=()=>isTauri()?'https://ordo.yassdh544.workers.dev':'';
const cloudName='dijh95szd';
const preset='aklh3rbr';

export async function prepareItemImage(file:File){
  if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('Choose a PNG, JPEG or WebP image.');
  if(file.size>10_000_000)throw Error('Choose an image under 10 MB.');
  const bitmap=await createImageBitmap(file);
  try{
    const scale=Math.min(1,1200/Math.max(bitmap.width,bitmap.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));
    canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const context=canvas.getContext('2d');
    if(!context)throw Error('The image could not be read.');
    context.drawImage(bitmap,0,0,canvas.width,canvas.height);
    const webp=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/webp',0.82));
    if(webp&&webp.type==='image/webp')return webp;
    const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',0.82));
    if(!blob)throw Error('The image could not be prepared.');
    return blob;
  }finally{bitmap.close();}
}

export async function uploadItemImage(file:File,token:string,bid:string,onProgress?:(label:string)=>void){
  onProgress?.('Preparing image…');
  const blob=await prepareItemImage(file);
  onProgress?.('Uploading image…');
  const form=new FormData();
  form.append('file',blob,'item.webp');
  form.append('bid',bid);
  const endpoint=workerBase()+'/api/upload-image';
  const reply=await fetch(endpoint,{method:'POST',headers:{...(token?{Authorization:'Bearer '+token}:{})},body:form});
  if(reply.ok){
    const result=await reply.json();
    if(typeof result.url==='string'&&result.url)return result.url as string;
    throw Error(result.error??'The image upload failed.');
  }
  if(reply.status!==404&&reply.status!==405){
    const result=await reply.json().catch(()=>({}));
    throw Error(result.error??'The image upload failed.');
  }
  // Local Vite dev preview has no upload Worker. Fall back to the unsigned Cloudinary preset.
  const direct=new FormData();
  direct.append('file',blob,'item.webp');
  direct.append('upload_preset',preset);
  direct.append('folder','ordo');
  const uploaded=await fetch('https://api.cloudinary.com/v1_1/'+cloudName+'/image/upload',{method:'POST',body:direct});
  const result=await uploaded.json().catch(()=>({}));
  if(!uploaded.ok||!result.secure_url)throw Error(result.error?.message??'The image upload failed.');
  return result.secure_url as string;
}
