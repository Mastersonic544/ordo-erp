export type CsvRow={line:number;cells:string[]};

export function readTemplate(text:string,headers:readonly string[]):CsvRow[]{
  const source=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  const firstLine=source.split('\n',1)[0];
  const delimiter=firstLine.includes(';')?';':',';
  const rows:CsvRow[]=[];
  let row:CsvRow={line:1,cells:[]};
  let line=1,cell='',quoted=false,closed=false;
  const endCell=()=>{row.cells.push(cell.trim());cell='';closed=false;};
  for(let i=0;i<source.length;i++){
    const char=source[i];
    if(quoted){
      if(char==='"'){
        if(source[i+1]==='"'){cell+='"';i++;}
        else{quoted=false;closed=true;}
      }else{cell+=char;if(char==='\n')line++;}
    }else if(char===delimiter){
      endCell();
    }else if(char==='\n'){
      endCell();rows.push(row);row={line:++line,cells:[]};
    }else if(char==='"'&&!cell&&!closed){
      quoted=true;
    }else if(char==='"'||(closed&&char!==' '&&char!=='\t')){
      throw new Error('Line '+line+': check the quotation marks.');
    }else if(!closed){
      cell+=char;
    }
  }
  if(quoted)throw new Error('Line '+row.line+': a quoted field is incomplete.');
  if(cell||closed||row.cells.length){endCell();rows.push(row);}
  const [header,...data]=rows;
  if(header?.cells.length!==headers.length||headers.some((name,index)=>header.cells[index]!==name))
    throw new Error('The header must match the ORDO template. Keep its column names and order.');
  return data.filter(row=>row.cells.length>1||row.cells.some(Boolean));
}

export async function csvImportId(store:string,values:object){
  const fingerprint=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([store,values])));
  return Array.from(new Uint8Array(fingerprint).subarray(0,16),value=>value.toString(16).padStart(2,'0')).join('');
}
