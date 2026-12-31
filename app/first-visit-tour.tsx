"use client";

import { Button } from "@openameba/spindle-ui/Button";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Dialog } from "./dialog";
import styles from "./first-visit-tour.module.css";
import { tutorialStorageKey } from "./first-visit-tour-bootstrap";

const progressId = "tutorial-progress";
const descriptionId = "tutorial-description";

const steps = [
  {
    target: "dashboard",
    title: "概要",
    description:
      "屋根雪の3D表示や最新の計測値、降雪・除雪の見通しを確認できます。上部のタブで実測とデモ・再生を切り替えられます。",
  },
  {
    target: "history",
    title: "履歴",
    description:
      "項目や期間を選んで、過去の計測値の推移をグラフや一覧で確認できます。",
  },
  {
    target: "settings",
    title: "設定",
    description:
      "積雪深を推定するための、雪がないときの基準距離を設定できます。データの出典もここから確認できます。",
  },
];

const TutorialContext = createContext<{
  open: (button: HTMLButtonElement) => void;
  blocking: boolean;
} | null>(null);

export function useTutorialBlocking() {
  return useContext(TutorialContext)?.blocking ?? false;
}

export function TutorialProvider({ children }: { children: ReactNode }) {
  const [visible, setVisible] = useState<boolean | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    let firstVisit = false;
    try {
      if (localStorage.getItem(tutorialStorageKey) !== "1") {
        localStorage.setItem(tutorialStorageKey, "1");
        firstVisit = true;
      }
    } catch {
      // A browser that cannot remember the visit still supports manual replay.
    }
    setVisible((current) => current ?? firstVisit);
  }, []);

  const open = useCallback((button: HTMLButtonElement) => {
    opener.current = button;
    setVisible(true);
  }, []);

  const dismiss = useCallback(() => setVisible(false), []);
  const wasVisible = useRef(false);
  useLayoutEffect(() => {
    const dismissed = wasVisible.current && !visible;
    wasVisible.current = !!visible;
    if (!dismissed) return;
    const destination = opener.current?.isConnected
      ? opener.current
      : document.getElementById("main");
    destination?.focus({ preventScroll: true });
    opener.current = null;
  }, [visible]);

  return (
    <TutorialContext.Provider value={{ open, blocking: visible !== false }}>
      {children}
      {visible !== false && (
        <Tutorial onDismiss={dismiss} pending={visible === null} />
      )}
    </TutorialContext.Provider>
  );
}

export function TutorialTrigger() {
  const tutorial = useContext(TutorialContext);
  if (!tutorial) return null;
  return (
    <button
      type="button"
      className={styles.trigger}
      onClick={(event) => tutorial.open(event.currentTarget)}
    >
      使い方
    </button>
  );
}

function placement(target: HTMLAnchorElement) {
  const rect = target.getBoundingClientRect();
  const width = document.documentElement.clientWidth || window.innerWidth;
  const height = window.innerHeight;
  const edge = 12;
  const gap = 12;
  const padding = width <= 640 ? 0 : 4;
  const left = Math.max(0, rect.left - padding);
  const right = Math.min(width, rect.right + padding);
  const top = Math.max(0, rect.top - padding);
  const bottom = Math.min(height, rect.bottom + padding);
  const center = (left + right) / 2;
  const panelWidth = Math.min(360, width - edge * 2);
  const panelLeft = Math.min(
    Math.max(center - panelWidth / 2, edge),
    width - panelWidth - edge,
  );
  const side = top > height - bottom ? "above" : "below";

  return {
    href: target.pathname,
    side,
    style: {
      "--tour-left": `${left}px`,
      "--tour-right": `${right}px`,
      "--tour-top": `${top}px`,
      "--tour-bottom": `${bottom}px`,
      "--tour-panel-width": `${panelWidth}px`,
      "--tour-panel-left": `${panelLeft}px`,
      "--tour-panel-edge": `${(side === "above" ? height - top : bottom) + gap}px`,
      "--tour-panel-height": `${Math.max(top, height - bottom) - gap - edge}px`,
      "--tour-arrow-left": `${Math.min(Math.max(center - panelLeft, 16), panelWidth - 16)}px`,
    } as CSSProperties,
  };
}

function Tutorial({
  onDismiss,
  pending,
}: {
  onDismiss: () => void;
  pending: boolean;
}) {
  const pathname = usePathname();
  const [index, setIndex] = useState(0);
  const [position, setPosition] = useState<ReturnType<typeof placement> | null>(
    null,
  );
  const heading = useRef<HTMLHeadingElement>(null);
  const activeTarget = useRef<HTMLAnchorElement>(null);
  const step = steps[index];
  const isLast = index === steps.length - 1;

  useLayoutEffect(() => {
    if (pending) return;
    const target = document.querySelector<HTMLAnchorElement>(
      `[data-tutorial-target="${step.target}"]`,
    );
    function update() {
      setPosition(target ? placement(target) : null);
    }

    update();
    if (!target) {
      heading.current?.focus({ preventScroll: true });
      return;
    }

    const rect = target.getBoundingClientRect();
    if (rect.top < 0 || rect.bottom > window.innerHeight) {
      target.scrollIntoView({ block: "nearest", behavior: "instant" });
      update();
    }

    const observer = new ResizeObserver(update);
    observer.observe(target);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, { passive: true });

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update);
    };
  }, [step.target, pathname, pending]);

  useLayoutEffect(() => {
    activeTarget.current?.focus({ preventScroll: true });
  }, [position?.href, pathname]);

  return (
    <Dialog
      aria-label="使い方"
      onDismiss={onDismiss}
      className={styles.overlay}
      style={position?.style}
      data-side={position?.side}
      data-target={step.target}
      data-pending={pending ? "" : undefined}
      inert={pending}
    >
      <div className={styles.backdrop} aria-hidden="true">
        {position && (
          <>
            <div className={styles.shadeTop} />
            <div className={styles.shadeBottom} />
            <div className={styles.shadeLeft} />
            <div className={styles.shadeRight} />
          </>
        )}
      </div>
      {/* The original navigation is inert behind the modal. Keep its highlighted link operable. */}
      {position && (
        <Link
          ref={activeTarget}
          href={position.href}
          prefetch={false}
          className={styles.highlight}
          aria-label={step.title}
          aria-describedby={`${progressId} ${descriptionId}`}
        />
      )}
      <div className={styles.callout}>
        <section className={styles.panel} aria-label="ガイドツアー">
          <div className={styles.header}>
            <span>ガイドツアー</span>
            <span id={progressId}>
              {index + 1} / {steps.length}
            </span>
          </div>
          <h2 ref={heading} tabIndex={-1} aria-describedby={descriptionId}>
            {step.title}
          </h2>
          <p id={descriptionId}>{step.description}</p>
          <div className={styles.controls}>
            <button type="button" className={styles.skip} onClick={onDismiss}>
              スキップ
            </button>
            <div className={styles.stepControls}>
              <Button
                type="button"
                variant="outlined"
                size="small"
                disabled={index === 0}
                onClick={() => setIndex(index - 1)}
              >
                戻る
              </Button>
              <Button
                type="button"
                size="small"
                onClick={isLast ? onDismiss : () => setIndex(index + 1)}
              >
                {isLast ? "はじめる" : "次へ"}
              </Button>
            </div>
          </div>
        </section>
      </div>
    </Dialog>
  );
}
