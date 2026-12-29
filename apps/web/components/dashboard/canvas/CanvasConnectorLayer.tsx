"use client";

import { memo } from "react";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

import type { CanvasIndex } from "./canvasLayout";
import type { CanvasItem, Point } from "./canvasTypes";
import { colorSwatch, isCardColor } from "./canvasColors";
import { arrowHead, connectorGeometry, connectorPath } from "./canvasGeometry";
import { attachBox } from "./canvasLayout";
import { connectorData } from "./canvasTypes";

export const lineColor = (color: unknown) =>
  isCardColor(color) ? colorSwatch[color] : colorSwatch.default;

/**
 * Lines, drawn under the cards in world coordinates. A wide transparent
 * stroke makes thin lines easy to hit; selected lines get end and curve
 * handles. Pointer gestures are handled by the workspace through the data
 * attributes.
 */
function CanvasConnectorLayer({
  lines,
  index,
  selected,
  editingKey,
  zoom,
  preview,
  onLabelChange,
  onExitEdit,
}: {
  lines: CanvasItem[];
  index: CanvasIndex;
  selected: ReadonlySet<string>;
  editingKey: string | null;
  zoom: number;
  /** A line being drawn. */
  preview: { a: Point; b: Point } | null;
  onLabelChange: (key: string, label: string) => void;
  onExitEdit: () => void;
}) {
  const { t } = useTranslation();
  const px = (n: number) => n / zoom;
  const drawn = lines.map((line) => {
    const d = connectorData(line);
    const g = connectorGeometry(d, (k) => attachBox(index, k));
    return { line, d, g };
  });
  return (
    <>
      <svg
        className="pointer-events-none absolute left-0 top-0 overflow-visible"
        width={1}
        height={1}
      >
        {drawn.map(({ line, d, g }) => {
          const color = lineColor(d.color);
          const weight = d.weight ?? 2;
          const isSel = selected.has(line.key);
          const path = connectorPath(g);
          const head = Math.max(8, weight * 4);
          return (
            <g key={line.key}>
              <path
                d={path}
                data-connector-key={line.key}
                stroke="transparent"
                strokeWidth={Math.max(px(14), weight + 10)}
                fill="none"
                className="pointer-events-auto cursor-pointer"
              />
              {isSel && (
                <path
                  d={path}
                  stroke="hsl(var(--primary))"
                  strokeOpacity={0.35}
                  strokeWidth={weight + px(6)}
                  fill="none"
                  strokeLinecap="round"
                />
              )}
              <path
                d={path}
                stroke={color}
                strokeWidth={weight}
                fill="none"
                strokeLinecap="round"
              />
              {d.arrowEnd !== false && (
                <polygon
                  points={arrowHead(g.b, g.control ?? g.a, head)}
                  fill={color}
                />
              )}
              {d.arrowStart && (
                <polygon
                  points={arrowHead(g.a, g.control ?? g.b, head)}
                  fill={color}
                />
              )}
              {isSel && (
                <>
                  {(["from", "to"] as const).map((end) => {
                    const p = end === "from" ? g.a : g.b;
                    const attached = !!d[end].itemId;
                    return (
                      <circle
                        key={end}
                        cx={p.x}
                        cy={p.y}
                        r={px(7)}
                        data-line-end={end}
                        data-line-key={line.key}
                        fill={
                          attached
                            ? "hsl(var(--primary))"
                            : "hsl(var(--background))"
                        }
                        stroke="hsl(var(--primary))"
                        strokeWidth={px(2)}
                        className="pointer-events-auto cursor-move"
                      />
                    );
                  })}
                  <rect
                    x={g.mid.x - px(6)}
                    y={g.mid.y - px(6)}
                    width={px(12)}
                    height={px(12)}
                    rx={px(3)}
                    data-line-curve={line.key}
                    fill="hsl(var(--background))"
                    stroke="hsl(var(--primary))"
                    strokeWidth={px(2)}
                    className="pointer-events-auto cursor-grab"
                  >
                    <title>{t("canvases.curve_handle")}</title>
                  </rect>
                </>
              )}
            </g>
          );
        })}
        {preview && (
          <path
            d={`M ${preview.a.x} ${preview.a.y} L ${preview.b.x} ${preview.b.y}`}
            stroke="hsl(var(--primary))"
            strokeWidth={px(2)}
            strokeDasharray={`${px(6)} ${px(4)}`}
            fill="none"
          />
        )}
      </svg>
      {drawn.map(({ line, d, g }) => {
        const editing = editingKey === line.key;
        if (!editing && !d.label) return null;
        return (
          <div
            key={line.key}
            data-connector-key={line.key}
            className={cn(
              "absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-md bg-background px-2 py-0.5 text-xs shadow-sm ring-1 ring-border",
              selected.has(line.key) && "ring-primary",
            )}
            style={{
              left: g.mid.x,
              top: g.mid.y + (selected.has(line.key) ? px(18) : 0),
            }}
          >
            {editing ? (
              <input
                autoFocus
                className="w-32 bg-transparent outline-none"
                value={d.label ?? ""}
                maxLength={500}
                placeholder={t("canvases.line_label")}
                onChange={(e) => onLabelChange(line.key, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === "Escape") {
                    e.preventDefault();
                    onExitEdit();
                  }
                }}
                onBlur={onExitEdit}
              />
            ) : (
              d.label
            )}
          </div>
        );
      })}
    </>
  );
}

export default memo(CanvasConnectorLayer);
