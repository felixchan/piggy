import { cn } from "@piggy/ui/lib/utils";
import { encode } from "uqr";

/**
 * A QR code of a text, drawn here as SVG by `uqr`'s encoding: dark modules
 * on a light ground in both themes (the `qr-*` tokens), so it scans from
 * the screen and prints as it is.
 */
export function QrCode({
  text,
  label,
  className,
}: {
  text: string;
  label: string;
  className?: string;
}) {
  const { size, data } = encode(text, { ecc: "M", border: 2 });
  const modules = data
    .flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : [])))
    .join("");
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
      className={cn("rounded-sm", className)}
    >
      <rect width={size} height={size} className="fill-qr-ground" />
      <path d={modules} className="fill-qr-module" />
    </svg>
  );
}
