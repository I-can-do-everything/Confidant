import { Skeleton } from './ui';

/** Same footprint as the overview, shown while its chart code loads, so nothing jumps when it arrives. */
export function DashboardSkeleton() {
  return (
    <div aria-busy="true" className="grid gap-x-[4.5rem] gap-y-16 xl:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="min-w-0">
        <Skeleton className="sr-only" label="Loading the overview" />
        <div className="grid grid-cols-1 gap-y-6 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className={`sm:pr-6 ${i ? 'sm:border-l sm:border-rule sm:pl-6' : ''}`}>
              <Skeleton className="h-4 w-24" />
              <Skeleton className="mt-3 h-12 w-40 max-w-full" />
              <Skeleton className="mt-2 h-4 w-32" />
            </div>
          ))}
        </div>
        <Skeleton className="mt-14 h-6 w-48" />
        <Skeleton className="mt-8 h-72" />
      </div>
      <div className="min-w-0">
        <Skeleton className="h-6 w-32" />
        <div className="mt-3 border-t border-rule">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="border-b border-rule py-4">
              <Skeleton className="h-4 w-48 max-w-full" />
              <Skeleton className="mt-2 h-3 w-36" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
