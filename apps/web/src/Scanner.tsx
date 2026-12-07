import { tr } from '../../../packages/contracts/language';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../../packages/contracts/ui';

type Detector = { detect: (image: HTMLVideoElement) => Promise<{ rawValue: string }[]> };

export function Scanner({ onFound }: { onFound: (code: string) => void }) {
  const DetectorClass = (window as Window & { BarcodeDetector?: new () => Detector }).BarcodeDetector;
  const video = useRef<HTMLVideoElement>(null);
  const [active, setActive] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!active || !DetectorClass) return;
    const detector = new DetectorClass();
    let stream: MediaStream | undefined, done = false, frame = 0;

    async function scan() {
      if (done || !video.current) return;
      try {
        if (video.current.readyState >= 2) {
          const values = await detector.detect(video.current);
          if (values[0] && !done) { onFound(values[0].rawValue); setActive(false); return; }
        }
        if (!done) frame = window.setTimeout(() => void scan(), 120);
      } catch (e) {
        if (!done) {
          console.error('BarcodeDetector error:', e);
          setError('Scan failed. Enter the barcode manually.');
          setActive(false);
        }
      }
    }

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then(s => {
        if (done) { s.getTracks().forEach(t => t.stop()); return; }
        stream = s;
        if (video.current) { video.current.srcObject = s; void scan(); }
      })
      .catch(e => {
        if (!done) {
          console.error('getUserMedia error:', e);
          setError('Camera unavailable. Enter the barcode manually.');
          setActive(false);
        }
      });

    return () => { done = true; clearTimeout(frame); stream?.getTracks().forEach(t => t.stop()); };
  }, [active, DetectorClass, onFound]);

  if (!DetectorClass || !navigator.mediaDevices?.getUserMedia)
    return <p className="quiet">{tr("Enter the barcode manually on this browser.")}</p>;

  return (
    <div className="stack">
      <button className="row" onClick={() => { setError(''); setActive(!active); }}>
        <Icon name="barcode" />{active ? 'Close scanner' : 'Scan barcode'}
      </button>
      {active && <video ref={video} autoPlay muted playsInline />}
      {error && <p role="alert" className="error">{error}</p>}
    </div>
  );
}
