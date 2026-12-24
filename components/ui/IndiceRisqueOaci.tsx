// components/ui/IndiceRisqueOaci.tsx
// Pastille de l'indice de risque OACI (ex. 1A, 2C, 3C) affichée à côté du
// niveau de risque. La couleur reprend exactement celle du badge de niveau
// (styleNiveauRisque) pour garantir la cohérence visuelle.
'use client';

import { getRiskLevelFromCell } from '@/lib/risque/matrix';
import { styleNiveauRisque } from '@/lib/risque/couleurs';

export function IndiceRisqueOaci({
  cellule,
  niveau,
  className = '',
}: {
  cellule?: string | null;
  /** Niveau de risque affiché à côté : prioritaire pour la couleur. */
  niveau?: string | null;
  className?: string;
}) {
  const code = String(cellule || '').trim().toUpperCase();
  if (!/^[1-5][A-E]$/.test(code)) return null;
  const niveauCouleur = styleNiveauRisque(niveau || getRiskLevelFromCell(code));
  const variant = niveauCouleur?.variant || 'neutral';
  return (
    <span
      className={`badge ${variant} font-mono text-[11px] ${className}`.trim()}
      title={`Indice de risque OACI : ${code}`}
      data-indice-oaci={code}
    >
      {code}
    </span>
  );
}

export default IndiceRisqueOaci;
