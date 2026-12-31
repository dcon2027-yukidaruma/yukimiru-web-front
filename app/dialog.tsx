"use client";

import {
  useLayoutEffect,
  useRef,
  type ComponentPropsWithRef,
  type RefObject,
} from "react";

type DialogProps = Omit<
  ComponentPropsWithRef<"dialog">,
  "ref" | "open" | "onCancel" | "onKeyDown"
> & {
  ref?: RefObject<HTMLDialogElement | null>;
  modal?: boolean;
  onDismiss: () => void;
};

export function Dialog({
  ref,
  modal = true,
  onDismiss,
  ...props
}: DialogProps) {
  const localRef = useRef<HTMLDialogElement>(null);
  const dialogRef = ref ?? localRef;

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !modal || props.inert) return;
    dialog.showModal();
    return () => dialog.close();
  }, [dialogRef, modal, props.inert]);

  return (
    <dialog
      {...props}
      ref={dialogRef}
      open={modal ? undefined : true}
      onCancel={(event) => {
        event.preventDefault();
        onDismiss();
      }}
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === "Escape") {
          event.preventDefault();
          onDismiss();
        }
        if (modal && event.key === "Tab") {
          const controls = event.currentTarget.querySelectorAll<HTMLElement>(
            "a[href], button:not(:disabled)",
          );
          const first = controls[0];
          const last = controls[controls.length - 1];
          if (document.activeElement === (event.shiftKey ? first : last)) {
            event.preventDefault();
            (event.shiftKey ? last : first)?.focus();
          }
        }
      }}
    />
  );
}
