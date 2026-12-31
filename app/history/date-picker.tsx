"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import Calendar from "@openameba/spindle-ui/Icon/Calendar";
import ChevronLeft from "@openameba/spindle-ui/Icon/ChevronLeft";
import ChevronRight from "@openameba/spindle-ui/Icon/ChevronRight";
import { formatHistoryDate } from "../../lib/history";
import { Dialog } from "../dialog";
import styles from "./date-picker.module.css";

const weekdays = ["日", "月", "火", "水", "木", "金", "土"];
const dateLabel = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "UTC",
  year: "numeric",
  month: "long",
  day: "numeric",
  weekday: "long",
});

function parseDay(day: string) {
  return new Date(day + "T00:00:00Z");
}

function dayString(date: Date) {
  return date.toISOString().slice(0, 10);
}

function displayDay(day: string) {
  return (
    day.replaceAll("-", "/") + "（" + weekdays[parseDay(day).getUTCDay()] + "）"
  );
}

function monthOffset(day: string, amount: number) {
  const date = parseDay(day);
  const dayOfMonth = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + amount);
  const lastDay = new Date(date);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  date.setUTCDate(Math.min(dayOfMonth, lastDay.getUTCDate()));
  return dayString(date);
}

function calendarWeeks(day: string) {
  const first = parseDay(day);
  first.setUTCDate(1);
  const leading = first.getUTCDay();
  const last = new Date(first);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const length = leading + last.getUTCDate();
  return Array.from({ length: Math.ceil(length / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, weekday) => {
      const dayOfMonth = week * 7 + weekday - leading + 1;
      if (dayOfMonth < 1 || dayOfMonth > last.getUTCDate()) return null;
      const date = new Date(first);
      date.setUTCDate(dayOfMonth);
      return dayString(date);
    }),
  );
}

type DatePickerProps = {
  label: string;
  value: string;
  initialDate: string;
  onChange: (value: string) => void;
};

