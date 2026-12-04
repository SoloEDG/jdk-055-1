import { useEffect, useRef } from "react";
import type { KeyResult } from "../model/keying";
import type { GreenSession } from "../model/session";
import {
  PROC_H,
  PROC_W,
  drawGreenScene,
  drawMonitorView,
  processFrame,
} from "../lib/render";

/**
 * 绿幕机位画布：
 * - 维护离屏的无人背景板与上一帧缓冲；
 * - 每帧重跑确定性抠像管线，因此回看任意时刻结果一致；
 * - 通过 onResult 把待确认边缘统计回传给控制台（不触发额外渲染循环）。
 */
export function GreenscreenCanvas({
  session,
  time,
  onResult,
  label,
}: {
  session: GreenSession;
  time: number;
  onResult?: (result: KeyResult) => void;
  label: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const plateRef = useRef<HTMLCanvasElement | null>(null);
  const previousRef = useRef<ImageData | null>(null);
  const callbackRef = useRef(onResult);
  callbackRef.current = onResult;

  useEffect(() => {
    const canvas = canvasRef.current!;
    canvas.width = PROC_W;
    canvas.height = PROC_H;
    const ctx = canvas.getContext("2d")!;

    // 无人背景板：只在采集状态变化时重绘，内容由确定性场景 + 固定噪声生成。
    if (!plateRef.current) {
      const plate = document.createElement("canvas");
      plate.width = PROC_W;
      plate.height = PROC_H;
      plateRef.current = plate;
    }
    const plateCtx = plateRef.current.getContext("2d")!;
    if (session.plateCaptured) {
      plateCtx.clearRect(0, 0, PROC_W, PROC_H);
      drawGreenScene(plateCtx, session.plateTime ?? 0, false);
    }

    const frameCtx = (() => {
      const buffer = document.createElement("canvas");
      buffer.width = PROC_W;
      buffer.height = PROC_H;
      return buffer.getContext("2d")!;
    })();
    drawGreenScene(frameCtx, time, true);
    const frame = frameCtx.getImageData(0, 0, PROC_W, PROC_H);

    if (!session.plateCaptured) {
      ctx.putImageData(frame, 0, 0);
      previousRef.current = frame;
      return;
    }

    const plate = plateCtx.getImageData(0, 0, PROC_W, PROC_H);
    const result = processFrame({
      frame,
      plate,
      previous: previousRef.current,
      params: session.params,
      garments: session.garments,
    });
    previousRef.current = frame;

    drawMonitorView(
      ctx,
      session.view,
      frame,
      result,
      session.backdrop,
      session.garments,
      time,
      time >= 24 && time <= 32,
    );
    callbackRef.current?.(result);
  }, [session, time]);

  return <canvas ref={canvasRef} aria-label={label} />;
}
