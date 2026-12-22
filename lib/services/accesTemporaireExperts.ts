// lib/services/accesTemporaireExperts.ts
// Clôture des accès temporaires des experts externes à la signature du rapport
// final : met à jour le dossier de certification (statut des accès) et révoque
// côté serveur les codes d'accès + comptes temporaires correspondants.

import { authFetch } from '@/lib/api/authFetch'
import {
  expertsExternesDepuisPhases,
  trouverCertificationSurveillance,
} from '@/lib/certification/expertsExternes'
import { cloreAccesTemporairesExperts } from '@/lib/certification/accesTemporaireExperts'
import {
  normaliserGroupes,
  synchroniserExpertsDansGroupes,
} from '@/lib/certification/groupesVerification'

export async function revoquerAccesExpertsPourSurveillance(args: {
  surveillance: { id?: string; planning_id?: string } | null | undefined
  certifications: readonly any[] | null | undefined
  updateCertification: (id: string, data: Partial<any>) => void
  maintenant?: string
}): Promise<number> {
  const { surveillance, certifications, updateCertification, maintenant } = args
  const cert = trouverCertificationSurveillance(surveillance, certifications)
  if (!cert) return 0

  const experts = expertsExternesDepuisPhases(cert.phases_data)
  if (experts.length === 0) return 0

  const { experts: expertsMaj, revoques } = cloreAccesTemporairesExperts(experts, {
    maintenant,
    surveillanceId: surveillance?.id,
    motif: 'Rapport final signé',
  })
  if (revoques.length === 0) return 0

  const p3 = ((cert.phases_data as Record<string, any> | undefined)?.phase3 || {}) as Record<string, any>
  const groupes = synchroniserExpertsDansGroupes(normaliserGroupes(p3.groupes), expertsMaj)
  updateCertification(cert.id, {
    phases_data: {
      ...cert.phases_data,
      phase3: {
        ...p3,
        experts_externes: expertsMaj,
        groupes,
      },
    },
  })

  try {
    const res = await authFetch('/api/auth/revoke-expert-access', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        acces: revoques.map(r => ({
          expert_id: r.expert_id,
          email: r.email,
          surveillance_id: r.surveillance_id,
          certification_id: r.certification_id,
        })),
      }),
    })
    if (!res.ok) {
      console.warn('[acces-experts] Révocation serveur refusée:', res.status)
    }
  } catch (err) {
    console.warn('[acces-experts] Révocation serveur indisponible:', err)
  }

  return revoques.length
}
