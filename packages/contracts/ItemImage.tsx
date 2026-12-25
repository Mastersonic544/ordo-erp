import {useEffect,useState} from 'react';
import placeholder from '../../assets/item-placeholder.svg?inline';

export function ItemImage({src,alt,className=''}:{src?:string;alt?:string;className?:string}){
  const [failed,setFailed]=useState(false);
  useEffect(()=>setFailed(false),[src]);
  const resolved=src&&!failed?src:placeholder;
  return <img className={'item-image '+className} src={resolved} alt={alt??''} loading="lazy" onError={()=>setFailed(true)}/>;
}
