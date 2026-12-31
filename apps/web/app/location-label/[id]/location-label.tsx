'use client';
import {BarcodeFormat,QRCodeWriter} from '@zxing/library';
import {useEffect,useMemo,useState} from 'react';
import {api,errorText,type Location} from '../../../lib/inventory-client';
import {Icon} from '../../app-frame';
import {locationLink} from '../../../lib/location-link';

export default function LocationLabel({id,url}: {id:string;url:string}) {
  const [place,setPlace]=useState<Location|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    api<Location>(`storage-locations/${id}`,{signal:controller.signal})
      .then(place=>{if(!controller.signal.aborted)setPlace(place);})
      .catch(problem=>{if(!controller.signal.aborted)setError(errorText(problem));});
    return ()=>controller.abort();
  },[id]);

  const qr=useMemo(()=>{
    const matrix=new QRCodeWriter().encode(url,BarcodeFormat.QR_CODE,0,0,new Map());
    let path='';
    for(let y=0;y<matrix.getHeight();y++){
      for(let x=0;x<matrix.getWidth();x++){
        if(matrix.get(x,y))path+=`M${x} ${y}h1v1h-1z`;
      }
    }
    return {size:matrix.getWidth(),path};
  },[url]);

  return <><header className="app-frame"><div className="frame-bar">
    <a className="frame-button" aria-label="Back" href={locationLink(id)} onClick={event=>{
      // Opened from the location, so go back to it instead of adding it again.
      const from=document.referrer?new URL(document.referrer):null;
      if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||history.length<2||from?.origin!==location.origin||from.pathname+from.search!==locationLink(id))return;
      event.preventDefault();history.back();
    }}><Icon name="back"/></a>
    <p className="frame-title">QR label</p>
  </div></header>
  <main className="location-label">
    <button type="button" className="primary location-label-print" disabled={!place} onClick={()=>window.print()}>Print label</button>
    {error?<p role="alert" className="error">{error}</p>:!place?<p role="status">Loading label…</p>:
      <article className="location-label-card">
        <h1>{place.name}</h1>
        <svg role="img" aria-label="Location QR code" xmlns="http://www.w3.org/2000/svg" width="160" height="160"
          viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges">
          <rect width={qr.size} height={qr.size} fill="white" />
          <path d={qr.path} fill="black" />
        </svg>
        <p className="location-label-print">Scan with a phone that can reach RelicRat to open this location.</p>
      </article>}
  </main></>;
}
