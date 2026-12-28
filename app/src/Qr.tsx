import React, { useMemo } from "react";
import Svg, { Path, Rect } from "react-native-svg";
import { toQR } from "toqr";
import { ink } from "./Art";
export default function Qr({ text, size }: { text: string; size: number }) {
  const [n, path] = useMemo(() => {
    const cells = toQR(text),
      n = Math.sqrt(cells.length);
    let path = "";
    cells.forEach((dark, i) => {
      if (dark) path += `M${i % n} ${Math.floor(i / n)}h1v1h-1z`;
    });
    return [n, path];
  }, [text]);
  return (
    <Svg
      width={size}
      height={size}
      // Scanners need four empty cells around the code
      viewBox={`-4 -4 ${n + 8} ${n + 8}`}
      accessibilityLabel="UPI payment QR code"
    >
      <Rect x={-4} y={-4} width={n + 8} height={n + 8} fill="white" />
      <Path d={path} fill={ink} />
    </Svg>
  );
}
