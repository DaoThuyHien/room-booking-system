import React, { useEffect, useRef, useState } from "react";

const initial = { scale: 1, x: 0, y: 0 };
const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
const distance = ([a, b]) => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = ([a, b]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export default function EvidenceZoom({ src, alt }) {
  const viewport = useRef(null);
  const image = useRef(null);
  const pointers = useRef(new Map());
  const [transform, setTransform] = useState(initial);

  function adjust(scaleBy, dx = 0, dy = 0) {
    const surface = viewport.current;
    const picture = image.current;
    if (!surface || !picture) return;
    setTransform(previous => {
      const scale = clamp(previous.scale * scaleBy, 0.5, 3);
      const fit = Math.min(picture.clientWidth / (picture.naturalWidth || 1),
        picture.clientHeight / (picture.naturalHeight || 1));
      const limitX = Math.max(0, (picture.naturalWidth * fit * scale - surface.clientWidth) / 2);
      const limitY = Math.max(0, (picture.naturalHeight * fit * scale - surface.clientHeight) / 2);
      return { scale, x: clamp(previous.x + dx, -limitX, limitX), y: clamp(previous.y + dy, -limitY, limitY) };
    });
  }

  useEffect(() => {
    const surface = viewport.current;
    function wheel(event) {
      event.preventDefault();
      adjust(event.deltaY < 0 ? 1.15 : 1 / 1.15);
    }
    surface.addEventListener("wheel", wheel, { passive: false });
    const observer = new ResizeObserver(() => adjust(1));
    observer.observe(surface);
    return () => {
      surface.removeEventListener("wheel", wheel);
      observer.disconnect();
    };
  }, []);

  function begin(event) {
    if (pointers.current.size >= 2 || event.button !== 0) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event) {
    if (!pointers.current.has(event.pointerId)) return;
    const before = [...pointers.current.values()];
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const after = [...pointers.current.values()];
    if (after.length === 2) {
      const center = midpoint(before), next = midpoint(after);
      adjust(distance(after) / Math.max(1, distance(before)), next.x - center.x, next.y - center.y);
    } else {
      adjust(1, after[0].x - before[0].x, after[0].y - before[0].y);
    }
  }

  function end(event) {
    pointers.current.delete(event.pointerId);
  }

  return <div>
    <div className="evidence-zoom-controls" role="group" aria-label="Thu phóng ảnh">
      <button type="button" className="button button-secondary button-small" aria-label="Thu nhỏ"
        disabled={transform.scale <= 0.5} onClick={() => adjust(1 / 1.25)}>−</button>
      <output aria-live="polite">{Math.round(transform.scale * 100)}%</output>
      <button type="button" className="button button-secondary button-small" aria-label="Phóng to"
        disabled={transform.scale >= 3} onClick={() => adjust(1.25)}>+</button>
      <button type="button" className="button button-secondary button-small"
        onClick={() => setTransform(initial)}>Đặt lại</button>
    </div>
    <div ref={viewport} className="evidence-zoom-viewport" data-zoomed={transform.scale > 1}
      onPointerDown={begin} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
      <img ref={image} src={src} alt={alt} draggable={false}
        style={{ transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})` }} />
    </div>
  </div>;
}
