// components/modules/surveillance/SurveillanceRapport.tsx
'use client';


import { AerorisqMark } from '@/components/ui/AerorisqMark'
import {
  authFetch } from '@/lib/api/authFetch'
import React,
  { useState,
  useEffect,
  useCallback,
  useRef,
  useMemo } from 'react';
import { createPortal } from 'react-dom';
import { FileText,
  FilePen,
  RefreshCw,
  Download,
  Printer,
  PenLine,
  X,
  CheckCircle,
  AlertCircle,
  Sparkles,
  Loader2,
  History,
  Clock,
} from 'lucide-react'
import type { Editor } from '@tiptap/react'
import { Card } from '@/components/ui/card';
import { useAppStore } from '@/lib/store';
import { toast } from '@/lib/toast';
import { RapportAnnexes } from './RapportAnnexes';
import { SignaturePadWithColor } from '@/components/modules/signatures/SignaturePadWithColor';
import { generateEquipeTableHtml, generateEcartsTableHtml } from '@/lib/rapportHtml';
import { getSurveillanceEquipeIds, getSurveillanceChefId } from '@/lib/surveillanceTeam';
import { estResultatValide, qualiteCompte } from '@/lib/domaines';
import {
  signatairesRequisRapportEtendus,
  nomSignataireRapport,
  type ExpertExterne,
} from '@/lib/certification/expertsExternes';
import { getSgsMaturiteLabel, formatDateCourte, formatDateHeure } from '@/lib/utils';
import { PAOE_LABELS, type PAOELevel } from '@/types/checklist';
import { reportAgent } from '@/lib/ia/agents/reportAgent';
import { SectionEditeurRiche, TitreSectionEditable } from './rapport/SectionEditeurRiche';
import { RapportBarreOutils } from './rapport/RapportBarreOutils';
import { OnlyOfficeEditeurModal } from './rapport/OnlyOfficeEditeurModal';
import type {
  DocumentWordRapportPublic,
  ReponseConfigurationOnlyOffice,
  ReponseVersionsOnlyOffice,
} from '@/lib/onlyoffice/types';
import { ChatIALateralRapport } from './ChatIALateralRapport';
import { confirmDialog } from '@/lib/confirmDialog';
import { libelleNiveauEcart, libelleNiveauRisqueEcart, maturiteEcart } from '@/lib/ecarts/niveauEcart';
import { libelleStatutEcart } from '@/lib/ecarts/statutEcart';
import { nomAerodromeAvecCode, corrigerDoublePrefixeSite } from '@/lib/nomAerodrome';
import { preflightRapportSurveillance, formaterAlertesPreflight, grouperAlertesPreflight, texteBrutHtml } from '@/lib/documents/qualite/preflight';
import {
  construireReferenceRapport,
  lireRapportSectionsPersistees,
  remplacerTexteHtml,
  sanitiserNomFichier,
  serialiserRapportSections,
  statistiquesSectionsRapport,
  type SectionPersonnaliseeRapport,
} from '@/lib/documents/socle';
import { construireIndicateursRapportSurveillance } from '@/lib/documents/studio/indicateurs';
import {
  resoudreProfilDepuisSurveillance,
  numeroSectionRacine,
  titreRacineNumerote,
  type CleSectionRapport,
} from '@/lib/documents/rapports/profilSurveillance';
import { construireSyntheseDecision, syntheseDecisionVersHtml } from '@/lib/documents/rapports/decision';
import { construireLignesEquipeInspection } from '@/lib/documents/rapports/equipeInspection';
import { construireHistoriqueSurveillanceAerodrome } from '@/lib/documents/rapports/historiqueSurveillance';
import { construireGraphiquesResultats, graphiquesVersHtml } from '@/lib/documents/rapports/graphiquesResultats';
import { construireSynthesePac } from '@/lib/pac/pacProgression';
import { construireHtmlPacRapport, construireTextePacRapport } from '@/lib/pac/pacRapport';
import { isSGSApplicable } from '@/lib/risque';
import { BoutonRapportIA } from '@/components/ui/BoutonRapportIA';


// Classes CSS réutilisées
const focusClass = "focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all";

// Service IA pour générer le rapport
async function generateWithIA(
  prompt: string,
  options?: { aerodromeId?: string; agentId?: string },
): Promise<string> {
  const response = await authFetch('/api/ia/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt,
      agentId: options?.agentId || 'agent_rapport_surveillance_decision',
      ...(options?.aerodromeId ? { aerodromeId: options.aerodromeId } : {}),
    }),
  });
  let data: { content?: string; error?: string };
  try {
    data = await response.json();
  } catch {
    data = {};
  }
  if (!response.ok || !data.content) {
    throw new Error(data.error || `AERORISQ n'a pas pu générer le contenu (HTTP ${response.status}).`);
  }
  return data.content;
}

// Harmonisation typographique du HTML généré par AERORISQ :
// impose la hiérarchie Titre 16pt / Sous-titre 14pt / Contenu 12pt (Times New Roman) partout,
// en purgeant les styles inline et en ramenant h1/h2 vers h3.
function harmoniserHtml(html: string): string {
  return (html || '')
    .replace(/<h[12][^>]*>/gi, '<h3>')
    .replace(/<\/h[12]>/gi, '</h3>')
    .replace(/\sstyle\s*=\s*"[^"]*"/gi, '')
    .replace(/\sstyle\s*=\s*'[^']*'/gi, '')
    .replace(/<([a-z0-9]+)[^>]*class\s*=\s*"[^"]*"[^>]*>/gi, (m, tag) => `<${tag}>`)
    .trim();
}

type CleSectionEditable =
  | 'resume'
  | 'introduction'
  | 'methodologie'
  | 'equipe'
  | 'preparation'
  | 'reunionOuverture'
  | 'verificationSite'
  | 'reunionCloture'
  | 'resultsIntro'
  | 'resultsAnalysis'
  | 'preoccupations'
  | 'recommandations'
  | 'conclusion'

const CLES_DEROULEMENT: readonly CleSectionEditable[] = [
  'preparation', 'reunionOuverture', 'verificationSite', 'reunionCloture',
]

const CLES_SECTIONS_EDITABLES: readonly CleSectionEditable[] = [
  'resume', 'introduction', 'methodologie', 'equipe',
  ...CLES_DEROULEMENT,
  'resultsIntro', 'resultsAnalysis', 'preoccupations', 'recommandations', 'conclusion',
]

const TITRES_SECTIONS_EDITABLES: Record<CleSectionEditable, string> = {
  resume: '1. Résumé exécutif',
  introduction: '2. Introduction et contexte',
  methodologie: '3. Méthodologie',
  equipe: "4. Équipe d'inspection",
  preparation: '5.1. Préparation',
  reunionOuverture: "5.2. Réunion d'ouverture",
  verificationSite: '5.3. Phase de vérification sur site',
  reunionCloture: '5.4. Réunion de clôture',
  resultsIntro: '6.1. Introduction',
  resultsAnalysis: '6.2. Analyse approfondie',
  preoccupations: '7. Préoccupations de sécurité',
  recommandations: '9. Recommandations',
  conclusion: '10. Conclusion',
}

interface SectionsRapport {
  [cle: string]: unknown
  resume: string
  introduction: string
  methodologie: string
  equipe: string
  deroulement: {
    preparation: string
    reunionOuverture: string
    verificationSite: string
    reunionCloture: string
  }
  preoccupations: string
  recommandations: string
  conclusion: string
  resultsIntro: string
  resultsAnalysis: string
  _titresSections?: Record<string, string>
  _sectionsPersonnalisees?: SectionPersonnaliseeRapport[]
  /** Annexes générées retirées du rapport par l'inspecteur (A1, A2, A3). */
  _annexesMasquees?: string[]
}

function estClePersonnalisee(cle: string): boolean {
  return cle.startsWith('perso:')
}

function lireContenuSection(sections: SectionsRapport, cle: string): string {
  if (estClePersonnalisee(cle)) {
    const id = cle.slice('perso:'.length)
    return sections._sectionsPersonnalisees?.find(s => s.id === id)?.contenu || ''
  }
  if ((CLES_DEROULEMENT as readonly string[]).includes(cle)) {
    return sections.deroulement[cle as keyof SectionsRapport['deroulement']] || ''
  }
  return (sections[cle as keyof SectionsRapport] as string) || ''
}

function ecrireContenuSection(sections: SectionsRapport, cle: string, valeur: string): SectionsRapport {
  if (estClePersonnalisee(cle)) {
    const id = cle.slice('perso:'.length)
    return {
      ...sections,
      _sectionsPersonnalisees: (sections._sectionsPersonnalisees || []).map(s =>
        s.id === id ? { ...s, contenu: valeur } : s,
      ),
    }
  }
  if ((CLES_DEROULEMENT as readonly string[]).includes(cle)) {
    return { ...sections, deroulement: { ...sections.deroulement, [cle]: valeur } }
  }
  return { ...sections, [cle]: valeur } as SectionsRapport
}

function toutesLesClesSections(sections: SectionsRapport): string[] {
  return [
    ...CLES_SECTIONS_EDITABLES,
    ...(sections._sectionsPersonnalisees || []).map(s => `perso:${s.id}`),
  ]
}

function titreSectionEffectif(sections: SectionsRapport, cle: string, defaut: string): string {
  if (estClePersonnalisee(cle)) {
    const id = cle.slice('perso:'.length)
    return sections._sectionsPersonnalisees?.find(s => s.id === id)?.titre || defaut
  }
  return sections._titresSections?.[cle]?.trim() || defaut
}

/** Valeur brute du champ de titre (préserve espaces et saisie en cours). */
function titreSectionSaisie(sections: SectionsRapport, cle: string, defaut: string): string {
  if (estClePersonnalisee(cle)) {
    const id = cle.slice('perso:'.length)
    const section = sections._sectionsPersonnalisees?.find(s => s.id === id)
    return section ? section.titre : defaut
  }
  const brut = sections._titresSections?.[cle]
  return typeof brut === 'string' ? brut : defaut
}

interface VersionRapportStockee {
  version: number
  modifie_le: string
  modifie_par?: string
  modifie_par_nom?: string
  sections_modifiees?: string[]
  diff?: Record<string, { ancien?: string; nouveau?: string }>
  sections?: Record<string, unknown>
  pageGardeFields?: Record<string, string>
}

function lireVersionsRapport(json?: string | null): VersionRapportStockee[] {
  if (!json) return []
  try {
    const valeurs = JSON.parse(json)
    return Array.isArray(valeurs) ? valeurs : []
  } catch {
    return []
  }
}

