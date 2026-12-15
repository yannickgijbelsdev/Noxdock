/**
 * Grey placeholder shapes shown while content loads, so a page looks like
 * it's filling in rather than spinning. `variant`: list (default), cards, page.
 */
export function Bone({ className = '', style }) {
  return <span className={`block clara-skel ${className}`} style={style} aria-hidden="true" />;
}

function Row({ i }) {
  const w = [62, 48, 70, 54, 66, 44][i % 6];
  return (
    <div className="flex items-center gap-3.5 px-4 py-3">
      <Bone className="w-9 h-9 rounded-full shrink-0" />
      <div className="flex-1 min-w-0 space-y-2">
        <Bone className="h-3 rounded-full" style={{ width: `${w}%` }} />
        <Bone className="h-2.5 rounded-full" style={{ width: `${w - 22}%` }} />
      </div>
      <Bone className="w-16 h-6 rounded-full shrink-0" />
    </div>
  );
}

export default function LoadingSkeleton({ variant = 'list', rows = 4, className = '' }) {
  if (variant === 'cards') {
    return (
      <div className={`grid gap-4 sm:grid-cols-2 xl:grid-cols-3 ${className}`} role="status" aria-label="Loading">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="bg-white rounded-[22px] clara-soft p-5 space-y-4">
            <div className="flex items-start justify-between">
              <Bone className="w-12 h-12 rounded-2xl" />
              <Bone className="w-14 h-6 rounded-full" />
            </div>
            <Bone className="h-3.5 w-2/3 rounded-full" />
            <Bone className="h-2.5 w-1/2 rounded-full" />
          </div>
        ))}
      </div>
    );
  }
  if (variant === 'page') {
    return (
      <div className={`space-y-6 ${className}`} role="status" aria-label="Loading">
        <div className="space-y-2.5">
          <Bone className="h-7 w-56 rounded-xl" />
          <Bone className="h-3 w-80 max-w-full rounded-full" />
        </div>
        <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="bg-white rounded-[22px] clara-soft px-4 py-4 space-y-3">
              <Bone className="h-2.5 w-20 rounded-full" />
              <Bone className="h-6 w-12 rounded-lg" />
            </div>
          ))}
        </div>
        <div className="bg-white rounded-[22px] clara-soft divide-y divide-black/[0.04]">
          {Array.from({ length: rows }).map((_, i) => <Row key={i} i={i} />)}
        </div>
      </div>
    );
  }
  return (
    <div className={`divide-y divide-black/[0.04] w-full ${className}`} role="status" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => <Row key={i} i={i} />)}
    </div>
  );
}

/** The whole Clara frame in grey, shown while a site is being opened. */
export function ShellSkeleton() {
  return (
    <div className="h-screen clara-canvas-bg lg:pl-[104px] flex flex-col" style={{ height: '100dvh' }} role="status" aria-label="Loading Clara" data-testid="shell-skeleton">
      <div className="hidden lg:flex fixed left-6 top-6 bottom-6 w-16 rounded-[32px] bg-white/70 clara-soft flex-col items-center gap-4 py-5">
        {Array.from({ length: 9 }).map((_, i) => <Bone key={i} className={`rounded-full ${i === 0 ? 'w-10 h-10' : 'w-6 h-6'}`} />)}
      </div>
      <div className="h-20 shrink-0 max-w-[1400px] w-full mx-auto px-6 flex items-center gap-3">
        <Bone className="w-7 h-7 rounded-lg" />
        <Bone className="w-24 h-4 rounded-full" />
        <span className="flex-1" />
        <Bone className="w-20 h-10 rounded-full" />
        <Bone className="w-10 h-10 rounded-full" />
        <Bone className="w-10 h-10 rounded-full" />
      </div>
      <div className="flex-1 min-h-0 px-3 pb-3">
        <div className="h-full px-3 pt-2 sm:px-5 overflow-hidden">
          <LoadingSkeleton variant="page" rows={5} />
        </div>
      </div>
    </div>
  );
}
