/**
 * 绿幕抠像纯函数引擎。
 *
 * 设计原则（对应演出需求）：
 * - 先采无人背景板，再以「与背景板的差」区分真实运动与绿幕照明；
 * - 人工圈选的真绿衣饰由保护掩膜强制保留，永远不会被抠掉；
 * - 薄纱半透明区域给出中间 alpha，避免被切成硬边；
 * - 证据不足的边缘一律标 unknown，宁可待确认也不静默吃掉像素；
 * - 溢色修正只压低绿通道，保护肤色与真实纱纹。
 *
 * 本文件不依赖 DOM，可在 Node 中直接单测。图像统一用 ImageData 风格的
 * RGBA Uint8 数组表示。
 */

export type RGB = { r: number; g: number; b: number };
export type Rect = { x: number; y: number; w: number; h: number };
/** 归一化多边形（0..1，相对画面宽高），用于圈选真绿衣饰。 */
export type Polygon = { id: string; points: { x: number; y: number }[] };
export type BackdropId = "night" | "dawn" | "day" | "void";
export type MonitorView = "source" | "alpha" | "spill" | "composite";

export type KeyParams = {
  /** 绿超色阈值：G - max(R,B) 高于该值才被当作候选绿幕。 */
  greenCut: number;
  /** 软边宽度：阈值上下 softWidth 范围内做线性过渡。 */
  softWidth: number;
  /** 运动判定的色差门槛（0..441.67），低于它视为传感器噪声。 */
  motionNoise: number;
  /** 溢色修正强度 0..1。 */
  spillStrength: number;
  /** 薄纱 alpha 下限：保证亮暗背景上都能看见真实纱纹。 */
  veilFloor: number;
};

export const defaultKeyParams: KeyParams = {
  greenCut: 28,
  softWidth: 24,
  motionNoise: 14,
  spillStrength: 0.75,
  veilFloor: 0.12,
};

export type KeyClass = "background" | "veil" | "solid" | "unknown";

export type KeyResult = {
  width: number;
  height: number;
  /** 抠像前景 RGBA（已做溢色修正，alpha 为最终遮罩）。 */
  foreground: Uint8ClampedArray;
  /** 0..255 透明度遮罩，单独预监「透明度」。 */
  alpha: Uint8ClampedArray;
  /** 每像素分类，供边缘统计与待确认标注。 */
  classes: Uint8Array;
  /** 待确认边缘像素数。 */
  unknownCount: number;
  /** 受保护的真绿衣饰像素数（证据：未被静默抠除）。 */
  protectedCount: number;
  /** 薄纱（半透明）像素数。 */
  veilCount: number;
};

export const KEY_CLASS: Record<KeyClass, number> = {
  background: 0,
  veil: 1,
  solid: 2,
  unknown: 3,
};

export function clampByte(value: number): number {
  return value < 0 ? 0 : value > 255 ? 255 : value;
}

/** 绿超色（green excess）：绿幕像素 G 明显高于 R、B。 */
export function greenExcess(r: number, g: number, b: number): number {
  return g - Math.max(r, b);
}

/** RGB 欧氏色差，用于运动 / 与背景板差异判定。 */
export function colorDistance(a: RGB, b: RGB): number {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/** 线性钳制：value <= low 取 0，>= high 取 1，中间线性。 */
export function ramp(value: number, low: number, high: number): number {
  if (high <= low) return value >= high ? 1 : 0;
  if (value <= low) return 0;
  if (value >= high) return 1;
  return (value - low) / (high - low);
}

/**
 * 溢色修正：只在 G 高于 R、B 时把 G 往下压，不碰红、蓝通道。
 * 薄纱像素按比例减弱修正，保住真实纱纹；肤色（R 为最大通道）天然不受影响。
 */
export function despill(r: number, g: number, b: number, strength: number): RGB {
  const peak = Math.max(r, b);
  if (g <= peak) return { r, g, b };
  return { r, g: clampByte(g - (g - peak) * strength), b };
}

/** 射线法点在多边形内，坐标均为像素坐标。 */
export function pointInPolygon(
  x: number,
  y: number,
  points: { x: number; y: number }[],
): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const xi = points[i].x;
    const yi = points[i].y;
    const xj = points[j].x;
    const yj = points[j].y;
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** 把归一化多边形光栅化成像素保护掩膜（仅在圈选变更时重算一次）。 */
export function rasterizeProtection(
  polygons: Polygon[],
  width: number,
  height: number,
): Uint8Array {
  const mask = new Uint8Array(width * height);
  for (const polygon of polygons) {
    if (polygon.points.length < 3) continue;
    const px = polygon.points.map((point) => ({
      x: point.x * width,
      y: point.y * height,
    }));
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (pointInPolygon(x + 0.5, y + 0.5, px)) mask[y * width + x] = 1;
      }
    }
  }
  return mask;
}

