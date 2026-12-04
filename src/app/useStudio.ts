import { useEffect, useRef, useState } from "react";
import type { CameraId, Cue, LowerThird, Mixer, OnAir } from "../shared/document";
import { showDuration } from "../shared/time";
import { initialGraphic } from "../features/graphics";
import { initialMixer } from "../features/audio";
import { commitCue, cutLabel, stateAt } from "../features/switcher";
import {
  canTakeGreen,
  confirmOrder,
  evaluateHold,
  initialGreenSession,
  recordEdgeFrame,
  restoreSession,
  snapshotSession,
  type GreenSession,
} from "../features/greenscreen";
import type { GreenStats, KeyResult, MonitorView, Polygon } from "../features/greenscreen";
const first: OnAir = {
  camera: "wide",
  graphic: { ...initialGraphic, enabled: false },
  mixer: initialMixer,
};
export function useStudio() {
  const [time, setTime] = useState(0);
  const [running, setRunning] = useState(false);
  const [preview, setPreview] = useState<CameraId>("close");
  const [graphic, setGraphic] = useState(initialGraphic);
  const [cues, setCues] = useState<Cue[]>([{ time: 0, state: first, action: "节目就绪" }]);
  const [reviewTime, setReviewTime] = useState<number | null>(null);
  const [green, setGreen] = useState<GreenSession>(initialGreenSession);
  const [draft, setDraft] = useState<{ x: number; y: number }[]>([]);
  const [stats, setStats] = useState<GreenStats | null>(null);
  const lastResult = useRef<KeyResult | null>(null);
  useEffect(() => {
    if (!running) return;
    let previous = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const elapsed = Math.min(0.2, (now - previous) / 1000);
      previous = now;
      setTime((value) => Math.min(showDuration, value + elapsed));
    }, 40);
    return () => clearInterval(timer);
  }, [running]);
  useEffect(() => {
    if (time >= showDuration) setRunning(false);
  }, [time]);
  const program = stateAt(cues, time);
  const outputTime = reviewTime ?? time;
  const output = stateAt(cues, outputTime);
  function commit(next: OnAir, action: string) {
    setCues((previous) => commitCue(previous, next, time, action));
  }
  /** 参数/背景/遮罩一旦变动，已认可版本作废，需要重新核对认可。 */
  function invalidate(session: GreenSession): GreenSession {
    return session.approved ? { ...session, approved: false } : session;
  }
  const greenTakeBlocked = preview === "greenscreen" && !canTakeGreen(green);
  /** 回看绿幕机位时，用切入当时保存的会话原样复现背景、遮罩与未确认边缘。 */
  const replaySession: GreenSession | null =
    reviewTime !== null && output.camera === "greenscreen"
      ? restoreSession(output.greenscreen?.sessionState)
      : null;
  return {
    time,
    running,
    preview,
    graphic,
    cues,
    program,
    output,
    outputTime,
    review: reviewTime !== null,
    green,
    replaySession,
    draft,
    stats,
    greenTakeBlocked,
    setPreview,
    setGraphic: (value: LowerThird) => setGraphic(value),
    toggle: () => setRunning((value) => !value),
    take: () => {
      if (preview === "greenscreen" && !canTakeGreen(green)) return;
      commit(
        {
          ...program,
          camera: preview,
          graphic: { ...graphic },
          greenscreen:
            preview === "greenscreen" ? snapshotSession(green) : program.greenscreen,
        },
        cutLabel(program.camera, preview),
      );
      setPreview(program.camera);
    },
    setMixer: (mixer: Mixer, label: string) => commit({ ...program, mixer }, label + "音量调整"),
    toggleGraphic: () =>
      commit(
        {
          ...program,
          graphic: program.graphic.enabled
            ? { ...program.graphic, enabled: false }
            : { ...graphic, enabled: true },
        },
        program.graphic.enabled ? "撤下字幕" : "送出字幕",
      ),
    seek: (value: number) => setReviewTime(value),
    live: () => setReviewTime(null),
    capturePlate: () =>
      setGreen((session) =>
        invalidate({ ...session, plateCaptured: true, plateTime: Number(time.toFixed(2)) }),
      ),
    addGarmentPoint: (point: { x: number; y: number }) =>
      setDraft((points) => [...points, point]),
    undoGarmentPoint: () => setDraft((points) => points.slice(0, -1)),
    closeGarmentPolygon: () => {
      if (draft.length < 3) return;
      const polygon: Polygon = {
        id: `garment-${Date.now()}`,
        points: draft,
      };
      setGreen((session) =>
        invalidate({ ...session, garments: [...session.garments, polygon] }),
      );
      setDraft([]);
    },
    clearGarments: () => setGreen((session) => invalidate({ ...session, garments: [] })),
    setBackdrop: (backdrop: GreenSession["backdrop"]) =>
      setGreen((session) => invalidate({ ...session, backdrop })),
    setGreenView: (view: MonitorView) => setGreen((session) => ({ ...session, view })),
    setGreenParam: (field: keyof GreenSession["params"], value: number) =>
      setGreen((session) =>
        invalidate({ ...session, params: { ...session.params, [field]: value } }),
      ),
    recordGreenFrame: () => {
      if (lastResult.current) {
        setGreen((session) => recordEdgeFrame(session, lastResult.current!, time));
      }
    },
    confirmArmOrder: (order: "front" | "behind") =>
      setGreen((session) => confirmOrder(session, time, order)),
    reviewHold: () =>
      setGreen((session) =>
        evaluateHold(session, time).framesInHold >= 2
          ? { ...session, holdReviewed: true }
          : session,
      ),
    approveGreen: () => setGreen((session) => ({ ...session, approved: true })),
    pushGreenStats: (result: KeyResult) => {
      lastResult.current = result;
      setStats({
        unknownCount: result.unknownCount,
        protectedCount: result.protectedCount,
        veilCount: result.veilCount,
      });
    },
  };
}
