import { useEffect, useRef, useState } from 'react';
import { Download, Link2, MessageCircle } from 'lucide-react';
import { QRCodeCanvas } from 'qrcode.react';
import { BottomSheet } from '../../../components/ui';
import { pageUrl } from './publicDoctor';

export function ShareProfile({ open, onClose, name, slug }: { open: boolean; onClose: () => void; name: string; slug: string }) {
  const [feedback, setFeedback] = useState('');
  const qr = useRef<HTMLCanvasElement>(null);
  const url = pageUrl();

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(''), 3500);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setFeedback('Link copied');
    } catch {
      setFeedback('Could not copy. Select the link below and copy it');
    }
  };
  const downloadQr = () => {
    if (!qr.current) return;
    const link = document.createElement('a');
    link.href = qr.current.toDataURL('image/png');
    link.download = `vizito-${slug}-qr.png`;
    link.click();
  };

  return (
    <BottomSheet open={open} onClose={onClose} title="Share this doctor" subtitle={`Anyone with the link can see ${name} and book`} size="sm">
      <div className="dp-share">
        <div className="dp-share-actions">
          <a className="vz-btn vz-btn--brand" href={`https://wa.me/?text=${encodeURIComponent(`Book a visit with ${name} on Vizito: ${url}`)}`} target="_blank" rel="noopener noreferrer">
            <MessageCircle aria-hidden="true" /><span>WhatsApp</span>
          </a>
          <button type="button" className="vz-btn vz-btn--secondary" onClick={() => void copy()}><Link2 aria-hidden="true" /><span>Copy link</span></button>
        </div>
        <input type="text" readOnly value={url} aria-label="Link to this page" onFocus={(e) => e.currentTarget.select()} />
        <p className="dp-share-feedback" role="status">{feedback}</p>
        <div className="dp-share-qr">
          <QRCodeCanvas ref={qr} value={url} size={320} marginSize={4} title={`QR code for ${name}`} />
          <div>
            <strong>QR code</strong>
            <p>Scan with a phone camera to open this page</p>
            <button type="button" className="dp-link" onClick={downloadQr}><Download aria-hidden="true" />Download QR</button>
          </div>
        </div>
      </div>
    </BottomSheet>
  );
}