/** 取像素 RGB；越界回退到最近边缘像素。 */
function at(data: Uint8ClampedArray, width: number, height: number, x: number, y: number): RGB {
  const cx = x < 0 ? 0 : x >= width ? width - 1 : x;
  const cy = y < 0 ? 0 : y >= height ? height - 1 : y;
  const index = (cy * width + cx) * 4;
  return { r: data[index], g: data[index + 1], b: data[index + 2] };
}

/**
 * 3x3 邻域均值羽化，避免锯齿硬边。保护掩膜像素既不被羽化稀释，
 * 也不向邻域泄漏（衣饰边界保持干净，不污染背景判定）。
 */
function smoothAlpha(
  alpha: Uint8ClampedArray,
  protection: Uint8Array,
  width: number,
  height: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(alpha.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      if (protection[index]) {
        out[index] = alpha[index];
        continue;
      }
      let sum = 0;
      let weight = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx < 0 ? 0 : x + dx >= width ? width - 1 : x + dx;
          const ny = y + dy < 0 ? 0 : y + dy >= height ? height - 1 : y + dy;
          const neighbor = ny * width + nx;
          if (protection[neighbor]) continue;
          sum += alpha[neighbor];
          weight++;
        }
      }
      out[index] = weight ? sum / weight : alpha[index];
    }
  }
  return out;
}

export type KeyInput = {
  /** 当前帧 RGBA。 */
  frame: Uint8ClampedArray;
  /** 无人背景板 RGBA（先采一段无人背景）。 */
  plate: Uint8ClampedArray;
  /** 上一帧抠像前景，用于边缘运动；首帧传 null。 */
  previous: Uint8ClampedArray | null;
  width: number;
  height: number;
  params: KeyParams;
  /** 真绿衣饰保护掩膜（rasterizeProtection 产物）。 */
  protection: Uint8Array;
};

/**
 * 单帧抠像。分类决策：
 *
 * - protected：人工圈定的真绿衣饰 → solid，永不抠除；
 * - greenExcess >= cut + soft：无争议绿幕 → background；
 * - greenExcess <= cut - soft 且有运动证据 → solid（身体、手臂等）；
 * - 中间过渡带按绿超色给软 alpha；若同时存在运动 → veil（薄纱混绿光）；
 * - 过渡带且运动证据不足 → unknown，保留 50% 占位并标记待确认，
 *   绝不静默丢弃。
 */
