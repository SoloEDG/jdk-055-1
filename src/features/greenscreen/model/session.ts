/**
 * 绿幕抠像会话状态与切入门槛（纯数据 + 纯函数）。
 * 会话中的一切设置都可结构化克隆，随 Cue 写入节目记录，
 * 回看时据此复现背景、遮罩参数与尚未确认的边缘。
 */
import type { GreenSessionSnapshot } from "../../../shared/document";
import {
  countUnknownComponents,
  defaultKeyParams,
  type BackdropId,
  type KeyParams,
  type KeyResult,
  type MonitorView,
  type Polygon,
} from "./keying";
import {
  defaultGarmentPolygon,
  HOLD_END,
  HOLD_START,
  armOrderAt,
} from "./scene";

/** 人工遮挡次序覆盖：在某时间点锁定「手臂在前/在后」。 */
export type OrderOverride = { time: number; order: "front" | "behind" };

/** 一帧边缘运动记录。 */
export type EdgeFrame = {
  time: number;
  unknownPixels: number;
  unknownComponents: number;
  veilPixels: number;
  protectedPixels: number;
  armOrder: "front" | "behind";
};

export type GreenSession = {
  /** 无人背景板是否已采集。 */
  plateCaptured: boolean;
  plateTime: number | null;
  /** 圈定的真绿衣饰多边形（归一化）。 */
  garments: Polygon[];
  /** 已记录的边缘运动帧。 */
  edgeFrames: EdgeFrame[];
  params: KeyParams;
  backdrop: BackdropId;
  view: MonitorView;
  /** 动作检查段是否已核对通过。 */
  holdReviewed: boolean;
  /** 操作员认可的版本，认可后才能切入直播。 */
  approved: boolean;
  /** 人工确认的遮挡次序覆盖。 */
  orderOverrides: OrderOverride[];
};

export function initialGreenSession(): GreenSession {
  return {
    plateCaptured: false,
    plateTime: null,
    garments: [defaultGarmentPolygon()],
    edgeFrames: [],
    params: { ...defaultKeyParams },
    backdrop: "dawn",
    view: "composite",
    holdReviewed: false,
    approved: false,
    orderOverrides: [],
  };
}

export type HoldCheck = {
  /** 是否处于留出的动作检查段。 */
  inHold: boolean;
  holdStart: number;
  holdEnd: number;
  /** 已在检查段内记录的边缘帧数。 */
  framesInHold: number;
  /** 检查段内仍待确认的边缘像素峰值。 */
  maxUnknown: number;
};

export function evaluateHold(session: GreenSession, time: number): HoldCheck {
  const inHold = time >= HOLD_START && time <= HOLD_END;
  const frames = session.edgeFrames.filter(
    (frame) => frame.time >= HOLD_START && frame.time <= HOLD_END,
  );
  return {
    inHold,
    holdStart: HOLD_START,
    holdEnd: HOLD_END,
    framesInHold: frames.length,
    maxUnknown: frames.reduce((max, frame) => Math.max(max, frame.unknownPixels), 0),
  };
}

/**
 * 切入直播门槛，对应「用留出的一段动作检查边缘和遮挡，再把认可版本切入直播」：
 * 1. 已采无人背景；2. 已圈真绿衣饰；3. 记录过边缘运动帧；
 * 4. 动作检查段已核对；5. 版本已认可。
 */
export function takeBlockers(session: GreenSession): string[] {
  const blockers: string[] = [];
  if (!session.plateCaptured) blockers.push("尚未采集无人背景");
  if (session.garments.length === 0) blockers.push("尚未圈定真绿衣饰保护区");
  if (session.edgeFrames.length === 0) blockers.push("尚未记录边缘运动帧");
  if (!session.holdReviewed) blockers.push("动作检查段尚未核对");
  if (!session.approved) blockers.push("抠像版本尚未认可");
  return blockers;
}

export function canTakeGreen(session: GreenSession): boolean {
  return takeBlockers(session).length === 0;
}

/** 记录一帧边缘运动；自动补上待确认连通块数（需要 KeyResult）。 */
export function recordEdgeFrame(
  session: GreenSession,
  result: KeyResult,
  time: number,
): GreenSession {
  const base = {
    time: Number(time.toFixed(2)),
    unknownPixels: result.unknownCount,
    unknownComponents: countUnknownComponents(result),
    veilPixels: result.veilCount,
    protectedPixels: result.protectedCount,
    armOrder: armOrderAt(time),
  };
  const edgeFrames = [
    ...session.edgeFrames.filter((frame) => frame.time !== base.time),
    base,
  ].sort((a, b) => a.time - b.time);
  return { ...session, edgeFrames: edgeFrames.slice(-24) };
}

/** 人工确认遮挡次序：同时间点重复确认则覆盖。 */
export function confirmOrder(
  session: GreenSession,
  time: number,
  order: "front" | "behind",
): GreenSession {
  const rounded = Number(time.toFixed(2));
  const orderOverrides = [
    ...session.orderOverrides.filter((item) => item.time !== rounded),
    { time: rounded, order },
  ].sort((a, b) => a.time - b.time);
  return { ...session, orderOverrides, approved: false };
}

/** 取某时刻生效的遮挡次序：优先人工覆盖，否则用场景几何判定。 */
export function effectiveOrder(
  session: GreenSession,
  time: number,
): "front" | "behind" {
  const rounded = Number(time.toFixed(2));
  const override = session.orderOverrides
    .filter((item) => Math.abs(item.time - rounded) < 0.5)
    .at(-1);
  return override?.order ?? armOrderAt(time);
}

/** 从节目记录的 Cue 快照恢复完整会话，供回看原样复现。 */
export function restoreSession(snapshot: unknown): GreenSession | null {
  if (!snapshot || typeof snapshot !== "object") return null;
  const candidate = snapshot as Partial<GreenSession>;
  if (
    typeof candidate.plateCaptured !== "boolean" ||
    !candidate.params ||
    !Array.isArray(candidate.garments) ||
    !Array.isArray(candidate.edgeFrames)
  ) {
    return null;
  }
  return structuredClone(snapshot as GreenSession);
}

/** 生成随节目记录保存的快照（回看可复现背景、遮罩与未确认边缘规模）。 */
export function snapshotSession(session: GreenSession): GreenSessionSnapshot {
  const lastFrame = session.edgeFrames.at(-1);
  return {
    backdrop: session.backdrop,
    view: session.view,
    spillStrength: session.params.spillStrength,
    veilFloor: session.params.veilFloor,
    approved: session.approved,
    edgeFrameCount: session.edgeFrames.length,
    unknownEdgeCount: lastFrame?.unknownPixels ?? 0,
    garmentPolygons: session.garments.length,
    manualOrderCount: session.orderOverrides.length,
    sessionState: structuredClone(session),
  };
}
