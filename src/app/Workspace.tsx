import { useState } from "react";
import { cameras, CameraBank, CameraCanvas } from "../features/cameras";
import { GraphicsPanel, GraphicOverlay } from "../features/graphics";
import { AudioPanel, useAudioMonitor } from "../features/audio";
import { SwitcherPanel } from "../features/switcher";
import { ReviewPanel } from "../features/review";
import { GreenscreenCanvas, GreenscreenPanel } from "../features/greenscreen";
import { timecode } from "../shared/time";
import { useStudio } from "./useStudio";

function MonitorCanvas({
  cameraId,
  studio,
  time,
  label,
}: {
  cameraId: string;
  studio: ReturnType<typeof useStudio>;
  time: number;
  label: string;
}) {
  if (cameraId === "greenscreen") {
    return (
      <GreenscreenCanvas
        session={studio.replaySession ?? studio.green}
        time={time}
        onResult={studio.replaySession ? undefined : studio.pushGreenStats}
        label={label}
      />
    );
  }
  const camera = cameras.find((item) => item.id === cameraId)!;
  return <CameraCanvas camera={camera} time={time} label={label} />;
}

export function Workspace() {
  const studio = useStudio();
  const [monitor, setMonitor] = useState(false);
  useAudioMonitor(studio.output.mixer, studio.outputTime, monitor && studio.running);
  const previewCamera = cameras.find((camera) => camera.id === studio.preview)!;
  const programCamera = cameras.find((camera) => camera.id === studio.output.camera)!;
  return (
    <div className="studio-app">
      <header>
        <div>
          <span className="eyebrow">ON AIR / STUDIO</span>
          <h1>
            现场导播 <span>冬日音乐会</span>
          </h1>
        </div>
        <span className="time-display mono">{timecode(studio.time)}</span>
      </header>
      <main>
        <div className="monitor-grid">
          <section className="monitor preview-monitor">
            <h2>
              <span>PVW · 预监</span>
              {previewCamera.name}
            </h2>
            <div className="video-frame">
              <MonitorCanvas
                cameraId={studio.preview}
                studio={studio}
                time={studio.time}
                label="预监画面"
              />
              <GraphicOverlay graphic={studio.graphic} />
            </div>
          </section>
          <section className="monitor program-monitor">
            <h2>
              <span>{studio.review ? "REVIEW · 回看" : "PGM · 直播"}</span>
              {programCamera.name}
            </h2>
            <div className="video-frame">
              <MonitorCanvas
                cameraId={studio.output.camera}
                studio={studio}
                time={studio.outputTime}
                label="节目画面"
              />
              <GraphicOverlay graphic={studio.output.graphic} />
            </div>
          </section>
        </div>
        <div className="studio-lower">
          <div>
            <CameraBank
              time={studio.time}
              preview={studio.preview}
              program={studio.program.camera}
              select={studio.setPreview}
            />
            {studio.preview === "greenscreen" && (
              <GreenscreenPanel
                session={studio.green}
                time={studio.time}
                stats={studio.stats}
                draft={studio.draft}
                onCapturePlate={studio.capturePlate}
                onAddPoint={studio.addGarmentPoint}
                onClosePolygon={studio.closeGarmentPolygon}
                onUndoPoint={studio.undoGarmentPoint}
                onClearGarments={studio.clearGarments}
                onRecordFrame={studio.recordGreenFrame}
                onBackdrop={studio.setBackdrop}
                onView={studio.setGreenView}
                onParam={studio.setGreenParam}
                onReviewHold={studio.reviewHold}
                onApprove={studio.approveGreen}
                onConfirmOrder={studio.confirmArmOrder}
              />
            )}
            <SwitcherPanel
              time={studio.time}
              running={studio.running}
              toggle={studio.toggle}
              take={studio.take}
              canTake={!studio.review && !studio.greenTakeBlocked}
              greenBlocked={studio.greenTakeBlocked}
            />
            <ReviewPanel
              cues={studio.cues}
              duration={studio.time}
              time={studio.outputTime}
              review={studio.review}
              seek={studio.seek}
              live={studio.live}
            />
          </div>
          <aside>
            <GraphicsPanel
              graphic={studio.graphic}
              update={studio.setGraphic}
              onAir={studio.program.graphic.enabled}
              toggle={studio.toggleGraphic}
            />
            <AudioPanel
              mixer={studio.program.mixer}
              update={studio.setMixer}
              time={studio.time}
              monitor={monitor}
              setMonitor={setMonitor}
            />
          </aside>
        </div>
      </main>
    </div>
  );
}
