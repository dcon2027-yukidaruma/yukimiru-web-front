import type { CSSProperties } from "react";

export function Skeleton({
  width = "100%",
  height = "1em",
  className = "",
}: {
  width?: CSSProperties["width"];
  height?: CSSProperties["height"];
  className?: string;
}) {
  return (
    <span
      className={`skeleton ${className}`}
      style={{ width, height }}
      aria-hidden="true"
    />
  );
}

export function LoadingStatus({ children }: { children: string }) {
  return (
    <span role="status" className="visually-hidden">
      {children}
    </span>
  );
}
