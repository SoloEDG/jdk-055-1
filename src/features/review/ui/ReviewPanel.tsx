import type { Cue } from "../../../shared/document";
import { timecode } from "../../../shared/time";
import { nearestCue } from "../model/review";
import { downloadProgram } from "../lib/downloadProgram";
import { backdropById } from "../../greenscreen";

const VIEW_NAMES: Record<string, string> = {
  source: "原片",
  alpha: "透明度",
  spill: "溢色修正",
  composite: "合成",
};
export function ReviewPanel({
  cues,
  duration,
  time,
  review,
  seek,
  live,
}: {
  cues: Cue[];
  duration: number;
  time: number;
  review: boolean;
  seek: (value: number) => void;
  live: () => void;
}) {
  return (
    <section className="review-panel">
      <h2>
        节目回看 <span>{review ? "历史节目" : "跟随直播"}</span>
      </h2>
      <input
        aria-label="节目回看时刻"
        type="range"
        min="0"
        max={Math.max(0.04, duration)}
        step=".04"
        value={time}
        onChange={(event) => seek(+event.target.value)}
      />
      <div className="actions">
        <span className="mono">
          {timecode(time)} / {timecode(duration)}
        </span>
        <button onClick={live}>返回直播</button>
        <button onClick={() => downloadProgram(cues, duration)}>下载节目记录</button>
      </div>
      <ol className="cue-list">
        {cues
          .slice(-8)
          .reverse()
          .map((cue, index) => (
            <li
              key={cues.length - index}
              className={nearestCue(cues, time) === cue ? "current-cue" : ""}
            >
              <button onClick={() => seek(cue.time)}>
                <span className="mono">{timecode(cue.time)}</span>
                {cue.action}
              </button>
              {cue.state.greenscreen && (
                <dl className="green-snapshot">
                  <div>
                    <dt>替代背景</dt>
                    <dd>
                      {backdropById(
                        cue.state.greenscreen.backdrop as Parameters<
                          typeof backdropById
                        >[0],
                      ).name}
                    </dd>
                  </div>
                  <div>
                    <dt>预监视图</dt>
                    <dd>{VIEW_NAMES[cue.state.greenscreen.view] ?? cue.state.greenscreen.view}</dd>
                  </div>
                  <div>
                    <dt>溢色/纱下限</dt>
                    <dd>
                      {Math.round(cue.state.greenscreen.spillStrength * 100)}% /{" "}
                      {Math.round(cue.state.greenscreen.veilFloor * 100)}%
                    </dd>
                  </div>
                  <div>
                    <dt>未确认边缘</dt>
                    <dd className={cue.state.greenscreen.unknownEdgeCount > 0 ? "warning" : "success"}>
                      {cue.state.greenscreen.unknownEdgeCount}px
                    </dd>
                  </div>
                  <div>
                    <dt>衣饰保护/遮挡覆盖</dt>
                    <dd>
                      {cue.state.greenscreen.garmentPolygons} 区 /{" "}
                      {cue.state.greenscreen.manualOrderCount} 处
                    </dd>
                  </div>
                </dl>
              )}
            </li>
          ))}
      </ol>
    </section>
  );
}
