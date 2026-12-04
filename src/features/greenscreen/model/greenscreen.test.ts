import { test } from "node:test";
import assert from "node:assert/strict";
import {
  KEY_CLASS,
  applyVeilFloor,
  colorDistance,
  compositeOver,
  countUnknownComponents,
  defaultKeyParams,
  despill,
  greenExcess,
  keyFrame,
  pointInPolygon,
  ramp,
  rasterizeProtection,
} from "./keying.ts";
import { armOrderAt, holdCrossingTimes, HOLD_END, HOLD_START } from "./scene.ts";
import {
  canTakeGreen,
  confirmOrder,
  evaluateHold,
  initialGreenSession,
  recordEdgeFrame,
  restoreSession,
  snapshotSession,
  takeBlockers,
} from "./session.ts";

const W = 4;
const H = 4;

function frame(fill: [number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = fill[0];
    data[i + 1] = fill[1];
    data[i + 2] = fill[2];
    data[i + 3] = 255;
  }
  return data;
}

function setPixel(data: Uint8ClampedArray, index: number, color: [number, number, number]) {
  data[index * 4] = color[0];
  data[index * 4 + 1] = color[1];
  data[index * 4 + 2] = color[2];
}

test("greenExcess 只在绿色明显占优时为正", () => {
  assert.ok(greenExcess(20, 120, 30) > 80);
  assert.equal(greenExcess(200, 120, 110), -80);
  assert.equal(greenExcess(90, 90, 90), 0);
});

test("ramp 在阈值间线性过渡，外侧钳制", () => {
  assert.equal(ramp(0, 10, 20), 0);
  assert.equal(ramp(25, 10, 20), 1);
  assert.equal(ramp(15, 10, 20), 0.5);
});

test("despill 只压低绿通道，肤色（红最大）保持不变", () => {
  const skin = { r: 220, g: 170, b: 140 };
  assert.deepEqual(despill(skin.r, skin.g, skin.b, 1), skin);
  const spilled = despill(40, 150, 50, 1);
  assert.equal(spilled.r, 40);
  assert.equal(spilled.b, 50);
  assert.ok(spilled.g < 150);
  assert.equal(spilled.g, 50);
});

test("colorDistance 区分同色与异色", () => {
  assert.equal(colorDistance({ r: 1, g: 2, b: 3 }, { r: 1, g: 2, b: 3 }), 0);
  assert.ok(colorDistance({ r: 0, g: 0, b: 0 }, { r: 255, g: 0, b: 0 }) > 200);
});

test("静态绿幕帧：无保护、无运动时整体抠成背景", () => {
  const plate = frame([18, 110, 40]);
  const result = keyFrame({
    frame: plate,
    plate,
    previous: null,
    width: W,
    height: H,
    params: defaultKeyParams,
    protection: new Uint8Array(W * H),
  });
  assert.equal(result.unknownCount, 0);
  assert.equal(result.protectedCount, 0);
  for (const value of result.alpha) assert.equal(value, 0);
});

test("真绿衣饰即使与绿幕同色也被强制保留", () => {
  const plate = frame([18, 110, 40]);
  const live = frame([18, 110, 40]);
  const protection = new Uint8Array(W * H);
  protection[5] = 1;
  protection[6] = 1;
  const result = keyFrame({
    frame: live,
    plate,
    previous: null,
    width: W,
    height: H,
    params: defaultKeyParams,
    protection,
  });
  assert.equal(result.protectedCount, 2);
  assert.equal(result.alpha[5], 255);
  assert.equal(result.alpha[6], 255);
  assert.equal(result.classes[5], KEY_CLASS.solid);
  // 未圈选的同色像素仍是背景，证明保留来自圈选而非颜色豁免。
  assert.equal(result.alpha[0], 0);
});

