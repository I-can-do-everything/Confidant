import { Skeleton } from './ui';

/** Same footprint as the dashboard, shown while its chart code loads, so nothing jumps when it arrives. */
export function DashboardSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true">
      <Skeleton className="h-9 w-80 max-w-full" label="Loading the overview" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className={`h-[98px] ${i === 4 ? 'col-span-2 lg:col-span-1' : ''}`} />
        ))}
      </div>
      <Skeleton className="h-[392px]" />
      <div className="grid gap-5 xl:grid-cols-5">
        <Skeleton className="h-96 xl:col-span-3" />
        <Skeleton className="h-96 xl:col-span-2" />
      </div>
    </div>
  );
}
