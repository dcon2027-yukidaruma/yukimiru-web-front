import { useId, useRef, useState } from "react";
import ChevronDown from "@openameba/spindle-ui/Icon/ChevronDown";
import type { RoofScene } from "./roof-scene";

const cameraControls = [
  { action: "closer", title: "拡大", symbol: "+" },
  { action: "farther", title: "縮小", symbol: "−" },
  { action: "reset", title: "視点を戻す", symbol: "↺" },
] as const;

const rotations = [
  { action: "left", title: "左へ回転" },
  { action: "right", title: "右へ回転" },
  { action: "up", title: "上へ回転" },
  { action: "down", title: "下へ回転" },
] as const;

export function RoofCameraControls({
  disabled,
  onCamera,
}: {
  disabled: boolean;
  onCamera: RoofScene["camera"];
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const expanded = open && !disabled;

  return (
    <div
      className="roof-camera-controls"
      role="group"
      aria-label="3D視点の操作"
      onKeyDown={(event) => {
        if (expanded && event.key === "Escape") {
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <div className="roof-camera-toolbar">
        {cameraControls.map(({ action, title, symbol }) => (
          <button
            type="button"
            key={action}
            aria-label={title}
            title={title}
            disabled={disabled}
            onClick={() => onCamera(action)}
          >
            {symbol}
          </button>
        ))}
        <button
          ref={trigger}
          type="button"
          className="roof-camera-toggle"
          disabled={disabled}
          aria-expanded={expanded}
          aria-controls={expanded ? id : undefined}
          onClick={() => setOpen(!open)}
        >
          視点
          <ChevronDown aria-hidden="true" focusable="false" />
        </button>
      </div>
      {expanded && (
        <div
          id={id}
          className="roof-camera-rotations"
          role="group"
          aria-label="視点の回転"
        >
          {rotations.map(({ action, title }) => (
            <button type="button" key={action} onClick={() => onCamera(action)}>
              {title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
