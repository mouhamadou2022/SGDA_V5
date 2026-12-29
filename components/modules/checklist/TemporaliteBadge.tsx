// components/modules/checklist/TemporaliteBadge.tsx
// Affichage discret de la temporalité réglementaire d'un item de checklist :
// fenêtre d'applicabilité et alerte (échéance proche, version alternative,
// disposition non applicable à la date de la surveillance).

import { AlertTriangle } from 'lucide-react'

interface ChampsTemporels {
  applicable_du?: string
  applicable_au?: string
  statut_temporal?: 'en_vigueur' | 'a_venir' | 'perimee' | 'inconnu'
  alerte_temporalite?: 'aucune' | 'echeance_proche' | 'version_alternative' | 'non_applicable'
  message_temporalite?: string
  reference_alternative?: string
  jours_avant_echeance?: number
  date_reference_temporalite?: string
}

function dateCourte(iso?: string): string {
  if (!iso) return ''
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!m) return iso
  return `${m[3]}/${m[2]}/${m[1]}`
}

function libelleFenetre(item: ChampsTemporels): string {
  if (item.applicable_du && item.applicable_au) {
    return `Du ${dateCourte(item.applicable_du)} au ${dateCourte(item.applicable_au)}`
  }
  if (item.applicable_au) return `Jusqu'au ${dateCourte(item.applicable_au)}`
  if (item.applicable_du) return `Dès le ${dateCourte(item.applicable_du)}`
  return ''
}

export function TemporaliteBadge({ item }: { item: ChampsTemporels }) {
  const fenetre = libelleFenetre(item)
  const alerte = item.alerte_temporalite
  const active = !!alerte && alerte !== 'aucune'
  if (!fenetre && !active) return null

  let libelleAlerte = ''
  let classesAlerte = 'text-warning bg-warning/10'
  if (alerte === 'echeance_proche') {
    libelleAlerte = item.jours_avant_echeance !== undefined
      ? `Échéance ${item.jours_avant_echeance} j`
      : 'Échéance proche'
    classesAlerte = 'text-warning bg-warning/10'
  } else if (alerte === 'version_alternative') {
    libelleAlerte = item.reference_alternative
      ? `Voir ${item.reference_alternative}`
      : 'Version alternative'
    classesAlerte = 'text-brand bg-brand/10'
  } else if (alerte === 'non_applicable') {
    libelleAlerte = 'Non applicable'
    classesAlerte = 'text-danger bg-danger/10'
  }

  const titre = item.message_temporalite
    || [fenetre, item.date_reference_temporalite ? `Réf. ${dateCourte(item.date_reference_temporalite)}` : '']
      .filter(Boolean)
      .join(' — ')

  return (
    <div className="mt-1 space-y-0.5">
      {fenetre && (
        <p className="text-[10px] leading-tight text-muted-foreground" title={titre}>
          {fenetre}
        </p>
      )}
      {active && libelleAlerte && (
        <span
          className={`inline-flex items-center gap-1 rounded px-1 py-0.5 text-[10px] font-semibold leading-tight ${classesAlerte}`}
          title={titre}
        >
          <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
          <span className="break-words">{libelleAlerte}</span>
        </span>
      )}
    </div>
  )
}
