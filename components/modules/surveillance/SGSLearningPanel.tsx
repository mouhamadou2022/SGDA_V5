'use client';


import { AerorisqMark } from '@/components/ui/AerorisqMark'
import React, { useState, useMemo } from 'react';
import { ChevronDown, ChevronRight, AlertTriangle, TrendingUp } from 'lucide-react'
import { Card } from '@/components/ui/card';
import { useAppStore } from '@/lib/store';
import { getSGSMemoryStats, getSGSProblematicElements } from '@/lib/sgsMemory';

interface Props {
  aerodromeId: string;
}

export function SGSLearningPanel({ aerodromeId }: Props) {
  const [expanded, setExpanded] = useState(false);

  // Abonnement réactif : le panneau se met à jour quand l'inspecteur corrige
  // un niveau PAOE pendant la session (sgsMemoryRecords change → re-render).
  const sgsMemoryRecords = useAppStore(s => s.sgsMemoryRecords);

  const stats = useMemo(() => getSGSMemoryStats(aerodromeId), [sgsMemoryRecords, aerodromeId]);
  const problematiques = useMemo(
    () => getSGSProblematicElements(aerodromeId, 30).slice(0, 5),
    [sgsMemoryRecords, aerodromeId]
  );

  if (stats.total_corrections === 0) return null;

  return (
    <Card variant="level" levelColor="primary" className="overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center justify-between p-3 hover:bg-black/5 transition-colors"
      >
        <div className="flex items-center gap-2">
          <AerorisqMark className="w-4 h-4 text-brand" />
          <span className="text-sm font-semibold">Apprentissage SGS</span>
          <span className="badge bg-brand-soft text-brand border-brand/20 text-[11px]">
            {stats.total_corrections} correction{stats.total_corrections > 1 ? 's' : ''}
          </span>
          <span className={`badge text-[11px] ${stats.confiance_moyenne >= 70 ? 'bg-success/10 text-success border-success/20' : stats.confiance_moyenne >= 50 ? 'bg-warning/10 text-warning border-warning/20' : 'bg-danger/10 text-danger border-danger/20'}`}>
            Confiance {stats.confiance_moyenne}%
          </span>
          {stats.items_problematiques > 0 && (
            <span className="badge bg-danger/10 text-danger border-danger/20 text-[11px] flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" /> {stats.items_problematiques} élément{stats.items_problematiques > 1 ? 's' : ''} problématique{stats.items_problematiques > 1 ? 's' : ''}
            </span>
          )}
        </div>
        {expanded ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
      </button>

      {expanded && (
        <div className="px-3 pb-3 space-y-3 border-t border-brand/20 pt-2">
          {/* Stats clés */}
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-brand-soft rounded-lg p-2 text-center">
              <p className="text-lg font-bold text-brand">{stats.confiance_moyenne}%</p>
              <p className="text-[11px] text-brand">Confiance moyenne</p>
            </div>
            <div className="bg-brand-soft rounded-lg p-2 text-center">
              <p className="text-lg font-bold text-brand">{stats.total_corrections}</p>
              <p className="text-[11px] text-brand">Corrections PAOE</p>
            </div>
            <div className="bg-warning-soft rounded-lg p-2 text-center">
              <p className="text-lg font-bold text-warning">{stats.items_problematiques}</p>
              <p className="text-[11px] text-warning">Éléments problématiques</p>
            </div>
          </div>

          {/* Éléments problématiques */}
          {problematiques.length > 0 && (
            <div>
              <p className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1 mb-1.5">
                <AlertTriangle className="w-3 h-3" /> Éléments à surveiller (taux d'erreur &gt; 30%)
              </p>
              <div className="space-y-1">
                {problematiques.map(p => (
                  <div key={p.element_id} className="flex items-center justify-between px-2 py-1 rounded bg-danger/5 text-[11px]">
                    <span className="font-mono text-danger/70">{p.element_id}</span>
                    <span className="flex-1 mx-2 text-right text-muted-foreground">{p.corrections} correction{p.corrections > 1 ? 's' : ''}</span>
                    <span className="badge bg-danger/10 text-danger border-danger/20 text-[11px]">{p.taux_erreur}% erreurs</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="text-[11px] text-muted-foreground italic">
            <TrendingUp className="w-3 h-3 inline mr-1" />
            Les corrections des inspecteurs sur les niveaux PAOE améliorent progressivement les suggestions AERORISQ.
          </p>
        </div>
      )}
    </Card>
  );
}
