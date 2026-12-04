/**
 * 绿幕机位的舞台场景模型：主唱、薄纱、手臂遮挡关系与替代背景。
 * 全部为时间的确定性纯函数，回看任意时刻都能复现同一画面与遮挡次序。
 */
import type { BackdropId, Polygon, Rect } from "./keying";

export const SCENE_WIDTH = 1280;
export const SCENE_HEIGHT = 720;
/** 留出的动作检查段（秒）：手臂反复穿过薄纱，专查边缘与遮挡。 */
export const HOLD_START = 24;
export const HOLD_END = 32;

export type ArmOrder = "front" | "behind";

export type VeilStrip = {
  cx: number;
  halfWidth: number;
  top: number;
  bottom: number;
  /** 织物飘动相位，用于绘制真实纱纹。 */
  sway: number;
};

export type SingerPose = {
  x: number;
  y: number;
  /** 右手位置（归一化坐标）。 */
  hand: { x: number; y: number };
  armAngle: number;
};

export function singerAt(time: number): SingerPose {
  const x = 0.5 + Math.sin(time * 0.32) * 0.03;
  const hand = {
    x: x + 0.02 + Math.sin(time * 1.15) * 0.13,
    y: 0.56 + Math.cos(time * 1.15) * 0.07,
  };
  return {
    x,
    y: 0.55,
    hand,
    armAngle: Math.sin(time * 1.15) * 0.9,
  };
}

export function veilAt(time: number): VeilStrip {
  return {
    cx: 0.62 + Math.sin(time * 0.45) * 0.02,
    halfWidth: 0.055,
    top: 0.14,
    bottom: 0.96,
    sway: time * 1.7,
  };
}

/**
 * 手臂与薄纱的遮挡次序：手摆到薄纱中心线右侧时在纱前，
 * 左侧时在纱后。sin 运动让次序周期性翻转，对应「遮挡次序会变化」。
 */
export function armOrderAt(time: number): ArmOrder {
  return singerAt(time).hand.x >= veilAt(time).cx ? "front" : "behind";
}

/** 手臂与纱的交叉点（归一化），用于在预监中标注待确认遮挡。 */
export function crossingPoint(time: number) {
  const veil = veilAt(time);
  const hand = singerAt(time).hand;
  return {
    x: veil.cx,
    y: Math.max(veil.top, Math.min(veil.bottom, hand.y)),
  };
}

/** 动作检查段内手臂穿过纱面的时刻（供逐帧核对遮挡次序）。 */
export function holdCrossingTimes(): number[] {
  const times: number[] = [];
  for (let t = HOLD_START; t <= HOLD_END; t += 0.5) {
    if (armOrderAt(t) !== armOrderAt(t - 0.5)) times.push(Number(t.toFixed(2)));
  }
  return times;
}

export type Backdrop = {
  id: BackdropId;
  name: string;
  /** 亮 / 中 / 暗：用于验证亮暗背景下的纱纹与肤色保持。 */
  brightness: "亮" | "中" | "暗";
  description: string;
  colors: [string, string];
};

export const backdrops: Backdrop[] = [
  {
    id: "night",
    name: "星海夜空",
    brightness: "暗",
    description: "暗色背景，检验薄纱下限与暗部肤色",
    colors: ["#0b1030", "#243a6b"],
  },
  {
    id: "dawn",
    name: "晨曦舞台",
    brightness: "中",
    description: "紫橙渐变，检验溢色修正后的肤色",
    colors: ["#3a2350", "#c87a52"],
  },
  {
    id: "day",
    name: "晴日天光",
    brightness: "亮",
    description: "高亮背景，检验薄纱纹理不被洗白",
    colors: ["#bfe0f2", "#eef7ff"],
  },
  {
    id: "void",
    name: "纯黑场",
    brightness: "暗",
    description: "零亮度对照，检查遮罩边缘杂讯",
    colors: ["#000000", "#0a0a0f"],
  },
];

export function backdropById(id: BackdropId): Backdrop {
  return backdrops.find((backdrop) => backdrop.id === id) ?? backdrops[0];
}

/** 真绿衣饰的默认圈选（主唱胸前绿色配饰），归一化多边形。 */
export function defaultGarmentPolygon(): Polygon {
  return {
    id: "garment-1",
    points: [
      { x: 0.47, y: 0.5 },
      { x: 0.53, y: 0.5 },
      { x: 0.545, y: 0.58 },
      { x: 0.5, y: 0.61 },
      { x: 0.455, y: 0.58 },
    ],
  };
}

/** 动作检查关注窗（归一化矩形）：手臂与薄纱交叉区域。 */
export function holdWindow(time: number): Rect {
  const point = crossingPoint(time);
  return {
    x: Math.max(0, point.x - 0.12),
    y: Math.max(0, point.y - 0.12),
    w: 0.24,
    h: 0.24,
  };
}
