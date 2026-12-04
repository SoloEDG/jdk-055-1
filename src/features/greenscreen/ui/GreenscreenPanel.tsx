import { backdrops } from "../model/scene";
import {
  evaluateHold,
  takeBlockers,
  type GreenSession,
} from "../model/session";
import type { KeyResult, MonitorView } from "../model/keying";
import { timecode } from "../../../shared/time";
import { GarmentPicker } from "./GarmentPicker";

const VIEWS: { id: MonitorView; name: string }[] = [
  { id: "source", name: "原片" },
  { id: "alpha", name: "透明度" },
  { id: "spill", name: "溢色修正" },
  { id: "composite", name: "合成" },
];

export type GreenStats = Pick<
  KeyResult,
  "unknownCount" | "protectedCount" | "veilCount"
>;

/**
 * 绿幕机位控制台：采集 → 圈选 → 边缘记录 → 动作检查 → 认可 → 切入。
 * 所有门槛缺失项显式列出，证据不足的边缘只标待确认，不允许静默处理。
 */
export function GreenscreenPanel({
  session,
  time,
  stats,
  draft,
  onCapturePlate,
  onAddPoint,
  onClosePolygon,
  onUndoPoint,
  onClearGarments,
  onRecordFrame,
  onBackdrop,
  onView,
  onParam,
  onReviewHold,
  onApprove,
  onConfirmOrder,
}: {
  session: GreenSession;
  time: number;
  stats: GreenStats | null;
  draft: { x: number; y: number }[];
  onCapturePlate: () => void;
  onAddPoint: (point: { x: number; y: number }) => void;
  onClosePolygon: () => void;
  onUndoPoint: () => void;
  onClearGarments: () => void;
  onRecordFrame: () => void;
  onBackdrop: (id: GreenSession["backdrop"]) => void;
  onView: (view: MonitorView) => void;
  onParam: (field: keyof GreenSession["params"], value: number) => void;
  onReviewHold: () => void;
  onApprove: () => void;
  onConfirmOrder: (order: "front" | "behind") => void;
}) {
  const hold = evaluateHold(session, time);
  const blockers = takeBlockers(session);
  const steps = [
    { label: "无人背景", done: session.plateCaptured },
    { label: "绿衣圈选", done: session.garments.length > 0 },
    { label: "边缘帧", done: session.edgeFrames.length > 0 },
    { label: "动作核对", done: session.holdReviewed },
    { label: "版本认可", done: session.approved },
  ];

  return (
    <section className="greenscreen-panel">
      <h2>
        绿幕抠像 <span>主唱 + 半透明薄纱</span>
      </h2>

      <ol className="key-steps">
        {steps.map((step, index) => (
          <li key={step.label} className={step.done ? "done" : ""}>
            <span className="mono">{index + 1}</span>
            {step.label}
          </li>
        ))}
      </ol>

      <button className="full" onClick={onCapturePlate} aria-pressed={session.plateCaptured}>
        {session.plateCaptured
          ? `已采无人背景 @ ${timecode(session.plateTime ?? 0)}（重采）`
          : "采集一段无人背景"}
      </button>

      <h3>圈选确定属于演员的绿色衣饰</h3>
      <GarmentPicker
        time={time}
        garments={session.garments}
        draft={draft}
        onAddPoint={onAddPoint}
        onClose={onClosePolygon}
        onUndo={onUndoPoint}
        onClear={onClearGarments}
      />

      <h3>预监视图</h3>
      <div className="segmented">
        {VIEWS.map((view) => (
          <button
            key={view.id}
            aria-pressed={session.view === view.id}
            onClick={() => onView(view.id)}
          >
            {view.name}
          </button>
        ))}
      </div>

      <h3>替代背景（亮暗不同画面）</h3>
      <div className="backdrop-grid">
        {backdrops.map((backdrop) => (
          <button
            key={backdrop.id}
            aria-pressed={session.backdrop === backdrop.id}
            onClick={() => onBackdrop(backdrop.id)}
            title={backdrop.description}
          >
            <span
              className="backdrop-swatch"
              style={{ background: `linear-gradient(135deg, ${backdrop.colors[0]}, ${backdrop.colors[1]})` }}
            />
            <span>{backdrop.name}</span>
            <em>{backdrop.brightness}</em>
          </button>
        ))}
      </div>

      <h3>抠像参数</h3>
      <label>
        绿超色阈值
        <output>{session.params.greenCut}</output>
        <input
          aria-label="绿超色阈值"
          type="range"
          min="12"
          max="52"
          value={session.params.greenCut}
          onChange={(event) => onParam("greenCut", +event.target.value)}
        />
      </label>
      <label>
        溢色修正强度
        <output>{Math.round(session.params.spillStrength * 100)}%</output>
        <input
          aria-label="溢色修正强度"
          type="range"
          min="0"
          max="100"
          value={session.params.spillStrength * 100}
          onChange={(event) => onParam("spillStrength", +event.target.value / 100)}
        />
      </label>
      <label>
        薄纱透明度下限（保纱纹）
        <output>{Math.round(session.params.veilFloor * 100)}%</output>
        <input
          aria-label="薄纱透明度下限"
          type="range"
          min="0"
          max="40"
          value={session.params.veilFloor * 100}
          onChange={(event) => onParam("veilFloor", +event.target.value / 100)}
        />
      </label>

      <h3>边缘运动记录</h3>
      <div className="actions">
        <button onClick={onRecordFrame} disabled={!session.plateCaptured}>
          记录当前帧
        </button>
        <span className="mono">
          待确认 {stats?.unknownCount ?? "—"} · 薄纱 {stats?.veilCount ?? "—"} · 护衣{" "}
          {stats?.protectedCount ?? "—"}
        </span>
      </div>
      {session.edgeFrames.length > 0 && (
        <ol className="edge-log">
          {session.edgeFrames
            .slice(-5)
            .reverse()
            .map((frame) => (
              <li key={frame.time} className={frame.unknownPixels > 0 ? "pending" : "ok"}>
                <span className="mono">{timecode(frame.time)}</span>
                <span>
                  {frame.armOrder === "front" ? "手臂在纱前" : "手臂在纱后"} · 待确认{" "}
                  {frame.unknownPixels}px / {frame.unknownComponents} 块
                </span>
              </li>
            ))}
        </ol>
      )}

      <h3>留出动作段核对（24s–32s）</h3>
      <p className={hold.inHold ? "success" : ""}>
        {hold.inHold
          ? "正在动作检查段：观察手臂穿纱时的边缘与遮挡次序。"
          : `当前不在检查段，段内已记录 ${hold.framesInHold} 帧。`}
      </p>
      <div className="actions">
        <button
          onClick={() => onConfirmOrder("front")}
          disabled={!hold.inHold}
        >
          确认：手臂在前
        </button>
        <button
          onClick={() => onConfirmOrder("behind")}
          disabled={!hold.inHold}
        >
          确认：手臂在后
        </button>
        <button
          onClick={onReviewHold}
          disabled={!hold.inHold || hold.framesInHold < 2}
        >
          标记动作段核对通过
        </button>
      </div>

      <h3>认可并切入直播</h3>
      <button
        className="primary full"
        onClick={onApprove}
        disabled={!session.holdReviewed || session.approved}
      >
        {session.approved ? "当前版本已认可" : "认可当前抠像版本"}
      </button>
      {blockers.length > 0 ? (
        <ol className="blocker-list warning">
          {blockers.map((blocker) => (
            <li key={blocker}>{blocker}</li>
          ))}
        </ol>
      ) : (
        <p className="success">全部门槛通过，可以 CUT 切入直播。</p>
      )}
    </section>
  );
}
