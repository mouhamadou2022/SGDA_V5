import { cn } from "@/lib/utils"

function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn("animate-pulse rounded-md bg-muted", className)}
      {...props}
    />
  )
}

interface SkeletonTableProps {
  rows?: number
  columns?: number
  className?: string
}

/** Silhouette de tableau (purement décorative — porter le libellé hors de ce composant). */
function SkeletonTable({ rows = 5, columns = 4, className }: SkeletonTableProps) {
  return (
    <div aria-hidden="true" className={cn("space-y-2.5", className)}>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex items-center gap-3">
          {Array.from({ length: columns }).map((_, c) => (
            <Skeleton
              key={c}
              className={cn("h-4 flex-1", c === 0 && "max-w-[28%]", r === 0 && "opacity-70")}
            />
          ))}
        </div>
      ))}
    </div>
  )
}

interface ModuleSkeletonProps {
  /** Libellé lu par les lecteurs d'écran pendant le chargement. */
  label?: string
  className?: string
}

/** Squelette générique d'écran pendant le chargement d'un module ou d'une page. */
function ModuleSkeleton({ label = "Chargement en cours…", className }: ModuleSkeletonProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn("min-h-screen bg-background p-6 space-y-6", className)}
    >
      <span className="sr-only">{label}</span>
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-6 w-56" />
          <Skeleton className="h-3.5 w-80 max-w-full" />
        </div>
        <Skeleton className="h-9 w-32 rounded-lg" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[0, 1, 2].map((i) => (
          <div key={i} className="rounded-xl border border-border bg-card p-4 space-y-3">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-7 w-16" />
            <Skeleton className="h-2 w-full" />
          </div>
        ))}
      </div>
      <div className="rounded-xl border border-border bg-card p-4 space-y-4">
        <Skeleton className="h-4 w-40" />
        <SkeletonTable rows={6} columns={5} />
      </div>
    </div>
  )
}

export { Skeleton, SkeletonTable, ModuleSkeleton }
