const outline = 'animate-pulse motion-reduce:animate-none rounded-lg border-2 border-[#111111]/15';

export function Skeleton({ label, variant = 'rows' }: {label: string; variant?: 'rows' | 'cards' | 'inline'}) {
  if (variant === 'inline') return <span role="status" aria-label={label} className={outline + ' inline-block bg-raised h-4 w-24 align-middle'}/>;
  const cards = variant === 'cards';
  return <div role="status" aria-label={label} className={cards ? 'grid gap-4 sm:grid-cols-2 lg:grid-cols-4' : 'space-y-2 p-3'}>
    {Array.from({length: cards ? 8 : 3}, (_, i) =>
      <div key={i} className={outline + ' bg-surface' + (cards ? ' h-32 space-y-4 p-4' : ' flex h-10 items-center gap-5 px-3')}>
        <div className="h-2 w-1/6 rounded border border-[#111111]/15 bg-raised"/>
        <div className="h-3 w-1/2 rounded border border-[#111111]/15 bg-raised"/>
        <div className="h-2 w-1/4 rounded border border-[#111111]/15 bg-raised"/>
      </div>)}
  </div>;
}
