"use client";

import { useEffect, useState } from "react";

/** The Log-Hog mascot variants (SVGs in public/img/mascot). */
export const MASCOTS = [
  { src: "/img/mascot/1-perched.svg", name: "Hamlet" },
  { src: "/img/mascot/2-sleepy.svg", name: "Napoleon Bonapork" },
  { src: "/img/mascot/3-log-reader.svg", name: "Sherlock Hams" },
  { src: "/img/mascot/4-app-badge.svg", name: "Peek-a-Boar" },
];

/**
 * One mascot, picked at random each time it mounts. The pick happens after mount so the
 * server render and the first client render match; until then an empty box holds the space.
 */
export function RandomMascot({ size, caption }: { size: number; caption?: (name: string) => React.ReactNode }) {
  const [pick, setPick] = useState<number | null>(null);
  useEffect(() => setPick(Math.floor(Math.random() * MASCOTS.length)), []);
  const m = pick === null ? null : MASCOTS[pick];
  return (
    <figure className="mascotStage" style={{ "--mascot-size": `${size}px` } as React.CSSProperties}>
      {m
        ? <img src={m.src} alt={`Log-Hog mascot: ${m.name}`} title={m.name} width={size} height={size} />
        : <div style={{ width: size, height: size }} />}
      {caption && <figcaption>{m ? caption(m.name) : " "}</figcaption>}
    </figure>
  );
}
