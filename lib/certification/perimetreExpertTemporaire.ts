// lib/certification/perimetreExpertTemporaire.ts
// Réduction du jeu de données chargé pour un expert externe temporaire :
// uniquement sa surveillance de mission, son aérodrome, ses écarts, son
// planning et le dossier de certification/homologation lié. Aucun autre
// dossier, code d'accès ou donnée d'un autre site n'est exposé dans le store.

interface ProfilAccesTemporaire {
  role?: string
  acces_temporaire?: { type?: string; surveillance_id?: string } | null
}

export function estExpertTemporaire(user: ProfilAccesTemporaire | null | undefined): boolean {
  return user?.acces_temporaire?.type === 'expert_externe'
}

/** Un expert temporaire n'accède qu'à la surveillance de sa mission. */
export function accesExpertSurveillanceAutorise(
  user: ProfilAccesTemporaire | null | undefined,
  surveillanceId: string | undefined | null,
): boolean {
  if (!estExpertTemporaire(user)) return true
  const autorisee = user?.acces_temporaire?.surveillance_id
  return !!autorisee && !!surveillanceId && autorisee === surveillanceId
}

/** Un expert temporaire n'accède qu'au planning de sa mission (préparation). */
export function accesExpertPlanningAutorise(
  user: ProfilAccesTemporaire | null | undefined,
  planningId: string | undefined | null,
  plannings: ReadonlyArray<{ id?: string }> | null | undefined,
): boolean {
  if (!estExpertTemporaire(user)) return true
  if (!planningId || !Array.isArray(plannings)) return false
  // Le store d'un expert temporaire est déjà réduit à sa mission : la présence
  // du planning demandé dans le store scoped suffit.
  return plannings.some(p => p?.id === planningId)
}

export function filtrerDonneesPerimetreExpert<T extends Record<string, any>>(
  data: T,
  surveillanceId: string | undefined | null,
): T {
  if (!surveillanceId) {
    return {
      ...data,
      surveillances: [],
      ecarts: [],
      plannings: [],
      delegations: [],
      certifications: [],
      homologations: [],
      codesAcces: [],
    }
  }

  const toutesSurveillances: any[] = Array.isArray(data.surveillances) ? data.surveillances : []
  const cible = toutesSurveillances.find(s => s?.id === surveillanceId)
  if (!cible) {
    return {
      ...data,
      surveillances: [],
      ecarts: [],
      plannings: [],
      delegations: [],
      certifications: [],
      homologations: [],
      codesAcces: [],
    }
  }

  const tousPlannings: any[] = Array.isArray(data.plannings) ? data.plannings : []
  const planningIds = new Set<string>(
    [
      cible.planning_id,
      ...tousPlannings
        .filter(p => p?.id === cible.planning_id || p?.surveillance_id === cible.id)
        .map(p => p.id),
    ].filter((id): id is string => typeof id === 'string' && id.length > 0),
  )

  const certifications = (Array.isArray(data.certifications) ? data.certifications : []).filter((c: any) => {
    const p3 = c?.phases_data?.phase3
    return p3?.surveillance_id === surveillanceId
      || (!!p3?.planning_id && planningIds.has(p3.planning_id))
  })
  const homologations = (Array.isArray(data.homologations) ? data.homologations : []).filter((h: any) => {
    const p2 = h?.phases_data?.phase2
    return p2?.surveillance_id === surveillanceId
      || (!!p2?.planning_id && planningIds.has(p2.planning_id))
  })

  return {
    ...data,
    aerodromes: (Array.isArray(data.aerodromes) ? data.aerodromes : [])
      .filter((a: any) => a?.id === cible.aerodrome_id),
    profilsRisque: (Array.isArray(data.profilsRisque) ? data.profilsRisque : [])
      .filter((p: any) => p?.aerodrome_id === cible.aerodrome_id),
    surveillances: [cible],
    ecarts: (Array.isArray(data.ecarts) ? data.ecarts : [])
      .filter((e: any) => e?.surveillance_id === surveillanceId),
    plannings: tousPlannings
      .filter(p => planningIds.has(p?.id) || p?.surveillance_id === surveillanceId),
    certifications,
    homologations,
    delegations: (Array.isArray(data.delegations) ? data.delegations : [])
      .filter((d: any) => d?.surveillance_id === surveillanceId),
    // Données hors périmètre de mission : jamais chargées dans le store.
    codesAcces: [],
    dossiers: [],
    evenements: [],
    fichesPresence: [],
    auditLogs: [],
    registreEntries: [],
    enquetes: [],
    reponsesEnquetes: [],
    amdecAnalyses: [],
    ftaAnalyses: [],
  }
}
