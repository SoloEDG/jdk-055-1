import { useEffect, useRef } from "react";
import { PROC_H, PROC_W, drawGreenScene } from "../lib/render";
import type { Polygon } from "../model/keying";

/**
 * 真绿衣饰圈选器：在绿幕原片上点击落点，双击或「闭合区域」成多边形。
 * 圈中的绿色像素进入保护掩膜，抠像时强制保留，不会被静默吃掉。
 */
export function GarmentPicker({
  time,
  garments,
  draft,
  onAddPoint,
  onClose,
  onUndo,
  onClear,
}: {
  time: number;
  garments: Polygon[];
  draft: { x: number; y: number }[];
  onAddPoint: (point: { x: number; y: number }) => void;
  onClose: () => void;
  onUndo: () => void;
  onClear: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    canvas.width = PROC_W;
    canvas.height = PROC_H;
    const ctx = canvas.getContext("2d")!;
    drawGreenScene(ctx, time, true);
    ctx.save();
    ctx.strokeStyle = "#57e6ff";
    ctx.fillStyle = "rgba(87,230,255,.18)";
    ctx.lineWidth = 1.5;
    const drawPolygon = (points: { x: number; y: number }[], closed: boolean) => {
      if (points.length === 0) return;
      ctx.beginPath();
      points.forEach((point, index) => {
        const px = point.x * PROC_W;
        const py = point.y * PROC_H;
        if (index === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      if (closed) ctx.closePath();
      ctx.stroke();
      if (closed) ctx.fill();
      for (const point of points) {
        ctx.fillStyle = "#57e6ff";
        ctx.beginPath();
        ctx.arc(point.x * PROC_W, point.y * PROC_H, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    garments.forEach((garment) => drawPolygon(garment.points, true));
    ctx.setLineDash([4, 3]);
    drawPolygon(draft, false);
    ctx.restore();
  }, [time, garments, draft]);

  function handleClick(event: React.MouseEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    onAddPoint({
      x: (event.clientX - rect.left) / rect.width,
      y: (event.clientY - rect.top) / rect.height,
    });
  }

  return (
    <div className="garment-picker">
      <canvas
        ref={canvasRef}
        className="paintable"
        onClick={handleClick}
        onDoubleClick={onClose}
        aria-label="圈选真绿衣饰"
      />
      <div className="segmented">
        <button onClick={onUndo} disabled={draft.length === 0}>
          撤销点
        </button>
        <button onClick={onClose} disabled={draft.length < 3}>
          闭合区域
        </button>
        <button className="subtle" onClick={onClear} disabled={garments.length === 0}>
          清除圈选
        </button>
      </div>
      <p>已保护 {garments.length} 处真绿衣饰，双击画布可快速闭合。</p>
    </div>
  );
}
