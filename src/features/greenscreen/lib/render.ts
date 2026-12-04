/**
 * 绿幕机位 Canvas 渲染：场景采集、背景板、替代背景、四种预监视图
 * （原片 / 透明度 / 溢色修正 / 合成）与待确认边缘标注。
 *
 * 处理统一在 PROC_W × PROC_H 的低分辨率缓冲上进行，再放大到显示画布，
 * 保证逐帧抠像在浏览器里实时运行。
 */
import {
  KEY_CLASS,
  applyVeilFloor,
  compositeOver,
  keyFrame,
  rasterizeProtection,
  type BackdropId,
  type KeyParams,
  type KeyResult,
  type MonitorView,
  type Polygon,
} from "../model/keying";
import {
  SCENE_HEIGHT,
  SCENE_WIDTH,
  armOrderAt,
  backdropById,
  crossingPoint,
  holdWindow,
  singerAt,
  veilAt,
} from "../model/scene";

export const PROC_W = 512;
export const PROC_H = 288;

/** 确定性伪随机：传感器噪声可复现，回看同一时刻得到同一帧。 */
function seededNoise(index: number): number {
  const value = Math.sin(index * 12.9898) * 43758.5453;
  return (value - Math.floor(value) - 0.5) * 7;
}

function toProc(ctx: CanvasRenderingContext2D) {
  ctx.scale(PROC_W / SCENE_WIDTH, PROC_H / SCENE_HEIGHT);
}

const SKIN = "#e8b08c";
const SKIN_SHADOW = "#c98a66";
const OUTFIT = "#20233a";
const GARMENT = "#27c24c";
const VEIL_BASE = "rgba(126, 236, 158, 0.42)";

/** 绘制绿幕场景；people=false 时只画无人绿幕（采集背景板用）。 */
export function drawGreenScene(
  ctx: CanvasRenderingContext2D,
  time: number,
  people: boolean,
): void {
  ctx.save();
  toProc(ctx);
  const wall = ctx.createLinearGradient(0, 0, 0, SCENE_HEIGHT);
  wall.addColorStop(0, "#0f6b35");
  wall.addColorStop(1, "#0a5128");
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, SCENE_WIDTH, SCENE_HEIGHT);
  // 绿幕照明不均：顶部灯斑与底部暗角，模拟真实布光。
  const light = ctx.createRadialGradient(640, 120, 60, 640, 360, 760);
  light.addColorStop(0, "rgba(120,255,170,.28)");
  light.addColorStop(1, "rgba(0,20,8,.35)");
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, SCENE_WIDTH, SCENE_HEIGHT);
  ctx.fillStyle = "#103a22";
  ctx.fillRect(0, 560, SCENE_WIDTH, 160);
  if (people) {
    drawVeil(ctx, time, "behind");
    drawSinger(ctx, time);
    drawVeil(ctx, time, "front");
  }
  ctx.restore();
  addSensorNoise(ctx);
}

/** 薄纱分前后两层绘制，实现手臂穿过时的遮挡次序变化。 */
function drawVeil(ctx: CanvasRenderingContext2D, time: number, layer: "front" | "behind") {
  const veil = veilAt(time);
  const order = armOrderAt(time);
  // 手臂在纱后时只画前层，在纱前时只画后层之外的区域；两层透明度不同。
  const draw = (layer === "front" && order === "behind") || (layer === "behind" && order === "front");
  if (!draw) return;
  const x = veil.cx * SCENE_WIDTH;
  const half = veil.halfWidth * SCENE_WIDTH;
  const top = veil.top * SCENE_HEIGHT;
  const bottom = veil.bottom * SCENE_HEIGHT;
  ctx.save();
  ctx.globalAlpha = layer === "front" ? 0.55 : 0.4;
  ctx.fillStyle = VEIL_BASE;
  ctx.beginPath();
  const folds = 7;
  for (let i = 0; i <= folds; i++) {
    const t = i / folds;
    const px = x - half + t * half * 2 + Math.sin(veil.sway + i * 1.3) * 14;
    if (i === 0) ctx.moveTo(px, top);
    else ctx.lineTo(px, top);
  }
  for (let i = folds; i >= 0; i--) {
    const t = i / folds;
    const px = x - half + t * half * 2 + Math.sin(veil.sway + i * 1.3 + 0.7) * 18;
    ctx.lineTo(px, bottom);
  }
  ctx.closePath();
  ctx.fill();
  // 真实纱纹：纵向褶皱亮线，纹理随时间轻摆。
  ctx.strokeStyle = "rgba(210,255,225,.35)";
  ctx.lineWidth = 2;
  for (let i = 0; i <= folds; i++) {
    const t = i / folds;
    const px = x - half + t * half * 2 + Math.sin(veil.sway + i * 1.3) * 14;
    ctx.beginPath();
    ctx.moveTo(px, top);
    ctx.lineTo(px + Math.sin(veil.sway * 0.6 + i) * 10, bottom);
    ctx.stroke();
  }
  ctx.restore();
}