test("运动的非绿色像素判为实体，且不产生待确认", () => {
  const plate = frame([18, 110, 40]);
  const live = frame([18, 110, 40]);
  // 3×3 主唱深色衣服块，中心像素在羽化后仍应为实体。
  for (const index of [5, 6, 7, 9, 10, 11, 13, 14, 15]) {
    setPixel(live, index, [35, 38, 58]);
  }
  const result = keyFrame({
    frame: live,
    plate,
    previous: plate,
    width: W,
    height: H,
    params: defaultKeyParams,
    protection: new Uint8Array(W * H),
  });
  assert.equal(result.classes[10], KEY_CLASS.solid);
  assert.equal(result.alpha[10], 255);
  assert.equal(result.unknownCount, 0);
});

test("带绿光的运动薄纱得到中间透明度，不是硬切", () => {
  const plate = frame([18, 110, 40]);
  const live = frame([18, 110, 40]);
  // 2×2 薄纱块：绿色仍占优但亮度与板差异明显，模拟混入背景绿光。
  for (const index of [5, 6, 9, 10]) setPixel(live, index, [70, 175, 95]);
  const result = keyFrame({
    frame: live,
    plate,
    previous: plate,
    width: W,
    height: H,
    params: defaultKeyParams,
    protection: new Uint8Array(W * H),
  });
  assert.ok(
    result.alpha[6] > 0 && result.alpha[6] < 255,
    `薄纱 alpha 应为中间值，实际 ${result.alpha[6]}`,
  );
  assert.ok(result.veilCount >= 1);
});

test("证据不足的过渡像素标 unknown 而非零 alpha 吃掉", () => {
  const plate = frame([18, 110, 40]);
  const live = frame([18, 110, 40]);
  // 与板有差异（脱离背景），但绿超色落在过渡带且运动幅度有限。
  setPixel(live, 2, [55, 95, 50]);
  const result = keyFrame({
    frame: live,
    plate,
    previous: live, // 与当前帧一致 → 没有时间运动证据
    width: W,
    height: H,
    params: defaultKeyParams,
    protection: new Uint8Array(W * H),
  });
  assert.equal(result.classes[2], KEY_CLASS.unknown);
  assert.ok(result.alpha[2] >= 128, "待确认像素必须保留占位 alpha");
  assert.ok(result.unknownCount >= 1);
});

test("与背景板一致的静态过渡像素不污染待确认计数", () => {
  const plate = frame([40, 78, 45]); // 暗绿墙面，绿超色落在过渡带
  const result = keyFrame({
    frame: frame([40, 78, 45]),
    plate,
    previous: null,
    width: W,
    height: H,
    params: defaultKeyParams,
    protection: new Uint8Array(W * H),
  });
  assert.equal(result.unknownCount, 0);
});

test("applyVeilFloor 抬升薄纱下限但不动实体像素", () => {
  const plate = frame([18, 110, 40]);
  const live = frame([18, 110, 40]);
  for (const index of [5, 6, 9, 10]) setPixel(live, index, [70, 175, 95]);
  const first = keyFrame({
    frame: live,
    plate,
    previous: plate,
    width: W,
    height: H,
    params: { ...defaultKeyParams, veilFloor: 0 },
    protection: new Uint8Array(W * H),
  });
  const lifted = applyVeilFloor(first, 0.5);
  assert.ok(lifted.alpha[6] >= 0.5 * 255 - 1);
  // 远离薄纱块的像素分类仍是背景（羽化只影响 alpha，不改分类）。
  assert.equal(lifted.classes[12], KEY_CLASS.background);
  assert.equal(lifted.classes[6], KEY_CLASS.veil);
});

test("compositeOver 按 alpha 混合，全透明时只剩背景", () => {
  const fg = new Uint8ClampedArray([255, 0, 0, 0, 255, 0, 0, 255]);
  const bg = new Uint8ClampedArray([0, 0, 255, 255, 0, 255, 0, 255]);
  const out = compositeOver(fg, bg);
  assert.deepEqual([out[0], out[1], out[2]], [0, 0, 255]);
  assert.deepEqual([out[4], out[5], out[6]], [255, 0, 0]);
});

