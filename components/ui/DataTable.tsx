import React from 'react'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'
import { Card, type CardProps } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

export interface Column<T> {
  key: string
  header: string
  render: (item: T) => React.ReactNode
  className?: string
  headerClassName?: string
}

export interface DataTableProps<T> {
  data: T[]
  columns: Column<T>[]
  keyExtractor: (item: T) => string | number
  loading?: boolean
  onRowClick?: (item: T) => void
  emptyState?: {
    icon?: React.ElementType
    title: string
    description?: string
  }
  pagination?: {
    total: number
    current: number
    pageSize: number
    onPageChange: (page: number) => void
  }
  cardProps?: Omit<CardProps, 'children' | 'variant'>
  headerClassName?: string
  className?: string
  /** Libellé accessible du tableau (lecteurs d'écran). */
  ariaLabel?: string
}

export function DataTable<T extends Record<string, any>>({
  data,
  columns,
  keyExtractor,
  loading,
  onRowClick,
  emptyState,
  pagination,
  cardProps,
  headerClassName,
  className,
  ariaLabel,
}: DataTableProps<T>) {
  const totalPages = pagination ? Math.ceil(pagination.total / pagination.pageSize) : 0
  const tableLabel = ariaLabel ?? cardProps?.title ?? cardProps?.heading

  const renderBody = () => {
    if (loading) {
      return Array.from({ length: 5 }).map((_, r) => (
        <TableRow key={`skeleton-${r}`} className="hover:bg-transparent">
          {columns.map((col, c) => (
            <TableCell key={col.key}>
              {r === 0 && c === 0 && (
                <span role="status" className="sr-only">Chargement…</span>
              )}
              <Skeleton className={cn('h-4', c === 0 ? 'w-3/4' : 'w-1/2')} />
            </TableCell>
          ))}
        </TableRow>
      ))
    }

    if (data.length === 0) {
      const EmptyIcon = emptyState?.icon
      return (
        <TableRow>
          <TableCell colSpan={columns.length} className="text-center py-12">
            <div className="flex flex-col items-center gap-2">
              {EmptyIcon && <EmptyIcon className="w-10 h-10 text-muted-foreground/30" />}
              <span className="text-sm font-medium text-foreground/80">{emptyState?.title || 'Aucune donnée'}</span>
              {emptyState?.description && (
                <span className="text-xs text-muted-foreground">{emptyState.description}</span>
              )}
            </div>
          </TableCell>
        </TableRow>
      )
    }

    return data.map((item) => (
      <TableRow
        key={keyExtractor(item)}
        className={cn(onRowClick && 'cursor-pointer data-table-row-clickable')}
        onClick={() => onRowClick?.(item)}
        onKeyDown={
          onRowClick
            ? (e) => {
                if (e.target !== e.currentTarget) return
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onRowClick(item)
                }
              }
            : undefined
        }
        tabIndex={onRowClick ? 0 : undefined}
      >
        {columns.map((col) => (
          <TableCell key={col.key} className={col.className}>
            {col.render(item)}
          </TableCell>
        ))}
      </TableRow>
    ))
  }

  return (
    <Card variant="glass" {...cardProps} className={cn(cardProps?.className, className)}>
      <Table
        aria-label={typeof tableLabel === 'string' ? tableLabel : undefined}
        aria-busy={loading || undefined}
        containerClassName="data-table-scroll"
      >
        <TableHeader className={headerClassName}>
          <TableRow>
            {columns.map((col) => (
              <TableHead key={col.key} className={cn('text-xs uppercase tracking-wider font-semibold', col.headerClassName)}>
                {col.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>{renderBody()}</TableBody>
      </Table>

      {pagination && totalPages > 1 && (
        <nav aria-label="Pagination" className="flex items-center justify-between px-4 py-3 border-t border-border">
          <span className="text-xs text-muted-foreground" aria-live="polite">
            {pagination.total} résultat{pagination.total !== 1 ? 's' : ''}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Page précédente"
              className="px-2.5 py-1 text-xs rounded-md border border-border hover:bg-muted disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              disabled={pagination.current <= 1}
              onClick={() => pagination.onPageChange(pagination.current - 1)}
            >
              ←
            </button>
            {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => {
              const start = Math.max(1, pagination.current - 2)
              const page = start + i
              if (page > totalPages) return null
              return (
                <button
                  type="button"
                  key={page}
                  aria-label={`Page ${page}`}
                  aria-current={page === pagination.current ? 'page' : undefined}
                  className={cn(
                    'px-2.5 py-1 text-xs rounded-md border transition-colors',
                    page === pagination.current
                      ? 'border-brand bg-brand-soft text-brand font-semibold'
                      : 'border-border hover:bg-muted'
                  )}
                  onClick={() => pagination.onPageChange(page)}
                >
                  {page}
                </button>
              )
            })}
            <button
              type="button"
              aria-label="Page suivante"
              className="px-2.5 py-1 text-xs rounded-md border border-border hover:bg-muted disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              disabled={pagination.current >= totalPages}
              onClick={() => pagination.onPageChange(pagination.current + 1)}
            >
              →
            </button>
          </div>
        </nav>
      )}
    </Card>
  )
}