function echapperHtml(valeur: string): string {
  return String(valeur ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function libelleCleVersion(cle: string): string {
  if (cle === 'pageGardeFields') return 'Page de garde'
  if (cle === 'deroulement') return 'Déroulement de l’inspection'
  if (cle === '_sectionsPersonnalisees') return 'Sections personnalisées'
  if (cle === '_titresSections') return 'Titres de sections'
  if (cle.startsWith('perso:')) return 'Section personnalisée'
  return TITRES_SECTIONS_EDITABLES[cle as CleSectionEditable] || cle
}



/** Feuille A4 visuelle (séparation des pages comme dans un traitement de texte). */
function PageRapport({
  children,
  cle,
  horsImpression = false,
  titreEntete,
  sousTitreEntete,
  periodeEntete,
  reference,
  numeroPage = null,
  totalPages = 0,
}: {
  children: React.ReactNode;
  cle?: string;
  horsImpression?: boolean;
  /** Titre de la surveillance affiché dans l'en-tête institutionnel. */
  titreEntete?: string;
  /** Sous-titre / référence de l'en-tête. */
  sousTitreEntete?: string;
  /** Mois et année de la surveillance (ex. « Décembre 2026 »). */
  periodeEntete?: string;
  /** Référence du rapport (en-tête et pied de page). */
  reference?: string;
  /** Numéro de page dans le rapport imprimé (null pour la page de garde ou hors impression). */
  numeroPage?: number | null;
  totalPages?: number;
}) {
  const avecCadre = cle !== 'garde' && !horsImpression;
  return (
    <section
      id={cle ? `page-${cle}` : undefined}
      className={`rapport-page${horsImpression ? ' rapport-page-hors-impression' : ''}`}
      data-page-cle={cle}
    >
      {avecCadre && titreEntete && (
        <header className="rapport-en-tete">
          <img className="rapport-en-tete-logo" src="/logo-anacim.png" alt="ANACIM" />
          <div className="rapport-en-tete-centre">
            <div className="rapport-en-tete-titre">{titreEntete}</div>
            {sousTitreEntete && <div className="rapport-en-tete-sous-titre">{sousTitreEntete}</div>}
          </div>
          <div className="rapport-en-tete-droite">
            {numeroPage != null && (
              <div className="rapport-en-tete-page">Page {numeroPage} sur {totalPages}</div>
            )}
            {periodeEntete && <div className="rapport-en-tete-periode">{periodeEntete}</div>}
          </div>
        </header>
      )}
      <div className="rapport-page-corps">{children}</div>
      {avecCadre && numeroPage != null && (
        <footer className="rapport-pied-page">
          <div className="rapport-pied-row1">
            <span>Réf. {reference || '—'}</span>
            <span>Document confidentiel</span>
            <span>Page {numeroPage} / {totalPages}</span>
          </div>
          <div className="rapport-pied-cobrand">
            <img src="/logo-aerorisq-mark.svg" alt="" />
            <span>Propulsé par <strong>AERORISQ IA</strong> — Intelligence des risques aéroportuaires</span>
          </div>
        </footer>
      )}
    </section>
  );
}

// Composant: Page de garde — édition directe, sans bouton « Modifier »
function PageGarde({
  aerodrome,
  surveillance,
  dgNom,
  editable,
  onContentChange,
  values,
  equipeLignes = [],
}: {
  aerodrome: any;
  surveillance: any;
  dgNom: string;
  editable: boolean;
  onContentChange?: (field: string, value: string) => void;
  values?: Record<string, string>;
  equipeLignes?: string[];
}) {
  const [ministere, setMinistere] = useState(values?.ministere ?? "MINISTÈRE DES TRANSPORTS TERRESTRES ET AÉRIENS");
  const [direction, setDirection] = useState(values?.direction ?? "DIRECTION DE LA NAVIGATION AÉRIENNE ET DES AÉRODROMES");
  const [titreLigne1, setTitreLigne1] = useState(values?.titreLigne1 ?? "Rapport de surveillance");
  const [titreLigne2, setTitreLigne2] = useState(
    values?.titreLigne2
      ? corrigerDoublePrefixeSite(values.titreLigne2)
      : nomAerodromeAvecCode(aerodrome?.nom, aerodrome?.code_oaci),
  );
  const [dateInspection, setDateInspection] = useState(values?.dateInspection ?? `du ${formatDateCourte(surveillance?.date_debut)} au ${formatDateCourte(surveillance?.date_fin)}`);
  const [referentiel, setReferentiel] = useState(values?.referentiel ?? `${new Date().getFullYear()}_01_${aerodrome?.code_oaci || 'XXX'}_SURV`);
  const [reference, setReference] = useState(values?.reference ?? '');
  const [mandataire, setMandataire] = useState(values?.mandataire ?? dgNom);
  const [fonctionMandataire, setFonctionMandataire] = useState(values?.fonctionMandataire ?? 'Directeur général ANACIM');

  useEffect(() => {
    if (!values) return;
    if (values.ministere !== undefined) setMinistere(values.ministere);
    if (values.direction !== undefined) setDirection(values.direction);
    if (values.titreLigne1 !== undefined) setTitreLigne1(values.titreLigne1);
    if (values.titreLigne2 !== undefined) setTitreLigne2(corrigerDoublePrefixeSite(values.titreLigne2));
    if (values.dateInspection !== undefined) setDateInspection(values.dateInspection);
    if (values.referentiel !== undefined) setReferentiel(values.referentiel);
    if (values.reference !== undefined) setReference(values.reference);
    if (values.mandataire !== undefined) setMandataire(values.mandataire);
    if (values.fonctionMandataire !== undefined) setFonctionMandataire(values.fonctionMandataire);
  }, [values]);

  const champ = (
    field: string,
    valeur: string,
    setter: (v: string) => void,
    ariaLabel: string,
    className = '',
    placeholder?: string,
  ) => {
    const classesChamp = Array.from(new Set(['champ-document', ...className.split(/\s+/).filter(Boolean)])).join(' ');
    if (!editable) return <span className={classesChamp || undefined}>{valeur}</span>;
    return (
      <input
        aria-label={ariaLabel}
        type="text"
        value={valeur}
        placeholder={placeholder}
        onChange={(e) => {
          setter(e.target.value);
          onContentChange?.(field, e.target.value);
        }}
        className={classesChamp}
      />
    );
  };

  return (
    <div className={`page-garde ${editable ? 'page-garde-editable' : ''}`} style={{ pageBreakAfter: 'avoid' }}>
      <header className="page-garde-haut">
        <h1 className="page-garde-republique">République du Sénégal</h1>
        <img
          src="/drapeau_SN.png"
          className="page-garde-drapeau"
          alt="Drapeau du Sénégal"
          onError={(e) => (e.currentTarget.style.display = 'none')}
        />
        <p className="page-garde-devise">Un Peuple – Un But – Une Foi</p>
        <div className="page-garde-separateur" aria-hidden="true" />
        <p className="page-garde-ministere">
          {champ('ministere', ministere, setMinistere, 'Modifier le ministère de tutelle', 'champ-document page-garde-champ page-garde-champ-ministere', 'Ministère de tutelle')}
        </p>
        <img
          src="/logo-anacim.png"
          className="page-garde-logo"
          alt="Logo ANACIM"
          onError={(e) => (e.currentTarget.style.display = 'none')}
        />
        <p className="page-garde-agence">AGENCE NATIONALE DE L&apos;AVIATION CIVILE ET DE LA MÉTÉOROLOGIE</p>
        <p className="page-garde-direction">
          {champ('direction', direction, setDirection, 'Modifier la direction', 'champ-document page-garde-champ page-garde-champ-direction', 'Direction')}
        </p>
        <div className="page-garde-separateur" aria-hidden="true" />
      </header>

      <div className="page-garde-titre-bloc">
        <h2 className="page-garde-titre">
          {champ('titreLigne1', titreLigne1, setTitreLigne1, 'Modifier le titre du rapport (première ligne)', 'champ-document page-garde-champ hg-titre', 'Titre du rapport')}
        </h2>
        <p className="page-garde-ornement" aria-hidden="true">************</p>
        <h3 className="page-garde-sous-titre">
          {champ('titreLigne2', titreLigne2, setTitreLigne2, 'Modifier le sous-titre du rapport', 'champ-document page-garde-champ hg-sous-titre', 'Sous-titre / aérodrome')}
        </h3>
      </div>

      <div className="page-garde-meta">
        <div className="page-garde-meta-ligne">
          <span className="page-garde-meta-label">Date de l&apos;inspection</span>
          <span className="page-garde-meta-valeur">
            {champ('dateInspection', dateInspection, setDateInspection, "Modifier la date de l'inspection", 'champ-document page-garde-champ-meta hg-label', 'Date de l\'inspection')}
          </span>
        </div>
        <div className="page-garde-meta-ligne">
          <span className="page-garde-meta-label">Référentiel</span>
          <span className="page-garde-meta-valeur">
            {champ('referentiel', referentiel, setReferentiel, 'Modifier le référentiel', 'champ-document page-garde-champ-meta hg-label', 'Référentiel')}
          </span>
        </div>
        <div className="page-garde-meta-ligne">
          <span className="page-garde-meta-label">Référence</span>
          <span className="page-garde-meta-valeur">
            {champ('reference', reference, setReference, 'Modifier la référence du rapport', 'champ-document page-garde-champ-meta hg-label', 'Référence du rapport')}
          </span>
        </div>
      </div>

      {equipeLignes.length > 0 && (
        <div className="page-garde-equipe" role="group" aria-label="Équipe d'inspection">
          <div className="page-garde-equipe-label">
            <span>Équipe</span>
            <span>d&apos;inspection</span>
          </div>
          <ul className="page-garde-equipe-liste">
            {equipeLignes.map((ligne, index) => (
              <li key={`${ligne}-${index}`}>{ligne}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="page-garde-bas">
        <div className="page-garde-mandataire">
          <span className="page-garde-bas-label">Mandataire</span>
          <p className="page-garde-mandataire-nom">
            {champ('mandataire', mandataire, setMandataire, 'Modifier le nom du mandataire', 'champ-document page-garde-champ-meta hg-label', 'Nom du mandataire')}
          </p>
          <p className="page-garde-mandataire-fonction">
            {champ('fonctionMandataire', fonctionMandataire, setFonctionMandataire, 'Modifier la fonction du mandataire', 'champ-document page-garde-champ-meta hg-label', 'Fonction du mandataire')}
          </p>
        </div>
        <div className="page-garde-cobrand">
          <img src="/logo-aerorisq-mark.svg" alt="" className="page-garde-cobrand-logo" />
          <div>
            <p className="page-garde-cobrand-titre">Rédigé avec AERORISQ IA</p>
            <p className="page-garde-cobrand-sous">Intelligence des risques aéroportuaires · SGDA — ANACIM</p>
          </div>
        </div>
      </div>

      <p className="page-garde-confidentialite">Document confidentiel — diffusion restreinte</p>
    </div>
  );
}

// Composant: Graphique barre
function ProgressBar({ label, value, colorClass, maxValue = 100 }: { label: string; value: number; colorClass: string; maxValue?: number }) {
  const percent = (value / maxValue) * 100;
  return (
    <div>
      <div className="flex justify-between text-sm mb-1">
        <span>{label}</span>
        <span className="font-medium">{value}{maxValue === 100 ? '%' : ''}</span>
      </div>
      <div className="progress h-2">
        <div className={`progress-bar ${colorClass}`} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

// Composant: Graphique radar des critères
function CriteriaRadar({ c1, c2, c3, c4, c5 }: { c1: number; c2: number; c3: number; c4: number; c5: number }) {
  const getColor = (value: number) => {
    if (value >= 70) return 'bg-success';
    if (value >= 50) return 'bg-warning';
    return 'bg-danger';
  };

  return (
    <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
      <div className="text-center p-3 rounded-lg bg-gray-50">
        <p className="text-xs text-muted-foreground">C1 - SGS</p>
        <p className={`text-xl font-bold ${c1 >= 70 ? 'text-success' : c1 >= 50 ? 'text-warning' : 'text-danger'}`}>{c1}</p>
        <div className="progress h-1 mt-1">
          <div className={`progress-bar ${getColor(c1)}`} style={{ width: `${c1}%` }} />
        </div>
      </div>
      <div className="text-center p-3 rounded-lg bg-gray-50">
        <p className="text-xs text-muted-foreground">C2 - PAC</p>
        <p className={`text-xl font-bold ${c2 >= 70 ? 'text-success' : c2 >= 50 ? 'text-warning' : 'text-danger'}`}>{c2}</p>
        <div className="progress h-1 mt-1">
          <div className={`progress-bar ${getColor(c2)}`} style={{ width: `${c2}%` }} />
        </div>
      </div>
      <div className="text-center p-3 rounded-lg bg-gray-50">
        <p className="text-xs text-muted-foreground">C3 - Conformité</p>
        <p className={`text-xl font-bold ${c3 >= 70 ? 'text-success' : c3 >= 50 ? 'text-warning' : 'text-danger'}`}>{c3}</p>
        <div className="progress h-1 mt-1">
          <div className={`progress-bar ${getColor(c3)}`} style={{ width: `${c3}%` }} />
        </div>
      </div>
      <div className="text-center p-3 rounded-lg bg-gray-50">
        <p className="text-xs text-muted-foreground">C4 - Charge</p>
        <p className={`text-xl font-bold ${c4 >= 70 ? 'text-success' : c4 >= 50 ? 'text-warning' : 'text-danger'}`}>{c4}</p>
        <div className="progress h-1 mt-1">
          <div className={`progress-bar ${getColor(c4)}`} style={{ width: `${c4}%` }} />
        </div>
      </div>
      <div className="text-center p-3 rounded-lg bg-gray-50">
        <p className="text-xs text-muted-foreground">C5 - Résilience</p>
        <p className={`text-xl font-bold ${c5 >= 70 ? 'text-success' : c5 >= 50 ? 'text-warning' : 'text-danger'}`}>{c5}</p>
        <div className="progress h-1 mt-1">
          <div className={`progress-bar ${getColor(c5)}`} style={{ width: `${c5}%` }} />
        </div>
      </div>
    </div>
  );
}

// Composant: Graphique des écarts par niveau
function EcartsByLevel({ ecarts }: { ecarts: any[] }) {
  const levels = [
    { key: 'critique', label: 'Critique', class: 'danger' },
    { key: 'eleve', label: 'Élevé', class: 'warning' },
    { key: 'moyen', label: 'Moyen', class: 'primary' },
    { key: 'faible', label: 'Faible', class: 'info' },
  ];

  const counts = levels.map(l => ({
    ...l,
    // Le SGS n'est pas évalué sur l'échelle de risque OACI (maturité PAOE).
    count: ecarts.filter(e => e.domaine !== 'SGS' && e.niveau_risque === l.key && e.statut !== 'cloture').length,
  }));

  const maxCount = Math.max(...counts.map(c => c.count), 1);

  return (
    <div className="space-y-3">
      {counts.map(level => (
        <div key={level.key}>
          <div className="flex justify-between text-sm mb-1">
            <div className="flex items-center gap-2">
              <span className={`badge ${level.class}`}>{level.label}</span>
              <span>{level.count} écart(s)</span>
            </div>
            <span>{Math.round((level.count / maxCount) * 100)}%</span>
          </div>
          <div className="progress h-2">
            <div className={`progress-bar bg-${level.class}`} style={{ width: `${(level.count / maxCount) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function SurveillanceRapport({
  surveillanceId,
  onSave,
  onSigner,
  readOnly = false,
  userRole = 'inspector',
  rapportType = 'redige',
}: {
  surveillanceId: string;
  onSave?: (contenu: string) => void;
  onSigner?: (signatureUrl: string) => void;
  readOnly?: boolean;
  userRole?: string;
  rapportType?: 'redige' | 'charge';
}) {
  const user = useAppStore(s => s.user);
  const addNotification = useAppStore(s => s.addNotification);
  const updateSurveillance = useAppStore(s => s.updateSurveillance);
  const surveillances = useAppStore(s => s.surveillances);
  const aerodromes = useAppStore(s => s.aerodromes);
  const utilisateurs = useAppStore(s => s.utilisateurs);
  const plannings = useAppStore(s => s.plannings);
  const inspecteurs = useAppStore(s => s.inspecteurs);
  const ecarts = useAppStore(s => s.ecarts);
  const getEcartsEffectifs = useAppStore(s => s.getEcartsEffectifsSurveillance);
  const checklistItems = useAppStore(s => s.checklistItems);
  const profilsRisque = useAppStore(s => s.profilsRisque);
  const certifications = useAppStore(s => s.certifications);
  const updateCertification = useAppStore(s => s.updateCertification);
  const getFichesBySurveillance = useAppStore(s => s.getFichesBySurveillance);
  const monExpertId = user?.acces_temporaire?.type === 'expert_externe'
    ? user.acces_temporaire.expert_id
    : undefined;

  const surveillance = surveillances.find(s => s.id === surveillanceId);
  const aerodrome = aerodromes.find(a => a.id === surveillance?.aerodrome_id);
  const profil = profilsRisque[surveillance?.aerodrome_id || ''];
  const dgAnacim = utilisateurs.find(u => u.role === 'dg_anacim');
  const dgNom = dgAnacim ? `${dgAnacim.prenom} ${dgAnacim.nom}` : 'Le Directeur Général';
  const nomAuteur = useMemo(
    () => [user?.prenom, user?.nom].filter(Boolean).join(' ').trim() || user?.email || 'Inspecteur',
    [user?.prenom, user?.nom, user?.email],
  );

  // Signataires requis du rapport : tous les inspecteurs qualifiés de l'équipe
  // (chef compris), observateurs exclus, + experts externes du dossier de
  // certification (phase 3) qui participent à la mission.
  const {
    internes: requisRapport,
    experts: expertsRequis,
    tous: tousRequisRapport,
  } = useMemo(
    () => signatairesRequisRapportEtendus({
      surveillance,
      inspecteurs,
      utilisateurs,
      certifications,
    }),
    [surveillance, inspecteurs, utilisateurs, certifications],
  );
  const nomRequis = useCallback(
    (id: string) => nomSignataireRapport(id, utilisateurs, expertsRequis),
    [utilisateurs, expertsRequis],
  );
  const signaturesRapportParId = useMemo(
    () => new Map((surveillance?.signatures_rapport || []).map(s => [s.signataire_id, s] as const)),
    [surveillance?.signatures_rapport],
  );

  // Source unique des items pour le rapport. La map `checklistItems` n'est pas
  // persistée (elle est reconstruite par la synchro Supabase) : au premier rendu
  // après un rechargement elle est encore vide alors que la surveillance
  // (persistée en IDB) et sa `checklist_hierarchy` sont déjà là. Sans ce
  // fallback, le rapport IA était généré avec « 0 point vérifié » et un export
  // PDF/Word vide, avant que la synchro n'ait rempli la map.
  const getChecklistItemsFromHierarchy = useAppStore(s => s.getChecklistItemsFromHierarchy);
  const checklistItemsEffectifs = useMemo(() => {
    const depuisMap = checklistItems[surveillanceId] || [];
    if (depuisMap.length > 0) return depuisMap;
    return getChecklistItemsFromHierarchy(surveillanceId);
  }, [checklistItems, surveillanceId, getChecklistItemsFromHierarchy, surveillance]);

  const [isGenerating, setIsGenerating] = useState(false);
  const [isImproving, setIsImproving] = useState(false);
  const [isDictating, setIsDictating] = useState(false);
  const [signatureDialogOpen, setSignatureDialogOpen] = useState(false);
  const [externalSignTarget, setExternalSignTarget] = useState<ExpertExterne | null>(null);
  const [isSigned, setIsSigned] = useState(() =>
    ['rapport_signe', 'lettre_signee', 'transmise', 'archivee'].includes(surveillance?.statut || '')
  );
  // Signataires qualifiés encore attendus après une signature partielle.
  const [restantsNoms, setRestantsNoms] = useState<string[]>([]);
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const [showAnalyse, setShowAnalyse] = useState(false);
  const [analyseResult, setAnalyseResult] = useState<{ score: number; grade: string; forces: string[]; faiblesses: string[] } | null>(null);
  const [showVersionHistory, setShowVersionHistory] = useState(false);
  const [onlyOfficeSession, setOnlyOfficeSession] = useState<ReponseConfigurationOnlyOffice | null>(null);
  const [onlyOfficeChargement, setOnlyOfficeChargement] = useState(false);
  const [onlyOfficeConfigure, setOnlyOfficeConfigure] = useState<boolean | null>(null);
  const [documentsWord, setDocumentsWord] = useState<DocumentWordRapportPublic[]>([]);
  const [documentsWordChargement, setDocumentsWordChargement] = useState(false);
  const [documentsWordErreur, setDocumentsWordErreur] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [showPreflightDetails, setShowPreflightDetails] = useState(false);
  const recognitionRef = useRef<any>(null);
  const [zoom, setZoom] = useState(100);
  const [editeurActif, setEditeurActif] = useState<Editor | null>(null);
  const [sectionActiveCle, setSectionActiveCle] = useState<string | null>(null);
  const [rechercheRapport, setRechercheRapport] = useState('');
  const [remplacementRapport, setRemplacementRapport] = useState('');
  const dernierSnapshotRef = useRef(0);

  // Contenu du rapport
  const [sections, setSections] = useState<SectionsRapport>({
    resume: '',
    introduction: '',
    methodologie: '',
    equipe: '',
    deroulement: { preparation: '', reunionOuverture: '', verificationSite: '', reunionCloture: '' },
    preoccupations: '',
    recommandations: '',
    conclusion: '',
    resultsIntro: '',
    resultsAnalysis: '',
    _titresSections: {},
    _sectionsPersonnalisees: [],
    _annexesMasquees: [],
  });
  const [pageGardeFields, setPageGardeFields] = useState<Record<string, string>>({});

  // Profil de rapport adapté au type de surveillance et aux briques réellement
  // utilisées (conformité, suivi des écarts, PAC, mixte…).
  const profilRapport = useMemo(
    () => resoudreProfilDepuisSurveillance(surveillance as Record<string, unknown> | undefined, checklistItemsEffectifs.length),
    [surveillance, checklistItemsEffectifs.length],
  );
  const sectionActive = useCallback(
    (cle: CleSectionRapport) => profilRapport.sections.includes(cle),
    [profilRapport],
  );
  const annexesMasquees = useMemo(
    () => (Array.isArray(sections._annexesMasquees) ? sections._annexesMasquees : []),
    [sections._annexesMasquees],
  );
  const annexesToutesMasquees = ['A1', 'A2', 'A3'].every(id => annexesMasquees.includes(id));
  const nbSectionsPerso = sections._sectionsPersonnalisees?.length || 0;
  const numeroRacine = (cle: CleSectionRapport) => numeroSectionRacine(profilRapport, cle, nbSectionsPerso);
  const titreDefaut = (cle: string): string => {
    switch (cle) {
      case 'preparation':
        return `${numeroRacine('deroulement')}.1. Préparation`;
      case 'reunionOuverture':
        return `${numeroRacine('deroulement')}.2. Réunion d'ouverture`;
      case 'verificationSite':
        return `${numeroRacine('deroulement')}.3. Phase de vérification sur site`;
      case 'reunionCloture':
        return `${numeroRacine('deroulement')}.4. Réunion de clôture`;
      case 'resultsIntro':
        return `${numeroRacine('resultats')}.1. Introduction`;
      case 'resultsAnalysis':
        return `${numeroRacine('resultats')}.2. Analyse approfondie`;
      default:
        return titreRacineNumerote(profilRapport, cle as CleSectionRapport, nbSectionsPerso);
    }
  };

  // Référence stable et lisible du rapport, dérivée de la date de la
  // surveillance (et non du jour d'export). Persistée avec la page de garde.
  const referenceRapport = useMemo(
    () => construireReferenceRapport(aerodrome?.code_oaci, surveillance?.date_debut),
    [surveillance?.date_debut, aerodrome?.code_oaci],
  );
  const referenceActuelle = pageGardeFields.reference || referenceRapport;

  useEffect(() => {
    setPageGardeFields(prev => (prev.reference ? prev : { ...prev, reference: referenceRapport }));
  }, [referenceRapport]);

  const handlePageGardeChange = (field: string, value: string) => {
    setPageGardeFields(prev => ({ ...prev, [field]: value }));
  };

  const chargerDocumentsWord = useCallback(async () => {
    if (!surveillanceId) return;
    setDocumentsWordChargement(true);
    try {
      const reponse = await authFetch(`/api/rapports/onlyoffice?surveillanceId=${encodeURIComponent(surveillanceId)}`);
      const data = await reponse.json().catch(() => ({})) as Partial<ReponseVersionsOnlyOffice> & { error?: string; schemaManquant?: boolean };
      if (!reponse.ok) {
        throw new Error(data.error || `Erreur HTTP ${reponse.status}`);
      }
      setDocumentsWord(Array.isArray(data.versions) ? data.versions : []);
      setOnlyOfficeConfigure(Boolean(data.configure));
      setDocumentsWordErreur(
        data.schemaManquant
          ? "Schéma Word ONLYOFFICE absent : exécutez le lot SQL 04_evolutions_metier.sql dans Supabase."
          : null,
      );
    } catch (err) {
      setDocumentsWordErreur(err instanceof Error ? err.message : 'Impossible de charger les versions Word.');
    } finally {
      setDocumentsWordChargement(false);
    }
  }, [surveillanceId]);

  useEffect(() => {
    void chargerDocumentsWord();
  }, [chargerDocumentsWord]);

  useEffect(() => {
    if (showVersionHistory) void chargerDocumentsWord();
  }, [showVersionHistory, chargerDocumentsWord]);

  const sectionsRef = useRef(sections);
  sectionsRef.current = sections;
  const pageGardeFieldsRef = useRef(pageGardeFields);
  pageGardeFieldsRef.current = pageGardeFields;

  const statistiques = useMemo(() => statistiquesSectionsRapport(sections), [sections]);
  const versionsRapport = useMemo(
    () => lireVersionsRapport(surveillance?.rapport_versions).slice().reverse(),
    [surveillance?.rapport_versions],
  );

  const occurrencesRecherche = useMemo(() => {
    const cible = rechercheRapport.trim().toLowerCase();
    if (!cible) return 0;
    let total = 0;
    for (const cle of toutesLesClesSections(sections)) {
      const texte = texteBrutHtml(lireContenuSection(sections, cle)).toLowerCase();
      let curseur = 0;
      while (curseur <= texte.length) {
        const idx = texte.indexOf(cible, curseur);
        if (idx === -1) break;
        total++;
        curseur = idx + cible.length;
      }
    }
    return total;
  }, [rechercheRapport, sections]);

  const mettreAJourSection = useCallback((cle: string, valeur: string) => {
    setSections(prev => ecrireContenuSection(prev, cle, valeur));
  }, []);

  const changerTitreSection = useCallback((cle: string, titre: string) => {
    if (estClePersonnalisee(cle)) {
      const id = cle.slice('perso:'.length);
      setSections(prev => ({
        ...prev,
        _sectionsPersonnalisees: (prev._sectionsPersonnalisees || []).map(s =>
          s.id === id ? { ...s, titre } : s,
        ),
      }));
      return;
    }
    setSections(prev => ({
      ...prev,
      _titresSections: { ...(prev._titresSections || {}), [cle]: titre },
    }));
  }, []);

  const ajouterSectionPersonnalisee = useCallback(() => {
    const id = `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const nouvelle: SectionPersonnaliseeRapport = {
      id,
      titre: 'Nouvelle section',
      contenu: '',
    };
    setSections(prev => ({
      ...prev,
      _sectionsPersonnalisees: [...(prev._sectionsPersonnalisees || []), nouvelle],
    }));
    toast('success', 'Nouvelle section ajoutée en fin de rapport rédigé. Modifiez son titre et son contenu.', 'Section ajoutée', 4000);
    setTimeout(() => {
      const ligne = document.querySelector<HTMLElement>(`[data-section-cle="perso:${id}"]`);
      if (ligne) {
        ligne.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const input = ligne.querySelector<HTMLInputElement>('input.rapport-titre-champ');
        input?.focus();
        input?.select();
      }
    }, 150);
  }, []);

  const supprimerSectionPersonnalisee = useCallback(async (id: string) => {
    const cle = `perso:${id}`;
    const section = sectionsRef.current._sectionsPersonnalisees?.find(s => s.id === id);
    const confirme = await confirmDialog({
      title: 'Supprimer cette section ?',
      message: `La section « ${section?.titre || 'Nouvelle section'} » et son contenu seront supprimés du rapport.`,
      confirmLabel: 'Supprimer',
      variant: 'danger',
    });
    if (!confirme) return;
    setSections(prev => ({
      ...prev,
      _sectionsPersonnalisees: (prev._sectionsPersonnalisees || []).filter(s => s.id !== id),
    }));
    if (sectionActiveCle === cle) {
      setSectionActiveCle(null);
      setEditeurActif(null);
    }
    toast('success', 'Section supprimée.', 'Rapport', 3000);
  }, [sectionActiveCle]);

  const basculerAnnexe = useCallback((id: string, masquer: boolean) => {
    setSections(prev => {
      const actuelles = Array.isArray(prev._annexesMasquees) ? prev._annexesMasquees : [];
      const suivantes = masquer
        ? [...new Set([...actuelles, id])]
        : actuelles.filter(x => x !== id);
      return { ...prev, _annexesMasquees: suivantes };
    });
    if (masquer) {
      toast(
        'info',
        `Annexe ${id.slice(0, 1)}-${id.slice(1)} retirée du rapport. Les données réelles de la surveillance ne sont pas modifiées.`,
        'Annexes',
        4000,
      );
    }
  }, []);

  const focusEditeur = useCallback((editeur: Editor, cle: string) => {
    setEditeurActif(editeur);
    setSectionActiveCle(cle);
  }, []);

  const detruireEditeur = useCallback((editeur: Editor) => {
    setEditeurActif(prev => (prev === editeur ? null : prev));
  }, []);

  /**
   * Applique un nouveau contenu issu d'AERORISQ ou d'une restauration :
   * enregistre d'abord une version restaurable, puis persiste immédiatement.
   */
  const appliquerSectionsAvecVersion = useCallback((
    nouvelles: SectionsRapport,
    pg?: Record<string, string>,
  ) => {
    const pageGarde = pg || pageGardeFieldsRef.current;
    useAppStore.getState().addRapportVersion?.(
      surveillanceId,
      nouvelles,
      user?.id || '',
      nomAuteur,
      pageGarde,
    );
    dernierSnapshotRef.current = Date.now();
    const rapportVersions = useAppStore.getState().surveillances.find(s => s.id === surveillanceId)?.rapport_versions;
    setSections(nouvelles);
    setPageGardeFields(pageGarde);
    void updateSurveillance(surveillanceId, {
      rapport_sections: serialiserRapportSections(nouvelles, pageGarde),
      ...(rapportVersions ? { rapport_versions: rapportVersions } : {}),
    });
  }, [surveillanceId, updateSurveillance, user?.id, nomAuteur]);

  const handleRemplacerPremier = useCallback(() => {
    const cible = rechercheRapport.trim();
    if (!cible) return;
    let suivantes = sectionsRef.current;
    for (const cle of toutesLesClesSections(suivantes)) {
      const resultat = remplacerTexteHtml(lireContenuSection(suivantes, cle), cible, remplacementRapport, false);
      if (resultat.remplacements > 0) {
        suivantes = ecrireContenuSection(suivantes, cle, resultat.html);
        setSections(suivantes);
        toast('success', 'Première occurrence remplacée.', 'Recherche et remplacement', 3000);
        return;
      }
    }
  }, [rechercheRapport, remplacementRapport]);

  const handleToutRemplacer = useCallback(() => {
    const cible = rechercheRapport.trim();
    if (!cible) return;
    let total = 0;
    let suivantes = sectionsRef.current;
    for (const cle of toutesLesClesSections(suivantes)) {
      const resultat = remplacerTexteHtml(lireContenuSection(suivantes, cle), cible, remplacementRapport, true);
      if (resultat.remplacements > 0) {
        suivantes = ecrireContenuSection(suivantes, cle, resultat.html);
        total += resultat.remplacements;
      }
    }
    if (total === 0) return;
    setSections(suivantes);
    toast('success', `${total} remplacement${total > 1 ? 's' : ''} effectué${total > 1 ? 's' : ''} dans le rapport.`, 'Recherche et remplacement', 4000);
  }, [rechercheRapport, remplacementRapport]);

  const reportContainerRef = useRef<HTMLDivElement>(null);

  /**
   * HTML du rapport à persister (rapport_html) : on fige le document sans les
   * contrôles d'édition (boutons « Modifier », inputs, zones contenteditable).
   * Sans cela, ces artefacts — rendus seulement quand le rapport est éditable —
   * sont capturés à la signature et réapparaissent en lecture seule côté
   * exploitant (bouton « Modifier » cliquable dans un rapport transmis).
   */
  const capturerRapportHtml = () => {
    const el = reportContainerRef.current;
    if (!el) return '';
    const clone = el.cloneNode(true) as HTMLElement;
    // Les titres et champs de la page de garde sont des <input> : on fige leur
    // valeur dans l'instantané HTML pour que le rapport archivé reste lisible.
    clone.querySelectorAll('input').forEach(input => {
      const valeur = (input as HTMLInputElement).value;
      const remplacement = document.createElement('span');
      remplacement.textContent = valeur;
      if (input.classList.contains('rapport-titre-champ')) {
        remplacement.className = 'rapport-titre-champ-valeur';
      }
      input.replaceWith(remplacement);
    });
    clone.querySelectorAll('[contenteditable]').forEach(n => n.removeAttribute('contenteditable'));
    clone.querySelectorAll('button, textarea, select').forEach(n => n.remove());
    return clone.innerHTML;
  };

  // Récupération des écarts de la surveillance (brouillons pendant la rédaction)
  const surveillanceEcarts = useCallback(() => {
    return getEcartsEffectifs(surveillanceId);
  }, [getEcartsEffectifs, surveillanceId]);

  // Progression de la mise en œuvre PAC (actions par écart + mesures à part).
  const synthesePacRapport = useMemo(
    () => construireSynthesePac({
      checklistPac: (surveillance as any)?.checklist_pac,
      ecarts,
    }),
    [surveillance, ecarts],
  );
  const sgsApplicableRapport = useMemo(() => isSGSApplicable(aerodrome || null), [aerodrome]);

  // Statistiques checklist (R2 : brouillons observateurs exclus — non vérifiés).
  const checklistStats = useMemo(() => {
    const items = checklistItemsEffectifs;
    const total = items.length;
    const valides = items.filter(i => estResultatValide(i, inspecteurs, utilisateurs));
    const sa = valides.filter(i => i.resultat === 'SA').length;
    const ns = valides.filter(i => i.resultat === 'NS').length;
    const na = valides.filter(i => i.resultat === 'NA').length;
    const nv = total - sa - ns - na;
    const taux = (sa + ns) > 0 ? Math.round((sa / (sa + ns)) * 100) : 0;
    return { total, sa, ns, nv, na, taux };
  }, [checklistItemsEffectifs, inspecteurs, utilisateurs]);

  // Génération du tableau de l'équipe
  const generateEquipeHtml = useCallback(() => {
    const equipeIds = getSurveillanceEquipeIds(surveillance, plannings);
    // Les comptes techniques d'experts externes sont listés via expertsRequis
    // (sans doublon dans le tableau de l'équipe).
    const membres = utilisateurs.filter(u => equipeIds.includes(u.id) && u.type_inspecteur !== 'expert_externe');
    const chefId = getSurveillanceChefId(surveillance, plannings);
    const expertsMembres = expertsRequis.map(expert => ({
      prenom: expert.nom,
      nom: '',
      specialites: expert.specialite || expert.organisme || 'Expert externe',
      role: 'expert_externe',
    }));
    return generateEquipeTableHtml([...membres, ...expertsMembres], chefId);
  }, [surveillance, utilisateurs, plannings, expertsRequis]);

  // Liste « Équipe d'inspection » de la page de garde (même source réelle que
  // le tableau de la section Équipe, formatée comme un bloc officiel).
  const lignesEquipePageGarde = useMemo(
    () => construireLignesEquipeInspection({
      surveillance,
      utilisateurs,
      inspecteurs,
      plannings,
      expertsExternes: expertsRequis,
    }),
    [surveillance, utilisateurs, inspecteurs, plannings, expertsRequis],
  );

  // Évaluation SGS de la surveillance (maturité PAOE pour les écarts SGS)
  const sgsEvalRapport = (surveillance as { sgs_evaluation_prepa?: any } | undefined)?.sgs_evaluation_prepa

  // Synthèse décisionnelle (commune écran / impression / exports) : lecture
  // rapide orientée performance et maintien du niveau de sécurité.
  const indicateursDecision = useMemo(() => construireIndicateursRapportSurveillance({
    profil,
    items: checklistItemsEffectifs,
    ecarts: surveillanceEcarts(),
    evaluationSgs: sgsEvalRapport,
  }), [profil, checklistItemsEffectifs, surveillanceEcarts, sgsEvalRapport]);
  const syntheseDecision = useMemo(() => construireSyntheseDecision({
    scoreGlobal: indicateursDecision.scoreGlobal,
    niveau: indicateursDecision.niveau,
    tendance: indicateursDecision.tendance,
    checklistTotal: indicateursDecision.checklist.total,
    tauxConformite: indicateursDecision.checklist.taux,
    ecarts: surveillanceEcarts(),
    domainesChecklist: indicateursDecision.domainesChecklist,
    profil: profilRapport,
  }), [indicateursDecision, surveillanceEcarts, profilRapport]);
  const decisionHtml = useMemo(() => syntheseDecisionVersHtml(syntheseDecision), [syntheseDecision]);

  // Historique de l'aérodrome (autres surveillances, évolution du risque/écarts/PAC).
  const historiqueSurveillance = useMemo(() => construireHistoriqueSurveillanceAerodrome({
    aerodromeId: aerodrome?.id || surveillance?.aerodrome_id || null,
    surveillanceCouranteId: surveillanceId,
    surveillanceCourante: surveillance || null,
    itemsCourants: checklistItemsEffectifs,
    ecartsCourants: surveillanceEcarts(),
    surveillances,
    checklistItemsParSurveillance: checklistItems,
    ecarts,
    profil,
  }), [aerodrome?.id, surveillance, surveillanceId, checklistItemsEffectifs, surveillanceEcarts, surveillances, checklistItems, ecarts, profil]);

  // Graphiques explicatifs/évolution (mêmes définitions que PDF/Word/impression).
  const graphiquesResultats = useMemo(() => construireGraphiquesResultats({
    indicateurs: indicateursDecision,
    historique: historiqueSurveillance,
    profil: profilRapport,
    sgsComposantes: Array.isArray((sgsEvalRapport as { composantes?: unknown[] } | null)?.composantes)
      ? ((sgsEvalRapport as { composantes: Array<{ label?: string; score?: number; niveauGlobal?: string }> }).composantes)
      : [],
  }), [indicateursDecision, historiqueSurveillance, profilRapport, sgsEvalRapport]);
  const graphiquesHtml = useMemo(() => graphiquesVersHtml(graphiquesResultats), [graphiquesResultats]);

  // Génération du tableau des écarts
  const generateEcartsTable = useCallback(() => {
    const enrichis = surveillanceEcarts().map(e => ({
      ...e,
      niveau_maturite: e.domaine === 'SGS' ? (maturiteEcart(e, sgsEvalRapport) || undefined) : undefined,
    }));
    return generateEcartsTableHtml(enrichis);
  }, [surveillanceEcarts, sgsEvalRapport]);

  // Génération du HTML des résultats (tableaux de bord chiffrés)
  const generateResultsHtml = useCallback(() => {
    if (!profil) return '<p>Données de risque non disponibles</p>';

    const items = checklistItemsEffectifs;
    const portee = surveillance?.portee || [];
    const hasSGS = portee.includes('SGS');

    // Statistiques par domaine
    const byDomaine: Record<string, { sa: number; ns: number; nv: number; total: number }> = {};
    items.forEach(item => {
      if (!byDomaine[item.domaine]) byDomaine[item.domaine] = { sa: 0, ns: 0, nv: 0, total: 0 };
      byDomaine[item.domaine].total++;
      // R2 : brouillon observateur = non vérifié.
      if (!estResultatValide(item, inspecteurs, utilisateurs)) byDomaine[item.domaine].nv++;
      else if (item.resultat === 'SA') byDomaine[item.domaine].sa++;
      else if (item.resultat === 'NS') byDomaine[item.domaine].ns++;
      else byDomaine[item.domaine].nv++;
    });

    const ecartsList = surveillanceEcarts();
    const globalTaux = checklistStats.taux;
    const globalColor = globalTaux >= 70 ? 'success' : globalTaux >= 50 ? 'warning' : 'danger';
    const totalDomaines = Object.keys(byDomaine).length;
    const domainesConformes = Object.entries(byDomaine).filter(([, s]) => ((s.sa + s.ns) > 0 ? Math.round((s.sa / (s.sa + s.ns)) * 100) : 0) >= 90).length;

    const sgsEval = surveillance?.sgs_evaluation_prepa as any;
    const sgsScore = sgsEval?.scoreGlobal;
    const sgsNiveau = sgsScore !== undefined ? getSgsMaturiteLabel(sgsScore) : null;

    // ── Résultats PAOE (SGS) : répartition des composantes par niveau ──
    const sgsComposantes: { label?: string; score?: number; niveauGlobal?: PAOELevel; elements?: { niveauGlobal?: PAOELevel }[] }[] =
      Array.isArray(sgsEval?.composantes) ? sgsEval.composantes : [];
    const paoeBreakdown: { niveau: PAOELevel; count: number }[] = (['absent', 'present', 'approprie', 'operationnel', 'efficace'] as PAOELevel[])
      .map((niveau) => ({ niveau, count: sgsComposantes.filter(c => c.niveauGlobal === niveau).length }))
      .filter(b => b.count > 0);
    const paoeBadgeColor: Record<PAOELevel, string> = {
      absent: 'badge danger',
      present: 'badge eleve',
      approprie: 'badge moyen',
      operationnel: 'badge primary',
      efficace: 'badge success',
    };
    const paoeScoreColor = (s: number) => s >= 80 ? 'success' : s >= 60 ? 'primary' : s >= 40 ? 'warning' : 'danger';
    const sgsColor = sgsScore !== undefined ? paoeScoreColor(sgsScore) : 'muted';

    let html = `
      <div class="space-y-5">

        <div class="card border-border">
          <div class="card-header">
            <div class="card-title text-sm">${hasSGS ? 'Maturité du SGS (PAOE — OACI Annexe 19)' : 'Taux de conformité global'}</div>
          </div>
          <div class="card-content">
            ${hasSGS ? `
            <div class="flex items-center justify-between mb-2">
              <span>
                <span class="text-3xl font-bold text-${sgsColor}">${sgsScore !== undefined ? sgsScore + '%' : 'N/A'}</span>
                <span class="text-sm text-muted-foreground ml-2">sur ${sgsComposantes.length} composante(s)</span>
              </span>
              ${sgsNiveau ? `<span class="badge ${sgsColor} text-sm px-3 py-1">${sgsNiveau}</span>` : '<span class="badge muted text-sm px-3 py-1">Non évalué</span>'}
            </div>
            <div class="progress h-2">
              <div class="progress-bar bg-${sgsColor}" style="width: ${sgsScore ?? 0}%"></div>
            </div>
            <div class="flex flex-wrap gap-3 mt-2 text-xs text-muted-foreground">
              ${paoeBreakdown.map(b => `<span>${PAOE_LABELS[b.niveau]} : <strong>${b.count}</strong></span>`).join('')}
            </div>
            ` : `
            <div class="flex items-center justify-between mb-2">
              <span>
                <span class="text-3xl font-bold ${globalColor === 'success' ? 'text-success' : globalColor === 'warning' ? 'text-warning' : 'text-danger'}">${checklistStats.taux}%</span>
                <span class="text-sm text-muted-foreground ml-2">sur ${checklistStats.total} point(s)</span>
              </span>
              <span class="badge ${globalColor === 'success' ? 'success' : globalColor === 'warning' ? 'warning' : 'danger'} text-sm px-3 py-1">
                ${globalTaux >= 70 ? 'Généralement conforme' : globalTaux >= 50 ? 'Partiellement conforme' : 'Non conforme'}
              </span>
            </div>
            <div class="progress h-2">
              <div class="progress-bar ${globalColor === 'success' ? 'bg-success' : globalColor === 'warning' ? 'bg-warning' : 'bg-danger'}" style="width: ${checklistStats.taux}%"></div>
            </div>
            <div class="flex gap-3 mt-2 text-xs text-muted-foreground">
              <span>SA : <strong class="text-success">${checklistStats.sa}</strong></span>
              <span>NS : <strong class="text-danger">${checklistStats.ns}</strong></span>
              <span>NV : <strong class="text-warning">${checklistStats.nv}</strong></span>
              <span class="ml-auto">${domainesConformes}/${totalDomaines} domaine(s) ≥ 90%</span>
            </div>
            `}
          </div>
        </div>

        <div class="card border-border">
          <div class="card-header">
            <div class="card-title text-sm">${hasSGS ? 'Résultats PAOE par composante' : 'Résultats par domaine'}</div>
          </div>
          <div class="card-content space-y-3">
    `;

    if (hasSGS) {
      if (sgsComposantes.length > 0) {
        sgsComposantes.forEach((comp) => {
          const cScore = comp.score ?? 0;
          const cColor = paoeScoreColor(cScore);
          const cNiveau = comp.niveauGlobal || 'absent';
          html += `
            <div class="p-3 rounded-lg border border-border">
              <div class="flex items-center justify-between mb-2">
                <span class="font-semibold text-sm">${comp.label || 'Composante'}</span>
                <span class="badge ${paoeBadgeColor[cNiveau]}">${PAOE_LABELS[cNiveau]}</span>
              </div>
              <div class="flex items-center justify-between mb-1 text-xs text-muted-foreground">
                <span>Score : <strong class="text-foreground">${cScore}%</strong></span>
                <span>${comp.elements?.length || 0} élément(s)</span>
              </div>
              <div class="progress h-1.5">
                <div class="progress-bar bg-${cColor}" style="width: ${cScore}%"></div>
              </div>
            </div>
          `;
        });
      } else if (sgsScore !== undefined) {
        html += `
          <div class="p-3 rounded-lg border border-${sgsColor}/30 bg-${sgsColor}/5">
            <div class="flex items-center justify-between mb-1">
              <span class="font-semibold text-sm">Système de Gestion de la Sécurité (SGS)</span>
              ${sgsNiveau ? `<span class="badge ${sgsColor}">${sgsNiveau}</span>` : '<span class="badge muted">Non évalué</span>'}
            </div>
            <div class="flex items-center gap-2 mt-2">
              <span class="text-2xl font-bold text-${sgsColor}">${sgsScore}%</span>
              <div class="flex-1 progress h-1.5">
                <div class="progress-bar bg-${sgsColor}" style="width: ${sgsScore}%"></div>
              </div>
            </div>
          </div>
        `;
      }
    } else {
      Object.entries(byDomaine).forEach(([domaine, stats]) => {
        const taux = (stats.sa + stats.ns) > 0 ? Math.round((stats.sa / (stats.sa + stats.ns)) * 100) : 0;
        const colorBar = taux >= 90 ? 'bg-success' : taux >= 70 ? 'bg-warning' : taux >= 50 ? 'bg-warning/30' : 'bg-danger';
        html += `
          <div class="p-3 rounded-lg border border-border">
            <div class="flex items-center justify-between mb-2">
              <span class="font-semibold text-sm">${domaine}</span>
              <span class="${taux >= 90 ? 'text-success' : taux >= 70 ? 'text-warning' : 'text-danger'} font-semibold text-sm">${taux}%</span>
            </div>
            <div class="progress h-1.5 mb-2">
              <div class="progress-bar ${colorBar}" style="width: ${taux}%"></div>
            </div>
            <div class="flex gap-3 text-xs text-muted-foreground">
              <span>SA : <strong class="text-success">${stats.sa}</strong></span>
              <span>NS : <strong class="text-danger">${stats.ns}</strong></span>
              <span>NV : <strong class="text-warning">${stats.nv}</strong></span>
              <span class="ml-auto">${stats.total} point(s) vérifié(s)</span>
            </div>
          </div>
        `;
      });
    }

    if (ecartsList.length > 0) {
      html += `
        <div class="p-3 rounded-lg border border-border">
          <div class="flex items-center justify-between mb-2">
            <span class="font-semibold text-sm">Synthèse des écarts</span>
            <span class="badge outline">${ecartsList.length} écart(s)</span>
          </div>
          <div class="grid grid-cols-4 gap-2">
            ${(() => { const c = ecartsList.filter(e => e.domaine !== 'SGS' && e.niveau_risque === 'critique').length; return c > 0 ? `<div class="text-center p-2 bg-danger/10 rounded"><div class="text-lg font-bold text-danger">${c}</div><div class="text-xs text-muted-foreground">Critique</div></div>` : ''; })()}
            ${(() => { const c = ecartsList.filter(e => e.domaine !== 'SGS' && e.niveau_risque === 'eleve').length; return c > 0 ? `<div class="text-center p-2 bg-warning/10 rounded"><div class="text-lg font-bold text-warning">${c}</div><div class="text-xs text-muted-foreground">Élevé</div></div>` : ''; })()}
            ${(() => { const c = ecartsList.filter(e => e.domaine !== 'SGS' && e.niveau_risque === 'moyen').length; return c > 0 ? `<div class="text-center p-2 bg-warning/10 rounded"><div class="text-lg font-bold text-warning">${c}</div><div class="text-xs text-muted-foreground">Moyen</div></div>` : ''; })()}
            ${(() => { const c = ecartsList.filter(e => e.domaine !== 'SGS' && (e.niveau_risque === 'faible' || e.niveau_risque === 'tres_faible')).length; return c > 0 ? `<div class="text-center p-2 bg-gray-100 rounded"><div class="text-lg font-bold text-gray-600">${c}</div><div class="text-xs text-muted-foreground">Faible</div></div>` : ''; })()}
          </div>
          ${ecartsList.some(e => e.domaine === 'SGS') ? `<p class="text-xs text-muted-foreground mt-2">Écarts SGS évalués selon la maturité PAOE (voir Annexe A-2).</p>` : ''}
          <p class="text-xs text-muted-foreground mt-2">Se référer à l'<strong>Annexe A-2</strong> pour le détail complet.</p>
        </div>
      `;
    }

    const htmlPacRapport = construireHtmlPacRapport(synthesePacRapport, {
      variante: 'editor',
      sgsApplicable: sgsApplicableRapport,
    });
    if (htmlPacRapport) html += htmlPacRapport;

    html += graphiquesHtml;
    html += `</div></div></div>`;
    return html;
  }, [profil, checklistItemsEffectifs, surveillanceId, checklistStats, surveillanceEcarts, surveillance, aerodrome, inspecteurs, utilisateurs, graphiquesHtml, synthesePacRapport, sgsApplicableRapport]);

  // ─── Contexte par type de surveillance ──────────────────────────────
  // ─── PAC existants de l'aérodrome (toutes surveillances) ────────────
  const aerodromeEcartsAll = useMemo(() => {
    if (!aerodrome) return [];
    return ecarts.filter(e => e.aerodrome_id === aerodrome.id);
  }, [ecarts, aerodrome]);

  const aerodromePacStats = useMemo(() => {
    const all = aerodromeEcartsAll;
    const total = all.length;
    const closed = all.filter(e => e.statut === 'cloture').length;
    const open = all.filter(e => e.statut !== 'cloture' && e.statut !== 'preuves_evaluees').length;
    const inReview = all.filter(e => e.statut === 'pac_accepte' || e.statut === 'preuves_soumises' || e.statut === 'preuves_evaluees').length;
    const overdue = all.filter(e => e.statut === 'en_retard').length;
    return { total, closed, open, inReview, overdue, taux: total > 0 ? Math.round((closed / total) * 100) : 0 };
  }, [aerodromeEcartsAll]);

  // ─── Génération complète du rapport avec IA ─────────────────────────
  const generateFullReport = useCallback(async () => {
    const aDejaDuContenu = toutesLesClesSections(sections).some(cle =>
      texteBrutHtml(lireContenuSection(sections, cle)).trim().length > 0,
    ) || (sections._sectionsPersonnalisees?.length || 0) > 0;
    if (aDejaDuContenu) {
      const confirme = await confirmDialog({
        title: 'Régénérer le rapport ?',
        message: "Le contenu actuel des sections sera remplacé par une nouvelle génération AERORISQ. Une version est archivée dans l'historique pour pouvoir revenir en arrière.",
        confirmLabel: 'Régénérer',
        variant: 'warning',
      });
      if (!confirme) return;
    }
    setIsGenerating(true);
    try {
      const ecartsList = surveillanceEcarts();
      const typeMeta = profilRapport;
      const items = checklistItemsEffectifs;
      const byDomaine: Record<string, { sa: number; ns: number; nv: number; total: number }> = {};
      items.forEach(item => {
        if (!byDomaine[item.domaine]) byDomaine[item.domaine] = { sa: 0, ns: 0, nv: 0, total: 0 };
        byDomaine[item.domaine].total++;
        if (item.resultat === 'SA') byDomaine[item.domaine].sa++;
        else if (item.resultat === 'NS') byDomaine[item.domaine].ns++;
        else if (item.resultat === 'NV' || !item.resultat) byDomaine[item.domaine].nv++;
      });
      const domainesStr = Object.entries(byDomaine)
        .map(([d, s]) => `${d}: ${s.sa} SA / ${s.ns} NS / ${s.nv} NV (${s.total} pts, taux ${(s.sa + s.ns) > 0 ? Math.round((s.sa / (s.sa + s.ns)) * 100) : 0}%)`)
        .join('\n');
      const pacStatuses = ['pac_attendu', 'pac_soumis', 'pac_accepte', 'preuves_soumises', 'preuves_evaluees', 'en_retard', 'cloture'];
      const pacCount = ecartsList.filter(e => pacStatuses.includes(e.statut)).length;
      const closedCount = ecartsList.filter(e => e.statut === 'cloture').length;
      const overdueCount = ecartsList.filter(e => e.statut === 'en_retard').length;
      const ecartsStr = ecartsList.map(e => {
        const estSgs = e.domaine === 'SGS'
        const label = libelleNiveauEcart(e, { evaluation: sgsEvalRapport })
        return `- ${e.reference}: ${e.libelle.replace(/<[^>]*>/g, '').substring(0, 120)} — ${estSgs ? 'Maturité SGS' : 'Niveau'}: ${label} — Statut: ${libelleStatutEcart(e.statut)}${!estSgs && e.cellule_risque_oaci ? ` — OACI: ${e.cellule_risque_oaci}` : ''}`
      }).join('\n');
      const sgsEval = surveillance?.sgs_evaluation_prepa as any;
      const portee = Array.isArray(surveillance?.portee) ? surveillance.portee.join(', ') : surveillance?.portee || 'N/A';
      const synthesePacContexte = construireSynthesePac({
        checklistPac: (surveillance as any)?.checklist_pac,
        ecarts,
      });
      const textePacContexte = construireTextePacRapport(synthesePacContexte, isSGSApplicable(aerodrome || null));

      // PAC existants de l'aérodrome
      const pacAeroHistorique = aerodromeEcartsAll.length > 0
        ? `\nPAC ANTÉRIEURS DE L'AÉRODROME (toutes inspections):
- Total PAC: ${aerodromePacStats.total}
- Clôturés: ${aerodromePacStats.closed}
- En cours: ${aerodromePacStats.open}
- En évaluation: ${aerodromePacStats.inReview}
- En retard: ${aerodromePacStats.overdue}
- Taux de clôture global: ${aerodromePacStats.taux}%`
        : '\nAucun PAC antérieur pour cet aérodrome.';
      const historiqueStr = historiqueSurveillance.points.length > 0
        ? `\nHISTORIQUE DES SURVEILLANCES DE L'AÉRODROME (${historiqueSurveillance.nbSurveillances}):
${historiqueSurveillance.points.map(p => `- ${p.libelle} (${p.typeLabel}) : conformité ${p.conformite ?? 'N/A'}% ; écarts ${p.ecartsTotal} dont ${p.ecartsClotures} clôturés, ${p.ecartsCritiques} critiques, ${p.ecartsEnRetard} en retard ; PAC ${p.pacClotures}/${p.pacTotal} clôturés (${p.tauxCloturePac ?? 'N/A'}%)`).join('\n')}
ÉVOLUTION DU SCORE DE RISQUE: ${historiqueSurveillance.evolutionRisque.map(p => `${p.libelle}: ${p.valeur}/100`).join(' → ') || 'N/A'}`
        : '';

      const typeFocus = typeMeta.iaFocus;
      const typeLabel = typeMeta.label;

      const context = `
TYPE DE SURVEILLANCE: ${typeLabel} (${surveillance?.type})
INSTRUCTIONS SPÉCIFIQUES: ${typeFocus}

AÉRODROME: ${aerodrome?.nom} (${aerodrome?.code_oaci})
PÉRIODE: ${surveillance?.date_debut ? formatDateCourte(surveillance.date_debut) : 'N/A'} → ${surveillance?.date_fin ? formatDateCourte(surveillance.date_fin) : 'N/A'}
PORTÉE: ${portee}
SCORE RISQUE: ${profil?.score_global || 'N/A'}/100 — NIVEAU: ${profil?.niveau || 'N/A'} — TENDANCE: ${profil?.tendance || 'stable'}

PROFIL DE RISQUE DÉTAILLÉ:
- C1 (Maturité SGS): ${profil?.c1 || 'N/A'}/100
- C2 (Efficacité PAC): ${profil?.c2 || 'N/A'}/100
- C3 (Conformité): ${profil?.c3 || 'N/A'}/100
- C4 (Charge critique): ${profil?.c4 || 'N/A'}/100
- C5 (Résilience): ${profil?.c5 || 'N/A'}/100
${profil?.prediction_3m ? `- Prédiction 3 mois: ${profil.prediction_3m}/100` : ''}
${profil?.prediction_6m ? `- Prédiction 6 mois: ${profil.prediction_6m}/100` : ''}

RÉSULTATS CHECKLIST:
- Total: ${checklistStats.total} points vérifiés
- SA (Satisfaisant): ${checklistStats.sa}
- NS (Non Satisfaisant): ${checklistStats.ns}
- NV (Non Vérifié): ${checklistStats.nv}
- Taux de conformité global: ${checklistStats.taux}%

RÉSULTATS PAR DOMAINE:
${domainesStr}

ÉCARTS CONSTATÉS (cette surveillance):
- Total: ${ecartsList.length}
- Clôturés: ${closedCount}
- En retard: ${overdueCount}
- Avec PAC: ${pacCount}

DÉTAIL DES ÉCARTS:
${ecartsStr || 'Aucun écart'}
${pacAeroHistorique}
${historiqueStr}

SGS:
${sgsEval ? `Score PAOE: ${sgsEval.scoreGlobal}% (${getSgsMaturiteLabel(sgsEval.scoreGlobal)}) — ${sgsEval.composantes?.length || 0} composante(s)` : 'Non évalué / Non inclus'}

${textePacContexte ? `${textePacContexte}\n` : ''}
`;

      const activeSections = profilRapport.sections as readonly string[];
      const sectionKeys: Record<string, string> = {
        resume: '"resume": "RÉSUMÉ EXÉCUTIF DÉCISIONNEL — Synthèse claire et actionnable pour la décision : niveau de sécurité, conformité, risques critiques, priorités immédiates et orientation performance"',
        introduction: '"introduction": "INTRODUCTION ET CONTEXTE — Objet, cadre réglementaire, périmètre, enjeux de sécurité et attentes de performance"',
        methodologie: '"methodologie": "MÉTHODOLOGIE ET DÉMARCHE — Expliquer précisément la démarche scientifique utilisée : documents examinés, entretiens, vérifications sur site, échantillonnage, checklist et critères d\'évaluation, méthode d\'analyse du risque C1-C5, preuves mobilisées et limites éventuelles"',
        equipe: '"equipe": "ÉQUIPE D\'INSPECTION — 1 à 2 phrases introductives présentant la composition et les rôles de l\'équipe de surveillance (chef d\'équipe et membres, répartition des responsabilités). Le tableau des membres est généré automatiquement, l\'IA rédige uniquement le paragraphe d\'introduction."',
        deroulement: [
          '"preparation": "DÉROULEMENT - Préparation (documents revus, objectifs, organisation)"',
          '"reunionOuverture": "DÉROULEMENT - Réunion d\'ouverture (participants, points abordés, attentes)"',
          '"verificationSite": "DÉROULEMENT - Phase de vérification sur site (zones, activités, preuves observées)"',
          '"reunionCloture": "DÉROULEMENT - Réunion de clôture (constats présentés, réponses de l\'exploitant, suites)"',
        ].join(',\n  '),
        resultats: [
          '"preoccupations": "POINTS DE VIGILANCE / PRÉOCCUPATIONS DE SÉCURITÉ — Risques immédiats et points nécessitant une décision rapide"',
          '"resultsIntro": "INTRODUCTION DES RÉSULTATS — Périmètre, sources et méthode de lecture des résultats"',
          '"resultsAnalysis": "ANALYSE DÉTAILLÉE ET EXHAUSTIVE DES RÉSULTATS — Interpréter chaque domaine, les écarts, les PAC, le SGS/PAOE et le profil C1-C5 en langage clair, la tendance, les causes, les conséquences, les priorités et l\'impact sur le maintien d\'un niveau de sécurité acceptable"',
        ].join(',\n  '),
        recommandations: '"recommandations": "RECOMMANDATIONS — Actions correctives hiérarchisées et mesurables (priorité, échéance, indicateur de performance attendu)"',
      };
      const jsonSchema = [
        ...(activeSections.includes('resume') ? [sectionKeys.resume] : []),
        ...(activeSections.includes('introduction') ? [sectionKeys.introduction] : []),
        ...(activeSections.includes('methodologie') ? [sectionKeys.methodologie] : []),
        ...(activeSections.includes('equipe') ? [sectionKeys.equipe] : []),
        ...(activeSections.includes('deroulement') ? [sectionKeys.deroulement] : []),
        ...(activeSections.includes('resultats') ? [sectionKeys.resultats] : []),
        ...(activeSections.includes('recommandations') ? [sectionKeys.recommandations] : []),
        ...(activeSections.includes('conclusion') ? ['"conclusion": "CONCLUSION — Bilan décisionnel : niveau de sécurité, conformité, engagements de performance et prochaines échéances"'] : []),
      ].join(',\n  ');

      const prompt = `Tu es un expert en sécurité aéronautique à l'ANACIM Sénégal. Tu rédiges un rapport de ${typeMeta.label} technique, scientifique, détaillé et professionnel destiné à un exploitant d'aérodrome et aux décideurs.

Contexte:
${context}

Exigences de rédaction :
- chaque section doit être développée de façon détaillée et exhaustive, factuelle et traçable (pas de phrases génériques) ;
- la méthodologie et la démarche doivent toujours être expliquées (ce qui a été examiné, vérifié, comment, avec quelles preuves et limites) ;
- l'analyse des résultats doit couvrir tous les domaines, les écarts, les PAC, le SGS/PAOE, le profil C1-C5, la tendance et les priorités ;
- le rapport doit permettre une prise de décision rapide, orientée vers la performance et le maintien d'un niveau de sécurité acceptable (priorités immédiates, échéances, indicateurs de suivi) ;
- adapte le contenu au type de surveillance "${typeMeta.label}" et au périmètre réel de la surveillance.

Réponds UNIQUEMENT avec un objet JSON valide. Génère UNIQUEMENT les sections suivantes (adaptées au type de surveillance "${typeMeta.label}") :
{
  ${jsonSchema}
}

Ne mets aucun texte avant ou après le JSON. Utilise du HTML simple et SANS styles inline : paragraphes <p> pour le corps, listes <ul>/<li> si besoin, et <h3> uniquement pour les sous-titres. N'utilise JAMAIS les balises h1, h2 ou des attributs style="font-size:..." — la mise en forme (titre 14pt, sous-titre 13pt, corps 12pt) est appliquée automatiquement par le rapport.`;


      const generatedContent = await generateWithIA(prompt, { aerodromeId: aerodrome?.id });
      let parsed: Record<string, string> = {};
      try {
        const jsonMatch = generatedContent.match(/\{[\s\S]*\}/);
        if (jsonMatch) parsed = JSON.parse(jsonMatch[0]);
      } catch { /* fallback parsing */ }

      const newSections: SectionsRapport = {
        resume: '',
        introduction: '',
        methodologie: '',
        equipe: '',
        deroulement: { preparation: '', reunionOuverture: '', verificationSite: '', reunionCloture: '' },
        preoccupations: '',
        recommandations: '',
        conclusion: '',
        resultsIntro: '',
        resultsAnalysis: '',
        _titresSections: {},
        _sectionsPersonnalisees: [],
        _annexesMasquees: sections._annexesMasquees || [],
      };
      if (Object.keys(parsed).length > 0) {
        if (parsed.resume) newSections.resume = harmoniserHtml(parsed.resume);
        if (parsed.introduction) newSections.introduction = harmoniserHtml(parsed.introduction);
        if (parsed.methodologie) newSections.methodologie = harmoniserHtml(parsed.methodologie);
        if (parsed.equipe) newSections.equipe = harmoniserHtml(parsed.equipe);
        if (parsed.preoccupations) newSections.preoccupations = harmoniserHtml(parsed.preoccupations);
        if (parsed.recommandations) newSections.recommandations = harmoniserHtml(parsed.recommandations);
        if (parsed.conclusion) newSections.conclusion = harmoniserHtml(parsed.conclusion);
        if (parsed.resultsIntro) newSections.resultsIntro = harmoniserHtml(parsed.resultsIntro);
        if (parsed.resultsAnalysis) newSections.resultsAnalysis = harmoniserHtml(parsed.resultsAnalysis);
        if (parsed.preparation) newSections.deroulement.preparation = harmoniserHtml(parsed.preparation);
        if (parsed.reunionOuverture) newSections.deroulement.reunionOuverture = harmoniserHtml(parsed.reunionOuverture);
        if (parsed.verificationSite) newSections.deroulement.verificationSite = harmoniserHtml(parsed.verificationSite);
        if (parsed.reunionCloture) newSections.deroulement.reunionCloture = harmoniserHtml(parsed.reunionCloture);
      } else {
        // Fallback: parsing par sections (ancien format)
        const lines = generatedContent.split('\n');
        let currentSection = '';
        for (const line of lines) {
          if (line.includes('RÉSUMÉ EXÉCUTIF')) currentSection = 'resume';
          else if (line.includes('INTRODUCTION ET CONTEXTE')) currentSection = 'introduction';
          else if (line.includes('MÉTHODOLOGIE')) currentSection = 'methodologie';
          else if (line.includes('PRÉOCCUPATIONS')) currentSection = 'preoccupations';
          else if (line.includes('RECOMMANDATIONS')) currentSection = 'recommandations';
          else if (line.includes('CONCLUSION')) currentSection = 'conclusion';
          else if (line.includes('INTRODUCTION DES RÉSULTATS')) currentSection = 'resultsIntro';
          else if (line.includes('ANALYSE DES RÉSULTATS')) currentSection = 'resultsAnalysis';
          else if (line.includes('Préparation')) currentSection = 'preparation';
          else if (line.includes("Réunion d'ouverture")) currentSection = 'reunionOuverture';
          else if (line.includes('Phase de vérification')) currentSection = 'verificationSite';
          else if (line.includes('Réunion de clôture')) currentSection = 'reunionCloture';
          else if (currentSection && line.trim()) {
            if (currentSection === 'preparation') newSections.deroulement.preparation += line + '<br/>';
            else if (currentSection === 'reunionOuverture') newSections.deroulement.reunionOuverture += line + '<br/>';
            else if (currentSection === 'verificationSite') newSections.deroulement.verificationSite += line + '<br/>';
            else if (currentSection === 'reunionCloture') newSections.deroulement.reunionCloture += line + '<br/>';
            else if (currentSection === 'resume') newSections.resume += line + '<br/>';
            else if (currentSection === 'introduction') newSections.introduction += line + '<br/>';
            else if (currentSection === 'methodologie') newSections.methodologie += line + '<br/>';
            else if (currentSection === 'preoccupations') newSections.preoccupations += line + '<br/>';
            else if (currentSection === 'recommandations') newSections.recommandations += line + '<br/>';
            else if (currentSection === 'conclusion') newSections.conclusion += line + '<br/>';
            else if (currentSection === 'resultsIntro') newSections.resultsIntro += line + '<br/>';
            else if (currentSection === 'resultsAnalysis') newSections.resultsAnalysis += line + '<br/>';
          }
        }
      }

      appliquerSectionsAvecVersion(newSections);
      addNotification({
        user_id: user?.id || '',
        type: 'success',
        title: 'Rapport généré',
        message: 'Le rapport a été généré automatiquement par AERORISQ',
        canal: 'in_app',
      });
    } catch (error) {
      console.error('Erreur génération IA:', error);
      addNotification({
        user_id: user?.id || '',
        type: 'danger',
        title: 'Erreur',
        message: error instanceof Error && error.message
          ? error.message
          : 'Impossible de générer le rapport. Veuillez réessayer.',
        canal: 'in_app',
      });
    } finally {
      setIsGenerating(false);
    }
  }, [aerodrome, surveillance, profil, surveillanceEcarts, checklistStats, sections, user, addNotification, appliquerSectionsAvecVersion, historiqueSurveillance]);

  // Améliorer une section avec IA
  const improveSection = useCallback(async (sectionKey: string, currentContent: string, sectionTitle: string, userInstruction?: string) => {
    setIsImproving(true);
    try {
      const isRempli = currentContent && currentContent.trim() !== '';
      const ecartsList = surveillanceEcarts();
      const ecartsStr = ecartsList.map(e => {
        const estSgs = e.domaine === 'SGS'
        const label = libelleNiveauEcart(e, { evaluation: sgsEvalRapport })
        return `- ${e.reference}: ${e.libelle.replace(/<[^>]*>/g, '').substring(0, 120)} — ${estSgs ? 'Maturité SGS' : 'Niveau'}: ${label} — Statut: ${libelleStatutEcart(e.statut)}${!estSgs && e.cellule_risque_oaci ? ` — OACI: ${e.cellule_risque_oaci}` : ''}`
      }).join('\n');
      const sgsEval = surveillance?.sgs_evaluation_prepa as any;
      let richContext = '';
      if (sectionKey === 'resultsAnalysis') {
        richContext = `
RÉSULTATS COMPLETS:
- Taux conformité: ${checklistStats.taux}% (${checklistStats.sa} SA / ${checklistStats.ns} NS / ${checklistStats.nv} NV sur ${checklistStats.total} points)

PROFIL DE RISQUE:
- Score global: ${profil?.score_global || 'N/A'}/100 — ${profil?.niveau || 'N/A'} — Tendance: ${profil?.tendance || 'stable'}
- C1 Maturité SGS: ${profil?.c1 || 'N/A'}/100
- C2 Efficacité PAC: ${profil?.c2 || 'N/A'}/100
- C3 Conformité: ${profil?.c3 || 'N/A'}/100
- C4 Charge critique: ${profil?.c4 || 'N/A'}/100
- C5 Résilience: ${profil?.c5 || 'N/A'}/100
${profil?.effectiveness_score != null ? `- Efficacité PAC: ${profil.effectiveness_score}/100` : ''}

ÉCARTS:
${ecartsStr || 'Aucun écart'}

SGS: ${sgsEval ? `Score PAOE: ${sgsEval.scoreGlobal}% (${getSgsMaturiteLabel(sgsEval.scoreGlobal)})` : 'Non évalué'}
SCORE RISQUE: ${profil?.score_global || 'N/A'}/100 — TENDANCE: ${profil?.tendance || 'stable'}
`;
      }
      const context = `Aérodrome: ${aerodrome?.nom} (${aerodrome?.code_oaci})
Date: ${surveillance?.date_debut ? formatDateCourte(surveillance.date_debut) : 'N/A'} au ${surveillance?.date_fin ? formatDateCourte(surveillance.date_fin) : 'N/A'}
Type: ${surveillance?.type}
Score risque: ${profil?.score_global || 'N/A'}/100
Tendance: ${profil?.tendance || 'stable'}
Écarts: ${surveillanceEcarts().length}
Taux conformité: ${checklistStats.taux}%${richContext}`;

      const instructionPart = userInstruction
        ? `\nInstruction supplémentaire de l'utilisateur : ${userInstruction}\n`
        : '';

      const isAnalysis = sectionKey === 'resultsAnalysis';
      const prompt = isAnalysis && !isRempli
        ? `Tu es un expert en sécurité aéronautique à l'ANACIM Sénégal. Rédige l'analyse détaillée des résultats au format HTML simple et SANS styles inline (paragraphes <p>, listes <ul>/<li> si besoin, <h3> uniquement pour les sous-titres, jamais h1/h2 ni font-size inline — la mise en forme 16/14/12pt (Times New Roman) est appliquée par le rapport). Interprète les données suivantes de façon détaillée et exhaustive : analyse par domaine, distribution des écarts par niveau, analyse des PAC (taux de clôture, retards), interprétation du SGS/PAOE si applicable, tendance du risque, évolution historique, points prioritaires et orientations performance/maintien du niveau de sécurité. Sois pédagogique sans jargon excessif.${instructionPart}
Contexte: ${context}

N'inclus PAS le titre de la section dans le contenu.`
        : isRempli
          ? `Améliore et reformule le texte suivant de manière plus professionnelle, sans changer le sens. Le texte fait partie d'un rapport de surveillance aéronautique ANACIM.${instructionPart}
Contexte: ${context}

Titre de la section: ${sectionTitle}

Texte à améliorer:
${currentContent}

Renvoie uniquement le texte amélioré, en HTML simple et SANS styles inline (paragraphes <p>, listes <ul>/<li>, <h3> pour les sous-titres ; jamais h1/h2 ni font-size inline — la mise en forme 16/14/12pt Times New Roman est appliquée par le rapport), sans le titre de la section.`
          : `Tu es un expert en sécurité aéronautique à l'ANACIM Sénégal. Rédige la section "${sectionTitle}" d'un rapport de surveillance au format HTML simple et SANS styles inline (paragraphes <p>, listes <ul>/<li> si besoin, <h3> uniquement pour les sous-titres, jamais h1/h2 ni font-size inline — la mise en forme 16/14/12pt Times New Roman est appliquée par le rapport). Sois professionnel, précis, détaillé et technique.${instructionPart}
Contexte: ${context}

N'inclus PAS le titre de la section dans le contenu.`;
      const improved = await generateWithIA(prompt, { aerodromeId: aerodrome?.id });

      if (!improved || improved.trim() === '') {
        throw new Error('AERORISQ a renvoyé un contenu vide pour cette section.');
      }

      const suivantes = ecrireContenuSection(sections, sectionKey, harmoniserHtml(improved));
      appliquerSectionsAvecVersion(suivantes);

      addNotification({
        user_id: user?.id || '',
        type: 'success',
        title: 'Section améliorée',
        message: `La section "${sectionTitle}" a été améliorée par AERORISQ`,
        canal: 'in_app',
      });
      toast('success', `La section "${sectionTitle}" a été mise à jour par AERORISQ.`, 'Section améliorée', 5000);
    } catch (error) {
      const message = error instanceof Error && error.message
        ? error.message
        : "Impossible d'améliorer la section";
      addNotification({
        user_id: user?.id || '',
        type: 'danger',
        title: 'Erreur',
        message,
        canal: 'in_app',
      });
      toast('error', message, 'Erreur AERORISQ', 7000);
    } finally {
      setIsImproving(false);
    }
  }, [user, addNotification, aerodrome, surveillance, profil, surveillanceEcarts, checklistStats, sections, appliquerSectionsAvecVersion]);

  // Dictée vocale : insère le texte final dans l'éditeur riche actif.
  const editeurActifRef = useRef<Editor | null>(null);
  editeurActifRef.current = editeurActif;
  useEffect(() => {
    if (typeof window !== 'undefined' && 'webkitSpeechRecognition' in window) {
      const SpeechRecognition = (window as any).webkitSpeechRecognition;
      recognitionRef.current = new SpeechRecognition();
      recognitionRef.current.lang = 'fr-FR';
      recognitionRef.current.continuous = true;
      recognitionRef.current.interimResults = true;
      recognitionRef.current.onresult = (event: any) => {
        let transcript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (event.results[i].isFinal) transcript += event.results[i][0].transcript;
        }
        const editeur = editeurActifRef.current;
        if (transcript.trim() && editeur && !editeur.isDestroyed) {
          editeur.chain().focus().insertContent(transcript).run();
        }
      };
      recognitionRef.current.onerror = () => setIsDictating(false);
      recognitionRef.current.onend = () => setIsDictating(false);
    }
  }, []);

  const toggleDictation = () => {
    if (!recognitionRef.current) {
      addNotification({
        user_id: user?.id || '',
        type: 'warning',
        title: 'Non supporté',
        message: 'La dictée vocale n\'est pas supportée par ce navigateur',
        canal: 'in_app',
      });
      return;
    }
    if (isDictating) {
      recognitionRef.current.stop();
      setIsDictating(false);
    } else {
      if (!editeurActif || editeurActif.isDestroyed) {
        toast('warning', 'Cliquez dans une section du rapport avant de lancer la dictée.', 'Dictée vocale', 4000);
        return;
      }
      recognitionRef.current.start();
      setIsDictating(true);
    }
  };

  // Sauvegarde auto toutes les 15 s (document figé + sections).
  useEffect(() => {
    if (readOnly || isSigned) return;
    const interval = setInterval(() => {
      const rapportHtml = capturerRapportHtml();
      onSave?.(rapportHtml);
      setLastSaved(new Date());
      void updateSurveillance(surveillanceId, {
        rapport_html: rapportHtml,
        rapport_sections: serialiserRapportSections(sectionsRef.current, pageGardeFieldsRef.current),
      });
    }, 15000);
    return () => clearInterval(interval);
  }, [readOnly, isSigned, onSave, surveillanceId, updateSurveillance]);

  // Restaurer les sections depuis le stockage persistant au montage
  useEffect(() => {
    if (!surveillance) return;
    if (surveillance.rapport_sections) {
      const { sections: sectionsPersistees, pageGardeFields: pgPersistee } =
        lireRapportSectionsPersistees(surveillance.rapport_sections);
      setSections(prev => ({
        ...prev,
        ...sectionsPersistees,
        deroulement: { ...prev.deroulement, ...(sectionsPersistees.deroulement || {}) },
      }));
      if (Object.keys(pgPersistee).length > 0) {
        setPageGardeFields(prev => ({ ...prev, ...pgPersistee }));
      }
    }
  }, [surveillance?.id]);

  // Persister les sections à chaque modification (debounced 3 s) et créer
  // périodiquement un snapshot restaurable dans l'historique (30 s max).
  useEffect(() => {
    if (readOnly || isSigned || !surveillance) return;
    const timer = setTimeout(() => {
      const next = serialiserRapportSections(sectionsRef.current, pageGardeFieldsRef.current);
      if (surveillance.rapport_sections === next) return;
      const maintenant = Date.now();
      if (maintenant - dernierSnapshotRef.current >= 30000) {
        useAppStore.getState().addRapportVersion?.(
          surveillanceId,
          sectionsRef.current,
          user?.id || '',
          nomAuteur,
          pageGardeFieldsRef.current,
        );
        dernierSnapshotRef.current = maintenant;
      }
      const rapportVersions = useAppStore.getState().surveillances.find(s => s.id === surveillanceId)?.rapport_versions;
      setLastSaved(new Date());
      void updateSurveillance(surveillanceId, {
        rapport_sections: next,
        ...(rapportVersions ? { rapport_versions: rapportVersions } : {}),
      });
    }, 3000);
    return () => clearTimeout(timer);
  }, [sections, pageGardeFields, readOnly, isSigned, surveillance, surveillanceId, updateSurveillance, user?.id, nomAuteur]);

  // Générer le rapport IA uniquement si :
  // - le rapport n'est pas déjà signé/transmis
  // - aucune section sauvegardée n'a été trouvée
  // - les données aérodrome/surveillance sont chargées
  // - le type n'est PAS 'charge' (rapport chargé = pas de génration auto)
  useEffect(() => {
    if (readOnly || isSigned || rapportType === 'charge') return;
    if (!sections.resume && aerodrome && surveillance && !surveillance.rapport_sections) {
      generateFullReport();
    }
  }, [aerodrome?.code_oaci, readOnly, isSigned, rapportType]);

  // Contrôle qualité pré-génération : signale sans jamais bloquer ni modifier.
  const preflightCourant = useMemo(
    () => preflightRapportSurveillance({
      sections,
      profil,
      reference: referenceActuelle,
      pageGardeFields,
      ecarts: surveillanceEcarts(),
      items: checklistItemsEffectifs,
      surveillance,
      aerodrome,
      sectionsActives: [...profilRapport.sections],
    }),
    [sections, profil, referenceActuelle, pageGardeFields, surveillanceEcarts, checklistItemsEffectifs, surveillance, aerodrome, profilRapport],
  );

  const controlerAvantGeneration = useCallback(() => {
    const preflight = preflightCourant;
    if (!preflight.ok) {
      const message = formaterAlertesPreflight(preflight.alertes);
      toast('warning', `Contrôle qualité du rapport : ${preflight.alertes.length} point(s) à vérifier.\n${message}`, 'Contrôle qualité pré-génération', 9000);
      addNotification({
        user_id: user?.id || '',
        type: 'warning',
        title: 'Contrôle qualité pré-génération',
        message: preflight.alertes.map(a => a.message).join(' '),
        canal: 'in_app',
      });
    }
    return preflight;
  }, [preflightCourant, user?.id, addNotification]);

  // Génère le DOCX de référence à partir du modèle documentaire unique.
  const genererBlobRapportWord = async (): Promise<Blob> => {
    const { batirRapportSurveillanceWord } = await import('@/lib/services/rapportSurveillancePdf');
    return batirRapportSurveillanceWord({
      surveillance,
      aerodrome,
      profil,
      items: checklistItemsEffectifs,
      ecarts: surveillanceEcarts(),
      utilisateurs,
      expertsExternes: expertsRequis,
      sections,
      pageGardeFields,
      dgNom,
      reference: referenceActuelle,
      historique: historiqueSurveillance,
    });
  };

  // Édition Word avancée : le DOCX courant est envoyé au serveur, stocké, puis
  // ouvert dans ONLYOFFICE via une configuration signée.
  const handleOuvrirOnlyOffice = async () => {
    if (readOnly || isSigned) {
      toast('warning', 'Le rapport est verrouillé et ne peut pas être modifié.', 'Édition Word', 4000);
      return;
    }
    if (onlyOfficeChargement) return;
    setOnlyOfficeChargement(true);
    try {
      const blob = await genererBlobRapportWord();
      const nomFichier = `${sanitiserNomFichier(`Rapport_${aerodrome?.code_oaci || 'rapport'}_${referenceActuelle}`)}.docx`;
      const formulaire = new FormData();
      formulaire.append('surveillanceId', surveillanceId);
      formulaire.append('nomFichier', nomFichier);
      formulaire.append('fichier', blob, nomFichier);
      const reponse = await authFetch('/api/rapports/onlyoffice', { method: 'POST', body: formulaire });
      const data = await reponse.json().catch(() => ({})) as Partial<ReponseConfigurationOnlyOffice> & { error?: string; code?: string };
      if (!reponse.ok || !data.documentServerUrl || !data.config) {
        toast(
          'error',
          data.error || 'Impossible de préparer la session ONLYOFFICE.',
          data.code === 'ONLYOFFICE_NON_CONFIGURE' ? 'ONLYOFFICE non configuré' : 'Édition Word indisponible',
          9000,
        );
        return;
      }
      setOnlyOfficeSession(data as ReponseConfigurationOnlyOffice);
      void chargerDocumentsWord();
    } catch (err) {
      toast(
        'error',
        err instanceof Error ? err.message : 'Erreur de préparation de l’édition Word.',
        'ONLYOFFICE',
        8000,
      );
    } finally {
      setOnlyOfficeChargement(false);
    }
  };

  const telechargerDocumentWord = useCallback(async (document: DocumentWordRapportPublic) => {
    try {
      const reponse = await authFetch(`/api/rapports/onlyoffice/telecharger?id=${encodeURIComponent(document.id)}`);
      if (!reponse.ok) {
        const data = await reponse.json().catch(() => ({})) as { error?: string };
        throw new Error(data.error || `Erreur HTTP ${reponse.status}`);
      }
      const blob = await reponse.blob();
      const { downloadBlob } = await import('@/lib/pdfGenerator');
      downloadBlob(blob, document.nom_fichier || 'Rapport_surveillance.docx');
    } catch (err) {
      toast(
        'error',
        err instanceof Error ? err.message : 'Impossible de télécharger le document Word.',
        'Téléchargement Word',
        6000,
      );
    }
  }, []);

  // Export Word (.docx) via le moteur partagé ANACIM
  const handleExportDOCX = async () => {
    try {
      controlerAvantGeneration();
      const reference = referenceActuelle;
      const blob = await genererBlobRapportWord();
      const { downloadBlob } = await import('@/lib/pdfGenerator');
      downloadBlob(blob, `${sanitiserNomFichier(`Rapport_${aerodrome?.code_oaci || 'rapport'}_${reference}`)}.docx`);
      addNotification({
        user_id: user?.id || '',
        type: 'success',
        title: 'Document Word généré',
        message: 'Le rapport a été exporté au format Word (modèle ANACIM).',
        canal: 'in_app',
      });
    } catch (err) {
      addNotification({
        user_id: user?.id || '',
        type: 'danger',
        title: 'Erreur',
        message: err instanceof Error ? err.message : 'Erreur lors de la génération du document Word',
        canal: 'in_app',
      });
    }
  };

  const rapportHtmlContent = (
    pgFields: Record<string, string>,
    aero: any,
    surv: any,
    dgName: string,
    ref: string,
    equipeTable: string,
    ecartsTable: string,
    deroule: string,
    ecartsArray: any[],
  ) => {
    const ecartsList = ecartsArray;
    const titre = (cle: string, defaut?: string) => echapperHtml(titreSectionEffectif(sections, cle, defaut ?? titreDefaut(cle)));
    const itemsDoc = checklistItemsEffectifs;
    const indicateurs = construireIndicateursRapportSurveillance({
      profil,
      items: itemsDoc,
      ecarts: ecartsList,
      evaluationSgs: sgsEvalRapport,
    });
    const statsChecklist = indicateurs.checklist;
    const saCount = statsChecklist.sa;
    const nsCount = statsChecklist.ns;
    const nvCount = statsChecklist.nv;
    const naCount = statsChecklist.na;
    const tauxConformite = statsChecklist.taux;
    const byDomaineRows = indicateurs.domainesChecklist
      .map(d => `<tr><td>${d.domaine}</td><td>${d.sa}</td><td>${d.ns}</td><td>${d.nv}</td><td>${d.taux}%</td></tr>`)
      .join('');
    const critCount = indicateurs.ecarts.critiques;
    const compterHtml = (valeurs: string[]) => {
      const map = new Map<string, number>();
      for (const v of valeurs) map.set(v, (map.get(v) || 0) + 1);
      return [...map.entries()].map(([label, n]) => `${label} : ${n}`).join(' — ') || 'Aucun';
    };
    const resumeNiveaux = compterHtml(ecartsList.map(e => libelleNiveauEcart(e, { evaluation: sgsEvalRapport })));
    const resumeStatuts = compterHtml(ecartsList.map(e => libelleStatutEcart(e.statut)));
    const couleurScoreHtml = (v: number) => (v >= 60 ? '#0b7a54' : v >= 40 ? '#945c0c' : '#bd3434');
    const barresProfilHtml = indicateurs.criteres
      .filter(c => c.valeur != null)
      .map(c => {
        const valeur = Math.max(0, Math.min(100, c.valeur as number));
        return `<div class="bar-row"><span class="bar-label">${c.code} — ${c.label}</span><span class="bar-track"><span class="bar-fill" style="width:${valeur}%;background:${couleurScoreHtml(valeur)}"></span></span><span class="bar-value">${valeur}</span></div>`;
      })
      .join('');
    const totalChecklist = statsChecklist.total;
    const segmentHtml = totalChecklist > 0
      ? `<div class="seg-bar">
          ${statsChecklist.sa > 0 ? `<span class="seg" style="width:${(statsChecklist.sa / totalChecklist) * 100}%;background:#0b7a54"></span>` : ''}
          ${statsChecklist.ns > 0 ? `<span class="seg" style="width:${(statsChecklist.ns / totalChecklist) * 100}%;background:#bd3434"></span>` : ''}
          ${statsChecklist.nv > 0 ? `<span class="seg" style="width:${(statsChecklist.nv / totalChecklist) * 100}%;background:#945c0c"></span>` : ''}
          ${statsChecklist.na > 0 ? `<span class="seg" style="width:${(statsChecklist.na / totalChecklist) * 100}%;background:#48566e"></span>` : ''}
        </div>`
      : '';

    const originPrint = typeof window !== 'undefined' ? window.location.origin : '';
    const logoAnacimPrint = `${originPrint}/logo-anacim.png`;
    const logoAerorisqPrint = `${originPrint}/logo-aerorisq-mark.svg`;
    const drapeauPrint = `${originPrint}/drapeau_SN.png`;
    const dateReperePrint = surv?.date_fin || surv?.date_debut;
    const dateReperePrintValide = dateReperePrint ? new Date(dateReperePrint) : null;
    const anneePrint = dateReperePrintValide && !Number.isNaN(dateReperePrintValide.getTime())
      ? dateReperePrintValide.getFullYear()
      : new Date().getFullYear();
    const periodePrintBrute = dateReperePrintValide && !Number.isNaN(dateReperePrintValide.getTime())
      ? dateReperePrintValide.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
      : '';
    const periodePrint = periodePrintBrute ? periodePrintBrute.charAt(0).toUpperCase() + periodePrintBrute.slice(1) : '';
    const titreSurveillancePrint = [
      pgFields.titreLigne1 || 'Rapport de surveillance',
      pgFields.titreLigne2 ? corrigerDoublePrefixeSite(pgFields.titreLigne2) : nomAerodromeAvecCode(aero?.nom, aero?.code_oaci),
      String(anneePrint),
    ].filter(Boolean).join(' — ');
    const sousTitreSurveillancePrint = `Réf. : ${ref}${profilRapport.label ? ` · ${profilRapport.label}` : ''}`;

    const pageGardeHtml = `
      <div class="page-garde">
        <header class="page-garde-haut">
          <h1 class="page-garde-republique">République du Sénégal</h1>
          <img class="page-garde-drapeau" src="${drapeauPrint}" alt="Drapeau du Sénégal" />
          <p class="page-garde-devise">Un Peuple – Un But – Une Foi</p>
          <div class="page-garde-separateur"></div>
          <p class="page-garde-ministere">${echapperHtml(pgFields.ministere || 'MINISTÈRE DES TRANSPORTS TERRESTRES ET AÉRIENS')}</p>
          <img class="page-garde-logo" src="${logoAnacimPrint}" alt="ANACIM" />
          <p class="page-garde-agence">AGENCE NATIONALE DE L'AVIATION CIVILE ET DE LA MÉTÉOROLOGIE</p>
          <p class="page-garde-direction">${echapperHtml(pgFields.direction || 'DIRECTION DE LA NAVIGATION AÉRIENNE ET DES AÉRODROMES')}</p>
          <div class="page-garde-separateur"></div>
        </header>
        <div class="page-garde-titre-bloc">
          <h2 class="page-garde-titre">${echapperHtml(pgFields.titreLigne1 || 'Rapport de surveillance')}</h2>
          <p class="page-garde-ornement">************</p>
          <h3 class="page-garde-sous-titre">${echapperHtml(pgFields.titreLigne2 ? corrigerDoublePrefixeSite(pgFields.titreLigne2) : nomAerodromeAvecCode(aero?.nom, aero?.code_oaci))}</h3>
        </div>
        <div class="page-garde-meta">
          <div class="page-garde-meta-ligne"><span class="page-garde-meta-label">Date de l'inspection</span><span class="page-garde-meta-valeur">${echapperHtml(pgFields.dateInspection || `du ${surv?.date_debut ? formatDateCourte(surv.date_debut) : 'N/A'} au ${surv?.date_fin ? formatDateCourte(surv.date_fin) : 'N/A'}`)}</span></div>
          <div class="page-garde-meta-ligne"><span class="page-garde-meta-label">Référentiel</span><span class="page-garde-meta-valeur">${echapperHtml(pgFields.referentiel || ref)}</span></div>
          <div class="page-garde-meta-ligne"><span class="page-garde-meta-label">Référence</span><span class="page-garde-meta-valeur">${echapperHtml(pgFields.reference || ref)}</span></div>
        </div>
        ${lignesEquipePageGarde.length > 0 ? `
        <div class="page-garde-equipe">
          <div class="page-garde-equipe-label"><span>Équipe</span><span>d'inspection</span></div>
          <ul class="page-garde-equipe-liste">
            ${lignesEquipePageGarde.map(ligne => `<li>${echapperHtml(ligne)}</li>`).join('')}
          </ul>
        </div>` : ''}
        <div class="page-garde-bas">
          <div class="page-garde-mandataire">
            <span class="page-garde-bas-label">Mandataire</span>
            <p class="page-garde-mandataire-nom">${echapperHtml(pgFields.mandataire || dgName || 'Directeur général ANACIM')}</p>
            <p class="page-garde-mandataire-fonction">${echapperHtml(pgFields.fonctionMandataire || 'Directeur général ANACIM')}</p>
          </div>
          <div class="page-garde-cobrand">
            <img class="page-garde-cobrand-logo" src="${logoAerorisqPrint}" alt="" />
            <div>
              <p class="page-garde-cobrand-titre">Rédigé avec AERORISQ IA</p>
              <p class="page-garde-cobrand-sous">Intelligence des risques aéroportuaires · SGDA — ANACIM</p>
            </div>
          </div>
        </div>
        <p class="page-garde-confidentialite">Document confidentiel — diffusion restreinte</p>
      </div>
    `;

    const synthesePacPrint = construireSynthesePac({
      checklistPac: surv?.checklist_pac,
      ecarts: ecartsList,
    });
    const htmlPacPrint = construireHtmlPacRapport(synthesePacPrint, {
      variante: 'print',
      sgsApplicable: isSGSApplicable(aero || null),
    });

    const resultsHtml = `
      ${sections.resultsIntro ? `<h3>${titre('resultsIntro')}</h3><div class="results-intro">${sections.resultsIntro}</div>` : ''}
      <h3>Profil de risque</h3>
      <p>Score global : <strong>${indicateurs.scoreGlobal ?? 'N/A'}/100</strong> (tendance : ${indicateurs.libelleTendance})</p>
      <table>
        <tr><th scope="col">Critère</th><th scope="col">Valeur</th></tr>
        <tr><td>C1 — Maturité SGS</td><td>${indicateurs.criteres[0]?.libelle ?? 'N/A'}</td></tr>
        <tr><td>C2 — Efficacité PAC</td><td>${indicateurs.criteres[1]?.libelle ?? 'N/A'}</td></tr>
        <tr><td>C3 — Conformité</td><td>${indicateurs.criteres[2]?.libelle ?? 'N/A'}</td></tr>
        <tr><td>C4 — Charge critique</td><td>${indicateurs.criteres[3]?.libelle ?? 'N/A'}</td></tr>
        <tr><td>C5 — Résilience</td><td>${indicateurs.criteres[4]?.libelle ?? 'N/A'}</td></tr>
      </table>
      ${barresProfilHtml ? `<div class="bars"><div class="bars-title">Profil de risque (C1–C5)</div>${barresProfilHtml}</div>` : ''}
      <h3>Taux de conformité</h3>
      <div class="stats-grid">
        <div><div class="num">${saCount}</div><div class="label">SA</div></div>
        <div><div class="num">${nsCount}</div><div class="label">NS</div></div>
        <div><div class="num">${nvCount}</div><div class="label">NV</div></div>
        <div><div class="num">${naCount}</div><div class="label">NA</div></div>
      </div>
      ${segmentHtml}
      <div class="seg-legend"><span><i style="background:#0b7a54"></i>SA</span><span><i style="background:#bd3434"></i>NS</span><span><i style="background:#945c0c"></i>NV</span><span><i style="background:#48566e"></i>NA</span></div>
      <p>Taux de conformité : <strong>${tauxConformite}%</strong></p>
      ${critCount > 0 ? `<div style="background:#f8ebeb;border:1px solid #e9c2c2;border-radius:4pt;padding:8pt 12pt;margin:12pt 0"><strong style="color:#bd3434">Avertissement :</strong> ${critCount} écart(s) critique(s) nécessitent une action immédiate.</div>` : ''}
      <h3>Détail par domaine</h3>
      <table>
        <thead><tr><th scope="col">Domaine</th><th scope="col">SA</th><th scope="col">NS</th><th scope="col">NV</th><th scope="col">Taux</th></tr></thead>
        <tbody>${byDomaineRows || '<tr><td colspan="5">Aucun domaine évalué</td></tr>'}</tbody>
      </table>
      ${htmlPacPrint}
      ${sections.resultsAnalysis ? `<h3>${titre('resultsAnalysis')}</h3><div class="results-analysis">${sections.resultsAnalysis}</div>` : ''}
      ${graphiquesHtml}`;

    const entetePrint = (page: number, total: number) => `
<header class="report-header">
  <img class="anacim-mini" src="${logoAnacimPrint}" alt="ANACIM" />
  <div class="head-centre">
    <div class="doc-title">${echapperHtml(titreSurveillancePrint)}</div>
    <div class="doc-sub">${echapperHtml(sousTitreSurveillancePrint)}</div>
  </div>
  <div class="head-droite">
    <div class="head-page">Page ${page} sur ${total}</div>
    ${periodePrint ? `<div class="head-periode">${echapperHtml(periodePrint)}</div>` : ''}
  </div>
</header>`;

    const piedPrint = (page: number, total: number) => `
<footer class="report-footer">
  <div class="footer-row1">
    <span>Réf. ${echapperHtml(ref)}</span>
    <span>Document confidentiel</span>
    <span>Page ${page} / ${total}</span>
  </div>
  <div class="footer-cobrand">
    <img src="${logoAerorisqPrint}" alt="" />
    <span>Propulsé par <strong>AERORISQ IA</strong> — Intelligence des risques aéroportuaires</span>
  </div>
</footer>`;

    const pagesContenuPrint: Array<{ cle: string; titre: string; contenu: string }> = [];
    if (sectionActive('resume')) {
      pagesContenuPrint.push({ cle: 'resume', titre: titre('resume'), contenu: `${sections.resume || '<p>À compléter...</p>'}${decisionHtml}` });
    }
    if (sectionActive('introduction')) {
      pagesContenuPrint.push({ cle: 'introduction', titre: titre('introduction'), contenu: sections.introduction || '<p>À compléter...</p>' });
    }
    if (sectionActive('methodologie')) {
      pagesContenuPrint.push({ cle: 'methodologie', titre: titre('methodologie'), contenu: sections.methodologie || '<p>À compléter...</p>' });
    }
    if (sectionActive('equipe')) {
      pagesContenuPrint.push({ cle: 'equipe', titre: titre('equipe'), contenu: equipeTable });
    }
    if (sectionActive('deroulement')) {
      pagesContenuPrint.push({ cle: 'deroulement', titre: titre('deroulement'), contenu: deroule || '<p>À compléter...</p>' });
    }
    if (sectionActive('resultats')) {
      pagesContenuPrint.push({ cle: 'resultats', titre: titre('resultats'), contenu: resultsHtml });
    }
    if (sectionActive('preoccupations')) {
      pagesContenuPrint.push({ cle: 'preoccupations', titre: titre('preoccupations'), contenu: sections.preoccupations || '<p>Aucune préoccupation majeure identifiée.</p>' });
    }
    if (sectionActive('nonConformites')) {
      pagesContenuPrint.push({
        cle: 'nonConformites',
        titre: titre('nonConformites'),
        contenu: `
  <p>${ecartsList.length} écart(s) identifié(s). Synthèse ci-dessous ; la liste détaillée figure dans l'annexe A-2.</p>
  <p><strong>Répartition par niveau / maturité :</strong> ${resumeNiveaux}</p>
  <p><strong>Répartition par statut :</strong> ${resumeStatuts}</p>`,
      });
    }
    if (sectionActive('recommandations')) {
      pagesContenuPrint.push({ cle: 'recommandations', titre: titre('recommandations'), contenu: sections.recommandations || '<p>À compléter...</p>' });
    }
    if (sectionActive('conclusion')) {
      pagesContenuPrint.push({ cle: 'conclusion', titre: titre('conclusion'), contenu: sections.conclusion || '<p>À compléter...</p>' });
    }
    for (const s of sections._sectionsPersonnalisees || []) {
      const clePage = `perso:${s.id}`;
      pagesContenuPrint.push({
        cle: clePage,
        titre: echapperHtml(titreSectionEffectif(sections, clePage, 'Nouvelle section')),
        contenu: s.contenu || '<p>À compléter...</p>',
      });
    }
    if (sectionActive('annexes') && !annexesToutesMasquees) {
      pagesContenuPrint.push({
        cle: 'annexes',
        titre: titre('annexes'),
        contenu: `${!annexesMasquees.includes('A2') ? `<p><em>Les annexes détaillées sont disponibles dans le dossier de surveillance.</em></p><h3>Écarts constatés (${ecartsList.length})</h3>${ecartsTable}` : '<p><em>Annexe des écarts retirée du rapport.</em></p>'}`,
      });
    }

    const totalPagesPrint = 2 + pagesContenuPrint.length;
    const numeroPagePrint = (clePage: string): number | null => {
      const index = pagesContenuPrint.findIndex(p => p.cle === clePage);
      return index >= 0 ? index + 3 : null;
    };

    const sommaireEntrees: Array<{ label: string; pageCle: string; level: number }> = [];
    if (sectionActive('resume')) sommaireEntrees.push({ label: titre('resume'), pageCle: 'resume', level: 2 });
    if (sectionActive('introduction')) sommaireEntrees.push({ label: titre('introduction'), pageCle: 'introduction', level: 2 });
    if (sectionActive('methodologie')) sommaireEntrees.push({ label: titre('methodologie'), pageCle: 'methodologie', level: 2 });
    if (sectionActive('equipe')) sommaireEntrees.push({ label: titre('equipe'), pageCle: 'equipe', level: 2 });
    if (sectionActive('deroulement')) {
      sommaireEntrees.push(
        { label: titre('deroulement'), pageCle: 'deroulement', level: 2 },
        { label: titre('preparation'), pageCle: 'deroulement', level: 3 },
        { label: titre('reunionOuverture'), pageCle: 'deroulement', level: 3 },
        { label: titre('verificationSite'), pageCle: 'deroulement', level: 3 },
        { label: titre('reunionCloture'), pageCle: 'deroulement', level: 3 },
      );
    }
    if (sectionActive('resultats')) {
      sommaireEntrees.push(
        { label: titre('resultats'), pageCle: 'resultats', level: 2 },
        { label: titre('resultsIntro'), pageCle: 'resultats', level: 3 },
        { label: titre('resultsAnalysis'), pageCle: 'resultats', level: 3 },
      );
    }
    if (sectionActive('preoccupations')) sommaireEntrees.push({ label: titre('preoccupations'), pageCle: 'preoccupations', level: 2 });
    if (sectionActive('nonConformites')) sommaireEntrees.push({ label: titre('nonConformites'), pageCle: 'nonConformites', level: 2 });
    if (sectionActive('recommandations')) sommaireEntrees.push({ label: titre('recommandations'), pageCle: 'recommandations', level: 2 });
    if (sectionActive('conclusion')) sommaireEntrees.push({ label: titre('conclusion'), pageCle: 'conclusion', level: 2 });
    for (const s of sections._sectionsPersonnalisees || []) {
      const clePage = `perso:${s.id}`;
      sommaireEntrees.push({
        label: echapperHtml(titreSectionEffectif(sections, clePage, 'Nouvelle section')),
        pageCle: clePage,
        level: 2,
      });
    }
    if (sectionActive('annexes') && !annexesToutesMasquees) {
      sommaireEntrees.push({ label: titre('annexes'), pageCle: 'annexes', level: 2 });
    }
    const sommairePrint = sommaireEntrees.map(entree => `
      <li class="toc-niveau-${entree.level}">
        <a href="#page-${entree.pageCle}"><span>${entree.label}</span><span class="toc-page">${numeroPagePrint(entree.pageCle) ?? '—'}</span></a>
      </li>`).join('');

    const sectionsPrint = pagesContenuPrint.map(p => `
<section class="print-page" id="page-${p.cle}">
  ${entetePrint(numeroPagePrint(p.cle) ?? 0, totalPagesPrint)}
  <h2>${p.titre}</h2>
  <div class="section-content">${p.contenu}</div>
  ${piedPrint(numeroPagePrint(p.cle) || 0, totalPagesPrint)}
</section>`).join('\n');

    return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<title>Rapport de surveillance — ${aero?.nom} (${aero?.code_oaci})</title>
<style>
  @page { margin: 12mm 15mm; size: A4; }
  @media print { html, body { background: white; } }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: 'Times New Roman', Times, serif; font-size: 12pt; line-height: 1.6; color: #0d1726; }
  h1 { font-family: 'Helvetica Neue', Arial, sans-serif; font-size: 20pt; font-weight: 700; margin: 24pt 0 12pt; color: #0d1726; }
  h2 { font-family: 'Helvetica Neue', Arial, sans-serif; font-size: 14pt; font-weight: 600; margin: 20pt 0 10pt; color: #0d1726; border-bottom: 1px solid #cbd5e3; padding-bottom: 4pt; }
  h3 { font-family: 'Helvetica Neue', Arial, sans-serif; font-size: 12pt; font-weight: 600; margin: 16pt 0 8pt; color: #48566e; }
  p { margin: 6pt 0; text-align: justify; }
  blockquote { border-left: 3pt solid #965f10; margin: 8pt 0; padding: 6pt 10pt; background: #f7f9fc; font-style: italic; }
  mark { background: #fde68a; }
  a { color: #1a63c2; text-decoration: underline; }
  table { width: 100%; border-collapse: collapse; margin: 12pt 0; font-size: 10pt; }
  th, td { border: 1px solid #cbd5e3; padding: 6pt 8pt; text-align: left; vertical-align: top; }
  th { background: #eef2f8; font-weight: 600; }
  .print-page { display: flex; flex-direction: column; min-height: 262mm; page-break-after: always; break-after: page; }
  .print-page:last-of-type { page-break-after: auto; break-after: auto; }
  .print-cover { position: relative; min-height: 262mm; padding: 12pt 15pt 10pt; box-sizing: border-box; border: 1px solid #c9d8ea; border-top: 4px solid #1f3864; page-break-after: always; break-after: page; }
  .print-cover::before { content: ''; position: absolute; inset: 5px; border: 1px solid rgba(47, 95, 165, 0.22); pointer-events: none; }
  .report-header { flex: none; display: grid; grid-template-columns: 86px minmax(0, 1fr) auto; align-items: center; gap: 14pt; font-family: 'Times New Roman', Times, serif; margin-bottom: 12pt; padding-bottom: 6pt; border-bottom: 1.5px solid #1f3864; }
  .report-header .anacim-mini { max-height: 46px; max-width: 84px; width: auto; height: auto; display: block; object-fit: contain; }
  .report-header .head-centre { min-width: 0; text-align: center; }
  .report-header .doc-title { font-size: 11pt; font-weight: 700; color: #48566e; line-height: 1.3; }
  .report-header .doc-sub { margin-top: 2pt; font-size: 8.5pt; font-style: italic; color: #5f6c82; line-height: 1.35; }
  .report-header .head-droite { text-align: right; white-space: nowrap; }
  .report-header .head-page { font-size: 9.5pt; font-weight: 700; color: #48566e; }
  .report-header .head-periode { margin-top: 2pt; font-size: 8.5pt; color: #5f6c82; }
  .report-footer { flex: none; margin-top: auto; padding-top: 7pt; border-top: 1px solid #e2e8f1; font-family: 'Times New Roman', Times, serif; }
  .report-footer .footer-row1 { display: flex; align-items: center; justify-content: space-between; gap: 10pt; font-size: 8pt; color: #48566e; }
  .report-footer .footer-cobrand { display: flex; align-items: center; justify-content: center; gap: 5pt; margin-top: 5pt; font-family: Arial, Helvetica, sans-serif; font-size: 7pt; color: #5f6c82; }
  .report-footer .footer-cobrand img { width: 11pt; height: 11pt; border-radius: 2pt; display: block; }
  .report-footer .footer-cobrand strong { color: #48566e; font-weight: 700; }
  .print-cover .page-garde { flex: 1; display: flex; flex-direction: column; align-items: stretch; gap: 8pt; text-align: center; padding-top: 4pt; font-family: 'Times New Roman', Times, serif; color: #0d1726; }
  .page-garde .page-garde-haut { display: flex; flex-direction: column; align-items: center; gap: 2pt; width: 100%; }
  .page-garde .page-garde-haut > p { width: 100%; align-self: stretch; }
  .page-garde .page-garde-republique { margin: 0; border: none; font-family: 'Times New Roman', Times, serif; font-size: 20pt; font-weight: 700; letter-spacing: 0.02em; color: #0d1726; }
  .page-garde .page-garde-drapeau { height: 52pt; width: auto; max-width: 120pt; object-fit: contain; display: block; margin: 4pt auto 2pt; border: 1px solid #c9d8ea; }
  .page-garde .page-garde-devise { margin: 0; font-size: 11pt; font-style: italic; font-weight: 600; color: #0d1726; }
  .page-garde .page-garde-separateur { width: 100%; border-top: 1.5pt solid #1f3864; margin: 7pt 0 6pt; }
  .page-garde .page-garde-ministere { margin: 0 0 2pt; font-size: 12.5pt; font-weight: 700; color: #0d1726; text-transform: uppercase; letter-spacing: 0.02em; }
  .page-garde .page-garde-logo { height: 70px; max-width: 150px; width: auto; object-fit: contain; display: block; margin: 2pt auto; }
  .page-garde .page-garde-agence { margin: 3pt 0 0; font-size: 11pt; font-weight: 700; color: #0d1726; text-transform: uppercase; letter-spacing: 0.01em; }
  .page-garde .page-garde-direction { margin: 6pt 0 0; font-size: 11pt; font-weight: 700; color: #0d1726; text-transform: uppercase; letter-spacing: 0.01em; }
  .page-garde .page-garde-titre-bloc { width: 100%; max-width: 168mm; margin: 4pt auto 0; padding: 14pt 18pt; text-align: center; background: linear-gradient(180deg, #edf4fc 0%, #e1edfb 100%); border: 1px solid #c9d8ea; border-top: 3pt solid #2f5fa5; border-radius: 12pt; box-shadow: 0 4pt 10pt rgba(31, 56, 100, 0.08); }
  .page-garde .page-garde-titre { margin: 0; padding: 0; border: none; font-family: 'Times New Roman', Times, serif; font-size: 16pt; font-weight: 700; line-height: 1.3; color: #0d1726; }
  .page-garde .page-garde-ornement { margin: 7pt 0 5pt; font-size: 9pt; letter-spacing: 0.25em; color: #5b6b82; }
  .page-garde .page-garde-sous-titre { margin: 0; padding: 0; border: none; font-size: 14pt; font-style: italic; font-weight: 500; line-height: 1.3; color: #0d1726; }
  .page-garde .page-garde-meta { width: 100%; max-width: 168mm; margin: 4pt auto 0; padding: 2pt 0; border: 1px solid #c9d8ea; border-radius: 9pt; background: #ffffff; box-shadow: 0 3pt 8pt rgba(31, 56, 100, 0.05); text-align: left; overflow: hidden; }
  .page-garde .page-garde-meta-ligne { display: grid; grid-template-columns: 36% 1fr; align-items: center; gap: 10pt; padding: 6pt 12pt; border-bottom: 1px solid #e6edf6; }
  .page-garde .page-garde-meta-ligne:last-child { border-bottom: none; }
  .page-garde .page-garde-meta-label { font-size: 9pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.07em; color: #5b6b82; }
  .page-garde .page-garde-meta-valeur { font-size: 11pt; font-weight: 500; color: #0d1726; }
  .page-garde .page-garde-equipe { display: grid; grid-template-columns: 28% 72%; width: 100%; max-width: 168mm; margin: 4pt auto 0; border: 1px solid #c9d8ea; border-radius: 9pt; background: #ffffff; box-shadow: 0 3pt 8pt rgba(31, 56, 100, 0.06); overflow: hidden; text-align: left; }
  .page-garde .page-garde-equipe-label { display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 9pt 7pt; background: linear-gradient(180deg, #edf4fc 0%, #e1edfb 100%); color: #1f3864; font-size: 11pt; font-weight: 700; line-height: 1.3; text-align: center; border-right: 1px solid #c9d8ea; }
  .page-garde .page-garde-equipe-label span { display: block; }
  .page-garde .page-garde-equipe-liste { list-style: none; margin: 0; padding: 8pt 11pt; display: flex; flex-direction: column; gap: 3pt; }
  .page-garde .page-garde-equipe-liste li { position: relative; margin: 0; padding: 0 0 0 9pt; font-size: 10pt; line-height: 1.38; color: #0d1726; text-align: left; }
  .page-garde .page-garde-equipe-liste li::before { content: ''; position: absolute; left: 0; top: 5pt; width: 4pt; height: 4pt; border-radius: 50%; background: #2f5fa5; }
  .page-garde .page-garde-bas { width: 100%; margin-top: auto; padding-top: 10pt; display: flex; align-items: flex-end; justify-content: space-between; gap: 16pt; border-top: 1px solid #c9d8ea; text-align: left; }
  .page-garde .page-garde-mandataire { flex: 1; }
  .page-garde .page-garde-bas-label { display: block; margin-bottom: 3pt; font-size: 10pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #5b6b82; }
  .page-garde .page-garde-mandataire p { margin: 0; font-size: 11pt; text-align: left; }
  .page-garde .page-garde-mandataire-nom { font-weight: 700; color: #0d1726; }
  .page-garde .page-garde-mandataire-fonction { margin-top: 1pt; font-size: 10pt; color: #5b6b82; }
  .page-garde .page-garde-cobrand { flex: none; display: flex; align-items: center; gap: 7pt; padding: 6pt 8pt; border: 1px solid #c9d8ea; background: #edf4fc; }
  .page-garde .page-garde-cobrand-logo { width: 30px; height: 30px; border-radius: 6px; display: block; }
  .page-garde .page-garde-cobrand-titre { margin: 0; font-size: 9pt; font-weight: 700; color: #0d1726; text-align: left; }
  .page-garde .page-garde-cobrand-sous { margin: 1pt 0 0; font-family: Arial, Helvetica, sans-serif; font-size: 7.5pt; color: #5b6b82; text-align: left; }
  .page-garde .page-garde-confidentialite { margin: 1pt 0 0; text-align: center; font-size: 8pt; font-style: italic; color: #5b6b82; }
  .sommaire { margin: 12pt 0; }
  .sommaire h2 { border: none; text-align: center; font-size: 16pt; margin-bottom: 16pt; }
  .sommaire ul { list-style: none; padding: 0; }
  .sommaire li { padding: 3pt 0; font-size: 12pt; }
  .sommaire li.toc-niveau-3 { padding-left: 22pt; }
  .sommaire li a { display: flex; align-items: baseline; justify-content: space-between; gap: 12pt; color: #0d1726; text-decoration: none; }
  .sommaire li a span:first-child { flex: 1; border-bottom: 1px dotted #cbd5e3; }
  .sommaire li .toc-page { flex: none; font-weight: 700; min-width: 18pt; text-align: right; }
  .section-content { margin: 8pt 0; }
  ul, ol { margin: 6pt 0; padding-left: 24pt; }
  li { margin: 2pt 0; }
  .badge { display: inline-block; padding: 1pt 6pt; border-radius: 2pt; font-size: 9pt; font-weight: 600; }
  .badge.danger { background: #f8ebeb; color: #bd3434; }
  .badge.warning { background: #f3eee5; color: #945c0c; }
  .badge.primary { background: #f6efe4; color: #965f10; }
  .code-oaci-badge { font-family: 'Courier New', monospace; background: #eef2f8; padding: 1pt 4pt; border-radius: 2pt; font-size: 9pt; }
  .stats-grid { display: flex; gap: 12pt; margin: 12pt 0; }
  .stats-grid > div { flex: 1; text-align: center; padding: 8pt; border: 1px solid #e2e8f1; border-radius: 4pt; }
  .stats-grid .num { font-size: 18pt; font-weight: 700; }
  .stats-grid .label { font-size: 9pt; color: #48566e; }
  .bars { margin: 10pt 0 14pt; }
  .bars-title { font-size: 10pt; font-weight: 700; color: #48566e; margin-bottom: 4pt; }
  .bar-row { display: flex; align-items: center; gap: 8pt; margin: 3pt 0; font-size: 9.5pt; }
  .bar-label { width: 34%; }
  .bar-track { flex: 1; height: 7pt; background: #f1f4f8; border-radius: 2pt; overflow: hidden; }
  .bar-fill { display: block; height: 100%; border-radius: 2pt; }
  .bar-value { width: 24pt; text-align: right; font-weight: 700; }
  .seg-bar { display: flex; height: 9pt; margin: 8pt 0 4pt; border-radius: 2pt; overflow: hidden; }
  .seg { display: block; height: 100%; }
  .seg-legend { display: flex; gap: 14pt; font-size: 9pt; color: #48566e; }
  .seg-legend i { display: inline-block; width: 7pt; height: 7pt; margin-right: 3pt; vertical-align: middle; }
</style>
</head>
<body>

<section class="print-page print-cover" id="page-garde">
${pageGardeHtml}
</section>

<section class="print-page" id="page-sommaire">
  ${entetePrint(2, totalPagesPrint)}
  <div class="sommaire">
    <h2>SOMMAIRE</h2>
    <ul>
      ${sommairePrint}
    </ul>
  </div>
  ${piedPrint(2, totalPagesPrint)}
</section>

${sectionsPrint}

</body>
</html>`;
  };

  // Analyse qualité du rapport via reportAgent
  const handleAnalyse = useCallback(async () => {
    if (!surveillance) return;
    setShowAnalyse(true);
    setAnalyseResult(null);
    try {
      const content = [
        sections.resume, sections.introduction, sections.methodologie,
        sections.preoccupations, sections.recommandations, sections.conclusion,
      ].filter(Boolean).join('\n\n');
      const analysis = await reportAgent.analyzeReportContent(content, surveillanceId);
      setAnalyseResult({
        score: analysis.score,
        grade: analysis.grade,
        forces: analysis.forces,
        faiblesses: analysis.faiblesses.map((f: any) => `${f.probleme} (${f.section})`),
      });
    } catch {
      setAnalyseResult({ score: 0, grade: 'Erreur', forces: [], faiblesses: ["Impossible d'analyser le rapport"] });
    }
  }, [surveillance, surveillanceId, sections]);

  // Sommaire dérivé de l'état du document : il reflète en direct les titres
  // modifiés et les sections personnalisées ajoutées par l'inspecteur.
  // Chaque entrée pointe vers la page (et donc le numéro de page) où elle se trouve.
  const headings = useMemo(() => {
    const liste: { id: string; text: string; level: number; pageCle: string }[] = [];
    const actif = (cle: CleSectionRapport) => profilRapport.sections.includes(cle);
    const ajouter = (id: string, defaut: string, level: number, pageCle: string = id) => {
      liste.push({ id, text: titreSectionEffectif(sections, id, defaut), level, pageCle });
    };
    if (actif('resume')) ajouter('resume', titreDefaut('resume'), 2);
    if (actif('introduction')) ajouter('introduction', titreDefaut('introduction'), 2);
    if (actif('methodologie')) ajouter('methodologie', titreDefaut('methodologie'), 2);
    if (actif('equipe')) ajouter('equipe', titreDefaut('equipe'), 2);
    if (actif('deroulement')) {
      ajouter('deroulement', titreDefaut('deroulement'), 2);
      ajouter('preparation', titreDefaut('preparation'), 3, 'deroulement');
      ajouter('reunionOuverture', titreDefaut('reunionOuverture'), 3, 'deroulement');
      ajouter('verificationSite', titreDefaut('verificationSite'), 3, 'deroulement');
      ajouter('reunionCloture', titreDefaut('reunionCloture'), 3, 'deroulement');
    }
    if (actif('resultats')) {
      ajouter('resultats', titreDefaut('resultats'), 2);
      ajouter('resultsIntro', titreDefaut('resultsIntro'), 3, 'resultats');
      ajouter('resultsAnalysis', titreDefaut('resultsAnalysis'), 3, 'resultats');
    }
    if (actif('preoccupations')) ajouter('preoccupations', titreDefaut('preoccupations'), 2);
    if (actif('nonConformites')) ajouter('nonConformites', titreDefaut('nonConformites'), 2);
    if (actif('recommandations')) ajouter('recommandations', titreDefaut('recommandations'), 2);
    if (actif('conclusion')) ajouter('conclusion', titreDefaut('conclusion'), 2);
    for (const sectionPerso of sections._sectionsPersonnalisees || []) {
      const cle = `perso:${sectionPerso.id}`;
      liste.push({
        id: cle,
        text: titreSectionEffectif(sections, cle, 'Nouvelle section'),
        level: 2,
        pageCle: cle,
      });
    }
    if (actif('annexes') && (!annexesToutesMasquees || (!readOnly && !isSigned))) {
      ajouter('annexes', titreDefaut('annexes'), 2);
    }
    return liste;
  }, [sections, profilRapport, nbSectionsPerso, annexesToutesMasquees, readOnly, isSigned]);

  // Pages imprimées dans l'ordre exact de rendu (page de garde et sommaire
  // compris) : sert à la fois à la pagination des pieds de page et aux numéros
  // affichés dans le sommaire.
  const pagesImprimables = useMemo(() => {
    const pages: string[] = ['garde', 'sommaire'];
    const actif = (cle: CleSectionRapport) => profilRapport.sections.includes(cle);
    if (actif('resume')) pages.push('resume');
    if (actif('introduction')) pages.push('introduction');
    if (actif('methodologie')) pages.push('methodologie');
    if (actif('equipe')) pages.push('equipe');
    if (actif('deroulement')) pages.push('deroulement');
    if (actif('resultats')) pages.push('resultats');
    if (actif('preoccupations')) pages.push('preoccupations');
    if (actif('nonConformites')) pages.push('nonConformites');
    if (actif('recommandations')) pages.push('recommandations');
    if (actif('conclusion')) pages.push('conclusion');
    for (const sectionPerso of sections._sectionsPersonnalisees || []) {
      pages.push(`perso:${sectionPerso.id}`);
    }
    if (actif('annexes') && !annexesToutesMasquees) pages.push('annexes');
    return pages;
  }, [profilRapport, sections._sectionsPersonnalisees, annexesToutesMasquees]);
  const totalPagesRapport = pagesImprimables.length;
  const numeroPageDe = (cle: string): number | null => {
    const index = pagesImprimables.indexOf(cle);
    return index >= 0 ? index + 1 : null;
  };
  const scrollVersPage = (pageCle: string) => {
    const cible = document.getElementById(`page-${pageCle}`);
    cible?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const dateReferenceEntete = surveillance?.date_fin || surveillance?.date_debut;
  const periodeEnteteSurveillance = useMemo(() => {
    if (!dateReferenceEntete) return '';
    const d = new Date(dateReferenceEntete);
    if (Number.isNaN(d.getTime())) return '';
    const valeur = d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
    return valeur ? valeur.charAt(0).toUpperCase() + valeur.slice(1) : '';
  }, [dateReferenceEntete]);
  const anneeEnteteSurveillance = useMemo(() => {
    if (!dateReferenceEntete) return new Date().getFullYear();
    const d = new Date(dateReferenceEntete);
    return Number.isNaN(d.getTime()) ? new Date().getFullYear() : d.getFullYear();
  }, [dateReferenceEntete]);
  const titreEnteteSurveillance = useMemo(() => {
    const ligne1 = (pageGardeFields.titreLigne1 || 'Rapport de surveillance').trim();
    const ligne2 = pageGardeFields.titreLigne2
      ? corrigerDoublePrefixeSite(pageGardeFields.titreLigne2)
      : nomAerodromeAvecCode(aerodrome?.nom, aerodrome?.code_oaci);
    return [ligne1, ligne2, String(anneeEnteteSurveillance)].filter(Boolean).join(' — ');
  }, [pageGardeFields.titreLigne1, pageGardeFields.titreLigne2, aerodrome?.nom, aerodrome?.code_oaci, anneeEnteteSurveillance]);
  const sousTitreEnteteSurveillance = `${profilRapport.label} · Réf. : ${referenceActuelle}`;
  const cadrePage = (cle: string) => ({
    titreEntete: titreEnteteSurveillance,
    sousTitreEntete: sousTitreEnteteSurveillance,
    periodeEntete: periodeEnteteSurveillance,
    reference: referenceActuelle,
    numeroPage: numeroPageDe(cle),
    totalPages: totalPagesRapport,
  });

  const handleSign = () => setSignatureDialogOpen(true);

  const onSignatureSave = (signatureUrl: string) => {
    // R3 — observateurs ne signent pas le rapport.
    if (qualiteCompte(inspecteurs, utilisateurs.find(u => u.id === user?.id)) === 'observateur') {
      setSignatureDialogOpen(false);
      addNotification({
        user_id: user?.id || '',
        type: 'danger',
        title: 'Signature réservée',
        message: 'Seuls les inspecteurs titulaires et principaux signent le rapport (observateurs exclus).',
        canal: 'in_app',
      });
      return;
    }
    setSignatureDialogOpen(false);
    setExternalSignTarget(null);
    const rapportHtml = capturerRapportHtml();
    // Fusion (jamais d'écrasement) : chaque signataire qualifié s'ajoute.
    // Le statut n'avance que quand TOUS les requis ont signé (R3 + experts externes).
    const existantes = surveillance?.signatures_rapport || [];
    const nouvelle = {
      signataire_id: user?.id || '',
      signataire_nom: `${user?.prenom || ''} ${user?.nom || ''}`,
      date_signature: new Date().toISOString(),
      signature_url: signatureUrl,
    };
    const fusionnees = [...existantes.filter(s => s.signataire_id !== user?.id), nouvelle];
    const requis = tousRequisRapport;
    const signataires = new Set(fusionnees.map(s => s.signataire_id));
    const restantsIds = requis.filter(id => !signataires.has(id));
    setRestantsNoms(restantsIds.map(nomRequis));
    const complet = requis.length > 0 && restantsIds.length === 0;
    setIsSigned(complet);
    updateSurveillance(surveillanceId, {
      ...(complet ? { statut: 'rapport_signe' as const } : {}),
      rapport_html: rapportHtml,
      rapport_sections: serialiserRapportSections(sections, pageGardeFields),
      rapport_signe_le: new Date().toISOString(),
      signatures_rapport: fusionnees,
    });
    if (complet) {
      // Rapport final signé : clôture des accès temporaires des experts externes.
      void import('@/lib/services/accesTemporaireExperts')
        .then(({ revoquerAccesExpertsPourSurveillance }) =>
          revoquerAccesExpertsPourSurveillance({
            surveillance: surveillance ? { id: surveillance.id, planning_id: surveillance.planning_id } : { id: surveillanceId },
            certifications,
            updateCertification,
          })
        )
        .catch(err => console.warn('[SurveillanceRapport] Clôture accès experts:', err));
    }
    onSigner?.(signatureUrl);
    addNotification({
      user_id: user?.id || '',
      type: complet ? 'success' : 'info',
      title: complet ? 'Rapport signé' : 'Signature enregistrée',
      message: complet
        ? 'Le rapport a été signé par tous les signataires qualifiés'
        : `Signature enregistrée — encore ${restantsIds.length} signataire(s) attendu(s)`,
      canal: 'in_app',
    });
  };

  /**
   * Signature d'un expert externe (sans compte) : le chef d'équipe / un membre
   * de l'équipe collecte sa signature manuscrite sur l'appareil. L'expert est
   * signataire requis du rapport final.
   */
  const onExternalSignatureSave = (signatureUrl: string, expert: ExpertExterne) => {
    if (readOnly) return;
    if (monExpertId && expert.id !== monExpertId) return;
    setExternalSignTarget(null);
    const rapportHtml = capturerRapportHtml();
    const existantes = surveillance?.signatures_rapport || [];
    const nouvelle = {
      signataire_id: expert.id,
      signataire_nom: expert.nom,
      date_signature: new Date().toISOString(),
      signature_url: signatureUrl,
      externe: true,
      ...(expert.specialite ? { specialite: expert.specialite } : {}),
      ...(expert.organisme ? { organisme: expert.organisme } : {}),
    };
    const fusionnees = [...existantes.filter(s => s.signataire_id !== expert.id), nouvelle];
    const signataires = new Set(fusionnees.map(s => s.signataire_id));
    const restantsIds = tousRequisRapport.filter(id => !signataires.has(id));
    setRestantsNoms(restantsIds.map(nomRequis));
    const complet = tousRequisRapport.length > 0 && restantsIds.length === 0;
    setIsSigned(complet);
    updateSurveillance(surveillanceId, {
      ...(complet ? { statut: 'rapport_signe' as const } : {}),
      rapport_html: rapportHtml,
      rapport_sections: serialiserRapportSections(sections, pageGardeFields),
      rapport_signe_le: new Date().toISOString(),
      signatures_rapport: fusionnees,
    });
    if (complet) {
      // Rapport final signé : clôture des accès temporaires des experts externes.
      void import('@/lib/services/accesTemporaireExperts')
        .then(({ revoquerAccesExpertsPourSurveillance }) =>
          revoquerAccesExpertsPourSurveillance({
            surveillance: surveillance ? { id: surveillance.id, planning_id: surveillance.planning_id } : { id: surveillanceId },
            certifications,
            updateCertification,
          })
        )
        .catch(err => console.warn('[SurveillanceRapport] Clôture accès experts:', err));
    }
    setSignatureDialogOpen(false);
    addNotification({
      user_id: user?.id || '',
      type: complet ? 'success' : 'info',
      title: complet ? 'Rapport signé' : 'Signature expert externe enregistrée',
      message: complet
        ? 'Le rapport a été signé par tous les inspecteurs qualifiés et experts externes'
        : `Signature de ${expert.nom} enregistrée — encore ${restantsIds.length} signataire(s) attendu(s)`,
      canal: 'in_app',
    });
  };

  const handleSave = () => {
    const rapportHtml = capturerRapportHtml();
    onSave?.(rapportHtml);
    useAppStore.getState().addRapportVersion?.(
      surveillanceId,
      sections,
      user?.id || '',
      nomAuteur,
      pageGardeFields,
    );
    dernierSnapshotRef.current = Date.now();
    const rapportVersions = useAppStore.getState().surveillances.find(s => s.id === surveillanceId)?.rapport_versions;
    void updateSurveillance(surveillanceId, {
      rapport_html: rapportHtml,
      rapport_sections: serialiserRapportSections(sections, pageGardeFields),
      ...(rapportVersions ? { rapport_versions: rapportVersions } : {}),
    });
    setLastSaved(new Date());
    toast('success', 'Le rapport a été sauvegardé.', 'Rapport sauvegardé', 3000);
  };

  const handleExportPDF = async () => {
    try {
      controlerAvantGeneration();
      addNotification({
        user_id: user?.id || '',
        type: 'info',
        title: 'Préparation du PDF',
        message: 'Génération du document PDF…',
        canal: 'in_app',
      });

      const reference = referenceActuelle;

      const { batirRapportSurveillancePdf } = await import('@/lib/services/rapportSurveillancePdf');
      const blob = await batirRapportSurveillancePdf({
        surveillance,
        aerodrome,
        profil,
        items: checklistItemsEffectifs,
        ecarts: surveillanceEcarts(),
        utilisateurs,
        expertsExternes: expertsRequis,
        sections,
        pageGardeFields,
        dgNom,
        reference,
        historique: historiqueSurveillance,
      });
      const { downloadBlob } = await import('@/lib/pdfGenerator');
      downloadBlob(blob, `${sanitiserNomFichier(`Rapport_${aerodrome?.code_oaci || 'rapport'}_${reference}`)}.pdf`);
      addNotification({
        user_id: user?.id || '',
        type: 'success',
        title: 'PDF généré',
        message: 'Le rapport a été téléchargé au format PDF.',
        canal: 'in_app',
      });
    } catch (err) {
      addNotification({
        user_id: user?.id || '',
        type: 'danger',
        title: 'Erreur',
        message: err instanceof Error ? err.message : 'Erreur lors de la génération du PDF',
        canal: 'in_app',
      });
    }
  };

  const handlePrint = () => {
    controlerAvantGeneration();
    const reference = referenceActuelle;
    const equipeHtml = generateEquipeHtml();
    const ecartsTableHtml = generateEcartsTable();
    const deroulementHtml = !sectionActive('deroulement') ? '' : [
      sections.deroulement.preparation && `<h3>${echapperHtml(titreSectionEffectif(sections, 'preparation', titreDefaut('preparation')))}</h3>${sections.deroulement.preparation}`,
      sections.deroulement.reunionOuverture && `<h3>${echapperHtml(titreSectionEffectif(sections, 'reunionOuverture', titreDefaut('reunionOuverture')))}</h3>${sections.deroulement.reunionOuverture}`,
      sections.deroulement.verificationSite && `<h3>${echapperHtml(titreSectionEffectif(sections, 'verificationSite', titreDefaut('verificationSite')))}</h3>${sections.deroulement.verificationSite}`,
      sections.deroulement.reunionCloture && `<h3>${echapperHtml(titreSectionEffectif(sections, 'reunionCloture', titreDefaut('reunionCloture')))}</h3>${sections.deroulement.reunionCloture}`,
    ].filter(Boolean).join('');

    const fullHtml = rapportHtmlContent(pageGardeFields, aerodrome, surveillance, dgNom, reference, equipeHtml, ecartsTableHtml, deroulementHtml, surveillanceEcarts());

    const blob = new Blob([fullHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const win = window.open(url, '_blank');
    if (win) {
      win.document.title = `Rapport_${aerodrome?.code_oaci || 'rapport'}`;
      const checkReady = setInterval(() => {
        if (win.document.readyState === 'complete') {
          clearInterval(checkReady);
          win.print();
        }
      }, 300);
    }
    URL.revokeObjectURL(url);
  };

  const restaurerVersion = useCallback(async (version: VersionRapportStockee) => {
    if (!version.sections) {
      toast('error', "Cette version ne contient pas de snapshot restaurable.", 'Historique des versions', 5000);
      return;
    }
    const confirme = await confirmDialog({
      title: `Restaurer la version ${version.version} ?`,
      message: "Le contenu actuel du rapport sera remplacé par cette version. Une version de sécurité est ajoutée à l'historique avant restauration.",
      confirmLabel: 'Restaurer',
      variant: 'warning',
    });
    if (!confirme) return;
    const contenu = JSON.stringify({
      ...(version.sections || {}),
      _pageGardeFields: version.pageGardeFields || {},
    });
    const relu = lireRapportSectionsPersistees(contenu);
    appliquerSectionsAvecVersion(
      relu.sections as SectionsRapport,
      { ...pageGardeFieldsRef.current, ...relu.pageGardeFields },
    );
    setShowVersionHistory(false);
    toast('success', `Version ${version.version} restaurée.`, 'Historique des versions', 4000);
  }, [appliquerSectionsAvecVersion]);

  // Mise à jour des sections via le chat IA latéral
  const handleChatSectionsUpdate = useCallback((updated: Partial<SectionsRapport>) => {
    let suivantes: SectionsRapport = { ...sections };
    for (const [key, value] of Object.entries(updated)) {
      if (key === 'deroulement' && typeof value === 'object' && value !== null) {
        suivantes = {
          ...suivantes,
          deroulement: {
            ...suivantes.deroulement,
            ...(value as Partial<SectionsRapport['deroulement']>),
          },
        };
      } else if (typeof value === 'string' && (CLES_SECTIONS_EDITABLES as readonly string[]).includes(key)) {
        suivantes = ecrireContenuSection(suivantes, key, harmoniserHtml(value));
      }
    }
    appliquerSectionsAvecVersion(suivantes);
    addNotification({
      user_id: user?.id || '',
      type: 'success',
      title: 'Rapport modifié',
      message: 'Les sections ont été mises à jour par AERORISQ',
      canal: 'in_app',
    });
    toast('success', 'Les sections modifiées ont été appliquées.', 'Rapport mis à jour', 5000);
  }, [addNotification, user, sections, appliquerSectionsAvecVersion]);

  if (isSigned) {
    return (
      <Card variant="level" levelColor="success" className="border-success bg-success/10 text-center" data-role={userRole}>
        <CheckCircle className="h-12 w-12 text-success mx-auto mb-4" />
        <h3 className="text-lg font-medium text-success-800 mb-2">Rapport signé</h3>
        <p className="text-small text-success-600 mb-4">Le rapport a été signé par les inspecteurs.</p>
        <div className="flex justify-center gap-3">
          <button onClick={handleExportPDF} className="btn btn-secondary gap-2">
            <Download className="h-4 w-4" />
            Télécharger PDF
          </button>
          <button onClick={handleExportDOCX} className="btn btn-secondary gap-2">
            <FileText className="h-4 w-4" />
            Word
          </button>
          <button onClick={handlePrint} className="btn btn-secondary gap-2">
            <Printer className="h-4 w-4" />
            Imprimer
          </button>
          <BoutonRapportIA
            module="surveillance"
            surveillanceId={surveillanceId}
            aerodromeId={aerodrome?.id}
            className="btn btn-secondary gap-2"
          />
        </div>
      </Card>
    );
  }

  return (
    <div data-role={userRole} data-module="surveillance-rapport" className="flex flex-col h-[calc(100vh-124px)]">
      {!readOnly && !isSigned && preflightCourant.alertes.length > 0 && (
        <div className="mx-4 mt-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-1.5 text-xs" data-testid="preflight-banner">
          <button
            type="button"
            onClick={() => setShowPreflightDetails(v => !v)}
            className="flex w-full items-center gap-2 text-left text-foreground"
            aria-expanded={showPreflightDetails}
          >
            <AlertCircle className="h-4 w-4 text-warning shrink-0" />
            <span className="font-medium">
              Contrôle qualité pré-génération : {preflightCourant.alertes.length} point{preflightCourant.alertes.length > 1 ? 's' : ''} à vérifier
            </span>
            <span className="ml-auto text-muted-foreground">{showPreflightDetails ? 'Masquer' : 'Détails'}</span>
          </button>
          {showPreflightDetails && (
            <div className="mt-2 max-h-48 space-y-2 overflow-y-auto border-t border-warning/20 pt-2">
              {grouperAlertesPreflight(preflightCourant.alertes).map(groupe => (
                <div key={groupe.categorie}>
                  <p className="font-semibold text-foreground">
                    {{
                      contenu: 'Contenu',
                      coherence: 'Cohérence',
                      references: 'Références',
                      metadonnees: 'Métadonnées',
                      mise_en_page: 'Mise en page',
                    }[groupe.categorie]}
                  </p>
                  <ul className="list-disc space-y-0.5 pl-5 text-foreground/90">
                    {groupe.alertes.map((alerte, index) => (
                      <li key={`${alerte.code}-${index}`}>{alerte.message}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {restantsNoms.length > 0 && (
        <div className="mx-4 mt-3 flex items-start gap-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3">
          <Clock className="h-5 w-5 text-warning shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-semibold text-foreground">
              Signature enregistrée — rapport en attente de {restantsNoms.length} signataire{restantsNoms.length > 1 ? 's' : ''}
            </p>
            <p className="text-muted-foreground">
              {restantsNoms.join(', ')}
            </p>
          </div>
        </div>
      )}
      <RapportBarreOutils
        editeur={editeurActif}
        stats={statistiques}
        lastSaved={lastSaved}
        readOnly={readOnly}
        isSigned={isSigned}
        onSave={handleSave}
        onExportPDF={handleExportPDF}
        onExportWord={handleExportDOCX}
        onOuvrirOnlyOffice={() => { void handleOuvrirOnlyOffice() }}
        onlyOfficeEnCours={onlyOfficeChargement}
        onlyOfficeDisponible={onlyOfficeConfigure === true}
        onPrint={handlePrint}
        onRegenerate={generateFullReport}
        onSigner={handleSign}
        onToggleChat={() => setChatOpen(v => !v)}
        chatOpen={chatOpen}
        onDictate={toggleDictation}
        isDictating={isDictating}
        onShowVersions={() => setShowVersionHistory(true)}
        onAnalyse={handleAnalyse}
        onAmeliorerSection={() => {
          if (!sectionActiveCle) {
            toast('warning', 'Cliquez dans une section du rapport avant de demander une amélioration.', 'AERORISQ', 4000);
            return;
          }
          const cle = sectionActiveCle;
          const titre = estClePersonnalisee(cle)
            ? titreSectionEffectif(sections, cle, 'Nouvelle section')
            : titreSectionEffectif(sections, cle, titreDefaut(cle));
          void improveSection(cle, lireContenuSection(sections, cle), titre);
        }}
        isImproving={isImproving}
        sectionActiveTitre={sectionActiveCle
          ? (estClePersonnalisee(sectionActiveCle)
            ? titreSectionEffectif(sections, sectionActiveCle, 'Nouvelle section')
            : titreSectionEffectif(sections, sectionActiveCle, titreDefaut(sectionActiveCle)))
          : null}
        zoom={zoom}
        onSetZoom={setZoom}
        onAjouterSection={ajouterSectionPersonnalisee}
        recherche={{
          recherche: rechercheRapport,
          remplacement: remplacementRapport,
          occurrences: occurrencesRecherche,
          onRechercheChange: setRechercheRapport,
          onRemplacementChange: setRemplacementRapport,
          onRemplacerPremier: handleRemplacerPremier,
          onToutRemplacer: handleToutRemplacer,
        }}
      />

      <div className="flex flex-1 overflow-hidden">
        {chatOpen && (
          <ChatIALateralRapport
            sections={sections}
            rapportType={rapportType}
            onSectionsUpdate={handleChatSectionsUpdate}
            onClose={() => setChatOpen(false)}
          />
        )}

        <div className="flex-1 overflow-y-auto">
          <div ref={reportContainerRef} className="rapport-a4" style={zoom !== 100 ? { zoom: zoom / 100 } : undefined}>
            <div className="rapport-content">
              <PageRapport cle="garde">
                <PageGarde
                  aerodrome={aerodrome}
                  surveillance={surveillance}
                  dgNom={dgNom}
                  editable={!readOnly && !isSigned}
                  onContentChange={handlePageGardeChange}
                  values={pageGardeFields}
                  equipeLignes={lignesEquipePageGarde}
                />
              </PageRapport>

              <PageRapport cle="sommaire" {...cadrePage('sommaire')}>
                <div className="rapport-section">
                  <h2 className="rapport-heading">SOMMAIRE</h2>
                  <nav className="sommaire-list" aria-label="Sommaire du rapport">
                    {headings.map((h, idx) => (
                      <a
                        key={`${h.id}-${idx}`}
                        href={`#page-${h.pageCle}`}
                        className="sommaire-item"
                        style={{ paddingLeft: `${(h.level - 1) * 20}px` }}
                        onClick={(e) => {
                          e.preventDefault();
                          scrollVersPage(h.pageCle);
                        }}
                      >
                        <span className="sommaire-texte">{h.text}</span>
                        <span className="sommaire-pointilles" aria-hidden="true" />
                        <span className="sommaire-page">{numeroPageDe(h.pageCle) ?? '—'}</span>
                      </a>
                    ))}
                  </nav>
                </div>
              </PageRapport>

              {sectionActive('resume') && (
                <PageRapport cle="resume" {...cadrePage('resume')}>
                  <div data-section-cle="resume">
                    <SectionEditeurRiche
                      cle="resume"
                      titre={titreSectionSaisie(sections, 'resume', titreDefaut('resume'))}
                      onTitreChange={(val) => changerTitreSection('resume', val)}
                      contenu={sections.resume}
                      onContenuChange={(val) => mettreAJourSection('resume', val)}
                      editable={!readOnly && !isSigned}
                      onFocusEditeur={focusEditeur}
                      onDetruireEditeur={detruireEditeur}
                    />
                    <div dangerouslySetInnerHTML={{ __html: decisionHtml }} />
                  </div>
                </PageRapport>
              )}

              {sectionActive('introduction') && (
                <PageRapport cle="introduction" {...cadrePage('introduction')}>
                  <div data-section-cle="introduction">
                    <SectionEditeurRiche
                      cle="introduction"
                      titre={titreSectionSaisie(sections, 'introduction', titreDefaut('introduction'))}
                      onTitreChange={(val) => changerTitreSection('introduction', val)}
                      contenu={sections.introduction}
                      onContenuChange={(val) => mettreAJourSection('introduction', val)}
                      editable={!readOnly && !isSigned}
                      onFocusEditeur={focusEditeur}
                      onDetruireEditeur={detruireEditeur}
                    />
                  </div>
                </PageRapport>
              )}

              {sectionActive('methodologie') && (
                <PageRapport cle="methodologie" {...cadrePage('methodologie')}>
                  <div data-section-cle="methodologie">
                    <SectionEditeurRiche
                      cle="methodologie"
                      titre={titreSectionSaisie(sections, 'methodologie', titreDefaut('methodologie'))}
                      onTitreChange={(val) => changerTitreSection('methodologie', val)}
                      contenu={sections.methodologie}
                      onContenuChange={(val) => mettreAJourSection('methodologie', val)}
                      editable={!readOnly && !isSigned}
                      onFocusEditeur={focusEditeur}
                      onDetruireEditeur={detruireEditeur}
                    />
                  </div>
                </PageRapport>
              )}

              {sectionActive('equipe') && (
                <PageRapport cle="equipe" {...cadrePage('equipe')}>
                  <div className="rapport-section">
                    <TitreSectionEditable
                      valeur={titreSectionSaisie(sections, 'equipe', titreDefaut('equipe'))}
                      onChange={(val) => changerTitreSection('equipe', val)}
                      editable={!readOnly && !isSigned}
                    />
                    <SectionEditeurRiche
                      cle="equipe"
                      titre={titreDefaut('equipe')}
                      sansTitre
                      contenu={sections.equipe}
                      onContenuChange={(val) => mettreAJourSection('equipe', val)}
                      editable={!readOnly && !isSigned}
                      onFocusEditeur={focusEditeur}
                      onDetruireEditeur={detruireEditeur}
                    />
                    <div dangerouslySetInnerHTML={{ __html: generateEquipeHtml() }} />
                  </div>
                </PageRapport>
              )}

              {sectionActive('deroulement') && (
                <PageRapport cle="deroulement" {...cadrePage('deroulement')}>
                  <div className="rapport-section">
                    <TitreSectionEditable
                      valeur={titreSectionSaisie(sections, 'deroulement', titreDefaut('deroulement'))}
                      onChange={(val) => changerTitreSection('deroulement', val)}
                      editable={!readOnly && !isSigned}
                    />
                    <div data-section-cle="preparation">
                      <SectionEditeurRiche
                        cle="preparation"
                        titre={titreSectionSaisie(sections, 'preparation', titreDefaut('preparation'))}
                        onTitreChange={(val) => changerTitreSection('preparation', val)}
                        contenu={sections.deroulement.preparation}
                        onContenuChange={(val) => mettreAJourSection('preparation', val)}
                        editable={!readOnly && !isSigned}
                        onFocusEditeur={focusEditeur}
                        onDetruireEditeur={detruireEditeur}
                      />
                    </div>
                    <div data-section-cle="reunionOuverture">
                      <SectionEditeurRiche
                        cle="reunionOuverture"
                        titre={titreSectionSaisie(sections, 'reunionOuverture', titreDefaut('reunionOuverture'))}
                        onTitreChange={(val) => changerTitreSection('reunionOuverture', val)}
                        contenu={sections.deroulement.reunionOuverture}
                        onContenuChange={(val) => mettreAJourSection('reunionOuverture', val)}
                        editable={!readOnly && !isSigned}
                        onFocusEditeur={focusEditeur}
                        onDetruireEditeur={detruireEditeur}
                      />
                    </div>
                    <div data-section-cle="verificationSite">
                      <SectionEditeurRiche
                        cle="verificationSite"
                        titre={titreSectionSaisie(sections, 'verificationSite', titreDefaut('verificationSite'))}
                        onTitreChange={(val) => changerTitreSection('verificationSite', val)}
                        contenu={sections.deroulement.verificationSite}
                        onContenuChange={(val) => mettreAJourSection('verificationSite', val)}
                        editable={!readOnly && !isSigned}
                        onFocusEditeur={focusEditeur}
                        onDetruireEditeur={detruireEditeur}
                      />
                    </div>
                    <div data-section-cle="reunionCloture">
                      <SectionEditeurRiche
                        cle="reunionCloture"
                        titre={titreSectionSaisie(sections, 'reunionCloture', titreDefaut('reunionCloture'))}
                        onTitreChange={(val) => changerTitreSection('reunionCloture', val)}
                        contenu={sections.deroulement.reunionCloture}
                        onContenuChange={(val) => mettreAJourSection('reunionCloture', val)}
                        editable={!readOnly && !isSigned}
                        onFocusEditeur={focusEditeur}
                        onDetruireEditeur={detruireEditeur}
                      />
                    </div>
                  </div>
                </PageRapport>
              )}

              {sectionActive('resultats') && (
                <PageRapport cle="resultats" {...cadrePage('resultats')}>
                  <div className="rapport-section">
                    <TitreSectionEditable
                      valeur={titreSectionSaisie(sections, 'resultats', titreDefaut('resultats'))}
                      onChange={(val) => changerTitreSection('resultats', val)}
                      editable={!readOnly && !isSigned}
                    />
                    <div data-section-cle="resultsIntro">
                      <SectionEditeurRiche
                        cle="resultsIntro"
                        titre={titreSectionSaisie(sections, 'resultsIntro', titreDefaut('resultsIntro'))}
                        onTitreChange={(val) => changerTitreSection('resultsIntro', val)}
                        contenu={sections.resultsIntro}
                        onContenuChange={(val) => mettreAJourSection('resultsIntro', val)}
                        editable={!readOnly && !isSigned}
                        onFocusEditeur={focusEditeur}
                        onDetruireEditeur={detruireEditeur}
                      />
                    </div>
                    <div className="rapport-results" dangerouslySetInnerHTML={{ __html: generateResultsHtml() }} />
                    <div data-section-cle="resultsAnalysis">
                      <SectionEditeurRiche
                        cle="resultsAnalysis"
                        titre={titreSectionSaisie(sections, 'resultsAnalysis', titreDefaut('resultsAnalysis'))}
                        onTitreChange={(val) => changerTitreSection('resultsAnalysis', val)}
                        contenu={sections.resultsAnalysis}
                        onContenuChange={(val) => mettreAJourSection('resultsAnalysis', val)}
                        editable={!readOnly && !isSigned}
                        onFocusEditeur={focusEditeur}
                        onDetruireEditeur={detruireEditeur}
                      />
                    </div>
                  </div>
                </PageRapport>
              )}

              {sectionActive('preoccupations') && (
                <PageRapport cle="preoccupations" {...cadrePage('preoccupations')}>
                  <div data-section-cle="preoccupations">
                    <SectionEditeurRiche
                      cle="preoccupations"
                      titre={titreSectionSaisie(sections, 'preoccupations', titreDefaut('preoccupations'))}
                      onTitreChange={(val) => changerTitreSection('preoccupations', val)}
                      contenu={sections.preoccupations}
                      onContenuChange={(val) => mettreAJourSection('preoccupations', val)}
                      editable={!readOnly && !isSigned}
                      onFocusEditeur={focusEditeur}
                      onDetruireEditeur={detruireEditeur}
                    />
                  </div>
                </PageRapport>
              )}

              {sectionActive('nonConformites') && (
                <PageRapport cle="nonConformites" {...cadrePage('nonConformites')}>
                  <div className="rapport-section">
                    <TitreSectionEditable
                      valeur={titreSectionSaisie(sections, 'nonConformites', titreDefaut('nonConformites'))}
                      onChange={(val) => changerTitreSection('nonConformites', val)}
                      editable={!readOnly && !isSigned}
                    />
                    {annexesMasquees.includes('A2') ? (
                      <p className="text-sm text-muted-foreground mt-2">
                        Les écarts constatés sont suivis dans le module Écarts de la surveillance.
                      </p>
                    ) : (
                      <p className="text-sm text-muted-foreground mt-2">
                        Voir <strong>Annexe A-2</strong> — écarts constatés pour le détail complet (référence, libellé, niveau de risque, indice OACI et signature de l&apos;inspecteur).
                      </p>
                    )}
                  </div>
                </PageRapport>
              )}

              {sectionActive('recommandations') && (
                <PageRapport cle="recommandations" {...cadrePage('recommandations')}>
                  <div data-section-cle="recommandations">
                    <SectionEditeurRiche
                      cle="recommandations"
                      titre={titreSectionSaisie(sections, 'recommandations', titreDefaut('recommandations'))}
                      onTitreChange={(val) => changerTitreSection('recommandations', val)}
                      contenu={sections.recommandations}
                      onContenuChange={(val) => mettreAJourSection('recommandations', val)}
                      editable={!readOnly && !isSigned}
                      onFocusEditeur={focusEditeur}
                      onDetruireEditeur={detruireEditeur}
                    />
                  </div>
                </PageRapport>
              )}

              {sectionActive('conclusion') && (
                <PageRapport cle="conclusion" {...cadrePage('conclusion')}>
                  <div data-section-cle="conclusion">
                    <SectionEditeurRiche
                      cle="conclusion"
                      titre={titreSectionSaisie(sections, 'conclusion', titreDefaut('conclusion'))}
                      onTitreChange={(val) => changerTitreSection('conclusion', val)}
                      contenu={sections.conclusion}
                      onContenuChange={(val) => mettreAJourSection('conclusion', val)}
                      editable={!readOnly && !isSigned}
                      onFocusEditeur={focusEditeur}
                      onDetruireEditeur={detruireEditeur}
                    />
                  </div>
                </PageRapport>
              )}

              {(sections._sectionsPersonnalisees || []).map((sectionPerso) => {
                const cle = `perso:${sectionPerso.id}`;
                return (
                  <PageRapport key={cle} cle={cle} {...cadrePage(cle)}>
                    <div data-section-cle={cle}>
                      <SectionEditeurRiche
                        cle={cle}
                        titre={sectionPerso.titre}
                        contenu={sectionPerso.contenu}
                        onContenuChange={(val) => mettreAJourSection(cle, val)}
                        onTitreChange={(val) => changerTitreSection(cle, val)}
                        onSupprimer={() => { void supprimerSectionPersonnalisee(sectionPerso.id); }}
                        editable={!readOnly && !isSigned}
                        onFocusEditeur={focusEditeur}
                        onDetruireEditeur={detruireEditeur}
                      />
                    </div>
                  </PageRapport>
                );
              })}

              {sectionActive('annexes') && (!annexesToutesMasquees || (!readOnly && !isSigned)) && (
                <PageRapport cle="annexes" horsImpression={annexesToutesMasquees} {...cadrePage('annexes')}>
                  <div className="rapport-section">
                    <TitreSectionEditable
                      valeur={titreSectionSaisie(sections, 'annexes', titreDefaut('annexes'))}
                      onChange={(val) => changerTitreSection('annexes', val)}
                      editable={!readOnly && !isSigned}
                    />
                    <RapportAnnexes
                      surveillanceId={surveillanceId}
                      readOnly={readOnly || isSigned}
                      userRole={userRole}
                      annexesMasquees={annexesMasquees}
                      onSupprimerAnnexe={(!readOnly && !isSigned) ? (id) => basculerAnnexe(id, true) : undefined}
                      onRestaurerAnnexe={(!readOnly && !isSigned) ? (id) => basculerAnnexe(id, false) : undefined}
                    />
                  </div>
                </PageRapport>
              )}
            </div>
          </div>
        </div>
      </div>

      {!sections.resume && !isGenerating && !readOnly && !isSigned && (
        <div className="fixed bottom-4 right-4 z-50">
          <button onClick={generateFullReport} className="btn btn-primary gap-2 shadow-lg animate-pulse">
            <Sparkles className="w-4 h-4" />
            Générer le rapport avec AERORISQ
          </button>
        </div>
      )}

      {isGenerating && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-background rounded-2xl p-6 text-center">
            <Loader2 className="w-8 h-8 animate-spin text-brand mx-auto mb-4" />
            <p className="text-lg font-medium">Génération du rapport en cours...</p>
            <p className="text-sm text-muted-foreground mt-1">AERORISQ analyse les données et rédige le rapport</p>
          </div>
        </div>
      )}

      {showVersionHistory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={() => setShowVersionHistory(false)}>
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-2xl bg-background" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title flex items-center gap-2"><History className="w-4 h-4" /> Historique des versions</h2>
              <button className="modal-close" onClick={() => setShowVersionHistory(false)} aria-label="Fermer"><X className="w-4 h-4" /></button>
            </div>
            <div className="modal-body flex-1 overflow-y-auto p-5">
              <div className="mb-5 rounded-xl border border-border bg-gray-50/60 p-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      <FilePen className="h-4 w-4 text-brand" />
                      Documents Word — éditeur avancé (ONLYOFFICE)
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Versions DOCX générées par AERORISQ puis retravaillées dans ONLYOFFICE.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => { void chargerDocumentsWord() }}
                      disabled={documentsWordChargement}
                      className="btn btn-secondary btn-sm gap-1 text-[11px]"
                    >
                      {documentsWordChargement
                        ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        : <RefreshCw className="h-3.5 w-3.5" />}
                      Actualiser
                    </button>
                    {!readOnly && !isSigned && onlyOfficeConfigure === true && (
                      <button
                        type="button"
                        onClick={() => { void handleOuvrirOnlyOffice() }}
                        disabled={onlyOfficeChargement}
                        className="btn btn-primary btn-sm gap-1 text-[11px]"
                      >
                        {onlyOfficeChargement
                          ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          : <FilePen className="h-3.5 w-3.5" />}
                        Ouvrir l’éditeur Word
                      </button>
                    )}
                  </div>
                </div>
                {documentsWordErreur && (
                  <p className="text-xs text-danger">{documentsWordErreur}</p>
                )}
                {!documentsWordErreur && documentsWord.length === 0 && !documentsWordChargement && (
                  <p className="text-xs text-muted-foreground">
                    Aucun document Word ONLYOFFICE pour le moment.{' '}
                    {onlyOfficeConfigure === false
                      ? 'Configurez ONLYOFFICE_DOCUMENT_SERVER_URL et ONLYOFFICE_JWT_SECRET pour activer l’édition avancée.'
                      : 'Cliquez sur « Ouvrir l’éditeur Word » pour créer une première version de travail.'}
                  </p>
                )}
                {documentsWord.length > 0 && (
                  <ul className="space-y-2">
                    {documentsWord.map((document) => (
                      <li
                        key={document.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-white px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-foreground">
                            v{document.version} · {document.source === 'onlyoffice' ? 'Édité dans ONLYOFFICE' : 'Généré par AERORISQ'}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {formatDateHeure(document.created_at)} · {document.auteur_nom || 'Auteur non renseigné'} · {Math.max(1, Math.round((document.taille_octets || 0) / 1024))} Ko
                            {document.sha256 ? ` · SHA-256 ${document.sha256.slice(0, 10)}…` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => { void telechargerDocumentWord(document) }}
                          className="btn btn-secondary btn-sm gap-1 text-[11px]"
                        >
                          <Download className="h-3.5 w-3.5" /> Télécharger
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {versionsRapport.length === 0 ? (
                <p className="text-center text-muted-foreground">Aucune version enregistrée pour le moment. Une version est créée à chaque modification importante du rapport.</p>
              ) : (
                <div className="space-y-4">
                  {versionsRapport.map((v) => (
                    <div key={v.version} className="rounded-xl border border-border p-4">
                      <div className="mb-2 flex items-start justify-between gap-3">
                        <div>
                          <p className="flex items-center gap-2 font-semibold">
                            Version {v.version}
                            <span className="text-xs font-normal text-muted-foreground">{formatDateHeure(v.modifie_le)}</span>
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {v.modifie_par_nom ? `par ${v.modifie_par_nom}` : 'Auteur non renseigné'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => { void restaurerVersion(v) }}
                          disabled={!v.sections}
                          title={v.sections ? 'Restaurer cette version' : 'Snapshot indisponible pour cette ancienne version'}
                          className="btn btn-sm btn-secondary text-[11px]"
                        >
                          Restaurer
                        </button>
                      </div>
                      <div className="mb-2 flex flex-wrap gap-1">
                        {v.sections_modifiees?.map((sec) => (
                          <span key={sec} className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-medium text-brand">
                            {libelleCleVersion(sec)}
                          </span>
                        ))}
                      </div>
                      {v.diff && Object.keys(v.diff).length > 0 && (
                        <details className="text-xs">
                          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Voir le détail des modifications</summary>
                          <div className="mt-2 max-h-40 space-y-1 overflow-y-auto rounded-lg bg-gray-50 p-2">
                            {Object.entries(v.diff).map(([key, d]) => {
                              const ancien = texteBrutHtml(d.ancien || '')
                              const nouveau = texteBrutHtml(d.nouveau || '')
                              return (
                                <div key={key} className="border-l-2 border-brand py-1 pl-2">
                                  <p className="font-medium text-foreground">{libelleCleVersion(key)}</p>
                                  {ancien && <p className="text-danger line-through">{ancien.substring(0, 160)}{ancien.length > 160 ? '…' : ''}</p>}
                                  {nouveau && <p className="text-success">{nouveau.substring(0, 160)}{nouveau.length > 160 ? '…' : ''}</p>}
                                </div>
                              )
                            })}
                          </div>
                        </details>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="modal-footer"><button className="btn btn-secondary" onClick={() => setShowVersionHistory(false)}>Fermer</button></div>
          </div>
        </div>
      )}

      {onlyOfficeSession && (
        <OnlyOfficeEditeurModal
          session={onlyOfficeSession}
          onClose={() => {
            setOnlyOfficeSession(null);
            void chargerDocumentsWord();
          }}
        />
      )}

      {showAnalyse && createPortal(
        <div className="modal-overlay" onClick={() => setShowAnalyse(false)}>
          <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-w-md" onClick={e => e.stopPropagation()}>
            <div className="border-t-4 border-t-brand rounded-2xl overflow-hidden">
              <div className="modal-header bg-gradient-to-r from-brand-soft to-transparent">
                <div className="modal-title flex items-center gap-2"><AerorisqMark className="w-4 h-4 text-brand" /> Analyse qualité</div>
                <button className="modal-close" onClick={() => setShowAnalyse(false)}><X className="w-4 h-4" /></button>
              </div>
              <div className="modal-body p-4">
                {!analyseResult ? (
                  <div className="text-center py-6">
                    <Loader2 className="w-8 h-8 animate-spin text-brand mx-auto mb-3" />
                    <p className="text-sm text-muted-foreground">Analyse en cours...</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="text-center">
                      <span className={`inline-flex items-center justify-center w-16 h-16 rounded-full text-2xl font-bold ${analyseResult.score >= 80 ? 'bg-success/20 text-success' : analyseResult.score >= 60 ? 'bg-warning/20 text-warning' : 'bg-danger/20 text-danger'}`}>
                        {analyseResult.score}/100
                      </span>
                      <p className="text-sm font-semibold mt-2">{analyseResult.grade}</p>
                    </div>
                    {analyseResult.forces.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-success mb-1">Points forts</p>
                        <ul className="space-y-1">{analyseResult.forces.map((f, i) => <li key={i} className="text-xs flex items-start gap-1"><CheckCircle className="w-3 h-3 text-success mt-0.5 shrink-0" />{f}</li>)}</ul>
                      </div>
                    )}
                    {analyseResult.faiblesses.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-danger mb-1">Points à améliorer</p>
                        <ul className="space-y-1">{analyseResult.faiblesses.map((f, i) => <li key={i} className="text-xs flex items-start gap-1"><AlertCircle className="w-3 h-3 text-danger mt-0.5 shrink-0" />{f}</li>)}</ul>
                      </div>
                    )}
                  </div>
                )}
              </div>
              <div className="modal-footer">
                <button className="btn btn-secondary" onClick={() => setShowAnalyse(false)}>Fermer</button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {signatureDialogOpen && createPortal(
        <div className="modal-overlay" onClick={() => { setSignatureDialogOpen(false); setExternalSignTarget(null); }}>
          <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-w-2xl" onClick={e => e.stopPropagation()}>
            <div className="border-t-4 border-t-brand rounded-2xl overflow-hidden">
              <div className="modal-header bg-gradient-to-r from-brand/10 to-transparent">
                <div className="modal-title">Signature du rapport</div>
                <button className="modal-close" onClick={() => { setSignatureDialogOpen(false); setExternalSignTarget(null); }}><X className="w-4 h-4" /></button>
              </div>
              <div className="modal-body">
                {/* Signatures requises : le rapport n'est définitivement signé que
                    lorsque tous les inspecteurs qualifiés et les experts externes
                    du dossier de certification ont signé. */}
                <div className="mb-4 space-y-1.5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Signatures requises ({tousRequisRapport.filter(id => signaturesRapportParId.has(id)).length}/{tousRequisRapport.length})
                  </p>
                  {tousRequisRapport.map(id => {
                    const expert = expertsRequis.find(e => e.id === id);
                    const nom = nomRequis(id);
                    const sig = signaturesRapportParId.get(id);
                    return (
                      <div
                        key={id}
                        className={`flex items-center justify-between gap-2 text-xs px-2 py-1 rounded border ${
                          sig ? 'bg-success/10 border-success/30' : 'bg-warning/10 border-warning/30'
                        }`}
                      >
                        <span className="font-medium">
                          {nom}
                          {expert
                            ? ` (expert externe${expert.specialite ? ` — ${expert.specialite}` : expert.organisme ? ` — ${expert.organisme}` : ''})`
                            : id === surveillance?.chef_id ? " (chef d'équipe)" : ''}
                        </span>
                        {sig ? (
                          <span className="text-success font-medium shrink-0">Signé le {formatDateCourte(sig.date_signature)}</span>
                        ) : expert && !readOnly && (!monExpertId || expert.id === monExpertId) ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary shrink-0"
                            onClick={() => setExternalSignTarget(expert)}
                          >
                            {monExpertId === expert.id ? 'Signer mon rapport' : 'Faire signer l’expert'}
                          </button>
                        ) : (
                          <span className="text-warning font-medium shrink-0">En attente</span>
                        )}
                      </div>
                    );
                  })}
                </div>
                {externalSignTarget ? (
                  <div>
                    <p className="mb-2 text-sm font-medium text-foreground">
                      Signature de l’expert externe : {externalSignTarget.nom}
                      {externalSignTarget.specialite ? ` (${externalSignTarget.specialite})` : ''}
                    </p>
                    <SignaturePadWithColor
                      onSave={(url) => onExternalSignatureSave(url, externalSignTarget)}
                      onCancel={() => setExternalSignTarget(null)}
                      signataireNom={externalSignTarget.nom}
                    />
                  </div>
                ) : qualiteCompte(inspecteurs, utilisateurs.find(u => u.id === user?.id)) === 'observateur' ? (
                  <p className="text-xs text-muted-foreground">
                    Les observateurs ne signent pas le rapport. Seuls les inspecteurs titulaires/principaux et les experts externes requis signent.
                  </p>
                ) : (
                  <SignaturePadWithColor onSave={onSignatureSave} onCancel={() => setSignatureDialogOpen(false)} signataireNom={`${user?.prenom || ''} ${user?.nom || ''}`} />
                )}
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}