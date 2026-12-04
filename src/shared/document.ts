export type CameraId = "wide" | "close" | "side" | "overhead" | "greenscreen";
export type Camera = {
  id: CameraId;
  name: string;
  lens: string;
  x: number;
  y: number;
  zoom: number;
};
export type LowerThird = { title: string; detail: string; enabled: boolean };
export type Mixer = { music: number; voice: number; ambience: number; master: number };
/** 绿幕机位：带抠像会话快照，随切入动作进入节目记录，供回看复现。 */
export type GreenSessionSnapshot = {
  backdrop: string;
  view: string;
  spillStrength: number;
  veilFloor: number;
  approved: boolean;
  edgeFrameCount: number;
  unknownEdgeCount: number;
  garmentPolygons: number;
  manualOrderCount: number;
  /** 完整会话状态（背景、遮罩参数、圈选、边缘帧），回看时原样重建。 */
  sessionState?: unknown;
};
export type OnAir = {
  camera: CameraId;
  graphic: LowerThird;
  mixer: Mixer;
  greenscreen?: GreenSessionSnapshot;
};
export type Cue = { time: number; state: OnAir; action: string };
export const cameraIds: CameraId[] = ["wide", "close", "side", "overhead", "greenscreen"];
