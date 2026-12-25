// components/modules/aerodromes/AerodromeDetail.tsx
// Modale « Voir » d'un aérodrome — inspirée des modales de consultation des
// phases de certification (FormShell + onglets Vue d'ensemble / Détails
// complets / Assistant AERORISQ, synthèse, repères et actions en pied).
'use client';


import { AerorisqMark } from '@/components/ui/AerorisqMark'
import React, { useMemo, useState, useEffect } from 'react';
import {
  Plane, FileText, Eye, Edit3, X, Shield, Gauge, Sparkles, RefreshCw,
  QrCode, Download, LayoutDashboard, AlertTriangle, ExternalLink,
} from 'lucide-react';
import {
  useAppStore, Aerodrome
} from '@/lib/store';
import { riskAgent } from '@/lib/ia/agents/riskAgent';
import type { RiskAnalysisResult } from '@/lib/ia/agents/riskAgent';
import AdminInspecteurDashboard from './AdminInspecteurDashboard';
import { OngletInfo, OngletTechnique, OngletCertification } from './AerodromeDetailTabs';
import AerodromeAssistantChat from './AerodromeAssistantChat';
import { FormShell, type FormTab } from '@/components/ui/FormShell';
import { formatDateCourte } from '@/lib/utils';
// Badges partagés (source unique — voir aerodromeBadges.tsx).
import {
  AerodromeStatutBadge,
  AerodromeTypeBadge,
  AerodromeTypeEntiteBadge,
  NiveauRisqueBadge,
} from './aerodromeBadges';

interface AerodromeDetailProps {
  aerodrome: Aerodrome;
  onClose: () => void;
  onEdit: () => void;
  userRole: string;
  open?: boolean;
  canEdit?: boolean;
  onExport?: () => void;
  onQr?: () => void;
}

// Helpers d'affichage unifiés dans ./aerodromeBadges.tsx (source unique) :
// getStatutBadge → AerodromeStatutBadge, getTypeBadge → AerodromeTypeBadge,
// getTypeEntiteBadge → AerodromeTypeEntiteBadge, getNiveauRisqueBadge →
// NiveauRisqueBadge (corrige aussi le crash sur niveau inattendu : l'ancien
// fallback variants['modere'] était undefined),
// Couleurs de risque → lib/risque/couleurs.ts, getTendanceIcon → TendanceIcon,
// SGS_LABELS/SGS_CLASSES/getSgsNiveau → SgsMaturiteBadge (échelle 0-100,
// libellé AGENTS.md getSgsMaturiteLabel).

// toDMS + MiniMap déplacés dans ./AerodromeDetailTabs.tsx (onglet Infos).

