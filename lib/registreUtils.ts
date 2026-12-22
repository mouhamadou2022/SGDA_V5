// lib/registreUtils.ts
import type { RegistreEntry, CertificationMetadata, HomologationMetadata } from './store'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Une référence purement technique (UUID) ne doit jamais être affichée au registre. */
export function estReferenceTechnique(reference?: string | null): boolean {
  return !!reference && UUID_RE.test(reference.trim())
}

const TYPES_SURVEILLANCE_COURTS: Record<string, string> = {
  programmee: 'PER',
  periodique: 'PER',
  surveillance_periodique: 'PER',
  inopinee: 'INO',
  inopine: 'INO',
  surveillance_inopinee: 'INO',
  speciale: 'SPE',
  suivi_ecarts: 'SUI',
  mise_oeuvre_pac: 'PAC',
  certification: 'CERT',
  homologation: 'HOMO',
  audit_complet: 'AUD',
  urgence: 'URG',
  maintien: 'MAI',
  maintien_securite: 'MAI',
}

/**
 * Référence lisible et stable pour une surveillance au registre :
 * `SURV-<OACI>-<année>-<type>-<séquence>` (jamais l'UUID technique).
 */
export function referenceSurveillanceRegistre(
  surveillance: any,
  aerodrome?: any,
  entries: ReadonlyArray<{ reference?: string | null }> = [],
): string {
  const code = String(aerodrome?.code_oaci || 'XXXX').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'XXXX'
  const dateRef = surveillance?.date_debut || surveillance?.created_at || new Date().toISOString()
  const d = new Date(dateRef)
  const annee = Number.isNaN(d.getTime()) ? new Date().getFullYear() : d.getFullYear()
  const typeBrut = String(surveillance?.type || 'surveillance').toLowerCase()
  const typeCourt = TYPES_SURVEILLANCE_COURTS[typeBrut] || typeBrut.replace(/[^a-z0-9]+/gi, '').slice(0, 4).toUpperCase() || 'SURV'
  const tete = `SURV-${code}-${annee}-${typeCourt}-`
  let max = 0
  for (const e of entries || []) {
    const ref = String(e?.reference || '')
    if (ref.startsWith(tete)) {
      const n = parseInt(ref.slice(tete.length), 10)
      if (Number.isFinite(n) && n > max) max = n
    }
  }
  const existante = (entries || []).some(e => e?.reference === `${tete}${String(Math.max(1, max || 0)).padStart(2, '0')}`)
  const suivant = existante ? max + 1 : Math.max(1, max + 1)
  return `${tete}${String(suivant).padStart(2, '0')}`
}

