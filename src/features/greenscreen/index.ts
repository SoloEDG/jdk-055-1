export { GreenscreenCanvas } from "./ui/GreenscreenCanvas";
export { GreenscreenPanel, type GreenStats } from "./ui/GreenscreenPanel";
export { GarmentPicker } from "./ui/GarmentPicker";
export {
  initialGreenSession,
  canTakeGreen,
  takeBlockers,
  recordEdgeFrame,
  confirmOrder,
  effectiveOrder,
  evaluateHold,
  snapshotSession,
  restoreSession,
  type GreenSession,
  type OrderOverride,
  type EdgeFrame,
} from "./model/session";
export {
  backdrops,
  backdropById,
  singerAt,
  veilAt,
  armOrderAt,
  crossingPoint,
  holdCrossingTimes,
  HOLD_START,
  HOLD_END,
} from "./model/scene";
export {
  defaultKeyParams,
  keyFrame,
  compositeOver,
  despill,
  greenExcess,
  ramp,
  rasterizeProtection,
  countUnknownComponents,
  applyVeilFloor,
  KEY_CLASS,
  type KeyResult,
  type KeyParams,
  type Polygon,
  type MonitorView,
  type BackdropId,
  type RGB,
} from "./model/keying";
export { PROC_W, PROC_H, processFrame } from "./lib/render";
