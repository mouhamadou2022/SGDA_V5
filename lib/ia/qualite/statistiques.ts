// lib/ia/qualite/statistiques.ts
// Agrégation pure des journaux AI Gateway pour le tableau de bord qualité IA
// par workflow : volume, taux de succès, latence moyenne/p95, tokens, part
// local/cloud, principales erreurs. Aucun prompt n'est manipulé.

export interface LogQualiteIA {
  created_at?: string
  tache?: string | null
  agent_id?: string | null
  mode?: string | null
  statut?: string | null
  duree_ms?: number | null
  tokens_total?: number | null
  code_erreur?: string | null
}

export interface StatsWorkflowQualite {
  workflow: string
  total: number
  succes: number
  echecs: number
  tauxSucces: number
  dureeMoyenneMs: number | null
  dureeP95Ms: number | null
  tokensTotal: number
  local: number
  cloud: number
  partLocale: number
  principalesErreurs: Array<{ code: string; nombre: number }>
}

export interface StatistiquesQualiteIA {
  periodeJours: number
  debut: string
  global: StatsWorkflowQualite
  parWorkflow: StatsWorkflowQualite[]
  parTache: StatsWorkflowQualite[]
  parJour: Array<{ date: string; total: number; succes: number; echecs: number; dureeMoyenneMs: number | null }>
}

const JOUR_MS = 86400000

export function classifierWorkflow(tache?: string | null, agentId?: string | null): string {
  const source = `${String(tache || '')} ${String(agentId || '')}`.toLowerCase()
  if (source.includes('copilote')) return 'Copilote'
  if (source.includes('ecart')) return 'Écarts / PAC'
  if (source.includes('rapport') || source.includes('redaction') || source.includes('bulletin')) return 'Rapports'
  if (source.includes('certif')) return 'Certification'
  if (source.includes('homolog')) return 'Homologation'
  if (source.includes('planning')) return 'Planning'
  if (source.includes('evenement') || source.includes('incident')) return 'Événements'
  if (source.includes('dossier')) return 'Dossiers'
  if (source.includes('checklist')) return 'Checklists'
  if (source.includes('registre')) return 'Registre'
  if (source.includes('formation')) return 'Formation'
  if (source.includes('portail') || source.includes('exploitant') || source.includes('dg_')) return 'Portail / DG'
  return 'Autre'
}

function percentile(valeurs: number[], p: number): number | null {
  if (valeurs.length === 0) return null
  const tri = [...valeurs].sort((a, b) => a - b)
  const idx = Math.min(tri.length - 1, Math.max(0, Math.ceil((p / 100) * tri.length) - 1))
  return Math.round(tri[idx])
}

function agreger(lignes: LogQualiteIA[], workflow: string): StatsWorkflowQualite {
  let succes = 0
  const durees: number[] = []
  let tokensTotal = 0
  let local = 0
  let cloud = 0
  const erreurs = new Map<string, number>()
  for (const l of lignes) {
    if (l.statut === 'succes') succes++
    if (typeof l.duree_ms === 'number' && Number.isFinite(l.duree_ms)) durees.push(l.duree_ms)
    if (typeof l.tokens_total === 'number' && Number.isFinite(l.tokens_total)) tokensTotal += l.tokens_total
    if (l.mode === 'local') local++
    else if (l.mode === 'cloud') cloud++
    if (l.statut === 'echec') {
      const code = l.code_erreur || 'ERREUR'
      erreurs.set(code, (erreurs.get(code) || 0) + 1)
    }
  }
  const total = lignes.length
  const moyenne = durees.length > 0 ? Math.round(durees.reduce((s, v) => s + v, 0) / durees.length) : null
  return {
    workflow,
    total,
    succes,
    echecs: total - succes,
    tauxSucces: total > 0 ? Math.round((succes / total) * 100) : 0,
    dureeMoyenneMs: moyenne,
    dureeP95Ms: percentile(durees, 95),
    tokensTotal,
    local,
    cloud,
    partLocale: local + cloud > 0 ? Math.round((local / (local + cloud)) * 100) : 0,
    principalesErreurs: [...erreurs.entries()]
      .map(([code, nombre]) => ({ code, nombre }))
      .sort((a, b) => b.nombre - a.nombre)
      .slice(0, 5),
  }
}

export function agregerQualiteIA(
  logsInput: LogQualiteIA[],
  options: { jours?: number; now?: number } = {},
): StatistiquesQualiteIA {
  const now = options.now ?? Date.now()
  const jours = Math.max(1, Math.min(180, Math.floor(options.jours ?? 30)))
  const debutMs = now - jours * JOUR_MS
  const logs = (logsInput || []).filter(l => {
    if (!l?.created_at) return false
    const ts = new Date(l.created_at).getTime()
    return Number.isFinite(ts) && ts >= debutMs && ts <= now + JOUR_MS
  })

  const parWf = new Map<string, LogQualiteIA[]>()
  const parTacheMap = new Map<string, LogQualiteIA[]>()
  const parJourMap = new Map<string, LogQualiteIA[]>()
  for (const l of logs) {
    const wf = classifierWorkflow(l.tache, l.agent_id)
    if (!parWf.has(wf)) parWf.set(wf, [])
    parWf.get(wf)!.push(l)
    const tache = l.tache || 'inconnue'
    if (!parTacheMap.has(tache)) parTacheMap.set(tache, [])
    parTacheMap.get(tache)!.push(l)
    const jour = String(l.created_at).slice(0, 10)
    if (!parJourMap.has(jour)) parJourMap.set(jour, [])
    parJourMap.get(jour)!.push(l)
  }

  const parWorkflow = [...parWf.entries()]
    .map(([wf, lignes]) => agreger(lignes, wf))
    .sort((a, b) => b.total - a.total)
  const parTache = [...parTacheMap.entries()]
    .map(([tache, lignes]) => agreger(lignes, tache))
    .sort((a, b) => b.total - a.total)
    .slice(0, 20)
  const parJour = [...parJourMap.entries()]
    .map(([date, lignes]) => ({
      date,
      total: lignes.length,
      succes: lignes.filter(l => l.statut === 'succes').length,
      echecs: lignes.filter(l => l.statut === 'echec').length,
      dureeMoyenneMs: (() => {
        const d = lignes.map(l => l.duree_ms).filter((v): v is number => typeof v === 'number')
        return d.length > 0 ? Math.round(d.reduce((s, v) => s + v, 0) / d.length) : null
      })(),
    }))
    .sort((a, b) => a.date.localeCompare(b.date))

  return {
    periodeJours: jours,
    debut: new Date(debutMs).toISOString(),
    global: agreger(logs, 'Global'),
    parWorkflow,
    parTache,
    parJour,
  }
}