export default function AerodromeDetail({
  aerodrome, onClose, onEdit, userRole: userRoleProp,
  open = true, canEdit = true, onExport, onQr,
}: AerodromeDetailProps) {
  const user = useAppStore(s => s.user)
  const ecarts = useAppStore(s => s.ecarts)
  const surveillances = useAppStore(s => s.surveillances)
  const certifications = useAppStore(s => s.certifications)
  const homologations = useAppStore(s => s.homologations)
  const getProfilRisque = useAppStore(s => s.getProfilRisque)
  const setProfilRisque = useAppStore(s => s.setProfilRisque)
  const utilisateurs = useAppStore(s => s.utilisateurs)
  const codesAcces = useAppStore(s => s.codesAcces)
  const setCurrentAerodrome = useAppStore(s => s.setCurrentAerodrome)
  const setActiveModule = useAppStore(s => s.setActiveModule)
  const userRole = user?.role || userRoleProp
  // Rôles internes ANACIM : accès aux indicateurs de risque, à l'assistant IA
  // et aux responsables avec accès. Les exploitants voient une fiche adaptée à leur site.
  const estInterne = ['admin', 'inspector', 'inspecteur', 'dg_anacim'].includes(userRole)
  const peutOuvrirModules = ['admin', 'inspector', 'inspecteur'].includes(userRole)
  const ouvrirModule = (module: string) => {
    onClose()
    setActiveModule(module)
  }

  // Informer le store du contexte aérodrome actuel (utilisé par l'assistant IA)
  useEffect(() => {
    setCurrentAerodrome(aerodrome)
    return () => setCurrentAerodrome(null)
  }, [aerodrome, setCurrentAerodrome])

  const profilRisque = getProfilRisque(aerodrome.id);
  const surveillancesAerodrome = useMemo(
    () => (surveillances || []).filter(s => s.aerodrome_id === aerodrome.id),
    [surveillances, aerodrome.id],
  );
  const ecartsCount = useMemo(
    () => (ecarts || []).filter(e => e.aerodrome_id === aerodrome.id && e.statut !== 'cloture').length,
    [ecarts, aerodrome.id],
  );

  const dernieresSurveillances = useMemo(() => surveillancesAerodrome
    .filter(s => ['transmise', 'archivee', 'rapport_signe'].includes(s.statut) && s.date_fin && !Number.isNaN(new Date(s.date_fin).getTime()))
    .sort((a, b) => new Date(b.date_fin).getTime() - new Date(a.date_fin).getTime()), [surveillancesAerodrome])
  const derniereSurveillance = dernieresSurveillances[0] || null
  const prochaineSurveillance = useMemo(() => surveillancesAerodrome
    .filter(s => s.statut === 'planifiee' && s.date_debut && new Date(s.date_debut).getTime() >= Date.now())
    .sort((a, b) => new Date(a.date_debut).getTime() - new Date(b.date_debut).getTime())[0] || null,
    [surveillancesAerodrome])

  const personnelAerodrome = useMemo(() => {
    return (utilisateurs || []).filter(u => u.aerodrome_id === aerodrome.id && ['dg_operator', 'focal_operator', 'staff_operator'].includes(u.role))
  }, [utilisateurs, aerodrome.id])

  const codesActifsAerodrome = useMemo(() => {
    return (codesAcces || []).filter(c => c.aerodrome_id === aerodrome.id && c.statut === 'actif')
  }, [codesAcces, aerodrome.id])

  const [activeTab, setActiveTab] = useState('ensemble');
  const [iaAnalysis, setIaAnalysis] = useState<RiskAnalysisResult | null>(null);
  const [isLoadingIA, setIsLoadingIA] = useState(false);

  // Charger l'analyse IA (quantitative d'abord, narrative ensuite)
  useEffect(() => {
    if (!estInterne) {
      setIaAnalysis(null)
      setIsLoadingIA(false)
      return
    }
    let cancelled = false
    const loadIAnalysis = async () => {
      setIsLoadingIA(true);
      try {
        const analysis = await riskAgent.analyzeRisk({
          aerodromeId: aerodrome.id,
          includePredictions: true,
          includeBlackSwan: true,
          includeSuggestions: true
        }, {});
        if (!cancelled) {
          setIaAnalysis(analysis)
          setIsLoadingIA(false)
        }

        // Charger l'analyse narrative séparément (peut être lent — Ollama timeout 10s)
        try {
          const narrative = await riskAgent.getAIAnalysis(aerodrome.id, analysis)
          if (narrative && !cancelled) {
            setIaAnalysis(prev => prev ? { ...prev, aiAnalysis: narrative } : { ...analysis, aiAnalysis: narrative })
          }
        } catch {
          // Narrative non disponible — l'analyse quantitative reste affichée
        }
      } catch (error) {
        if (!cancelled) console.error('[AerodromeDetail] Erreur chargement IA:', error);
        if (!cancelled) setIsLoadingIA(false);
      }
    };
    loadIAnalysis();
    return () => { cancelled = true; };
  }, [aerodrome.id, estInterne]);

  // Auto-initialisation du profil risque si absent (création hors formulaire ou erreur)
  useEffect(() => {
    if (!estInterne || profilRisque) return;
    (async () => {
      try {
        const { calculerProfilInitial, construireRefsFlotte } = await import('@/lib/risque/initialProfile');
        const etat = useAppStore.getState();
        const profil = calculerProfilInitial(
          aerodrome,
          construireRefsFlotte(etat.aerodromes || [], (etat.profilsRisque || {}) as Record<string, { c3?: number | null }>),
        );
        await setProfilRisque(aerodrome.id, profil.profil);
      } catch (err) {
        console.error('[AerodromeDetail] Échec init profil risque:', err);
      }
    })();
  }, [aerodrome.id, profilRisque, setProfilRisque, aerodrome, estInterne]);

  // Synthèse déterministe de la fiche (comme la « Synthèse de la phase »).
  const synthese = useMemo(() => {
    const morceaux: string[] = []
    const nature = aerodrome.type_entite === 'helistation' ? 'une hélisation' : aerodrome.type_entite === 'mixte' ? 'un site mixte' : (aerodrome.type === 'international' ? 'un aérodrome international' : 'un aérodrome national')
    morceaux.push(`${aerodrome.nom} (${aerodrome.code_oaci}) est ${nature} situé dans la région de ${aerodrome.region || '—'}.`)
    if (estInterne && profilRisque) {
      morceaux.push(`Le profil de risque affiche un score global de ${profilRisque.score_global}% (niveau ${profilRisque.niveau}).`)
    }
    morceaux.push(`${ecartsCount} écart${ecartsCount > 1 ? 's' : ''} actif${ecartsCount > 1 ? 's' : ''} et ${surveillancesAerodrome.length} surveillance${surveillancesAerodrome.length > 1 ? 's' : ''}.`)
    if (derniereSurveillance?.date_fin) {
      morceaux.push(`Dernière surveillance le ${formatDateCourte(derniereSurveillance.date_fin)}.`)
    }
    if (prochaineSurveillance?.date_debut) {
      morceaux.push(`Prochaine surveillance planifiée le ${formatDateCourte(prochaineSurveillance.date_debut)}.`)
    }
    const certifie = certifications?.some(c => c.aerodrome_id === aerodrome.id && c.statut_global === 'certifie')
    const homologue = homologations?.some(h => h.aerodrome_id === aerodrome.id && h.statut_global === 'homologue')
    if (certifie) morceaux.push('L’aérodrome est certifié.')
    else if (homologue) morceaux.push('L’aérodrome est homologué.')
    if (estInterne && aerodrome.statut_sgs === 'non_applicable') morceaux.push('SGS non applicable.')
    return morceaux.join(' ')
  }, [aerodrome, estInterne, profilRisque, ecartsCount, surveillancesAerodrome.length, derniereSurveillance, prochaineSurveillance, certifications, homologations])

  // Complétude de la fiche (barre de progression du FormShell).
  const completudeFiche = useMemo(() => {
    const checks = [
      Boolean(aerodrome.nom && aerodrome.code_oaci && aerodrome.region),
      Boolean(aerodrome.type && aerodrome.statut),
      Boolean(aerodrome.categorie_sslia),
      Boolean(typeof aerodrome.lat === 'number' && typeof aerodrome.lon === 'number'),
      Boolean(aerodrome.horaires),
      Boolean(aerodrome.piste_principale && aerodrome.piste_principale.longueur > 0),
      Boolean(aerodrome.aides_visuelles?.length),
      Boolean(aerodrome.exploitant_nom),
      Boolean(aerodrome.contacts?.length || personnelAerodrome.length),
      Boolean(surveillancesAerodrome.length),
    ]
    if (estInterne) checks.push(Boolean(profilRisque))
    const faits = checks.filter(Boolean).length
    return Math.round((faits / checks.length) * 100)
  }, [aerodrome, estInterne, personnelAerodrome.length, profilRisque, surveillancesAerodrome.length])

  const tabs: FormTab[] = [
    { id: 'ensemble', label: "Vue d'ensemble", icon: LayoutDashboard },
    { id: 'details', label: 'Détails complets', icon: FileText },
    ...(estInterne ? [{ id: 'ia', label: 'Assistant AERORISQ', icon: AerorisqMark }] : []),
  ]
  const ongletActif = tabs.some(t => t.id === activeTab) ? activeTab : 'ensemble'

  const sousTitre = [
    aerodrome.type_entite === 'helistation' ? 'Hélisation' : aerodrome.type_entite === 'mixte' ? 'Site mixte' : (aerodrome.type === 'international' ? 'Aérodrome international' : 'Aérodrome national'),
    aerodrome.region,
  ].filter(Boolean).join(' · ')

  return (
    <FormShell
      open={open}
      onClose={onClose}
      title={`${aerodrome.code_oaci} — ${aerodrome.nom}`}
      subtitle={sousTitre}
      icon={Plane}
      size="5xl"
      tabs={tabs}
      activeTab={ongletActif}
      onTabChange={setActiveTab}
      dataRole={userRole}
      progress={completudeFiche}
      footer={
        <div className="flex items-center justify-between gap-3 w-full flex-wrap">
          <span className="text-xs text-foreground/55 flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5" /> Données mises à jour en direct
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {onQr && (
              <button type="button" className="btn btn-secondary gap-2" onClick={onQr}>
                <QrCode className="w-4 h-4" /> QR Code
              </button>
            )}
            {onExport && (
              <button type="button" className="btn btn-secondary gap-2" onClick={onExport}>
                <Download className="w-4 h-4" /> Fiche PDF
              </button>
            )}
            <button type="button" className="btn btn-secondary gap-2" onClick={onClose}>
              <X className="w-4 h-4" /> Fermer
            </button>
            {canEdit && (
              <button type="button" className="btn btn-primary gap-2" onClick={onEdit}>
                <Edit3 className="w-4 h-4" /> Modifier
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Contexte de l'infrastructure + badges */}
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <p className="text-sm text-foreground font-medium break-words">{aerodrome.nom} ({aerodrome.code_oaci})</p>
            <p className="text-xs text-foreground/55">
              {sousTitre}{aerodrome.exploitant_nom ? ` · Exploitant : ${aerodrome.exploitant_nom}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <AerodromeTypeBadge type={aerodrome.type} typeEntite={aerodrome.type_entite} />
            <AerodromeTypeEntiteBadge typeEntite={aerodrome.type_entite} />
            <AerodromeStatutBadge statut={aerodrome.statut} />
            {estInterne && profilRisque && <NiveauRisqueBadge niveau={profilRisque.niveau} score={profilRisque.score_global} />}
            {estInterne && aerodrome.statut_sgs === 'non_applicable' && (
              <span className="badge neutral text-[11px]">SGS non applicable</span>
            )}
          </div>
        </div>

        {/* ── VUE D'ENSEMBLE ── */}
        {ongletActif === 'ensemble' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl border border-brand/20 bg-gradient-to-br from-brand-soft/10 to-transparent">
              <p className="text-xs font-semibold uppercase tracking-wide text-foreground/55 mb-1 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-brand" /> Synthèse de l&apos;aérodrome
              </p>
              <p className="text-sm text-foreground leading-relaxed">{synthese}</p>
            </div>

            <AdminInspecteurDashboard
              aerodrome={aerodrome}
              iaAnalysis={iaAnalysis}
              isLoadingIA={isLoadingIA}
              estInterne={estInterne}
            />
          </div>
        )}

        {/* ── DÉTAILS COMPLETS ── */}
        {ongletActif === 'details' && (
          <div className="space-y-4">
            <OngletInfo
              aerodrome={aerodrome}
              personnelAerodrome={personnelAerodrome}
              codesActifsAerodrome={codesActifsAerodrome}
              afficherResponsablesInternes={estInterne}
            />
            <OngletTechnique aerodrome={aerodrome} />
            <OngletCertification
              aerodrome={aerodrome}
              certifications={certifications || []}
              homologations={homologations || []}
            />

            {peutOuvrirModules && (
              <section className="rounded-2xl border border-border bg-card p-4" aria-label="Modules liés">
                <h4 className="text-sm font-semibold text-foreground flex items-center gap-2 mb-1">
                  <ExternalLink className="w-4 h-4 text-brand" /> Modules liés
                </h4>
                <p className="text-xs text-foreground/55 mb-3">
                  Les listes détaillées (surveillances, écarts, documents, historique) restent consultables dans leurs modules dédiés.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => ouvrirModule('risque')} className="btn btn-secondary gap-2">
                    <Gauge className="w-4 h-4" /> Profil de risque
                  </button>
                  <button type="button" onClick={() => ouvrirModule('surveillance')} className="btn btn-secondary gap-2">
                    <Eye className="w-4 h-4" /> Surveillances
                  </button>
                  <button type="button" onClick={() => ouvrirModule('plans-actions')} className="btn btn-secondary gap-2">
                    <AlertTriangle className="w-4 h-4" /> Écarts &amp; PAC
                  </button>
                  <button
                    type="button"
                    onClick={() => ouvrirModule(aerodrome.type === 'international' ? 'certification' : 'homologation')}
                    className="btn btn-secondary gap-2"
                  >
                    <Shield className="w-4 h-4" /> {aerodrome.type === 'international' ? 'Certification' : 'Homologation'}
                  </button>
                  <button type="button" onClick={() => ouvrirModule('registres')} className="btn btn-secondary gap-2">
                    <FileText className="w-4 h-4" /> Registres &amp; documents
                  </button>
                </div>
              </section>
            )}
          </div>
        )}

        {/* ── ASSISTANT AERORISQ (questions sur l'aérodrome) ── */}
        {estInterne && ongletActif === 'ia' && (
          <AerodromeAssistantChat
            aerodromeId={aerodrome.id}
            codeOaci={aerodrome.code_oaci}
            nom={aerodrome.nom}
          />
        )}
      </div>
    </FormShell>
  );
}
