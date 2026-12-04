import { timecode } from "../../../shared/time";
export function SwitcherPanel({
  time,
  running,
  toggle,
  take,
  canTake,
  greenBlocked,
}: {
  time: number;
  running: boolean;
  toggle: () => void;
  take: () => void;
  canTake: boolean;
  greenBlocked?: boolean;
}) {
  return (
    <section className="switcher">
      <h2>
        导播切换 <span className="mono">{timecode(time)}</span>
      </h2>
      <div className="actions">
        <button onClick={toggle}>{running ? "暂停演出" : "开始演出"}</button>
        <button
          className="take-button"
          disabled={!canTake}
          onClick={take}
          title={greenBlocked ? "绿幕门槛未全部通过，请先完成采集、圈选、边缘核对与认可" : undefined}
        >
          CUT · 切入直播
        </button>
      </div>
      {greenBlocked && (
        <p className="warning">绿幕版本未达切入门槛，CUT 已锁定（见绿幕控制台清单）。</p>
      )}
    </section>
  );
}
