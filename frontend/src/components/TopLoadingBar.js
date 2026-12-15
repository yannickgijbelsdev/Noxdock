import React, { useEffect, useState } from 'react';

/**
 * TopLoadingBar — slim animated progress strip at the very top of the viewport.
 *
 * Triggered on every route change; deliberately takes ~900ms to complete so
 * the user actually perceives the page is loading. Uses a 3-phase curve:
 * 0→60% fast, 60→90% slow, then on `done` jumps to 100% and fades out.
 */
export default function TopLoadingBar({ active }) {
  const [pct, setPct] = useState(0);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let t1, t2, t3, t4, t5;
    if (active) {
      setVisible(true);
      setPct(8);
      t1 = setTimeout(() => setPct(35), 80);
      t2 = setTimeout(() => setPct(60), 280);
      t3 = setTimeout(() => setPct(82), 600);
      t4 = setTimeout(() => setPct(92), 880);
    } else if (visible) {
      setPct(100);
      t5 = setTimeout(() => { setVisible(false); setPct(0); }, 350);
    }
    return () => { [t1, t2, t3, t4, t5].forEach(t => t && clearTimeout(t)); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  if (!visible && pct === 0) return null;
  return (
    <div
      data-testid="top-loading-bar"
      className="fixed top-0 left-0 right-0 h-[2px] z-[60] pointer-events-none"
      style={{ opacity: visible ? 1 : 0, transition: 'opacity 200ms ease' }}
    >
      <div
        className="h-full bg-[#7380b6] shadow-[0_0_10px_rgba(115,128,182,0.55)]"
        style={{ width: `${pct}%`, transition: 'width 280ms cubic-bezier(0.4, 0, 0.2, 1)' }}
      />
    </div>
  );
}