function drawSinger(ctx: CanvasRenderingContext2D, time: number) {
  const pose = singerAt(time);
  const x = pose.x * SCENE_WIDTH;
  const y = pose.y * SCENE_HEIGHT;
  ctx.save();
  ctx.translate(x, y);
  // 地面投影
  ctx.fillStyle = "rgba(0,0,0,.35)";
  ctx.beginPath();
  ctx.ellipse(0, 150, 95, 18, 0, 0, Math.PI * 2);
  ctx.fill();
  // 躯干
  ctx.fillStyle = OUTFIT;
  ctx.beginPath();
  ctx.moveTo(-48, -90);
  ctx.lineTo(48, -90);
  ctx.lineTo(58, 120);
  ctx.lineTo(-58, 120);
  ctx.closePath();
  ctx.fill();
  // 真绿衣饰（与绿幕同色，靠保护掩膜保留）
  ctx.fillStyle = GARMENT;
  ctx.beginPath();
  ctx.moveTo(-26, -60);
  ctx.lineTo(26, -60);
  ctx.lineTo(34, 30);
  ctx.lineTo(0, 52);
  ctx.lineTo(-34, 30);
  ctx.closePath();
  ctx.fill();
  // 颈部与头
  ctx.fillStyle = SKIN_SHADOW;
  ctx.fillRect(-12, -118, 24, 32);
  ctx.fillStyle = SKIN;
  ctx.beginPath();
  ctx.arc(0, -150, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#2b1d18";
  ctx.beginPath();
  ctx.arc(0, -168, 32, Math.PI, Math.PI * 2);
  ctx.fill();
  // 手臂：肩部连到摆动的手
  const hand = {
    x: (pose.hand.x - pose.x) * SCENE_WIDTH,
    y: (pose.hand.y - pose.y) * SCENE_HEIGHT,
  };
  ctx.strokeStyle = SKIN;
  ctx.lineWidth = 17;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(38, -78);
  ctx.quadraticCurveTo(hand.x * 0.55, hand.y * 0.5 - 30, hand.x, hand.y);
  ctx.stroke();
  ctx.fillStyle = SKIN;
  ctx.beginPath();
  ctx.arc(hand.x, hand.y, 12, 0, Math.PI * 2);
  ctx.fill();
  // 麦克风
  ctx.strokeStyle = "#9aa0b5";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(hand.x, hand.y);
  ctx.lineTo(hand.x + 22, hand.y - 26);
  ctx.stroke();
  ctx.fillStyle = "#c7ccdE";
  ctx.beginPath();
  ctx.arc(hand.x + 26, hand.y - 31, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** 可复现的传感器噪声，直接写像素，避免纯渐变导致的过度干净。 */
function addSensorNoise(ctx: CanvasRenderingContext2D) {
  const image = ctx.getImageData(0, 0, PROC_W, PROC_H);
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    const noise = seededNoise(i >> 2);
    data[i] += noise;
    data[i + 1] += noise;
    data[i + 2] += noise;
  }
  ctx.putImageData(image, 0, 0);
}

export function renderToBuffer(
  buffer: HTMLCanvasElement,
  time: number,
  people: boolean,
): ImageData {
  const ctx = buffer.getContext("2d")!;
  drawGreenScene(ctx, time, people);
  return ctx.getImageData(0, 0, PROC_W, PROC_H);
}

/** 绘制替代背景（亮暗不同的画面）。 */
export function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  backdropId: BackdropId,
): void {
  const backdrop = backdropById(backdropId);
  const gradient = ctx.createLinearGradient(0, 0, 0, PROC_H);
  gradient.addColorStop(0, backdrop.colors[0]);
  gradient.addColorStop(1, backdrop.colors[1]);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, PROC_W, PROC_H);
  if (backdropId === "night") {
    ctx.fillStyle = "rgba(255,255,255,.8)";
    for (let i = 0; i < 46; i++) {
      const sx = (Math.sin(i * 12.9) * 0.5 + 0.5) * PROC_W;
      const sy = (Math.sin(i * 78.2) * 0.5 + 0.5) * PROC_H * 0.8;
      ctx.fillRect(sx, sy, 2, 2);
    }
  } else if (backdropId === "day") {
    ctx.fillStyle = "rgba(255,255,255,.55)";
    ctx.beginPath();
    ctx.arc(PROC_W * 0.78, PROC_H * 0.24, 34, 0, Math.PI * 2);
    ctx.fill();
  }
}

export type ProcessFrameInput = {
  frame: ImageData;
  plate: ImageData;
  previous: ImageData | null;
  params: KeyParams;
  garments: Polygon[];
};