export const registreUtils = {
  genererReference(type: string, annee: number, compteur: number): string {
    const prefix = type.substring(0, 3).toUpperCase()
    return `REG-${prefix}-${annee}-${String(compteur).padStart(4, '0')}`
  },
  /**
   * Prochain compteur par max+1 sur (type, année) — jamais length+1 (une
   * suppression ou 2 utilisateurs simultanés dupliquaient la référence).
   * Pur et testé. La contrainte UNIQUE SQL garde-fou en dernier ressort.
   */
  prochainCompteurRegistre(
    entries: Array<{ reference?: string }>,
    type: string,
    annee: number,
  ): number {
    const tete = `REG-${type.substring(0, 3).toUpperCase()}-${annee}-`
    let max = 0
    for (const e of entries || []) {
      const ref = e.reference || ''
      if (ref.startsWith(tete)) {
        const n = parseInt(ref.slice(tete.length), 10)
        if (Number.isFinite(n) && n > max) max = n
      }
    }
    return max + 1
  },

  toRegistreEntryFromCertification(certification: any, aerodrome?: any): Omit<RegistreEntry, 'id' | 'created_at' | 'timeline'> {
    const fichiers: { nom: string; url: string }[] = []
    const phasesData = certification.phases_data || {}
    const p4 = phasesData.phase4 || {}
    const p5 = phasesData.phase5 || {}
    for (const key of ['phase1', 'phase2', 'phase3', 'phase4', 'phase5']) {
      const phase = phasesData[key]
      if (phase?.inspecteur_fichiers) {
        phase.inspecteur_fichiers.forEach((f: any) => {
          fichiers.push({ nom: f.nom, url: f.url })
        })
      }
    }
    const numeroCertificat = p4.numero_certificat || certification.numero_cert || ''
    const dateDelivrance = p4.date_delivrance || certification.date_delivrance || ''
    if (p4.certificat_url) {
      fichiers.push({ nom: `certificat_${(numeroCertificat || certification.reference || 'certification').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`, url: p4.certificat_url })
    }
    if (certification.lettre_signee_url) {
      fichiers.push({ nom: 'lettre_transmission.pdf', url: certification.lettre_signee_url })
    }
    const statutOfficiel: CertificationMetadata['statut_officiel'] =
      certification.statut_global === 'certifie' ? 'certifie'
        : certification.statut_global === 'archive' ? 'certifie'
          : certification.statut_global === 'suspendu' ? 'suspendu'
            : certification.statut_global === 'expire' ? 'revoque'
              : 'en_cours'
    const metadata: CertificationMetadata = {
      ...(numeroCertificat ? { numero_certificat: numeroCertificat } : {}),
      ...(dateDelivrance ? { date_delivrance: dateDelivrance } : {}),
      ...(p4.date_expiration || certification.date_expiration
        ? { duree: Math.round((new Date(p4.date_expiration || certification.date_expiration).getTime() - new Date(dateDelivrance || certification.created_at).getTime()) / 31536000000) }
        : {}),
      statut_officiel: statutOfficiel,
      ...(p5.reference_aip ? { reference_aip: p5.reference_aip } : {}),
      ...(p4.limitations || p4.conditions_exploitation ? { restriction: p4.limitations || p4.conditions_exploitation } : {}),
    }
    return {
      type: 'certification',
      reference: certification.reference || numeroCertificat || '',
      titre: `Certification ${aerodrome?.code_oaci || ''} — ${numeroCertificat || certification.reference || ''}`.trim(),
      description: `Certification ${certification.statut_global} — Phase ${certification.phase_active}/5${numeroCertificat ? ` — Certificat ${numeroCertificat}` : ''}`,
      date_entree: dateDelivrance || p4.date_signature || certification.date_delivrance || certification.created_at || new Date().toISOString(),
      aerodrome_id: certification.aerodrome_id,
      fichiers,
      statut: certification.statut_global === 'certifie' || certification.statut_global === 'archive' ? 'valide' : 'archive',
      auto_generated: true,
      source_id: certification.id,
      source_type: 'certification',
      metadata,
      created_by: certification.created_by || '',
    }
  },

  /**
   * Convertit une homologation en RegistreEntry (nouveau store)
   */
  toRegistreEntryFromHomologation(homologation: any, aerodrome?: any): Omit<RegistreEntry, 'id' | 'created_at' | 'timeline'> {
    const fichiers: { nom: string; url: string }[] = []
    const phasesData = homologation.phases_data || {}
    const p3 = phasesData.phase3 || {}
    for (const key of ['phase1', 'phase2', 'phase3']) {
      const phase = phasesData[key]
      if (phase?.inspecteur_fichiers) {
        phase.inspecteur_fichiers.forEach((f: any) => {
          fichiers.push({ nom: f.nom, url: f.url })
        })
      }
    }
    const numeroDecision = p3.numero_decision || homologation.numero_decision || ''
    const dateDelivrance = p3.date_delivrance || homologation.date_delivrance || ''
    if (p3.decision_url) {
      fichiers.push({ nom: `decision_${(numeroDecision || homologation.reference || 'homologation').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`, url: p3.decision_url })
    }
    const statutOfficiel: HomologationMetadata['statut_officiel'] =
      homologation.statut_global === 'homologue' ? 'homologue'
        : homologation.statut_global === 'archive' ? 'homologue'
          : homologation.statut_global === 'suspendu' ? 'suspendu'
            : homologation.statut_global === 'expire' ? 'revoque'
              : 'en_cours'
    const metadata: HomologationMetadata = {
      ...(numeroDecision ? { numero_decision: numeroDecision } : {}),
      ...(dateDelivrance ? { date_delivrance: dateDelivrance } : {}),
      statut_officiel: statutOfficiel,
      ...(homologation.date_expiration
        ? { duree: Math.round((new Date(homologation.date_expiration).getTime() - new Date(dateDelivrance || homologation.created_at).getTime()) / 31536000000) }
        : {}),
      ...(p3.conditions_exploitation || homologation.conditions_exploitation ? { restriction: p3.conditions_exploitation || homologation.conditions_exploitation } : {}),
    }
    return {
      type: 'homologation',
      reference: homologation.reference || numeroDecision || '',
      titre: `Homologation ${aerodrome?.code_oaci || ''} — ${numeroDecision || homologation.reference || ''}`.trim(),
      description: `Homologation ${homologation.statut_global} — Phase ${homologation.phase_active}/3${numeroDecision ? ` — Décision ${numeroDecision}` : ''}`,
      date_entree: dateDelivrance || homologation.date_delivrance || homologation.created_at || new Date().toISOString(),
      aerodrome_id: homologation.aerodrome_id,
      fichiers,
      statut: homologation.statut_global === 'homologue' || homologation.statut_global === 'archive' ? 'valide' : 'archive',
      auto_generated: true,
      source_id: homologation.id,
      source_type: 'homologation',
      metadata,
      created_by: homologation.created_by || '',
    }
  },



  /**
   * Convertit un dossier archivé en RegistreEntry (nouveau store)
   * avec timeline complète et tous les fichiers
   */
  toRegistreEntryFromDossier(dossier: any, aerodrome?: any): Omit<RegistreEntry, 'id' | 'created_at'> {
    const fichiers: { nom: string; url: string }[] = []
    const fichiersSource = dossier.fichiers || []
    fichiersSource.forEach((f: any) => {
      fichiers.push({ nom: f.nom, url: f.url })
    })

    const assignments = dossier.assignments || []
    const timeline: RegistreEntry['timeline'] = []

    // Étape globale : création du dossier
    if (dossier.created_at) {
      timeline.push({
        id: crypto.randomUUID(),
        etape: 'Création du dossier',
        date: dossier.created_at,
        acteur: dossier.created_by || 'Système',
        acteur_role: 'chef',
        details: `Dossier ${dossier.reference} créé`,
      })
    }

    // Parcourir chaque assignment pour construire la timeline
    assignments.forEach((a: any) => {
      ;(a.historique || []).forEach((h: any) => {
        timeline.push({
          id: crypto.randomUUID(),
          etape: h.action,
          date: h.date,
          acteur: a.inspecteur_nom,
          acteur_role: 'inspecteur',
          details: h.details,
        })
      })

      // Feedbacks
      ;(a.feedbacks || []).forEach((fb: any) => {
        timeline.push({
          id: crypto.randomUUID(),
          etape: `Feedback ${fb.role === 'chef' ? 'chef' : 'inspecteur'}: ${fb.type}`,
          date: fb.date,
          acteur: fb.auteur_nom,
          acteur_role: fb.role || 'inspecteur',
          details: fb.message,
        })
      })

      // Réassignation si existante
      if (a.reassigne_de) {
        timeline.push({
          id: crypto.randomUUID(),
          etape: 'Réassignation',
          date: a.reassigne_de.date,
          acteur: a.reassigne_de.from_inspecteur_nom,
          acteur_role: 'inspecteur',
          details: `Réassigné à ${a.inspecteur_nom} — Motif: ${a.reassigne_de.motif}`,
        })
      }

      // Collaborateurs
      ;(a.collaborateurs || []).forEach((c: any) => {
        timeline.push({
          id: crypto.randomUUID(),
          etape: 'Collaboration',
          date: c.date,
          acteur: c.inspecteur_nom,
          acteur_role: 'inspecteur',
          details: `Sollicité par ${a.inspecteur_nom} — ${c.motif}`,
        })
      })

      // Précharger les preuves comme fichiers de la timeline
      ;(a.preuves || []).forEach((p: any) => {
        fichiers.push({ nom: p.nom, url: p.url })
      })
    })

    // Étape finale : archivage
    if (dossier.archived_at) {
      timeline.push({
        id: crypto.randomUUID(),
        etape: 'Archivage',
        date: dossier.archived_at,
        acteur: 'Système',
        acteur_role: 'chef',
        details: 'Dossier archivé automatiquement',
      })
    }

    // Trier la timeline par date
    timeline.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())

    const inspecteursNoms = assignments.map((a: any) => a.inspecteur_nom).join(', ') || 'Non assigné'

    return {
      type: 'dossier',
      reference: dossier.reference,
      titre: `Dossier ${dossier.reference} — ${dossier.titre}`,
      description: `${dossier.categorie} — Traité par ${inspecteursNoms}${dossier.instructions ? ` — ${dossier.instructions}` : ''}`,
      date_entree: dossier.archived_at || dossier.updated_at || new Date().toISOString(),
      aerodrome_id: dossier.aerodrome_id,
      fichiers,
      timeline,
      statut: 'valide',
      auto_generated: true,
      source_id: dossier.id,
      source_type: 'dossier',
      created_by: dossier.created_by || '',
    }
  },

  /**
   * Convertit une surveillance en RegistreEntry (nouveau store)
   */
  toRegistreEntryFromSurveillance(
    surveillance: any,
    aerodrome?: any,
    entries: ReadonlyArray<{ reference?: string | null }> = [],
  ): Omit<RegistreEntry, 'id' | 'created_at'> {
    const fichiers: { nom: string; url: string }[] = []
    const rapportSigneUrl = surveillance.rapport_pdf_url || surveillance.rapport_fichier_url
    if (rapportSigneUrl) {
      fichiers.push({ nom: `rapport_signe_${surveillance.id}.pdf`, url: rapportSigneUrl })
    }
    if (surveillance.checklist_pdf_url) {
      fichiers.push({ nom: `checklist_signee_${surveillance.id}.pdf`, url: surveillance.checklist_pdf_url })
    }
    if (surveillance.lettre_signee_url) {
      fichiers.push({ nom: `lettre_${surveillance.id}.pdf`, url: surveillance.lettre_signee_url })
    }

    // Preuves des checklists (issues de checklist_hierarchy)
    if (surveillance.checklist_hierarchy) {
      const collectPreuves = (items: any[]): void => {
        for (const item of items) {
          if (item.fichiers?.length) {
            for (const f of item.fichiers) {
              fichiers.push({ nom: f.nom || 'preuve', url: f.url })
            }
          }
          if (item.items?.length) collectPreuves(item.items)
          if (item.sousDomaines?.length) {
            for (const sd of item.sousDomaines) {
              collectPreuves(sd.items || [])
              if (sd.sousSousDomaines?.length) {
                for (const ssd of sd.sousSousDomaines) {
                  collectPreuves(ssd.items || [])
                }
              }
            }
          }
        }
      }
      collectPreuves(surveillance.checklist_hierarchy)
    }

    // Preuves des écarts
    if (surveillance.ecarts?.length || surveillance.ecarts_ids?.length) {
      const ecarts = surveillance.ecarts || []
      for (const ecart of ecarts) {
        if (ecart.fichiers?.length) {
          for (const f of ecart.fichiers) {
            fichiers.push({ nom: f.nom || `ecart_${ecart.reference || ecart.id}`, url: f.url })
          }
        }
      }
    }

    // Preuves SGS (issues de sgs_evaluation_prepa)
    if (surveillance.sgs_evaluation_prepa?.composantes) {
      for (const comp of surveillance.sgs_evaluation_prepa.composantes) {
        for (const elem of comp.elements || []) {
          for (const q of elem.questions || []) {
            if (q.preuves?.length) {
              for (const p of q.preuves) {
                fichiers.push({ nom: p.nom || `sgs-${q.ref}`, url: p.url })
              }
            }
          }
        }
      }
    }

    const timeline: RegistreEntry['timeline'] = []
    if (surveillance.created_at) {
      timeline.push({
        id: crypto.randomUUID(), etape: 'Surveillance planifiée',
        date: surveillance.created_at, acteur: 'Système', acteur_role: 'systeme',
        details: `Surveillance ${(surveillance.type || '').replace(/_/g, ' ')} créée`,
      })
    }
    if (surveillance.date_debut) {
      timeline.push({
        id: crypto.randomUUID(), etape: 'Début de la surveillance',
        date: surveillance.date_debut, acteur: surveillance.chef_id || 'Inspecteur', acteur_role: 'inspecteur',
        details: 'Surveillance débutée sur le terrain',
      })
    }
    if (surveillance.signatures_checklist?.length) {
      const sig = surveillance.signatures_checklist[surveillance.signatures_checklist.length - 1]
      timeline.push({
        id: crypto.randomUUID(), etape: 'Checklists signées',
        date: sig.date || surveillance.updated_at, acteur: sig.nom || 'Inspecteur', acteur_role: 'inspecteur',
        details: `${surveillance.signatures_checklist.length} signature(s) sur les checklists`,
      })
    }
    if (surveillance.signatures_ecarts?.length) {
      const sig = surveillance.signatures_ecarts[surveillance.signatures_ecarts.length - 1]
      timeline.push({
        id: crypto.randomUUID(), etape: 'Écarts signés',
        date: sig.date || surveillance.updated_at, acteur: sig.nom || 'Inspecteur', acteur_role: 'inspecteur',
        details: 'Écarts de surveillance signés',
      })
    }
    // Preuves des checklists dans la timeline
    const checklistFichierCount = fichiers.filter(f => !f.nom.startsWith('rapport_') && !f.nom.startsWith('lettre_')).length
    if (checklistFichierCount > 0) {
      timeline.push({
        id: crypto.randomUUID(), etape: 'Preuves jointes',
        date: surveillance.updated_at || surveillance.transmitted_at, acteur: 'Système', acteur_role: 'systeme',
        details: `${checklistFichierCount} fichier(s) de preuve joints (checklists + écarts)`,
      })
    }
    if (surveillance.rapport_signe_le) {
      timeline.push({
        id: crypto.randomUUID(), etape: 'Rapport signé',
        date: surveillance.rapport_signe_le, acteur: surveillance.rapport_signe_par || 'Inspecteur', acteur_role: 'inspecteur',
        fichiers: (surveillance.rapport_pdf_url || surveillance.rapport_fichier_url)
          ? [{ nom: `rapport_${surveillance.id}.pdf`, url: surveillance.rapport_pdf_url || surveillance.rapport_fichier_url }]
          : [],
        details: 'Rapport de surveillance signé',
      })
    }
    if (surveillance.lettre_signee_url) {
      timeline.push({
        id: crypto.randomUUID(), etape: 'Lettre signée',
        date: surveillance.date_fin || surveillance.updated_at, acteur: 'Inspecteur', acteur_role: 'inspecteur',
        fichiers: [{ nom: `lettre_${surveillance.id}.pdf`, url: surveillance.lettre_signee_url }],
        details: 'Lettre de transmission signée',
      })
    }
    if (surveillance.transmitted_at) {
      timeline.push({
        id: crypto.randomUUID(), etape: 'Transmise à l\'exploitant',
        date: surveillance.transmitted_at, acteur: 'Système', acteur_role: 'systeme',
        details: 'Rapport transmis à l\'exploitant',
      })
    }

    const reference = referenceSurveillanceRegistre(surveillance, aerodrome, entries)
    return {
      type: 'surveillance',
      reference,
      titre: `Surveillance ${aerodrome?.code_oaci || ''} — ${(surveillance.type || '').replace(/_/g, ' ')}`,
      description: surveillance.observations || `Surveillance ${(surveillance.type || '').replace(/_/g, ' ')} archivée`,
      date_entree: surveillance.date_debut || surveillance.created_at || new Date().toISOString(),
      aerodrome_id: surveillance.aerodrome_id,
      fichiers,
      timeline,
      statut: 'valide',
      auto_generated: true,
      source_id: surveillance.id,
      source_type: 'surveillance',
      created_by: surveillance.created_by || '',
    }
  },

  getCouleurType(type: string): string {
    const couleurs: Record<string, string> = {
      'formation': 'bg-brand-soft text-brand',
      'evenement': 'bg-warning-soft text-warning',
      'surveillance': 'bg-brand-soft text-brand',
      'certification': 'bg-success-soft text-success',
      'homologation': 'bg-brand-soft text-brand',
      'ecart': 'bg-danger-soft text-danger',
      'exploitation': 'bg-gray-100 text-gray-800',
      'dossier': 'bg-brand-soft text-brand'
    }
    return couleurs[type] || 'bg-gray-100 text-gray-800'
  }
}