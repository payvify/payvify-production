import React from "react";

/**
 * The notice a commercial page shows above its call to action when the super
 * admin switched off a network or a coin it describes (the text comes from
 * networkPausedText / coinPausedText in src/lib/commercial/live-rails.ts).
 */
export function PausedNotice({ text, tourId }: { text: string; tourId: string }) {
  return (
    <p
      data-tour={tourId}
      className="p-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 text-sm text-amber-100 leading-relaxed"
    >
      <strong className="font-semibold text-amber-200">Paused. </strong>
      {text}
    </p>
  );
}

/** "Paused" next to a network or coin name in a table. */
export function PausedBadge() {
  return (
    <span className="ml-2 inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold border border-amber-500/40 bg-amber-500/10 text-amber-200">
      Paused
    </span>
  );
}