test("多边形光栅化与射线法判定一致", () => {
  const polygon = {
    id: "p",
    points: [
      { x: 0.25, y: 0.25 },
      { x: 0.75, y: 0.25 },
      { x: 0.75, y: 0.75 },
      { x: 0.25, y: 0.75 },
    ],
  };
  const mask = rasterizeProtection([polygon], 10, 10);
  assert.equal(mask[0], 0);
  assert.equal(mask[5 * 10 + 5], 1);
  assert.equal(
    pointInPolygon(5, 5, polygon.points.map((p) => ({ x: p.x * 10, y: p.y * 10 }))),
    true,
  );
});

test("countUnknownComponents 按 4 邻域统计连通块", () => {
  const classes = new Uint8Array(9);
  classes[0] = KEY_CLASS.unknown;
  classes[1] = KEY_CLASS.unknown; // 与 0 相邻
  classes[8] = KEY_CLASS.unknown; // 右下角独立块
  const result = countUnknownComponents({
    width: 3,
    height: 3,
    classes,
    alpha: new Uint8ClampedArray(9),
    foreground: new Uint8ClampedArray(36),
    unknownCount: 3,
    protectedCount: 0,
    veilCount: 0,
  });
  assert.equal(result, 2);
});

test("手臂遮挡次序随动作周期性翻转，检查段内至少翻转一次", () => {
  const orders = holdCrossingTimes().map((t) => armOrderAt(t));
  assert.ok(new Set(orders).size >= 1);
  let flips = 0;
  for (let t = HOLD_START + 0.1; t <= HOLD_END; t += 0.1) {
    if (armOrderAt(t) !== armOrderAt(t - 0.1)) flips++;
  }
  assert.ok(flips >= 1, "动作检查段必须能观察到遮挡次序变化");
});

test("会话门槛：未完成流程不能切入，逐项满足后放行", () => {
  let session = initialGreenSession();
  assert.equal(canTakeGreen(session), false);
  // 默认已带一处绿衣圈选，因此初始缺 4 项。
  assert.ok(takeBlockers(session).length === 4);
  session = { ...session, plateCaptured: true, plateTime: 1 };
  // 用一帧合成结果登记边缘运动（3×3 实体块）。
  const plate = frame([18, 110, 40]);
  const live = frame([18, 110, 40]);
  for (const index of [5, 6, 7, 9, 10, 11, 13, 14, 15]) {
    setPixel(live, index, [35, 38, 58]);
  }
  const keyed = keyFrame({
    frame: live,
    plate,
    previous: plate,
    width: W,
    height: H,
    params: defaultKeyParams,
    protection: new Uint8Array(W * H),
  });
  session = recordEdgeFrame(session, keyed, HOLD_START + 0.5);
  session = recordEdgeFrame(session, keyed, HOLD_START + 1.5);
  const hold = evaluateHold(session, HOLD_START + 1);
  assert.equal(hold.inHold, true);
  assert.ok(hold.framesInHold >= 2);
  session = { ...session, holdReviewed: true, approved: true };
  assert.deepEqual(takeBlockers(session), []);
  assert.equal(canTakeGreen(session), true);
});

test("人工确认遮挡次序会使认可失效，需要重新认可", () => {
  let session = { ...initialGreenSession(), holdReviewed: true, approved: true };
  session = confirmOrder(session, HOLD_START + 1, "front");
  assert.equal(session.approved, false);
  assert.equal(session.orderOverrides[0].order, "front");
});

test("快照与恢复保留背景、遮罩参数和未确认边缘规模", () => {
  let session = initialGreenSession();
  session = {
    ...session,
    plateCaptured: true,
    backdrop: "night",
    approved: true,
    params: { ...session.params, spillStrength: 0.42, veilFloor: 0.2 },
  };
  const snapshot = snapshotSession(session);
  assert.equal(snapshot.backdrop, "night");
  assert.equal(snapshot.spillStrength, 0.42);
  const restored = restoreSession(snapshot.sessionState);
  assert.ok(restored);
  assert.equal(restored!.backdrop, "night");
  assert.equal(restored!.params.veilFloor, 0.2);
  assert.equal(restored!.plateCaptured, true);
  assert.equal(restoreSession({ garbage: true }), null);
});