/** 运行一帧完整抠像管线，返回分类结果与合成前景。 */
export function processFrame(input: ProcessFrameInput): KeyResult {
  const protection = rasterizeProtection(input.garments, PROC_W, PROC_H);
  const result = keyFrame({
    frame: input.frame.data,
    plate: input.plate.data,
    previous: input.previous?.data ?? null,
    width: PROC_W,
    height: PROC_H,
    params: input.params,
    protection,
  });
  return applyVeilFloor(result, input.params.veilFloor);
}

/** 透明度视图：灰度遮罩 + 待确认像素橙色闪烁标注。 */
function drawAlphaView(ctx: CanvasRenderingContext2D, result: KeyResult, time: number) {
  const out = ctx.createImageData(PROC_W, PROC_H);
  for (let p = 0; p < result.alpha.length; p++) {
    const i = p * 4;
    const value = result.alpha[p];
    out.data[i] = value;
    out.data[i + 1] = value;
    out.data[i + 2] = value;
    out.data[i + 3] = 255;
    if (result.classes[p] === KEY_CLASS.unknown) {
      out.data[i] = 255;
      out.data[i + 1] = Math.sin(time * 8) > 0 ? 140 : 60;
      out.data[i + 2] = 0;
    }
  }
  ctx.putImageData(out, 0, 0);
}

/** 溢色修正视图：左半原片、右半修正后，中间留对比缝。 */
function drawSpillView(ctx: CanvasRenderingContext2D, frame: ImageData, result: KeyResult) {
  const out = ctx.createImageData(PROC_W, PROC_H);
  const split = PROC_W >> 1;
  for (let p = 0; p < result.alpha.length; p++) {
    const x = p % PROC_W;
    const i = p * 4;
    const source = x < split;
    out.data[i] = source ? frame.data[i] : result.foreground[i];
    out.data[i + 1] = source ? frame.data[i + 1] : result.foreground[i + 1];
    out.data[i + 2] = source ? frame.data[i + 2] : result.foreground[i + 2];
    out.data[i + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
  ctx.strokeStyle = "#ffd166";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(split, 0);
  ctx.lineTo(split, PROC_H);
  ctx.stroke();
}

function drawCompositeView(
  ctx: CanvasRenderingContext2D,
  result: KeyResult,
  backdropId: BackdropId,
) {
  drawBackdrop(ctx, backdropId);
  const background = ctx.getImageData(0, 0, PROC_W, PROC_H);
  const merged = compositeOver(result.foreground, background.data);
  const image = ctx.createImageData(PROC_W, PROC_H);
  image.data.set(merged);
  ctx.putImageData(image, 0, 0);
}

/** 在画面上叠加待确认边缘、保护衣饰轮廓与动作检查窗。 */
export function drawAnnotations(
  ctx: CanvasRenderingContext2D,
  result: KeyResult,
  garments: Polygon[],
  time: number,
  showHoldWindow: boolean,
): void {
  // 待确认边缘：半透明琥珀色块
  ctx.save();
  ctx.fillStyle = "rgba(255,150,40,.55)";
  for (let p = 0; p < result.classes.length; p++) {
    if (result.classes[p] !== KEY_CLASS.unknown) continue;
    ctx.fillRect(p % PROC_W, (p / PROC_W) | 0, 1, 1);
  }
  // 真绿衣饰保护轮廓：青色虚线，证明衣饰被保留
  ctx.strokeStyle = "#57e6ff";
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 1.5;
  for (const garment of garments) {
    ctx.beginPath();
    garment.points.forEach((point, index) => {
      const px = point.x * PROC_W;
      const py = point.y * PROC_H;
      if (index === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.stroke();
  }
  ctx.setLineDash([]);
  if (showHoldWindow) {
    const windowRect = holdWindow(time);
    ctx.strokeStyle = "#ffe08a";
    ctx.lineWidth = 2;
    ctx.strokeRect(
      windowRect.x * PROC_W,
      windowRect.y * PROC_H,
      windowRect.w * PROC_W,
      windowRect.h * PROC_H,
    );
    const point = crossingPoint(time);
    const order = armOrderAt(time);
    ctx.fillStyle = order === "front" ? "#9be7a8" : "#f3a7b2";
    ctx.beginPath();
    ctx.arc(point.x * PROC_W, point.y * PROC_H, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** 按预监模式渲染最终画面。 */
export function drawMonitorView(
  ctx: CanvasRenderingContext2D,
  view: MonitorView,
  frame: ImageData,
  result: KeyResult,
  backdropId: BackdropId,
  garments: Polygon[],
  time: number,
  showHoldWindow: boolean,
): void {
  ctx.clearRect(0, 0, PROC_W, PROC_H);
  if (view === "source") {
    ctx.putImageData(frame, 0, 0);
  } else if (view === "alpha") {
    drawAlphaView(ctx, result, time);
  } else if (view === "spill") {
    drawSpillView(ctx, frame, result);
  } else {
    drawCompositeView(ctx, result, backdropId);
  }
  drawAnnotations(ctx, result, garments, time, showHoldWindow && view !== "alpha");
}
