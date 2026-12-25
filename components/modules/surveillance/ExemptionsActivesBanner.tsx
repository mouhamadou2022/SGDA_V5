// components/modules/surveillance/ExemptionsActivesBanner.tsx
// Bandeau partagé de présentation des exemptions actives d'un aérodrome dans
// les checklists (standard, suivi des écarts, PAC). Affiche la référence, les
// domaines concernés, la description et les mesures d'atténuation associées.
'use client';

import { AlertTriangle, Shield } from 'lucide-react';
import type { Exemption } from '@/lib/store';
import { formatDateCourte } from '@/lib/utils';

export function ExemptionsActivesBanner({
  exemptions,
  className = '',
}: {
  exemptions: readonly Exemption[];
  className?: string;
}) {
  if (!exemptions || exemptions.length === 0) return null;

  return (
    <div className={`rounded-xl border border-border bg-card p-3 flex gap-2 ${className}`} role="status">
      <Shield className="w-4 h-4 mt-0.5 flex-shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-sm text-foreground">
          Exemptions actives ({exemptions.length})
        </p>
        <ul className="mt-2 space-y-3">
          {exemptions.map(e => {
            const mesures = e.mesures || [];
            const echeance = e.date_fin || e.date_fin_prevue;
            return (
              <li key={e.id} className="border-l-2 border-border pl-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold text-sm text-foreground">{e.reference}</span>
                  {(e.domaines_concerne || []).map(d => (
                    <span key={d} className="badge outline text-[10px]">{d}</span>
                  ))}
                  {echeance && (
                    <span className="text-[11px] text-foreground/70">
                      échéance : {formatDateCourte(echeance)}
                    </span>
                  )}
                </div>
                {e.description && (
                  <p className="text-xs text-foreground mt-0.5 whitespace-pre-wrap">{e.description}</p>
                )}
                {mesures.length > 0 ? (
                  <div className="mt-1">
                    <p className="text-[11px] font-semibold text-foreground/80">Mesures d'atténuation ({mesures.length})</p>
                    <ul className="mt-0.5 space-y-0.5">
                      {mesures.map(m => (
                        <li key={m.id} className="text-xs text-foreground flex flex-wrap items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/50 flex-shrink-0" aria-hidden="true" />
                          <span>{m.description}</span>
                          {m.responsable && <span className="text-foreground/70">— {m.responsable}</span>}
                          {m.date_fin_prevue && (
                            <span className="text-[11px] text-foreground/70">(échéance : {formatDateCourte(m.date_fin_prevue)})</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="text-[11px] text-foreground/70 mt-1 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                    Aucune mesure d'atténuation saisie.
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

export default ExemptionsActivesBanner;
