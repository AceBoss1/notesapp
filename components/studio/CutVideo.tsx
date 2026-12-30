"use client";
// One camera's picture filling its box. A drone's or a phone's screen sent by an app can't be trimmed before it leaves the phone, so every
// screen that shows it (viewers, producers, the recorder, YouTube and Facebook) shows only the part the producer framed (RoomInput.crop).
import { useEffect, useRef, useState } from "react";
import { isFullCrop, type Crop } from "@/lib/studio-crew";

export default function CutVideo({ stream, crop, whole, mirror }: { stream: MediaStream; crop?: Crop; whole?: boolean; mirror?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null), [shape, setShape] = useState(16 / 9);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]);
  const size = () => { const v = ref.current; if (v?.videoWidth && v.videoHeight) setShape(v.videoWidth / v.videoHeight); };
  const c = crop && !isFullCrop(crop) ? crop : null, fit = whole ? "contain" : "cover";
  // The frame keeps its own shape and covers the box (or fits inside it, when shown whole); the picture is laid behind it, larger.
  const a = c ? (shape * c.w) / c.h : shape;
  return (
    <span style={{ position: "absolute", inset: 0, overflow: "hidden", display: "block", containerType: "size", ...(whole ? { background: "#000" } : {}) } as React.CSSProperties} data-cut={c ? "1" : undefined}>
      <span style={c ? { position: "absolute", left: "50%", top: "50%", transform: "translate(-50%, -50%)", overflow: "hidden", display: "block", width: `${whole ? "min" : "max"}(100cqw, ${(100 * a).toFixed(3)}cqh)`, aspectRatio: a.toFixed(5) } : { position: "absolute", inset: 0, display: "block" }}>
        <video ref={ref} autoPlay playsInline muted onLoadedMetadata={size} onResize={size} data-fit={fit}
          style={c ? { position: "absolute", inset: "auto", left: `${(-100 * c.x) / c.w}%`, top: `${(-100 * c.y) / c.h}%`, width: `${100 / c.w}%`, height: `${100 / c.h}%`, maxWidth: "none", objectFit: "fill" }
            : { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: fit, ...(mirror ? { transform: "scaleX(-1)" } : {}) }} />
      </span>
    </span>
  );
}
