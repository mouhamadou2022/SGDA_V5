// components/providers/GlobalOptimizer.tsx
'use client';

import { useEffect } from 'react';
import { PerformanceProvider } from '@/lib/performance/globalOptimizer';
import { Skeleton } from '@/components/ui/skeleton';
import { useAppStore } from '@/lib/store';
import { Toaster } from '@/components/ui/Toaster';
import { SessionBootstrap } from './SessionBootstrap';

// Composant qui optimise globalement les événements DOM
function GlobalEventOptimizer() {
  useEffect(() => {
    // Optimiser les événements de scroll
    const passiveHandler = { passive: true };
    
    // Appliquer passive event listeners pour améliorer le scroll
    window.addEventListener('scroll', () => {}, passiveHandler);
    window.addEventListener('wheel', () => {}, passiveHandler);
    window.addEventListener('touchmove', () => {}, passiveHandler);
    
    return () => {
      window.removeEventListener('scroll', () => {});
      window.removeEventListener('wheel', () => {});
      window.removeEventListener('touchmove', () => {});
    };
  }, []);
  
  return null;
}

function HydrationGate({ children }: { children: React.ReactNode }) {
  const hydrated = useAppStore((s) => s._hydrated)

  if (!hydrated) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex items-center justify-center min-h-screen bg-background p-6"
      >
        <span className="sr-only">Chargement de l'application…</span>
        <div className="w-full max-w-5xl space-y-4" aria-hidden="true">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-4 w-72 max-w-full" />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4">
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
          </div>
          <Skeleton className="h-64 rounded-xl" />
        </div>
      </div>
    )
  }

  return <>{children}</>
}

export function GlobalOptimizer({ children }: { children: React.ReactNode }) {
  return (
    <PerformanceProvider>
      <GlobalEventOptimizer />
      <SessionBootstrap />
      <HydrationGate>
        {children}
      </HydrationGate>
      <Toaster />
    </PerformanceProvider>
  );
}