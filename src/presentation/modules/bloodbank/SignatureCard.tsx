import { useEffect, useRef, useState, type PointerEvent } from "react";
import { CheckCircle2 } from "lucide-react";

// Optional signature for a blood request: drawn with a finger or uploaded. Kept as a small JPEG (600 × 220, white
// background) and printed on the blood bank's issue slip.
export interface BloodSignature { name: string; image: string | null }
const W = 600, H = 220, MAX = 2 * 1024 * 1024;

const blank = () => {
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d")!; x.fillStyle = "#fff"; x.fillRect(0, 0, W, H);
  return { c, x };
};
const jpeg = (c: HTMLCanvasElement) => {
  let q = 0.8, out = c.toDataURL("image/jpeg", q);
  while (out.length > 78_000 && q > 0.2) { q -= 0.15; out = c.toDataURL("image/jpeg", q); }
  return out;
};

export default function SignatureCard({ value, onChange }: { value: BloodSignature; onChange: (v: BloodSignature) => void }) {
  const pad = useRef<HTMLCanvasElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const length = useRef(0);
  const [inked, setInked] = useState(false);
  const [error, setError] = useState("");
  const { name, image } = value;

  useEffect(() => {
    if (image || !pad.current) return;
    const x = pad.current.getContext("2d")!;
    x.fillStyle = "#fff"; x.fillRect(0, 0, W, H);
  }, [image]);

  const at = (e: PointerEvent<HTMLCanvasElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - b.left) * W) / b.width, y: ((e.clientY - b.top) * H) / b.height };
  };
  const down = (e: PointerEvent<HTMLCanvasElement>) => { e.currentTarget.setPointerCapture(e.pointerId); last.current = at(e); setError(""); };
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!last.current) return;
    const p = at(e), x = e.currentTarget.getContext("2d")!;
    x.strokeStyle = "#0b1f4d"; x.lineWidth = 4; x.lineCap = "round";
    x.beginPath(); x.moveTo(last.current.x, last.current.y); x.lineTo(p.x, p.y); x.stroke();
    length.current += Math.hypot(p.x - last.current.x, p.y - last.current.y);
    last.current = p;
    if (!inked) setInked(true);
  };
  const clear = () => {
    const x = pad.current?.getContext("2d");
    if (x) { x.fillStyle = "#fff"; x.fillRect(0, 0, W, H); }
    length.current = 0; setInked(false); setError("");
    if (file.current) file.current.value = "";
  };
  const use = () => {
    // A dot or a stray touch is not a signature.
    if (length.current < 120) { setError("This is too short. Sign again."); return; }
    const img = jpeg(pad.current!);
    clear();
    onChange({ ...value, image: img });
  };
  const upload = (f?: File) => {
    if (!f) return;
    if (!["image/jpeg", "image/png"].includes(f.type) || f.size > MAX) { setError(f.size > MAX ? "This file is too large. Choose a JPG or PNG under 2 MB." : "Choose a JPG or PNG photo."); return; }
    const url = URL.createObjectURL(f), img = new Image();
    img.onload = () => {
      const { c, x } = blank(), k = Math.min(W / img.width, H / img.height);
      x.drawImage(img, (W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k);
      URL.revokeObjectURL(url); clear(); onChange({ ...value, image: jpeg(c) });
    };
    img.onerror = () => { URL.revokeObjectURL(url); setError("This photo could not be opened. Choose another."); };
    img.src = url;
  };
  const replace = () => { clear(); onChange({ ...value, image: null }); };

  return (
    <section className="bb-card bb-stack bb-sign" aria-label="Signature">
      <div>
        <h2>Signature <small>(optional)</small></h2>
        <p className="bb-muted">Patient or the person collecting the blood. It is printed on the issue slip.</p>
      </div>
      {image ? (
        <>
          <div className="bb-sign-pad is-signed"><img src={image} alt="Your signature" /></div>
          <p className="bb-sign-ok"><CheckCircle2 size={18} aria-hidden /> Signature added</p>
          <div className="bb-sign-row">
            <button type="button" className="bb-btn" onClick={replace}>Replace</button>
            <button type="button" className="bb-btn bb-sign-remove" onClick={() => { clear(); onChange({ name: "", image: null }); }}>Remove</button>
          </div>
        </>
      ) : (
        <>
          <div className={`bb-sign-pad${error ? " is-error" : ""}`}>
            <canvas ref={pad} width={W} height={H} aria-label="Sign here" onPointerDown={down} onPointerMove={move} onPointerUp={() => { last.current = null; }} onPointerCancel={() => { last.current = null; }} />
            {!inked && <span className="bb-sign-hint" aria-hidden>Sign here with your finger</span>}
          </div>
          {error && <p role="alert" className="bb-field-err">{error}</p>}
          <div className="bb-sign-row">
            {inked && <><button type="button" className="bb-btn" onClick={clear}>Clear</button><button type="button" className="bb-btn" onClick={use}>Use signature</button></>}
            {!inked && <button type="button" className="bb-btn" onClick={() => file.current?.click()}>Upload a photo instead</button>}
          </div>
          <input ref={file} type="file" hidden aria-label="Signature photo" accept="image/jpeg,image/png" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
        </>
      )}
      <label data-f="signer">
        <span>Name of the person signing {image && <span className="bb-req" aria-hidden="true">*</span>}</span>
        <input aria-label="Name of the person signing" placeholder="Full name" required={!!image} minLength={2} maxLength={120} value={name} onChange={(e) => onChange({ ...value, name: e.target.value })} />
      </label>
    </section>
  );
}