export function DatePicker({
  label,
  value,
  initialDate,
  onChange,
}: DatePickerProps) {
  const id = useId();
  const fieldRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDialogElement>(null);
  const dayRef = useRef<HTMLButtonElement>(null);
  const focusDay = useRef(false);
  const pointerActive = useRef(false);
  const [open, setOpen] = useState(false);
  const [activeDate, setActiveDate] = useState(value || initialDate);
  const today = formatHistoryDate(new Date().toISOString());
  const month = activeDate.slice(0, 7);
  const weeks = calendarWeeks(activeDate);

  function close() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  function choose(day: string) {
    onChange(day);
    close();
  }

  useEffect(() => {
    if (!open) return;
    let releaseTimer: number | undefined;
    function releasePointer() {
      pointerActive.current = false;
    }
    function beginPointer() {
      window.clearTimeout(releaseTimer);
      pointerActive.current = true;
    }
    function endPointer() {
      // Focus can move on pointerdown. Keep the calendar in place until click
      // dispatch so a control below an expanded calendar stays under the tap.
      releaseTimer = window.setTimeout(releasePointer, 0);
    }
    function dismiss(event: MouseEvent) {
      releasePointer();
      if (!fieldRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", beginPointer, true);
    document.addEventListener("mousedown", beginPointer, true);
    document.addEventListener("pointerup", endPointer, true);
    document.addEventListener("pointercancel", releasePointer, true);
    document.addEventListener("keydown", releasePointer, true);
    document.addEventListener("click", dismiss);
    return () => {
      window.clearTimeout(releaseTimer);
      releasePointer();
      document.removeEventListener("pointerdown", beginPointer, true);
      document.removeEventListener("mousedown", beginPointer, true);
      document.removeEventListener("pointerup", endPointer, true);
      document.removeEventListener("pointercancel", releasePointer, true);
      document.removeEventListener("keydown", releasePointer, true);
      document.removeEventListener("click", dismiss);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    function position() {
      const field = fieldRef.current;
      const panel = panelRef.current;
      if (!field || !panel) return;
      const bounds = field.getBoundingClientRect();
      const panelWidth = panel.offsetWidth;
      const left = Math.max(
        12,
        Math.min(bounds.left, window.innerWidth - panelWidth - 12),
      );
      panel.style.setProperty("--calendar-offset", `${left - bounds.left}px`);
      const below = window.innerHeight - bounds.bottom - 8;
      const above = bounds.top - 8;
      const placeAbove = below < panel.scrollHeight && above > below;
      panel.dataset.placement = placeAbove ? "above" : "below";
      panel.style.setProperty(
        "--calendar-height",
        `${Math.max(80, (placeAbove ? above : below) - 12)}px`,
      );
    }
    position();
    window.addEventListener("resize", position);
    return () => window.removeEventListener("resize", position);
  }, [open, month]);

  useLayoutEffect(() => {
    if (open && focusDay.current) {
      dayRef.current?.focus();
      focusDay.current = false;
    }
  }, [open, activeDate]);

  function navigate(event: KeyboardEvent<HTMLButtonElement>, day: string) {
    const date = parseDay(day);
    let nextDay: string;
    switch (event.key) {
      case "ArrowLeft":
        date.setUTCDate(date.getUTCDate() - 1);
        break;
      case "ArrowRight":
        date.setUTCDate(date.getUTCDate() + 1);
        break;
      case "ArrowUp":
        date.setUTCDate(date.getUTCDate() - 7);
        break;
      case "ArrowDown":
        date.setUTCDate(date.getUTCDate() + 7);
        break;
      case "Home":
        date.setUTCDate(date.getUTCDate() - date.getUTCDay());
        break;
      case "End":
        date.setUTCDate(date.getUTCDate() + 6 - date.getUTCDay());
        break;
      case "PageUp":
      case "PageDown":
        nextDay = monthOffset(
          day,
          (event.key === "PageUp" ? -1 : 1) * (event.shiftKey ? 12 : 1),
        );
        setActiveDate(nextDay);
        focusDay.current = true;
        event.preventDefault();
        return;
      default:
        return;
    }
    nextDay = dayString(date);
    if (nextDay !== day) {
      setActiveDate(nextDay);
      focusDay.current = true;
    }
    event.preventDefault();
  }

  return (
    <div
      className={styles.field}
      ref={fieldRef}
      onBlur={(event) => {
        if (
          !pointerActive.current &&
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          setOpen(false);
      }}
      onKeyDown={(event) => {
        if (open && !event.defaultPrevented && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <span id={id + "-label"} className={styles.label}>
        {label}
      </span>
      <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        aria-labelledby={id + "-label " + id + "-value"}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id + "-calendar" : undefined}
        onClick={() => {
          if (open) {
            close();
          } else {
            setActiveDate(value || initialDate);
            focusDay.current = true;
            setOpen(true);
          }
        }}
      >
        <span id={id + "-value"}>{value ? displayDay(value) : "指定なし"}</span>
        <Calendar aria-hidden="true" focusable="false" />
      </button>
      {open && (
        <Dialog
          ref={panelRef}
          className={styles.calendar}
          id={id + "-calendar"}
          modal={false}
          onDismiss={close}
          aria-label={label + "のカレンダー"}
        >
          <div className={styles.header}>
            <h3 id={id + "-month"} aria-live="polite">
              {month.replace("-", " / ")}
            </h3>
            <div className={styles.navigation}>
              <button
                type="button"
                aria-label="前の月"
                onClick={() => setActiveDate(monthOffset(activeDate, -1))}
              >
                <ChevronLeft aria-hidden="true" focusable="false" />
              </button>
              <button
                type="button"
                aria-label="次の月"
                onClick={() => setActiveDate(monthOffset(activeDate, 1))}
              >
                <ChevronRight aria-hidden="true" focusable="false" />
              </button>
            </div>
          </div>
          <table
            className={styles.grid}
            role="grid"
            aria-labelledby={id + "-month"}
          >
            <thead>
              <tr>
                {weekdays.map((weekday) => (
                  <th scope="col" key={weekday}>
                    {weekday}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weeks.map((week, index) => (
                <tr key={index}>
                  {week.map((day, weekday) => (
                    <td key={weekday}>
                      {day && (
                        <button
                          ref={day === activeDate ? dayRef : undefined}
                          type="button"
                          className={styles.day}
                          aria-label={dateLabel.format(parseDay(day))}
                          aria-current={day === today ? "date" : undefined}
                          aria-pressed={day === value}
                          tabIndex={day === activeDate ? 0 : -1}
                          onKeyDown={(event) => navigate(event, day)}
                          onClick={() => choose(day)}
                        >
                          {parseDay(day).getUTCDate()}
                        </button>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <button
            type="button"
            className={styles.clear}
            onClick={() => choose("")}
          >
            指定なし
          </button>
        </Dialog>
      )}
    </div>
  );
}
