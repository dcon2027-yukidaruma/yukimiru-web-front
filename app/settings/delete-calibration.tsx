"use client";

import { useId, useState } from "react";
import { Button } from "@openameba/spindle-ui/Button";
import { Dialog } from "../dialog";

export function DeleteCalibration({
  label,
  title,
  description,
  onDelete,
}: {
  label: string;
  title: string;
  description: string;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <Button
        type="button"
        size="medium"
        variant="outlined"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      {open && (
        <Dialog
          className="delete-calibration"
          aria-labelledby={id}
          aria-describedby={`${id}-description`}
          onDismiss={() => setOpen(false)}
        >
          <h2 id={id}>{title}</h2>
          <p id={`${id}-description`}>{description}</p>
          <div className="roof-calibration-actions">
            <Button
              type="button"
              variant="outlined"
              size="medium"
              onClick={() => setOpen(false)}
            >
              キャンセル
            </Button>
            <Button
              type="button"
              size="medium"
              onClick={() => {
                setOpen(false);
                onDelete();
              }}
            >
              削除する
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
