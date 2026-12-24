// components/ui/IndiceRisqueOaci.tsx
// Pastille de l'indice de risque OACI (ex. 1A, 2C, 3C) affichée à côté du
// niveau de risque (faible, moyen, élevé, critique) dans les checklists.
'use client';

import { getCellColor } from '@/lib/risque';

export function IndiceRisqueOaci({
  cellule,
  className = '',
}: {
  cellule?: string | null;
  className?: string;
}) {
  const code = String(cellule || '').trim().toUpperCase();
  if (!/^[1-5][A-E]$/.test(code)) return null;
  return (
    <span
      className={`inline-flex items-center justify-center rounded px-1.5 py-0.5 text-[11px] font-bold font-mono border ${getCellColor(code)} ${className}`.trim()}
      title={`Indice de risque OACI : ${code}`}
      data-indice-oaci={code}
    >
      {code}
    </span>
  );
}

export default IndiceRisqueOaci;