export function keyFrame(input: KeyInput): KeyResult {
  const { frame, plate, previous, width, height, params, protection } = input;
  const pixelCount = width * height;
  const rawAlpha = new Uint8ClampedArray(pixelCount);
  const classes = new Uint8Array(pixelCount);
  const foreground = new Uint8ClampedArray(pixelCount * 4);
  let unknownCount = 0;
  let protectedCount = 0;
  let veilCount = 0;

  for (let p = 0; p < pixelCount; p++) {
    const i = p * 4;
    const r = frame[i];
    const g = frame[i + 1];
    const b = frame[i + 2];
    const plateColor: RGB = { r: plate[i], g: plate[i + 1], b: plate[i + 2] };
    const here: RGB = { r, g, b };
    const excess = greenExcess(r, g, b);
    const plateMotion = colorDistance(here, plateColor);
    const temporalMotion = previous
      ? colorDistance(here, at(previous, width, height, p % width, Math.floor(p / width)))
      : 0;
    /** 与无人背景板不同 = 被前景占据；时间运动 = 相邻帧间在动。 */
    const occupied = plateMotion > params.motionNoise;
    const temporalMoving = temporalMotion > params.motionNoise;

    let alpha: number;
    let kind: KeyClass;

    if (protection[p]) {
      // 真绿衣饰：即使颜色与绿幕相同也强制保留。
      alpha = 255;
      kind = "solid";
      protectedCount++;
    } else if (excess >= params.greenCut + params.softWidth) {
      // 无争议绿幕。有时间运动说明是掠过绿幕区的薄纱/肢体。
      if (temporalMoving) {
        alpha =
          255 * 0.5 * ramp(temporalMotion, params.motionNoise, params.motionNoise * 4);
        kind = "veil";
        veilCount++;
      } else {
        alpha = 0;
        kind = "background";
      }
    } else if (excess <= params.greenCut - params.softWidth) {
      // 非绿色像素：被前景占据即实体，与背景板一致才是背景。
      if (occupied) {
        alpha = 255;
        kind = "solid";
      } else {
        alpha = 0;
        kind = "background";
      }
    } else {
      // 过渡带：绿超色越高越像背景（alpha 越低）。
      const greenness = ramp(
        excess,
        params.greenCut - params.softWidth,
        params.greenCut + params.softWidth,
      );
      const base = 255 * (1 - greenness);
      if (!occupied) {
        // 与无人背景板一致：即便落在过渡带也是背景，
        // 避免静态暗绿墙面把待确认计数灌满。
        alpha = 0;
        kind = "background";
      } else if (!temporalMoving) {
        // 被前景占据却没有时间运动证据：证据不足，标待确认。
        // 给中性占位 alpha 而不是吃掉像素，交人工在动作检查段裁决。
        alpha = Math.max(base, 128);
        kind = "unknown";
        unknownCount++;
      } else if (greenness > 0.45) {
        // 带绿光且在运动：薄纱混入背景绿光，给半透明 alpha 保纱纹。
        alpha = Math.max(
          params.veilFloor * 255,
          Math.min(
            235,
            base * ramp(temporalMotion, params.motionNoise, params.motionNoise * 4) + 90,
          ),
        );
        kind = "veil";
        veilCount++;
      } else {
        alpha = 255;
        kind = "solid";
      }
    }

    rawAlpha[p] = clampByte(alpha);
    classes[p] = KEY_CLASS[kind];

    // 溢色修正：实体全强度、薄纱减弱以保留纱纹、背景不处理。
    const strength =
      kind === "veil" ? params.spillStrength * 0.6 : params.spillStrength;
    const corrected = kind === "background" ? { r, g, b } : despill(r, g, b, strength);
    foreground[i] = corrected.r;
    foreground[i + 1] = corrected.g;
    foreground[i + 2] = corrected.b;
    foreground[i + 3] = 255;
  }

  const alpha = smoothAlpha(rawAlpha, protection, width, height);
  for (let p = 0; p < pixelCount; p++) {
    // 保护掩膜与待确认像素不参与羽化，确保衣饰边界与待确认标注不被稀释。
    if (protection[p] || classes[p] === KEY_CLASS.unknown) {
      alpha[p] = rawAlpha[p];
    }
    foreground[p * 4 + 3] = alpha[p];
  }
  return {
    width,
    height,
    foreground,
    alpha,
    classes,
    unknownCount,
    protectedCount,
    veilCount,
  };
}

/** 标准 over 合成：foreground 带 alpha 合成到背景上。 */
export function compositeOver(
  foreground: Uint8ClampedArray,
  background: Uint8ClampedArray,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(foreground.length);
  for (let i = 0; i < foreground.length; i += 4) {
    const a = foreground[i + 3] / 255;
    out[i] = foreground[i] * a + background[i] * (1 - a);
    out[i + 1] = foreground[i + 1] * a + background[i + 1] * (1 - a);
    out[i + 2] = foreground[i + 2] * a + background[i + 2] * (1 - a);
    out[i + 3] = 255;
  }
  return out;
}

/**
 * 薄纱 alpha 下限保护：背景在亮暗之间切换时，把低于 veilFloor 的
 * 半透明像素抬回下限，保证真实纱纹始终可见（实体像素不受影响）。
 */
export function applyVeilFloor(result: KeyResult, floor: number): KeyResult {
  const floorByte = Math.round(floor * 255);
  const alpha = new Uint8ClampedArray(result.alpha);
  const foreground = new Uint8ClampedArray(result.foreground);
  for (let p = 0; p < alpha.length; p++) {
    if (
      result.classes[p] === KEY_CLASS.veil &&
      alpha[p] !== 0 &&
      alpha[p] < floorByte
    ) {
      alpha[p] = floorByte;
      foreground[p * 4 + 3] = floorByte;
    }
  }
  return { ...result, alpha, foreground };
}

/** 统计待确认边缘的连通块数量（4 邻域），用于「几帧边缘运动」记录。 */
export function countUnknownComponents(result: KeyResult): number {
  const { width, height, classes } = result;
  const seen = new Uint8Array(classes.length);
  let components = 0;
  const stack: number[] = [];
  for (let p = 0; p < classes.length; p++) {
    if (seen[p] || classes[p] !== KEY_CLASS.unknown) continue;
    components++;
    stack.push(p);
    seen[p] = 1;
    while (stack.length) {
      const cur = stack.pop()!;
      const x = cur % width;
      const y = (cur / width) | 0;
      const neighbors = [
        x > 0 ? cur - 1 : -1,
        x < width - 1 ? cur + 1 : -1,
        y > 0 ? cur - width : -1,
        y < height - 1 ? cur + width : -1,
      ];
      for (const n of neighbors) {
        if (n >= 0 && !seen[n] && classes[n] === KEY_CLASS.unknown) {
          seen[n] = 1;
          stack.push(n);
        }
      }
    }
  }
  return components;
}
