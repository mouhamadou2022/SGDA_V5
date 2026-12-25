// components/forms/AerodromeForm.tsx
'use client';


import { AerorisqMark } from '@/components/ui/AerorisqMark'
import {
  authFetch } from '@/lib/api/authFetch'
import React,
  { useState,
  useEffect,
  useMemo,
  useRef,
  useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useForm,
  useFieldArray,
  useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Plane,
  MapPin,
  Ruler,
  Save,
  X,
  AlertCircle,
  Globe,
  Phone,
  Mail,
  User,
  Plus,
  Compass,
  ArrowUp,
  Gauge,
  Search as SearchIcon,
  Loader2,
  Sparkles,
  HelpCircle,
  Target,
  Building2,
  Flag,
  ChevronRight,
  ChevronLeft,
  Check,
  CheckCircle2,
  Info,
  Clock,
  Radio,
  Fuel,
  Zap,
  CalendarDays,
  Navigation,
  Waves,
  Weight,
  Flame,
  Shield,
  Hash,
  Undo2,
  Pencil,
} from 'lucide-react'
import dynamic from 'next/dynamic';
import { useAppStore, Aerodrome, type TypeEntiteAerodrome } from '@/lib/store';
import { lireRegions } from '@/lib/parametres/referentiel';
import { useFormProgress } from '@/hooks/useFormProgress';
import { FormProgressContext } from '@/components/ui/FormShell';
import { assistantAgent } from '@/lib/ia/agents/assistantAgent';
import { safeParseJSON } from '@/lib/safeParseJSON';
import { sgsScoreVersNiveau, sgsNiveauVersScore, normaliserScoreSgs } from '@/lib/utils';
import { engineFeedback } from '@/lib/ia/engines/engineFeedback';
import { TypeInstallation, MoyenCom, inferTypeEntite } from '@/lib/types/helistation'
import { TYPE_INSTALLATION_LABELS, MOYEN_COM_LABELS } from '@/lib/types/helistation';

// ── Import dynamique de la carte ────────────────────────────────────────────
const LocationPicker = dynamic(() => import('@/components/modules/aerodromes/LocationPicker'), {
  ssr: false,
  loading: () => (
    <div className="h-[400px] bg-brand-soft rounded-xl flex flex-col items-center justify-center gap-2 animate-pulse">
      <MapPin className="h-8 w-8 text-brand" />
      <p className="text-small text-muted-foreground">Chargement de la carte…</p>
    </div>
  ),
});

// ── Constantes ──────────────────────────────────────────────────────────────
const CATEGORIES_SSLIA = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
const REVETEMENTS = ['Béton bitumineux', 'Bitume', 'Latérite', 'Herbe', 'Terre'];
const MATURITE_SGS = [
  { value: 1, label: 'N1 - Absent',       description: 'Aucun système de gestion de la sécurité formalisé' },
  { value: 2, label: 'N2 - Présent',      description: 'Documentation SGS existante mais non appliquée' },
  { value: 3, label: 'N3 - Approprié',    description: "SGS adapté à la taille et complexité de l'aérodrome" },
  { value: 4, label: 'N4 - Opérationnel', description: 'SGS pleinement opérationnel et appliqué' },
  { value: 5, label: 'N5 - Efficace',     description: 'SGS démontrant son efficacité par des indicateurs' },
];
const TYPE_ENTITE_OPTIONS: { value: TypeEntiteAerodrome; label: string; description: string; icon: string }[] = [
  { value: 'aerodrome',   label: 'Aérodrome',  icon: '✈',    description: 'Piste(s) fixe(s) — RAS 14 Partie I' },
  { value: 'helistation', label: 'Hélistation', icon: '🚁',  description: 'FATO/TLOF uniquement — RAS 14 Partie II' },
  { value: 'mixte',       label: 'Mixte',       icon: '✈ / 🚁', description: 'Piste(s) + FATO — deux référentiels' },
];

const focusClass = 'focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all';
const selectStyle = {
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")`,
  backgroundPosition: 'right 0.75rem center',
  backgroundRepeat: 'no-repeat',
};

// ── Étapes du wizard ─────────────────────────────────────────────────────────
const BASE_STEPS = [
  { id: 1, key: 'localisation',   label: 'Localisation',  icon: MapPin },
  { id: 2, key: 'ia',             label: 'Validation AERORISQ', icon: Sparkles },
  { id: 3, key: 'general',        label: 'Général',       icon: Plane },
  { id: 4, key: 'exploitant',     label: 'Exploitant',    icon: Building2 },
  { id: 5, key: 'infrastructure', label: 'Infrastructure',icon: Ruler },
  { id: 6, key: 'sgs',            label: 'SGS & Statut',  icon: Gauge },
] as const;

function getStep5Label(te: TypeEntiteAerodrome): string {
  if (te === 'helistation') return 'FATO & TLOF';
  if (te === 'mixte')       return 'Piste & FATO';
  return 'Infrastructure';
}

// Champs à valider à chaque étape (communs)
const COMMON_STEP_FIELDS: Record<number, string[]> = {
  1: ['latitude', 'longitude', 'altitude'],
  2: [],
  3: ['nom', 'code_oaci', 'type', 'type_entite', 'categorie_sslia', 'region'],
  4: [],
  // Étape 5 : pas de validation bloquante — les champs infrastructure
  // ont des valeurs vides par défaut légitimes (à remplir progressivement).
  // La validation complète se fait à la soumission finale via superRefine.
  5: [],
  6: ['maturite_sgs', 'statut'],
};

function getStep5Fields(te: TypeEntiteAerodrome): string[] {
  const piste = ['piste_principale.longueur', 'piste_principale.largeur', 'piste_principale.revetement', 'piste_principale.code_reference'];
  const heli  = ['helistation.valeur_d', 'helistation.cap'];
  if (te === 'aerodrome')   return piste;
  if (te === 'helistation') return heli;
  return [...piste, ...heli];
}

// ── Types IA ─────────────────────────────────────────────────────────────────
interface AiSuggestionField {
  value: string | number | boolean;
  confidence: number;
  source: 'training' | 'websearch' | 'nominatim' | 'aip_asecna' | 'estimate' | 'memoire' | 'saisie' | '';
}

/** Libellé d'affichage des sources (dont 'memoire' = correction passée réappliquée). */
const SOURCE_LABELS: Record<string, string> = {
  training: 'Training', websearch: 'Web', nominatim: 'Nominatim',
  aip_asecna: 'eAIP ASECNA', estimate: 'Estimation', memoire: 'Mémoire (vos corrections)',
  saisie: 'Saisie (vous)',
};

/** Correspondance suggestion IA → champ du formulaire (utilisée à l'acceptation ET à la fusion). */
export const CARTE_SUGGESTION_FORMULAIRE: Record<string, string> = {
  nom:'nom', code_oaci:'code_oaci', region:'region', type:'type', type_entite:'type_entite',
  categorie_sslia:'categorie_sslia',
  exploitant_nom:'exploitant_nom', exploitant_adresse:'exploitant_adresse', exploitant_telephone:'exploitant_telephone',
  altitude:'altitude', horaires:'horaires',
  piste_longueur:'piste_principale.longueur', piste_largeur:'piste_principale.largeur',
  piste_orientation:'piste_principale.orientation', piste_revetement:'piste_principale.revetement',
  piste_pcr:'piste_principale.pcr', piste_code_reference:'piste_principale.code_reference',
  piste_avion_reference:'piste_principale.avion_reference', piste_type_approche:'piste_principale.type_approche',
  heli_valeur_d:'helistation.valeur_d', heli_cap:'helistation.cap',
  heli_altitude_ft:'helistation.altitude_ft', heli_mtom:'helistation.mtom',
  heli_moyen_com:'helistation.moyen_com', heli_frequence_com:'helistation.frequence_com',
  heli_indicatif_rt:'helistation.indicatif_rt', heli_identification:'helistation.identification',
  heli_marque_distinctive:'helistation.marque_distinctive', heli_type_installation:'helistation.type_installation',
  heli_hauteur_maximale_ft:'helistation.hauteur_maximale_ft', heli_hauteur_obstacle_ft:'helistation.hauteur_obstacle_ft',
  heli_avitaillement:'helistation.avitaillement', heli_gpu:'helistation.gpu',
  heli_equipement_incendie:'helistation.equipement_incendie', heli_date_revision:'helistation.date_revision',
  maturite_sgs_suggered:'maturite_sgs',
  statut:'statut', statut_sgs:'statut_sgs', statut_certification:'statut_certification',
};

/** Vrai si une valeur de formulaire est réellement renseignée (0 / '' / vide = non). */
export function estValeurSaisie(v: unknown): boolean {
  if (v === undefined || v === null) return false;
  if (typeof v === 'number') return Number.isFinite(v) && v !== 0;
  if (typeof v === 'string') return v.trim() !== '';
  if (Array.isArray(v)) return v.length > 0;
  return false;
}

/** Les valeurs déjà saisies par l'utilisateur priment sur l'IA (déterministe,
 *  pas seulement une consigne prompt que le LLM peut ignorer) : recopie à
 *  l'identique, confiance 100, source 'saisie'. Retourne les clés protégées
 *  (à exclure des ajustements par retours passés). */
export function fusionnerValeursSaisies(suggestion: AiSuggestion, lire: (chemin: string) => unknown): Set<string> {
  const proteges = new Set<string>();
  Object.entries(CARTE_SUGGESTION_FORMULAIRE).forEach(([cleSuggestion, cheminForm]) => {
    const saisie = lire(cheminForm);
    if (!estValeurSaisie(saisie)) return;
    const champ = (suggestion as unknown as Record<string, AiSuggestionField>)[cleSuggestion];
    if (!champ || typeof champ !== 'object' || !('value' in champ)) return;
    champ.value = saisie as string | number;
    champ.confidence = 100;
    champ.source = 'saisie';
    proteges.add(cleSuggestion);
  });
  return proteges;
}

interface AiSuggestion {
  nom: AiSuggestionField;
  code_oaci: AiSuggestionField;
  region: AiSuggestionField;
  type: AiSuggestionField;
  type_entite: AiSuggestionField;
  categorie_sslia: AiSuggestionField;
  exploitant_nom: AiSuggestionField;
  exploitant_adresse: AiSuggestionField;
  exploitant_telephone: AiSuggestionField;
  piste_longueur: AiSuggestionField;
  piste_largeur: AiSuggestionField;
  piste_orientation: AiSuggestionField;
  piste_revetement: AiSuggestionField;
  piste_pcr: AiSuggestionField;
  piste_code_reference: AiSuggestionField;
  piste_avion_reference: AiSuggestionField;
  piste_type_approche: AiSuggestionField;
  heli_valeur_d: AiSuggestionField;
  heli_cap: AiSuggestionField;
  heli_altitude_ft: AiSuggestionField;
  heli_mtom: AiSuggestionField;
  heli_moyen_com: AiSuggestionField;
  heli_frequence_com: AiSuggestionField;
  heli_indicatif_rt: AiSuggestionField;
  heli_identification: AiSuggestionField;
  heli_marque_distinctive: AiSuggestionField;
  heli_type_installation: AiSuggestionField;
  heli_hauteur_maximale_ft: AiSuggestionField;
  heli_hauteur_obstacle_ft: AiSuggestionField;
  heli_avitaillement: AiSuggestionField;
  heli_gpu: AiSuggestionField;
  heli_equipement_incendie: AiSuggestionField;
  heli_date_revision: AiSuggestionField;
  altitude: AiSuggestionField;
  horaires: AiSuggestionField;
  maturite_sgs_suggered: AiSuggestionField;
  statut: AiSuggestionField;
  statut_sgs: AiSuggestionField;
  statut_certification: AiSuggestionField;
  aides_visuelles: AiSuggestionField;
  notes?: string;
}

// ── Mapping Nominatim → régions ──────────────────────────────────────────────
function mapNominatimToRegion(state: string): string {
  const s = state.toLowerCase().trim();
  const map: [string, string][] = [
    ['dakar', 'Dakar'], ['thiès', 'Thiès'], ['thies', 'Thiès'],
    ['saint-louis', 'Saint-Louis'], ['saint louis', 'Saint-Louis'],
    ['diourbel', 'Diourbel'], ['fatick', 'Fatick'], ['kaolack', 'Kaolack'],
    ['ziguinchor', 'Ziguinchor'], ['kolda', 'Kolda'], ['tambacounda', 'Tambacounda'],
    ['matam', 'Matam'], ['kédougou', 'Kédougou'], ['kedougou', 'Kédougou'],
    ['sédhiou', 'Sédhiou'], ['sedhiou', 'Sédhiou'], ['kaffrine', 'Kaffrine'], ['louga', 'Louga'],
  ];
  for (const [key, val] of map) { if (s.includes(key)) return val; }
  return '';
}

// ── WebSearch OurAirports (Afrique de l'Ouest) ──────────────────────────────
interface OurAirportsRecord {
  oaci: string;
  type: string;
  nom: string;
  municipality: string;
  region_iso: string;
  latitude: number | null;
  longitude: number | null;
  altitude: number | null;
}

// Lookup OurAirports via la route serveur (le CSV fait ~30 Mo : jamais côté
// navigateur, jamais de CORS). Matching : code exact, nom insensible aux
// accents départagé par proximité, rayon progressif (lib/ia/ourAirports.ts).
async function chercherOurAirports(params: { code?: string; nom?: string; lat?: number; lon?: number }): Promise<OurAirportsRecord | null> {
  try {
    const q = new URLSearchParams();
    if (params.code) q.set('code', params.code);
    if (params.nom) q.set('nom', params.nom);
    if (params.lat != null) q.set('lat', String(params.lat));
    if (params.lon != null) q.set('lon', String(params.lon));
    const res = await authFetch(`/api/ia/aerodromes-ourairports?${q.toString()}`);
    if (!res.ok) return null;
    const data = await res.json();
    return (data?.match as OurAirportsRecord | null) || null;
  } catch { return null; }
}

async function searchOurAirportsByCode(codeOACI: string): Promise<OurAirportsRecord | null> {
  return chercherOurAirports({ code: codeOACI });
}

export async function searchOurAirportsByName(nom: string, lat: number, lon: number): Promise<OurAirportsRecord | null> {
  return chercherOurAirports({ nom, lat, lon });
}

// ── WebSearch Wikipédia (résumé de l'article) ───────────────────────────────
async function searchWikipedia(nom: string): Promise<string | null> {
  try {
    const res = await fetch(`https://fr.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(nom)}%20a%C3%A9roport&format=json&origin=*&srlimit=1`);
    if (!res.ok) return null;
    const data = await res.json();
    const title = data?.query?.search?.[0]?.title;
    if (!title) return null;
    const sumRes = await fetch(`https://fr.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`);
    if (!sumRes.ok) return null;
    const sum = await sumRes.json();
    const extract: string = sum?.extract || '';
    return extract.slice(0, 1600) || null;
  } catch { return null; }
}

function emptyField(): AiSuggestionField {
  return { value: '', confidence: 0, source: '' };
}

// ── Apprentissage AERORISQ : feedback sur l'enrichissement d'aérodrome ──────
// Chaque acceptation/correction/rejet de suggestion est enregistré dans le
// moteur de feedback (persisté + synchronisé Supabase) pour que l'IA maison
// ne répète pas les mêmes erreurs sur les mêmes champs/coordonnées.
type SuggestionFeedback = { field: string; predicted: unknown; actual: unknown; action: 'accept' | 'modify' | 'reject' };

/** L'IA apprend : réapplique les retours utilisateur passés (mêmes coordonnées
 *  = même site = mêmes vraies valeurs) aux nouvelles suggestions.
 *  - champ rejeté par le passé → confiance plafonnée à 30 (badge vigilance) ;
 *  - champ corrigé par le passé → correction réappliquée, confiance 90,
 *    source 'memoire' (visible dans l'en-tête du panneau).
 *  Best-effort : moteur pas prêt → suggestions inchangées. */
function appliquerRetoursEnrichissement(suggestion: AiSuggestion, coordonnees: string, ignorer?: Set<string>): { appliques: number; ajustes: number } {
  if (!engineFeedback.estPret()) return { appliques: 0, ajustes: 0 };
  let appliques = 0;
  let ajustes = 0;
  Object.entries(suggestion).forEach(([key, val]) => {
    if (ignorer?.has(key)) return; // Valeur saisie par l'utilisateur : intouchable
    if (!val || typeof val !== 'object' || !('value' in val)) return;
    const v = val as AiSuggestionField;
    if (v.value === '' || v.value === undefined || v.value === null) return;
    const dernier = engineFeedback.dernierFeedbackEnrichissement(key, coordonnees);
    if (!dernier) return;
    if (dernier.vote === 'non_pertinent') {
      // Déjà rejeté ici : on affiche quand même, mais en vigilance.
      if (v.confidence > 30) { v.confidence = 30; ajustes++; }
    } else if (dernier.vote === 'partiellement' && dernier.correctionUtilisateur) {
      try {
        const correction = JSON.parse(dernier.correctionUtilisateur) as string | number | boolean;
        if (correction !== '' && correction !== undefined && correction !== null && correction !== v.value) {
          v.value = correction;
          v.confidence = Math.max(v.confidence, 90);
          v.source = 'memoire';
          appliques++;
        }
      } catch {
        // correction illisible : ignorer, garder la suggestion fraîche
      }
    }
  });
  return { appliques, ajustes };
}

function enregistrerFeedbackEnrichissement(opts: { aerodromeId?: string; coordonnees: string; field: string; predicted: unknown; actual: unknown; action: 'accept' | 'modify' | 'reject' }) {
  try {
    engineFeedback.enregistrer({
      engineType: 'aerodromeEnrichment',
      aerodromeId: opts.aerodromeId || '',
      contexte: {},
      decision: {
        type: `enrichissement:${opts.field}`,
        donnees: {
          champ: opts.field,
          coordonnees: opts.coordonnees,
          valeur_suggeree: opts.predicted,
          valeur_utilisateur: opts.actual,
        },
      },
      vote: opts.action === 'accept' ? 'pertinent' : opts.action === 'modify' ? 'partiellement' : 'non_pertinent',
      commentaire: opts.action === 'modify' ? 'Valeur corrigée par l\'utilisateur dans l\'étape Validation AERORISQ' : undefined,
      correctionUtilisateur: opts.action === 'modify' ? JSON.stringify(opts.actual) : undefined,
    });
  } catch {
    // best-effort : l'apprentissage ne bloque jamais l'UI
  }
}

/** Détecte un code OACI ouest-africain dans un texte libre (mêmes préfixes que le filtre CSV). */
export function detectCodeOaci(texte: string): string {
  const m = (texte || '').match(/\b(DB|DG|DI|DN|DR|DX|GA|GB|GG|GL|GO|GU|GV|GX)[A-Z]{2}\b/i);
  return m ? m[0].toUpperCase() : '';
}

/** Diagnostic d'un enrichissement vide : dit QUELLE jambe a échoué. */
export interface DiagnosticEnrichissement {
  nomCherche: string;
  oaciDetecte: string;
  ourAirportsTrouve: boolean;
  regionTrouvee: boolean;
  llmRepondu: boolean;
  jsonExploitable: boolean;
  erreurTechnique?: string;
}

export type ResultatEnrichissement =
  | { statut: 'ok'; suggestion: AiSuggestion }
  | { statut: 'llm_indisponible' }
  | { statut: 'vide'; diagnostic: DiagnosticEnrichissement };

/** Lignes d'affichage du diagnostic (pur, testé) : [ok?, libellé]. */
export function lignesDiagnosticEnrichissement(d: DiagnosticEnrichissement): Array<{ ok: boolean; label: string }> {
  return [
    { ok: d.oaciDetecte !== '' || d.nomCherche !== '', label: `Recherche : « ${d.nomCherche || '—'} »${d.oaciDetecte ? ` (${d.oaciDetecte})` : ' (aucun code OACI détecté)'}` },
    { ok: d.ourAirportsTrouve, label: d.ourAirportsTrouve ? 'OurAirports : site trouvé' : 'OurAirports : aucun site trouvé' },
    { ok: d.regionTrouvee, label: d.regionTrouvee ? 'Localisation : région identifiée' : 'Localisation : région non identifiée (reverse geocoding injoignable ou zone inconnue)' },
    { ok: d.llmRepondu, label: d.llmRepondu ? 'IA : réponse reçue' : 'IA : injoignable (vérifiez Ollama ou la clé cloud, puis réessayez)' },
    { ok: d.jsonExploitable, label: d.jsonExploitable ? 'Réponse IA : exploitable' : 'Réponse IA : inexploitable (texte sans données — précisez nom et code OACI, puis réessayez)' },
  ];
}

async function suggestAerodrome(nom: string, lat: number, lon: number, existingData?: Record<string, unknown>, nomSaisi?: string, regionHint?: string): Promise<ResultatEnrichissement> {
  try {
    // Nom : priorité au nom saisi dans le formulaire, sinon au reverse geocoding
    const searchName = (nomSaisi || nom || '').trim();
    // Code OACI : détecté dans le nom saisi puis dans le nom du reverse geocoding
    const codeOACI = detectCodeOaci(searchName + ' ' + nom);
    const diagnostic: DiagnosticEnrichissement = {
      nomCherche: searchName || nom || '',
      oaciDetecte: '',
      ourAirportsTrouve: false,
      regionTrouvee: !!regionHint,
      llmRepondu: false,
      jsonExploitable: false,
    };

    // Recherches sur le net : OurAirports (code OACI → nom → plus proche des coordonnées)
    let ourAirports = codeOACI ? await searchOurAirportsByCode(codeOACI) : null;
    if (!ourAirports) ourAirports = await searchOurAirportsByName(searchName || nom, lat, lon);
    const oaciFinal = codeOACI || ourAirports?.oaci || '';
    diagnostic.oaciDetecte = oaciFinal;
    diagnostic.ourAirportsTrouve = !!ourAirports;
    // Wikipédia : résumé de l'article fourni à l'IA
    const wiki = await searchWikipedia(searchName || ourAirports?.nom || oaciFinal);
    // Recherche web autorités (ASECNA eAIP, ANACIM…) : l'IA cherche elle-même
    // sur le net au lieu d'un parser sur mesure (résistant aux refontes de sites).
    // Best-effort : un échec n'empêche jamais la suggestion.
    let blocWeb = '';
    try {
      const { rechercherAutorite, formaterSourcesWeb } = await import('@/lib/ia/rag/rechercheWeb');
      const requete = oaciFinal
        ? `AD-2 ${oaciFinal} ${searchName || ourAirports?.nom || ''}`.trim()
        : `aérodrome ${searchName || nom}`;
      const resultats = await rechercherAutorite(requete, {
        max: 3,
        sites: ['site:aim.asecna.aero', 'site:anacim.sn'],
      });
      blocWeb = formaterSourcesWeb(resultats, 3);
    } catch { /* recherche web indisponible : on continue sans */ }

    const prompt = `Tu es un expert ICAO spécialiste des aérodromes d'Afrique de l'Ouest.
Aérodrome recherché : "${searchName || nom}"
Nom saisi par l'utilisateur : "${searchName}"
Coordonnées : ${lat.toFixed(4)}, ${lon.toFixed(4)}
Région (reverse geocoding) : ${regionHint || 'inconnue'}
Code OACI : ${oaciFinal || 'non détecté'}
${ourAirports ? `Données OurAirports trouvées (source web) : ${JSON.stringify(ourAirports)}` : 'Aucune donnée OurAirports trouvée'}
${wiki ? `Résumé Wikipédia trouvé (source web) : ${wiki}` : 'Aucun article Wikipédia trouvé'}
${blocWeb || 'Aucune source autorité (ASECNA/ANACIM) trouvée en ligne'}
${existingData ? `RÈGLE ABSOLUE — champs déjà renseignés par l'utilisateur (ex. altitude) : recopie chaque valeur à l'identique avec confidence=100, ne propose JAMAIS une valeur différente :\n${JSON.stringify(existingData, null, 2)}` : ''}

Retourne UNIQUEMENT un objet JSON valide, sans texte avant ni après.
Pour chaque champ, estime ta confiance (0-100) :

- 90-100 : valeur certaine (AIP, training, donnée publique vérifiée)
- 70-89 : valeur très probable
- 50-69 : estimation raisonnable
- 20-49 : supposition
- 0-19 : inconnu (mets value="" et confidence=0)

Priorités : pour piste (longueur/largeur/orientation/revêtement), altitude et catégorie SSLIA, fie-toi d'abord aux sources AIP ASECNA ci-dessus quand présentes (mets source "aip_asecna") ; à défaut OurAirports (source "websearch"), sinon ton training. Cite la source réelle utilisée dans chaque champ.

Format de réponse :
{
  "nom": { "value": "...", "confidence": 95, "source": "training" },
  "code_oaci": { "value": "GO..", "confidence": 95, "source": "training" },
  "region": { "value": "Dakar", "confidence": 90, "source": "training" },
  "type": { "value": "international", "confidence": 95, "source": "training" },
  "type_entite": { "value": "aerodrome", "confidence": 90, "source": "training" },
  "categorie_sslia": { "value": "9", "confidence": 85, "source": "training" },
  "exploitant_nom": { "value": "...", "confidence": 80, "source": "training" },
  "exploitant_adresse": { "value": "", "confidence": 0, "source": "" },
  "exploitant_telephone": { "value": "", "confidence": 0, "source": "" },
  "piste_longueur": { "value": 3500, "confidence": 95, "source": "training" },
  "piste_largeur": { "value": 60, "confidence": 95, "source": "training" },
  "piste_orientation": { "value": "18/36", "confidence": 90, "source": "training" },
  "piste_revetement": { "value": "Béton bitumineux", "confidence": 95, "source": "training" },
  "piste_pcr": { "value": 80, "confidence": 70, "source": "estimate" },
  "piste_code_reference": { "value": "4E", "confidence": 90, "source": "training" },
  "piste_avion_reference": { "value": "Boeing 777-300ER", "confidence": 60, "source": "estimate" },
  "piste_type_approche": { "value": "cat1", "confidence": 85, "source": "training" },
   "heli_valeur_d": { "value": "", "confidence": 0, "source": "" },
  "heli_cap": { "value": "", "confidence": 0, "source": "" },
  "heli_altitude_ft": { "value": "", "confidence": 0, "source": "" },
  "heli_mtom": { "value": "", "confidence": 0, "source": "" },
  "heli_moyen_com": { "value": "", "confidence": 0, "source": "" },
  "heli_frequence_com": { "value": "", "confidence": 0, "source": "" },
  "heli_indicatif_rt": { "value": "", "confidence": 0, "source": "" },
  "heli_identification": { "value": "GTA HUB", "confidence": 60, "source": "estimate" },
  "heli_marque_distinctive": { "value": "", "confidence": 0, "source": "" },
  "heli_type_installation": { "value": "helisurface", "confidence": 40, "source": "estimate" },
  "heli_hauteur_maximale_ft": { "value": "", "confidence": 0, "source": "" },
  "heli_hauteur_obstacle_ft": { "value": "", "confidence": 0, "source": "" },
  "heli_avitaillement": { "value": false, "confidence": 30, "source": "estimate" },
  "heli_gpu": { "value": false, "confidence": 30, "source": "estimate" },
  "heli_equipement_incendie": { "value": "", "confidence": 0, "source": "" },
  "heli_date_revision": { "value": "", "confidence": 0, "source": "" },
  "altitude": { "value": 20, "confidence": 80, "source": "training" },
  "horaires": { "value": "h24", "confidence": 80, "source": "training" },
  "maturite_sgs_suggered": { "value": 3, "confidence": 70, "source": "estimate" },
  "statut": { "value": "actif", "confidence": 90, "source": "estimate" },
  "statut_sgs": { "value": "simplifie", "confidence": 50, "source": "estimate" },
  "statut_certification": { "value": "non_certifie", "confidence": 60, "source": "estimate" },
  "aides_visuelles": { "value": "PAPI,balisage_lumineux,manche_a_air", "confidence": 40, "source": "estimate" },
  "notes": "optionnel: explique ici les doutes éventuels"
}

Champs à ne remplir que si type_entite="aerodrome" ou "mixte" : piste_longueur, piste_largeur, piste_orientation, piste_revetement, piste_pcr, piste_code_reference, piste_avion_reference, piste_type_approche
Champs à ne remplir que si type_entite="helistation" ou "mixte" : tous les champs heli_* (heli_valeur_d, heli_cap, heli_altitude_ft, heli_mtom, heli_moyen_com, heli_frequence_com, heli_indicatif_rt, heli_identification, heli_marque_distinctive, heli_type_installation, heli_hauteur_maximale_ft, heli_hauteur_obstacle_ft, heli_avitaillement, heli_gpu, heli_equipement_incendie, heli_date_revision)
Ne mets JAMAIS de valeur pour un champ qui ne correspond pas au type_entite.`;

    const aiResult = await assistantAgent.chat({ message: prompt, contexte: { module: 'aerodrome-enrichissement' }, userRole: 'inspector' });
    // Détecter si le LLM n'est pas disponible (fallback local)
    if (assistantAgent.isLLMAvailable() === false || aiResult.message.includes('GROQ_API_KEY')) return { statut: 'llm_indisponible' };
    diagnostic.llmRepondu = aiResult.message.trim().length > 0;
    const parsed = safeParseJSON<Record<string, any>>(aiResult.message);
    if (parsed) {
      diagnostic.jsonExploitable = true;
      return { statut: 'ok', suggestion: enrichFromSources(buildSuggestionFromParsed(parsed), ourAirports, regionHint || '') };
    }
    // Fallback déterministe : le LLM n'a rien renvoyé mais on a des sources web fiables
    if (ourAirports || regionHint) {
      diagnostic.jsonExploitable = true;
      return { statut: 'ok', suggestion: suggestionFromSources(ourAirports, regionHint || '') };
    }
    return { statut: 'vide', diagnostic };
  } catch (err) {
    return { statut: 'vide', diagnostic: { nomCherche: '', oaciDetecte: '', ourAirportsTrouve: false, regionTrouvee: false, llmRepondu: false, jsonExploitable: false, erreurTechnique: (err as Error)?.message || 'erreur réseau' } };
  }
}

function buildSuggestionFromParsed(parsed: Record<string, any>): AiSuggestion {
  return {
    nom: parsed.nom ?? emptyField(),
    code_oaci: parsed.code_oaci ?? emptyField(),
    region: parsed.region ?? emptyField(),
    type: parsed.type ?? emptyField(),
    type_entite: parsed.type_entite ?? emptyField(),
    categorie_sslia: parsed.categorie_sslia ?? emptyField(),
    exploitant_nom: parsed.exploitant_nom ?? emptyField(),
    exploitant_adresse: parsed.exploitant_adresse ?? emptyField(),
    exploitant_telephone: parsed.exploitant_telephone ?? emptyField(),
    piste_longueur: parsed.piste_longueur ?? emptyField(),
    piste_largeur: parsed.piste_largeur ?? emptyField(),
    piste_orientation: parsed.piste_orientation ?? emptyField(),
    piste_revetement: parsed.piste_revetement ?? emptyField(),
    piste_pcr: parsed.piste_pcr ?? emptyField(),
    piste_code_reference: parsed.piste_code_reference ?? emptyField(),
    piste_avion_reference: parsed.piste_avion_reference ?? emptyField(),
    piste_type_approche: parsed.piste_type_approche ?? emptyField(),
    heli_valeur_d: parsed.heli_valeur_d ?? emptyField(),
    heli_cap: parsed.heli_cap ?? emptyField(),
    heli_altitude_ft: parsed.heli_altitude_ft ?? emptyField(),
    heli_mtom: parsed.heli_mtom ?? emptyField(),
    heli_moyen_com: parsed.heli_moyen_com ?? emptyField(),
    heli_frequence_com: parsed.heli_frequence_com ?? emptyField(),
    heli_indicatif_rt: parsed.heli_indicatif_rt ?? emptyField(),
    heli_identification: parsed.heli_identification ?? emptyField(),
    heli_marque_distinctive: parsed.heli_marque_distinctive ?? emptyField(),
    heli_type_installation: parsed.heli_type_installation ?? emptyField(),
    heli_hauteur_maximale_ft: parsed.heli_hauteur_maximale_ft ?? emptyField(),
    heli_hauteur_obstacle_ft: parsed.heli_hauteur_obstacle_ft ?? emptyField(),
    heli_avitaillement: parsed.heli_avitaillement ?? emptyField(),
    heli_gpu: parsed.heli_gpu ?? emptyField(),
    heli_equipement_incendie: parsed.heli_equipement_incendie ?? emptyField(),
    heli_date_revision: parsed.heli_date_revision ?? emptyField(),
    altitude: parsed.altitude ?? emptyField(),
    horaires: parsed.horaires ?? emptyField(),
    maturite_sgs_suggered: parsed.maturite_sgs_suggered ?? emptyField(),
    statut: parsed.statut ?? emptyField(),
    statut_sgs: parsed.statut_sgs ?? emptyField(),
    statut_certification: parsed.statut_certification ?? emptyField(),
    aides_visuelles: parsed.aides_visuelles ?? emptyField(),
    notes: parsed.notes || '',
  };
}

// Complète les champs restés vides avec les sources web (OurAirports, région Nominatim)
function enrichFromSources(s: AiSuggestion, oa: OurAirportsRecord | null, regionHint: string): AiSuggestion {
  const fill = (field: keyof AiSuggestion, value: string | number | boolean, confidence: number, source: AiSuggestionField['source']) => {
    const cur = s[field] as AiSuggestionField | undefined;
    if (!cur || cur.value === '' || cur.value === undefined || cur.value === null) {
      (s as any)[field] = { value, confidence, source };
    }
  };
  if (oa) {
    if (oa.nom) fill('nom', oa.nom, 85, 'websearch');
    if (oa.oaci) fill('code_oaci', oa.oaci, 95, 'websearch');
    if (oa.altitude != null) fill('altitude', oa.altitude, 90, 'websearch');
    if (oa.type === 'heliport') fill('type_entite', 'helistation', 80, 'websearch');
    else if (oa.type) fill('type_entite', 'aerodrome', 75, 'websearch');
  }
  if (regionHint) fill('region', regionHint, 80, 'nominatim');
  return s;
}

// Suggestion déterministe quand le LLM n'a rien renvoyé mais que les sources web sont fiables
function suggestionFromSources(oa: OurAirportsRecord | null, regionHint: string): AiSuggestion {
  const empty = (): AiSuggestion => ({
    nom: emptyField(), code_oaci: emptyField(), region: emptyField(), type: emptyField(),
    type_entite: emptyField(), categorie_sslia: emptyField(),
    exploitant_nom: emptyField(), exploitant_adresse: emptyField(), exploitant_telephone: emptyField(),
    piste_longueur: emptyField(), piste_largeur: emptyField(), piste_orientation: emptyField(),
    piste_revetement: emptyField(), piste_pcr: emptyField(), piste_code_reference: emptyField(),
    piste_avion_reference: emptyField(), piste_type_approche: emptyField(),
    heli_valeur_d: emptyField(), heli_cap: emptyField(), heli_altitude_ft: emptyField(), heli_mtom: emptyField(),
    heli_moyen_com: emptyField(), heli_frequence_com: emptyField(), heli_indicatif_rt: emptyField(),
    heli_identification: emptyField(), heli_marque_distinctive: emptyField(), heli_type_installation: emptyField(),
    heli_hauteur_maximale_ft: emptyField(), heli_hauteur_obstacle_ft: emptyField(), heli_avitaillement: emptyField(),
    heli_gpu: emptyField(), heli_equipement_incendie: emptyField(), heli_date_revision: emptyField(),
    altitude: emptyField(), horaires: emptyField(), maturite_sgs_suggered: emptyField(),
    statut: emptyField(), statut_sgs: emptyField(), statut_certification: emptyField(),
    aides_visuelles: emptyField(), notes: '',
  });
  const s = empty();
  if (oa) {
    s.nom = { value: oa.nom, confidence: 85, source: 'websearch' };
    s.code_oaci = { value: oa.oaci, confidence: 95, source: 'websearch' };
    if (oa.altitude != null) s.altitude = { value: oa.altitude, confidence: 90, source: 'websearch' };
    s.type_entite = { value: oa.type === 'heliport' ? 'helistation' : 'aerodrome', confidence: 80, source: 'websearch' };
  }
  if (regionHint) s.region = { value: regionHint, confidence: 80, source: 'nominatim' };
  return s;
}

// ── Utilitaires coordonnées ──────────────────────────────────────────────────
const coordinateUtils = {
  toDMS(lat: number, lon: number): string {
    const f = (v: number, isLat: boolean) => { const a = Math.abs(v), d = Math.floor(a), mf = (a-d)*60, mi = Math.floor(mf), s = ((mf-mi)*60).toFixed(1); return `${d}°${mi}'${s}"${isLat ? (v>=0?'N':'S') : (v>=0?'E':'W')}`; };
    return `${f(lat, true)} ${f(lon, false)}`;
  },
  dmsToDecimal(dms: string): { latitude: number; longitude: number } | null {
    const rx = /(\d+)°(\d+)'([\d.]+)"?([NS])\s+(\d+)°(\d+)'([\d.]+)"?([EW])/i;
    const m = dms.match(rx);
    if (!m) return null;
    let la = +m[1] + +m[2]/60 + +m[3]/3600, lo = +m[5] + +m[6]/60 + +m[7]/3600;
    if (m[4]==='S') la=-la; if (m[8]==='W') lo=-lo;
    return { latitude: la, longitude: lo };
  },
  detectAndConvert(input: string): { latitude: number; longitude: number } | null {
    const c = input.trim().replace(/\s+/g, ' ');
    const d = this.dmsToDecimal(c); if (d) return d;
    const re = c.match(/^(-?\d+\.?\d*),\s*(-?\d+\.?\d*)$/);
    if (re) { const a=+re[1], b=+re[2]; if (Math.abs(a)<=90&&Math.abs(b)<=180) return {latitude:a,longitude:b}; }
    return null;
  },
  async searchByName(q: string): Promise<{lat:number;lon:number}|null> {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(q)}&limit=1`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const d = await r.json();
    if (d?.length>0) return {lat:+d[0].lat,lon:+d[0].lon};
    return null;
  },
};

// ── Composants UI partagés ───────────────────────────────────────────────────
const Label = ({ icon: Icon, children, required }: { icon?: React.ElementType; children: React.ReactNode; required?: boolean }) => (
  <label className="text-xs font-medium text-foreground flex items-center gap-1.5 mb-1.5">
    {Icon && <Icon className="w-3.5 h-3.5 text-brand" />}
    <span>{children}</span>
    {required && <span className="text-danger text-xs ml-0.5">*</span>}
  </label>
);

const SectionTitle = ({ icon: Icon, children }: { icon?: React.ElementType; children: React.ReactNode }) => (
  <h3 className="text-base font-bold text-brand uppercase tracking-wide flex items-center gap-2 mb-6 pb-2 border-b border-brand/20">
    {Icon && <Icon className="w-5 h-5" />}{children}
  </h3>
);

const SubSectionTitle = ({ icon: Icon, children }: { icon?: React.ElementType; children: React.ReactNode }) => (
  <h4 className="text-sm font-semibold text-foreground flex items-center gap-2 mt-6 mb-4">
    {Icon && <Icon className="w-4 h-4 text-brand" />}{children}
  </h4>
);

function BooleanToggle({ label, icon: Icon, value, onChange, description }: {
  label: string; icon?: React.ElementType; value: boolean; onChange: (v: boolean) => void; description?: string;
}) {
  return (
    <label className={`flex items-center gap-3 p-4 rounded-xl border cursor-pointer transition-all duration-200 ${value ? 'border-brand/40 bg-brand-soft/20' : 'border-border hover:border-brand/20'}`}>
      {Icon && <Icon className={`w-5 h-5 shrink-0 ${value ? 'text-brand' : 'text-muted-foreground'}`} />}
      <div className="flex-1 min-w-0">
        <p className={`text-sm font-medium ${value ? 'text-brand' : 'text-foreground'}`}>{label}</p>
        {description && <p className="text-xs text-muted-foreground mt-0.5">{description}</p>}
      </div>
      <div onClick={() => onChange(!value)} className={`relative w-11 h-6 rounded-full transition-colors duration-200 shrink-0 ${value ? 'bg-brand' : 'bg-border'}`}>
        <span className={`absolute top-1 w-4 h-4 rounded-full bg-white shadow transition-all duration-200 ${value ? 'left-6' : 'left-1'}`} />
      </div>
    </label>
  );
}

// ── SmartCoordinateInput ─────────────────────────────────────────────────────
const SmartCoordinateInput = React.memo(function SmartCoordinateInput({ latitude, longitude, onCoordinatesChange, error }: {
  latitude: number; longitude: number; onCoordinatesChange: (lat: number, lon: number) => void; error?: string;
}) {
  const [inputValue,  setInputValue]  = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [coordsError, setCoordsError] = useState('');
  const [showHelper,  setShowHelper]  = useState(false);
  const [mode,        setMode]        = useState<'coords'|'search'>('coords');

  useEffect(() => {
    if (!isNaN(latitude) && !isNaN(longitude))
      setInputValue(coordinateUtils.toDMS(latitude, longitude));
  }, [latitude, longitude]);

  const confirmCoords = useCallback((raw: string) => {
    const r = coordinateUtils.detectAndConvert(raw);
    if (r) { onCoordinatesChange(r.latitude, r.longitude); setInputValue(coordinateUtils.toDMS(r.latitude, r.longitude)); setCoordsError(''); }
  }, [onCoordinatesChange]);

  const handleSearch = async () => {
    if (!searchQuery.trim()) return;
    setSearchError('');
    setIsSearching(true);
    try {
      const r = await coordinateUtils.searchByName(searchQuery);
      if (r) { onCoordinatesChange(r.lat, r.lon); setInputValue(coordinateUtils.toDMS(r.lat, r.lon)); }
      else { setSearchError('Aucun lieu trouvé. Essayez un autre nom ou utilisez les coordonnées.'); }
    } catch {
      setSearchError('Erreur réseau. Vérifiez votre connexion.');
    } finally {
      setIsSearching(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex gap-3 border-b border-border pb-3">
        {(['coords', 'search'] as const).map(m => (
          <button key={m} type="button" onClick={() => setMode(m)}
            className={`btn gap-2 transition-all duration-200 ${
              mode === m
                ? 'btn-primary shadow-md'
                : 'btn-secondary hover:bg-brand-soft'
            }`}>
            {m==='coords' ? <Globe className="w-4 h-4" /> : <SearchIcon className="w-4 h-4" />}
            {m==='coords' ? 'Coordonnées' : 'Recherche lieu'}
          </button>
        ))}
      </div>
      {mode === 'search' ? (
        <>
        <div className="flex gap-3 p-4 bg-brand-soft/30 rounded-xl">
          <div className="flex-1 relative">
            <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input aria-label="Ex: Dakar, GOBD, Aéroport Blaise Diagne…" type="text" value={searchQuery} onChange={e=>setSearchQuery(e.target.value)}
              onKeyDown={e=>e.key==='Enter'&&handleSearch()} placeholder="Ex: Dakar, GOBD, Aéroport Blaise Diagne…"
              aria-invalid={searchError ? true : undefined}
              aria-describedby={searchError ? 'aerodrome-coord-search-error' : undefined}
              className={`form-input w-full pl-10 py-3 text-sm ${focusClass}`} />
          </div>
          <button type="button" onClick={handleSearch} disabled={isSearching} className="btn btn-primary gap-2 px-5">
            {isSearching ? <Loader2 className="w-4 h-4 animate-spin" /> : <SearchIcon className="w-4 h-4" />}Localiser
          </button>
        </div>
        {searchError && <p id="aerodrome-coord-search-error" className="text-xs text-danger flex items-center gap-1"><AlertCircle className="w-3 h-3" />{searchError}</p>}
        </>
      ) : (
        <div className="space-y-4">
          <div className="flex gap-3">
            <div className="relative flex-1">
              <Globe className="absolute left-3 top-1/2 -translate-y-1/2 z-10 w-4 h-4 text-brand" />
              <input aria-label="14.7168, -17.4675 ou 14°43'0.5 N 17°28'3.5 W" type="text" value={inputValue} onChange={e=>setInputValue(e.target.value)}
                onBlur={e=>confirmCoords(e.target.value)} onKeyDown={e=>e.key==='Enter'&&confirmCoords(e.currentTarget.value)}
                aria-invalid={error || coordsError ? true : undefined}
                aria-describedby={[error && 'aerodrome-coords-error', coordsError && 'aerodrome-coord-parse-error'].filter(Boolean).join(' ') || undefined}
                placeholder="14.7168, -17.4675 ou 14°43'0.5 N 17°28'3.5 W"
                className={`form-input w-full pl-10 pr-12 py-3 text-sm font-mono ${focusClass} ${error?'border-danger':'border-border'}`} />
              <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 action-button p-1.5" onClick={()=>setShowHelper(!showHelper)}>
                <HelpCircle className="w-4 h-4 text-muted-foreground" />
              </button>
            </div>
            <button type="button" onClick={()=>{
              const r = coordinateUtils.detectAndConvert(inputValue);
              if (r) { onCoordinatesChange(r.latitude, r.longitude); setInputValue(coordinateUtils.toDMS(r.latitude, r.longitude)); }
              else { setCoordsError('Coordonnées non reconnues. Vérifiez le format (décimal ou DMS).'); }
            }} className="btn btn-primary gap-2 px-5">
              <Compass className="w-4 h-4" />Localiser
            </button>
          </div>
          {coordsError && <p id="aerodrome-coord-parse-error" className="text-xs text-danger flex items-center gap-1"><AlertCircle className="w-3 h-3" />{coordsError}</p>}
          {!isNaN(latitude)&&!isNaN(longitude)&&(
            <div className="p-3 bg-brand-soft/30 rounded-lg space-y-1 text-[11px] font-mono text-muted-foreground">
              <div className="flex gap-2"><Compass className="w-3.5 h-3.5 text-brand"/>{coordinateUtils.toDMS(latitude, longitude)}</div>
              <div className="flex gap-2"><Globe className="w-3.5 h-3.5 text-brand"/>{latitude.toFixed(6)}°, {longitude.toFixed(6)}°</div>
            </div>
          )}
          {showHelper && (
            <div className="p-4 bg-brand-soft rounded-lg text-xs border-l-4 border-l-brand">
              <p className="font-semibold text-brand mb-2 flex items-center gap-2"><Sparkles className="w-4 h-4"/>Formats acceptés (détection auto)</p>
              <div className="grid grid-cols-2 gap-3">
                <div><p className="text-muted-foreground text-[11px] uppercase tracking-wide mb-1">Décimal</p><code className="font-mono bg-background px-2 py-1 rounded block">14.7168, -17.4675</code></div>
                <div><p className="text-muted-foreground text-[11px] uppercase tracking-wide mb-1">DMS</p><code className="font-mono bg-background px-2 py-1 rounded block">14°43'0.5 N 17°28'3.5 W</code></div>
              </div>
            </div>
          )}
          {error && <span id="aerodrome-coords-error" className="field-error flex items-center gap-1"><AlertCircle className="w-3.5 h-3.5"/>{error}</span>}
        </div>
      )}
    </div>
  );
})

// ── StepIndicator ────────────────────────────────────────────────────────────
function StepIndicator({ currentStep, completedSteps, typeEntite, onStepClick }: {
  currentStep: number; completedSteps: Set<number>; typeEntite: TypeEntiteAerodrome; onStepClick?: (id: number) => void;
}) {
  return (
    <div className="flex items-center justify-between mb-8 px-1">
      {BASE_STEPS.map((step, index) => {
        const Icon = step.icon;
        const isActive = step.id === currentStep;
        const isDone = completedSteps.has(step.id);
        const canClick = step.id === 1 || isDone || completedSteps.has(step.id - 1);
        const label = step.id === 5 ? getStep5Label(typeEntite) : step.label;

        return (
          <React.Fragment key={step.id}>
            <button
              type="button"
              disabled={!canClick}
              onClick={() => canClick && onStepClick?.(step.id)}
              className={`flex flex-col items-center gap-1 min-w-[52px] transition-all duration-200 ${
                !canClick ? 'cursor-not-allowed opacity-40' : 'cursor-pointer hover:scale-105'
              }`}
            >
              {/* Cercle TOUJOURS BLEU pour l'actif, gris pour les autres */}
              <div
                className={`w-9 h-9 rounded-full flex items-center justify-center border-2 transition-all duration-300 ${
                  isActive
                    ? 'bg-brand border-brand shadow-md'
                    : 'bg-background border-border'
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? 'text-white' : 'text-muted-foreground'}`} />
              </div>

              {/* Texte : vert si complété, bleu si actif, gris sinon */}
              <span
                className={`text-[11px] font-medium text-center leading-tight max-w-[52px] transition-colors ${
                  isActive ? 'text-brand font-bold' : isDone ? 'text-success' : 'text-muted-foreground'
                }`}
              >
                {label}
              </span>
            </button>

            {/* Ligne de connexion */}
            {index < BASE_STEPS.length - 1 && (
              <div
                className={`flex-1 h-0.5 mx-0.5 rounded-full transition-all duration-500 ${
                  completedSteps.has(BASE_STEPS[index].id) ? 'bg-success' : 'bg-border'
                }`}
              />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}
// ── Définition des champs IA par section ──────────────────────────────────────
const AI_SECTIONS = [
  {
    id: 'general', title: 'Général', icon: Plane,
    fields: [
      { key: 'nom', label: "Nom de l'aérodrome", icon: Plane },
      { key: 'code_oaci', label: 'Code OACI', icon: Globe },
      { key: 'region', label: 'Région', icon: Flag },
      { key: 'type', label: 'Type', icon: Target },
      { key: 'type_entite', label: "Nature d'infrastructure", icon: Building2 },
      { key: 'categorie_sslia', label: 'Catégorie SSLIA', icon: Gauge },
    ],
  },
  {
    id: 'exploitant', title: 'Exploitant', icon: Building2,
    fields: [
      { key: 'exploitant_nom', label: "Nom de l'exploitant", icon: Building2 },
      { key: 'exploitant_adresse', label: 'Adresse', icon: MapPin },
      { key: 'exploitant_telephone', label: 'Téléphone', icon: Phone },
    ],
  },
  {
    id: 'piste', title: 'Piste principale', icon: Ruler,
    condition: (s: AiSuggestion) => s.type_entite?.value === 'aerodrome' || s.type_entite?.value === 'mixte',
    fields: [
      { key: 'piste_longueur', label: 'Longueur (m)', icon: Ruler },
      { key: 'piste_largeur', label: 'Largeur (m)', icon: Ruler },
      { key: 'piste_orientation', label: 'Orientation', icon: Compass },
      { key: 'piste_revetement', label: 'Revêtement', icon: Gauge },
      { key: 'piste_pcr', label: 'PCR', icon: Weight },
      { key: 'piste_code_reference', label: 'Code référence', icon: Plane },
      { key: 'piste_avion_reference', label: 'Avion de référence', icon: Plane },
      { key: 'piste_type_approche', label: "Type d'approche", icon: Navigation },
    ],
  },
  {
    id: 'helistation', title: 'FATO & TLOF', icon: Navigation,
    condition: (s: AiSuggestion) => s.type_entite?.value === 'helistation' || s.type_entite?.value === 'mixte',
    fields: [
      { key: 'heli_valeur_d', label: 'Valeur D (m)', icon: Ruler },
      { key: 'heli_cap', label: 'Cap (°)', icon: Navigation },
      { key: 'heli_altitude_ft', label: 'Altitude (pieds)', icon: ArrowUp },
      { key: 'heli_mtom', label: 'MTOM (tonnes)', icon: Weight },
      { key: 'heli_moyen_com', label: 'Moyen COM', icon: Radio },
      { key: 'heli_frequence_com', label: 'Fréquence COM', icon: Radio },
      { key: 'heli_indicatif_rt', label: 'Indicatif R/T', icon: Radio },
      { key: 'heli_identification', label: 'Identification', icon: Flag },
      { key: 'heli_marque_distinctive', label: 'Marque distinctive', icon: Flag },
      { key: 'heli_type_installation', label: "Type d'installation", icon: Building2 },
      { key: 'heli_hauteur_maximale_ft', label: 'Hauteur max (pieds)', icon: ArrowUp },
      { key: 'heli_hauteur_obstacle_ft', label: "Hauteur obstacle (pieds)", icon: Waves },
      { key: 'heli_avitaillement', label: 'Avitaillement', icon: Fuel },
      { key: 'heli_gpu', label: 'GPU', icon: Zap },
      { key: 'heli_equipement_incendie', label: 'Équipement incendie', icon: Flame },
      { key: 'heli_date_revision', label: 'Date révision', icon: CalendarDays },
    ],
  },
  {
    id: 'sgs', title: 'SGS & Statut', icon: Shield,
    fields: [
      { key: 'altitude', label: 'Altitude (m)', icon: ArrowUp },
      { key: 'horaires', label: "Horaires d'exploitation", icon: Clock },
      { key: 'maturite_sgs_suggered', label: 'Maturité SGS suggérée', icon: Gauge },
    ],
  },
];

type SectionField = (typeof AI_SECTIONS)[number]['fields'][number];

function getConfidenceBadge(confidence: number) {
  if (confidence >= 80) return { cls: 'badge success', label: `${confidence}%` };
  if (confidence >= 50) return { cls: 'badge warning', label: `${confidence}%` };
  if (confidence > 0) return { cls: 'badge danger', label: `${confidence}%` };
  return { cls: 'badge neutral', label: '?' };
}

function formatFieldValue(key: string, value: string | number | boolean): string {
  if (key === 'code_oaci') return String(value).toUpperCase();
  if (key === 'type') return value === 'international' ? 'International' : 'National';
  if (key === 'categorie_sslia') return `Catégorie ${value}`;
  if (key === 'maturite_sgs_suggered') {
    const labels: Record<number, string> = { 1: 'N1 — Absent', 2: 'N2 — Présent', 3: 'N3 — Approprié', 4: 'N4 — Opérationnel', 5: 'N5 — Efficace' };
    return labels[Number(value)] || `N${value}`;
  }
  if (key === 'type_approche') {
    const labels: Record<string, string> = { a_vue: 'À vue', classique: 'Classique', cat1: 'CAT I', cat2: 'CAT II' };
    return labels[String(value)] || String(value);
  }
  if (key === 'horaires') return value === 'h24' ? 'H24' : 'Jour (08h–19h)';
  if (key === 'heli_avitaillement' || key === 'heli_gpu') return value ? 'Oui' : 'Non';
  return String(value);
}

/** Nature du contrôle d'édition d'un champ suggéré (step 2) : mêmes formats
 *  que le formulaire (listes = options du formulaire, nombres, booléens),
 *  pour que la valeur corrigée s'intègre aux étapes suivantes sans ressaisie. */
export type EditeurSaisie =
  | { kind: 'texte' }
  | { kind: 'nombre'; min?: number; max?: number; step?: number }
  | { kind: 'liste'; options: Array<{ value: string; label: string }> }
  | { kind: 'booleen' };

const listeDe = (options: Array<{ value: string; label: string }>): EditeurSaisie => ({ kind: 'liste', options });

/** Éditeur par clé de suggestion — source unique alignée sur les <select> du formulaire. */
export function editeurPourChamp(key: string): EditeurSaisie {
  switch (key) {
    case 'region': return listeDe(lireRegions().map(r => ({ value: r, label: r })));
    case 'type': return listeDe([{ value: 'international', label: 'International' }, { value: 'national', label: 'National' }]);
    case 'type_entite': return listeDe(TYPE_ENTITE_OPTIONS.map(o => ({ value: o.value, label: o.label })));
    case 'categorie_sslia': return listeDe(CATEGORIES_SSLIA.map(c => ({ value: c, label: `Catégorie ${c}` })));
    case 'piste_revetement': return listeDe(REVETEMENTS.map(r => ({ value: r, label: r })));
    case 'piste_type_approche': return listeDe([
      { value: 'a_vue', label: 'À vue' }, { value: 'classique', label: 'Classique' },
      { value: 'cat1', label: 'CAT I' }, { value: 'cat2', label: 'CAT II' },
    ]);
    case 'statut_sgs': return listeDe([
      { value: 'complet', label: 'SGS complet' }, { value: 'simplifie', label: 'SGS simplifié' },
      { value: 'non_applicable', label: 'Non applicable' },
    ]);
    case 'statut': return listeDe([
      { value: 'brouillon', label: 'Brouillon' }, { value: 'actif', label: 'En service' },
      { value: 'suspendu', label: 'Suspendu' }, { value: 'ferme', label: 'Fermé' },
    ]);
    case 'statut_certification': return listeDe([
      { value: 'non_certifie', label: 'Non certifié' }, { value: 'certifie', label: 'Certifié' },
      { value: 'non_homologue', label: 'Non homologué' }, { value: 'homologue', label: 'Homologué' },
    ]);
    case 'horaires': return listeDe([
      { value: 'jour', label: 'Jour (08h - 19h)' }, { value: 'h24', label: 'H24' },
    ]);
    case 'heli_type_installation': return listeDe(
      Object.entries(TYPE_INSTALLATION_LABELS).map(([value, label]) => ({ value, label: label as string })));
    case 'heli_moyen_com': return listeDe(
      Object.entries(MOYEN_COM_LABELS).map(([value, label]) => ({ value, label: label as string })));
    case 'heli_avitaillement':
    case 'heli_gpu': return { kind: 'booleen' };
    case 'maturite_sgs_suggered': return listeDe(
      MATURITE_SGS.map(n => ({ value: String(n.value), label: n.label })));
    case 'piste_longueur':
    case 'piste_largeur':
    case 'piste_pcr':
    case 'altitude': return { kind: 'nombre' };
    case 'heli_valeur_d': return { kind: 'nombre', min: 0, step: 0.1 };
    case 'heli_cap': return { kind: 'nombre', min: 0, max: 360, step: 1 };
    case 'heli_altitude_ft':
    case 'heli_hauteur_maximale_ft':
    case 'heli_hauteur_obstacle_ft':
    case 'heli_mtom': return { kind: 'nombre', min: 0 };
    default: return { kind: 'texte' };
  }
}

/** Parse la valeur éditée selon le type d'origine (pur, testé) : les nombres
 *  restent des nombres, les booléens des booléens, les textes (dont
 *  téléphones à zéro initial) restent des chaînes ; code OACI en majuscules. */
export function normaliserValeurEditee(editValue: string, original: unknown, key: string): string | number | boolean {
  const v = key === 'code_oaci' ? editValue.trim().toUpperCase() : editValue;
  if (typeof original === 'boolean') return v === 'true';
  if (typeof original === 'number') {
    if (v.trim() === '') return v;
    const n = Number(v);
    return Number.isFinite(n) ? n : v;
  }
  return v;
}

function AiSuggestionFieldRow({ field, value, onAccept, isAccepted, isRejected, onReject, onUnreject, onFeedback }: {
  field: SectionField; value: AiSuggestionField; onAccept: () => void; isAccepted: boolean; isRejected: boolean; onReject: () => void; onUnreject: () => void; onFeedback?: (fb: SuggestionFeedback) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState('');
  const hasValue = value?.value !== '' && value?.value !== undefined && value?.value !== null && value?.value !== 0;
  const badge = hasValue ? getConfidenceBadge(value.confidence) : { cls: 'badge neutral', label: '?' };
  const isHigh = value?.confidence >= 80;
  const isLow = value?.confidence < 50 && hasValue;
  const displayVal = formatFieldValue(field.key, value.value);
  const editeur = editeurPourChamp(field.key);
  const horsReferentiel = editeur.kind === 'liste' && !editeur.options.some(o => o.value === String(value.value ?? ''));

  const handleEdit = () => {
    const courant = String(value.value ?? '');
    const spec = editeurPourChamp(field.key);
    // Liste : si la valeur IA est hors référentiel, forcer un choix valide
    // (l'ancienne valeur est rappelée sous le select, jamais réinjectée).
    if (spec.kind === 'liste' && !spec.options.some(o => o.value === courant)) {
      setEditValue('');
    } else {
      setEditValue(courant);
    }
    setEditing(true);
  };

  const handleSave = () => {
    const original = value.value;
    const nv = normaliserValeurEditee(editValue, original, field.key);
    // Select sans choix : on referme sans rien toucher.
    if (editValue === '' && editeurPourChamp(field.key).kind === 'liste' && original !== '') {
      setEditing(false);
      return;
    }
    const changed = nv !== original;
    if (changed) {
      value.value = nv;
      value.confidence = 100;
    }
    setEditing(false);
    onFeedback?.({ field: field.key, predicted: original, actual: value.value, action: changed ? 'modify' : 'accept' });
    if (isRejected) onUnreject();
    onAccept();
  };

  const handleAcceptSimple = () => {
    onFeedback?.({ field: field.key, predicted: value.value, actual: value.value, action: 'accept' });
    if (isRejected) onUnreject();
    onAccept();
  };

  const handleReject = () => {
    onFeedback?.({ field: field.key, predicted: value.value, actual: null, action: 'reject' });
    onReject();
  };

  return (
    <div className={`flex items-center gap-3 p-3 rounded-xl border transition-all duration-200 ${
      isRejected ? 'border-danger/50 bg-danger/5 opacity-80' :
      isAccepted ? 'border-success bg-success/5' :
      isLow ? 'border-warning/40 bg-warning/5' :
      isHigh ? 'border-brand/20 bg-brand/5' :
      'border-border bg-background hover:border-brand/30'
    }`}>
      <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
        isRejected ? 'bg-danger/20 text-danger' :
        isAccepted ? 'bg-success text-success-foreground' :
        isLow ? 'bg-warning/20 text-warning' :
        'bg-brand-soft text-brand'
      }`}>
        <field.icon className="w-4 h-4" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2 mb-0.5">
          <p className="text-[11px] text-muted-foreground uppercase tracking-wide">{field.label}</p>
          {isRejected ? (
            <span className="badge danger text-[11px] h-4 px-1.5 shrink-0">Rejeté</span>
          ) : hasValue && (
            <span className={`badge text-[11px] h-4 px-1.5 shrink-0 ${badge.cls}`}>{badge.label}</span>
          )}
        </div>
        {editing ? (
          <div className="flex flex-col gap-1.5">
            {horsReferentiel && (
              <p className="text-[11px] text-warning">Valeur IA « {String(value.value)} » hors référentiel — choisissez une valeur valide :</p>
            )}
            <div className="flex gap-2">
              {editeur.kind === 'liste' ? (
                <select
                  aria-label="Sélectionner une valeur valide pour le champ"
                  value={editValue} onChange={e=>setEditValue(e.target.value)}
                  className="form-select flex-1 py-1 px-2 text-sm bg-background border-border rounded-lg"
                  autoFocus onKeyDown={e=>e.key==='Enter'&&handleSave()}
                >
                  <option value="">Sélectionner une valeur valide</option>
                  {editeur.options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              ) : editeur.kind === 'booleen' ? (
                <select
                  aria-label="Sélectionner oui ou non pour le champ"
                  value={editValue} onChange={e=>setEditValue(e.target.value)}
                  className="form-select flex-1 py-1 px-2 text-sm bg-background border-border rounded-lg"
                  autoFocus onKeyDown={e=>e.key==='Enter'&&handleSave()}
                >
                  <option value="true">Oui</option>
                  <option value="false">Non</option>
                </select>
              ) : (
                <input aria-label="Saisir la valeur du champ" type={editeur.kind === 'nombre' ? 'number' : 'text'}
                  min={editeur.kind === 'nombre' ? editeur.min : undefined}
                  max={editeur.kind === 'nombre' ? editeur.max : undefined}
                  step={editeur.kind === 'nombre' ? (editeur.step ?? 'any') : undefined}
                  value={editValue} onChange={e=>setEditValue(e.target.value)}
                  className="form-input flex-1 py-1 px-2 text-sm bg-background border-border rounded-lg"
                  autoFocus onKeyDown={e=>e.key==='Enter'&&handleSave()}
                />
              )}
              <button onClick={handleSave} disabled={editeur.kind === 'liste' && editValue === ''} className="btn btn-primary btn-sm gap-1 disabled:opacity-40"><Check className="w-3 h-3"/>OK</button>
            </div>
          </div>
        ) : (
          <button onClick={handleEdit} className="text-left w-full">
            {hasValue ? (
              <p className="text-sm font-semibold text-foreground truncate">{displayVal}</p>
            ) : (
              <p className="text-sm italic text-muted-foreground">Non trouvé — cliquer pour saisir</p>
            )}
          </button>
        )}
      </div>
      <div className="flex flex-col items-stretch gap-1 shrink-0">
        <button onClick={editing ? handleSave : handleAcceptSimple}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
            isAccepted ? 'bg-success/10 text-success' : 'bg-brand/10 text-brand hover:bg-brand/20'
          }`}>
          {isAccepted ? <><Check className="w-3.5 h-3.5"/>Accepté</> : <><Plus className="w-3.5 h-3.5"/>{editing ? 'Valider' : 'Accepter'}</>}
        </button>
        {isRejected ? (
          <button onClick={onUnreject}
            className="flex items-center justify-center gap-1 px-3 py-1 rounded-lg text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-all"
            title="Annuler le rejet (la suggestion redevient modifiable)">
            <Undo2 className="w-3 h-3"/>Annuler le rejet
          </button>
        ) : (
          <>
            {!editing && (
              <button onClick={handleEdit}
                className="flex items-center justify-center gap-1 px-3 py-1 rounded-lg text-[11px] font-medium text-brand/80 hover:text-brand hover:bg-brand/10 transition-all"
                title="Modifier la valeur suggérée (la correction est reprise dans le formulaire et l'IA l'apprend)">
                <Pencil className="w-3 h-3"/>Modifier
              </button>
            )}
            {!isAccepted && (
              <button onClick={handleReject}
                className="flex items-center justify-center gap-1 px-3 py-1 rounded-lg text-[11px] font-medium text-danger/80 hover:text-danger hover:bg-danger/10 transition-all"
                title="Rejeter cette suggestion (l'IA apprend de ce rejet)">
                <X className="w-3 h-3"/>Rejeter
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function AiSuggestionPanel({ suggestion, isLoading, llmError, diagnosticEchec, acceptedFields, rejectedFields, onAcceptField, onAcceptAll, onRejectAll, onRejectField, onUnrejectField, onSkip, onToggle, onRetry, onFeedback }: {
  suggestion: AiSuggestion|null; isLoading: boolean; llmError: string|null; diagnosticEchec: DiagnosticEnrichissement|null; acceptedFields: Set<string>; rejectedFields: Set<string>;
  onAcceptField:(f: string, v: string | number | boolean) => void; onAcceptAll:()=>void; onRejectAll:()=>void; onRejectField:(f: string, v: string | number | boolean) => void; onUnrejectField:(f: string) => void; onSkip:()=>void; onToggle:(f: string)=>void; onRetry?:()=>void;
  onFeedback?: (fb: SuggestionFeedback) => void;
}) {
  if (isLoading) return (
    <div className="flex flex-col items-center justify-center py-20 gap-5 text-center">
      <div className="relative"><AerorisqMark className="w-14 h-14 text-brand"/><Loader2 className="w-5 h-5 text-brand animate-spin absolute -bottom-1 -right-1"/></div>
      <p className="font-semibold text-foreground text-lg">Analyse AERORISQ en cours…</p>
    </div>
  );
  if (llmError) return (
    <div className="flex flex-col items-center justify-center py-20 gap-4 text-center text-muted-foreground">
      <AerorisqMark className="w-14 h-14 opacity-20"/>
      <div><p className="font-medium text-foreground">Enrichissement AERORISQ indisponible</p><p className="text-sm mt-1">{llmError}</p></div>
      <div className="flex gap-2">
        {onRetry && <button onClick={onRetry} className="btn btn-primary mt-2 gap-2"><Sparkles className="w-4 h-4"/>Réessayer</button>}
        <button onClick={onSkip} className="btn btn-secondary mt-2 gap-2"><ChevronRight className="w-4 h-4"/>Continuer sans AERORISQ</button>
      </div>
    </div>
  );
  if (!suggestion) return (
    <div className="flex flex-col items-center justify-center py-20 gap-4 text-center text-muted-foreground">
      <MapPin className="w-14 h-14 opacity-20"/>
      <div><p className="font-medium text-foreground">Aucune suggestion AERORISQ</p><p className="text-sm mt-1">Aucune donnée trouvée (ni en ligne, ni dans la base). Vérifiez le nom, le code OACI ou les coordonnées, puis réessayez.</p></div>
      {diagnosticEchec && (
        <div className="w-full max-w-md rounded-xl border border-border bg-background p-3 text-left space-y-1">
          {lignesDiagnosticEnrichissement(diagnosticEchec).map((l, i) => (
            <p key={i} className="flex items-start gap-2 text-xs">
              <span className={l.ok ? 'text-success font-bold' : 'text-danger font-bold'}>{l.ok ? '✓' : '✗'}</span>
              <span className="text-foreground">{l.label}</span>
            </p>
          ))}
          {diagnosticEchec.erreurTechnique && (
            <p className="text-[11px] text-muted-foreground pt-1">Détail technique : {diagnosticEchec.erreurTechnique}</p>
          )}
        </div>
      )}
      <div className="flex gap-2">
        {onRetry && <button onClick={onRetry} className="btn btn-primary mt-2 gap-2"><Sparkles className="w-4 h-4"/>Réessayer</button>}
        <button onClick={onSkip} className="btn btn-secondary mt-2 gap-2"><ChevronRight className="w-4 h-4"/>Continuer sans AERORISQ</button>
      </div>
    </div>
  );

  const visibleSections = AI_SECTIONS.filter(s => !s.condition || s.condition(suggestion));
  const hasAnyField = visibleSections.some(s => s.fields.some(f => {
    const v = (suggestion as any)[f.key];
    return v?.value !== '' && v?.value !== undefined && v?.value !== null;
  }));

  return (
    <div className="space-y-5 animate-fade-up">
      <div className="flex items-center justify-between p-4 bg-gradient-to-r from-brand/10 to-transparent rounded-xl border-l-4 border-l-brand">
        <div className="flex items-center gap-3 min-w-0">
          <Sparkles className="w-5 h-5 text-brand shrink-0"/>
          <div className="min-w-0">
            <p className="font-semibold text-foreground truncate">
              Suggestions IA — {suggestion.nom?.value || suggestion.code_oaci?.value || 'Aérodrome'}
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Sources : {[...new Set(Object.values(suggestion).filter((v): v is AiSuggestionField => v && typeof v === 'object' && 'source' in v).map(v => v.source).filter(Boolean))].map(s => SOURCE_LABELS[s] || s).join(', ') || 'Training'}
            </p>
          </div>
        </div>
        <div className="flex gap-2 shrink-0">
          <button onClick={onAcceptAll} className="btn btn-primary btn-sm gap-1.5"><CheckCircle2 className="w-3.5 h-3.5"/>Tout accepter</button>
          <button onClick={onRejectAll} className="btn btn-sm gap-1.5 border border-danger/40 text-danger hover:bg-danger/10" title="Rejeter toutes les suggestions restantes et continuer (l'IA apprend de ces rejets)"><X className="w-3.5 h-3.5"/>Tout rejeter</button>
          <button onClick={onSkip} className="btn btn-secondary btn-sm gap-1.5"><ChevronRight className="w-3.5 h-3.5"/>Ignorer</button>
        </div>
      </div>

      {!hasAnyField ? (
        <div className="flex flex-col items-center justify-center py-12 gap-3 text-center text-muted-foreground">
          <AerorisqMark className="w-10 h-10 opacity-20"/>
          <p className="text-sm">AERORISQ n'a pas trouvé de données pour cet aérodrome.</p>
          <p className="text-xs">Vous pouvez remplir le formulaire manuellement ou réessayer avec un nom plus précis.</p>
        </div>
      ) : (
        visibleSections.map(section => {
          const sectionFields = section.fields.filter(f => {
            const v = (suggestion as any)[f.key];
            return v?.value !== '' && v?.value !== undefined && v?.value !== null;
          });
          if (!sectionFields.length) return null;
          return (
            <div key={section.id}>
              <h4 className="text-xs font-bold text-brand uppercase tracking-wider mb-2 flex items-center gap-1.5">
                <section.icon className="w-3.5 h-3.5" /> {section.title}
              </h4>
              <div className="space-y-1.5">
                {sectionFields.map(f => (
                  <AiSuggestionFieldRow
                    key={f.key}
                    field={f}
                    value={(suggestion as any)[f.key] as AiSuggestionField}
                    isAccepted={acceptedFields.has(f.key)}
                    isRejected={rejectedFields.has(f.key)}
                    onReject={() => onRejectField(f.key, (suggestion as any)[f.key]?.value)}
                    onUnreject={() => onUnrejectField(f.key)}
                    onFeedback={onFeedback}
                    onAccept={() => { onToggle(f.key); onAcceptField(f.key, (suggestion as any)[f.key]?.value); }}
                  />
                ))}
              </div>
            </div>
          );
        })
      )}

      {suggestion.notes && (
        <div className="flex items-start gap-2 p-3 bg-brand-soft/30 rounded-xl text-xs text-brand border-l-4 border-l-brand">
          <Info className="w-4 h-4 shrink-0 mt-0.5"/>
          <span>{suggestion.notes}</span>
        </div>
      )}
    </div>
  );
}

// ── Schéma Zod ───────────────────────────────────────────────────────────────
// Les colonnes texte de la table `aerodromes` sont nullables : `null` doit être
// accepté comme « non renseigné » (sinon impossible de modifier une fiche
// existante dont exploitant_id / dates de certification sont NULL).
const texteNullable = z.string().nullish();

const helistationSchema = z.object({
  indicatif_rt:        z.string().optional(),
  identification:      z.string().optional(),
  marque_distinctive:  z.string().optional(),
  type_installation:   z.string().optional(),
  valeur_d:            z.number().positive('La valeur D doit être positive').optional(),
  altitude_ft:         z.number().optional(),
  hauteur_maximale_ft: z.number().optional(),
  hauteur_obstacle_ft: z.number().optional(),
  cap:                 z.number().min(0).max(360, 'Cap entre 0° et 360°').optional(),
  mtom:                z.number().positive().optional(),
  moyen_com:           z.enum(['VHF','UHF','HF','SATCOM']).optional(),
  frequence_com:       z.string().optional(),
  avitaillement:       z.boolean().optional(),
  gpu:                 z.boolean().optional(),
  equipement_incendie: z.string().optional(),
  date_revision:       z.string().optional(),
});

const pisteSchema = z.object({
  longueur:       z.number().positive('Longueur requise').optional(),
  largeur:        z.number().positive('Largeur requise').optional(),
  orientation:    z.string().optional(),
  revetement:     z.string().optional(),
  pcr:            z.number().min(0).optional(),
  code_reference: z.string().optional(),
  avion_reference:z.string().optional(),
  type_approche:  z.enum(['a_vue','classique','cat1','cat2']).optional(),
});

// Normalisation des champs du bloc complexité : vide/NaN → undefined.
const nombreOuVide = (v: unknown) => (v === '' || v == null || Number.isNaN(Number(v)) ? undefined : Number(v));
const texteOuVide = (v: unknown) => (v === '' || v == null ? undefined : v);

const infrastructureComplexiteSchema = z.object({
  nombre_pistes:                z.number().int().min(0).optional(),
  configuration_pistes:         z.enum(['unique','paralleles','croisees','mixte']).optional(),
  nombre_voies_circulation:     z.number().int().min(0).optional(),
  nombre_acces_piste:           z.number().int().min(0).optional(),
  nombre_postes_stationnement:  z.number().int().min(0).optional(),
  points_chauds:                z.number().int().min(0).optional(),
});

const aerodromeSchema = z.object({
  nom:                  z.string().min(3, 'Minimum 3 caractères'),
  // Saisi en majuscules (normalisé à la saisie et au pré-remplissage IA).
  // '' autorisé ici : la présence/absence est contrôlée par superRefine selon
  // le type d'entité (obligatoire aérodrome/mixte, interdit hélistation).
  code_oaci:            z.union([z.literal(''), z.string().regex(/^[A-Z]{4}$/, 'Code OACI : 4 lettres majuscules (ex : GOOY)')]).nullish(),
  type:                 z.enum(['international','national']),
  type_entite:          z.enum(['aerodrome','helistation','mixte']),
  categorie_sslia:      z.string().min(1, 'Requis'),
  region:               z.string().min(1, 'Requis'),
  exploitant_id:        texteNullable,
  exploitant_nom:       texteNullable,
  exploitant_adresse:   texteNullable,
  exploitant_telephone: texteNullable,
  latitude:             z.number().min(-90).max(90),
  longitude:            z.number().min(-180).max(180),
  altitude:             z.number().min(0),
  piste_principale:     pisteSchema.optional(),
  infrastructure_complexite: infrastructureComplexiteSchema.optional(),
  helistation:          helistationSchema.optional(),
  horaires:             z.enum(['jour','h24']).optional(),
  aides_visuelles:      z.array(z.string()).optional(),
  maturite_sgs:         z.number().min(1).max(5),
  statut_sgs:           z.enum(['complet','simplifie','non_applicable']).optional(),
  statut:               z.enum(['brouillon','actif','suspendu','ferme']),
  statut_certification: z.enum(['certifie','homologue','non_certifie','non_homologue']).optional(),
  certifie_le:          texteNullable,
  numero_certificat:    texteNullable,
  homologue_le:         texteNullable,
  numero_homologation:  texteNullable,
  contacts: z.array(z.object({
    // Tolérant : des contacts historiques peuvent ne pas avoir tous les champs
    // (import exploitant) et ne doivent pas bloquer la modification de la fiche.
    nom: texteNullable, poste: texteNullable,
    email: z.string().email('Email invalide').or(z.literal('')).nullish(), telephone: texteNullable,
  })).optional(),
}).superRefine((data, ctx) => {
  if (data.type_entite !== 'helistation') {
    if (!data.code_oaci) ctx.addIssue({ code: 'custom', path: ['code_oaci'], message: 'Code OACI requis pour les aérodromes' });
  } else if ((data.code_oaci || '').trim()) {
    // Pas de code OACI pour une hélistation (réservé aux aérodromes et sites mixtes),
    // y compris les fiches existantes : la valeur est nettoyée à la saisie et à la soumission.
    ctx.addIssue({ code: 'custom', path: ['code_oaci'], message: 'Pas de code OACI pour une hélistation (aérodromes et sites mixtes uniquement)' });
  }
  if (data.statut_certification === 'certifie') {
    if (!data.certifie_le) ctx.addIssue({ code: 'custom', path: ['certifie_le'], message: 'Date de certification requise' });
    if (!data.numero_certificat) ctx.addIssue({ code: 'custom', path: ['numero_certificat'], message: 'Numéro de certificat requis' });
  }
  if (data.statut_certification === 'homologue') {
    if (!data.homologue_le) ctx.addIssue({ code: 'custom', path: ['homologue_le'], message: "Date d'homologation requise" });
    if (!data.numero_homologation) ctx.addIssue({ code: 'custom', path: ['numero_homologation'], message: "Numéro d'homologation requis" });
  }
  if ((data.type_entite === 'aerodrome' || data.type_entite === 'mixte') && data.piste_principale) {
    if (!data.piste_principale.longueur || data.piste_principale.longueur < 100)
      ctx.addIssue({ code: 'custom', path: ['piste_principale.longueur'], message: 'Longueur requise (min 100m)' });
    if (!data.piste_principale.largeur || data.piste_principale.largeur < 10)
      ctx.addIssue({ code: 'custom', path: ['piste_principale.largeur'], message: 'Largeur requise (min 10m)' });
    if (!data.piste_principale.revetement)
      ctx.addIssue({ code: 'custom', path: ['piste_principale.revetement'], message: 'Revêtement requis' });
    if (!data.piste_principale.code_reference)
      ctx.addIssue({ code: 'custom', path: ['piste_principale.code_reference'], message: 'Code référence requis' });
  }
  if ((data.type_entite === 'helistation' || data.type_entite === 'mixte') && data.helistation) {
    if (!data.helistation.valeur_d)
      ctx.addIssue({ code: 'custom', path: ['helistation.valeur_d'], message: 'Valeur D requise' });
    if (data.helistation.cap === undefined || data.helistation.cap === null)
      ctx.addIssue({ code: 'custom', path: ['helistation.cap'], message: 'Cap requis' });
  }
});

type AerodromeFormData = z.infer<typeof aerodromeSchema>;

/**
 * Étend le schéma avec l'unicité du code OACI (insensible à la casse,
 * hors hélistations sans code et hors fiche en cours d'édition).
 * Le contrôle d'unicité ne peut pas vivre dans le schéma statique :
 * il dépend des données du store.
 */
function createAerodromeSchema(codesExistants: Map<string, string>, courantId?: string) {
  return aerodromeSchema.superRefine((data, ctx) => {
    const code = (data.code_oaci || '').trim().toUpperCase()
    if (!code || data.type_entite === 'helistation') return
    const proprietaire = codesExistants.get(code)
    if (proprietaire && proprietaire !== courantId) {
      ctx.addIssue({ code: 'custom', path: ['code_oaci'], message: `Code OACI ${code} déjà utilisé` })
    }
  })
}

// Premier message d'erreur lisible dans l'arbre d'erreurs React Hook Form.
function premierMessageErreur(errors: unknown): string | undefined {
  if (!errors || typeof errors !== 'object') return undefined;
  const e = errors as Record<string, any>;
  if (typeof e.message === 'string' && e.message) return e.message;
  for (const key of Object.keys(e)) {
    const found = premierMessageErreur(e[key]);
    if (found) return found;
  }
  return undefined;
}

// Retire les valeurs vides d'un objet imbriqué (les données historiques
// contiennent parfois des '' qui invalident les enums optionnels).
function sansValeursVides<T extends Record<string, any>>(obj: T | null | undefined): T | undefined {
  if (!obj) return undefined;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== '' && v !== null && v !== undefined) out[k] = v;
  }
  return (Object.keys(out).length > 0 ? out : undefined) as T | undefined;
}

// ── Props ────────────────────────────────────────────────────────────────────
interface AerodromeFormProps {
  aerodrome?: Aerodrome;
  onClose: () => void;
  onSuccess: () => void;
  userRole: string;
  onProgressChange?: (n: number) => void;
}

// ═══════════════════════════════════════════════════════════════════════════
// COMPOSANT PRINCIPAL
// ═══════════════════════════════════════════════════════════════════════════
export default function AerodromeForm({ aerodrome, onClose, onSuccess, userRole, onProgressChange }: AerodromeFormProps) {
  // ── Store — séparer actions et état pour éviter les re-renders sur toute mutation ──
  // Actions : références stables, jamais de re-render
  const addAerodrome    = useAppStore(s => s.addAerodrome);
  const updateAerodrome = useAppStore(s => s.updateAerodrome);
  const setLoading      = useAppStore(s => s.setLoading);
  const addNotification = useAppStore(s => s.addNotification);
  const setProfilRisque = useAppStore(s => s.setProfilRisque);
  const setActiveModule  = useAppStore(s => s.setActiveModule);
  const aerodromeFormLoading = useAppStore(s => s.isLoading?.aerodromeForm);
  // État ciblé : re-render uniquement si CE champ change
  const user       = useAppStore(s => s.user);
  const aerodromes = useAppStore(s => s.aerodromes);

  // Ref scroll — défile le conteneur modal, pas la page (window.scrollTo inutile dans un Dialog)
  const scrollRef  = useRef<HTMLDivElement>(null);
  const scrollToTop = useCallback(() => { scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' }); }, []);

  // ── Wizard ───────────────────────────────────────────────────────────────
  const [currentStep,    setCurrentStep]    = useState(aerodrome ? 3 : 1);
  const [completedSteps, setCompletedSteps] = useState<Set<number>>(aerodrome ? new Set([1,2,3,4,5]) : new Set());
  const [error,          setError]          = useState<string|null>(null);

  // ── IA ───────────────────────────────────────────────────────────────────
  const [aiSuggestion,   setAiSuggestion]   = useState<AiSuggestion|null>(null);
  const [diagnosticEchec, setDiagnosticEchec] = useState<DiagnosticEnrichissement|null>(null);
  const [isEnriching,    setIsEnriching]    = useState(false);
  const [llmError,       setLlmError]       = useState<string|null>(null);
  const [acceptedFields, setAcceptedFields] = useState<Set<string>>(new Set());
const [rejectedFields, setRejectedFields] = useState<Set<string>>(new Set());
  const [iaValidated,    setIaValidated]    = useState(false);
  const enrichDebounce = useRef<ReturnType<typeof setTimeout>|undefined>(undefined);

  const [showRedirectModal, setShowRedirectModal] = useState(false);
  const [redirectTarget, setRedirectTarget] = useState<'certification'|'homologation'|null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // ── Form ─────────────────────────────────────────────────────────────────
  // Unicité OACI : index des codes existants (hors fiches supprimées).
  const codesExistants = useMemo(() => {
    const map = new Map<string, string>()
    for (const a of aerodromes) {
      if (a.deleted_at || !a.code_oaci) continue
      map.set(a.code_oaci.trim().toUpperCase(), a.id)
    }
    return map
  }, [aerodromes])
  const schema = useMemo(
    () => createAerodromeSchema(codesExistants, aerodrome?.id),
    [codesExistants, aerodrome?.id],
  )
  const form = useForm<AerodromeFormData>({
    resolver: zodResolver(schema),
    defaultValues: aerodrome ? {
      nom: aerodrome.nom, code_oaci: aerodrome.code_oaci || '', type: aerodrome.type,
      type_entite: inferTypeEntite(aerodrome), categorie_sslia: aerodrome.categorie_sslia,
      region: aerodrome.region, exploitant_id: aerodrome.exploitant_id || undefined,
      exploitant_nom: aerodrome.exploitant_nom || '', exploitant_adresse: aerodrome.exploitant_adresse || '',
      exploitant_telephone: aerodrome.exploitant_telephone || '',
      latitude: aerodrome.lat, longitude: aerodrome.lon, altitude: aerodrome.altitude,
      piste_principale: sansValeursVides(aerodrome.piste_principale),
      infrastructure_complexite: sansValeursVides(aerodrome.infrastructure_complexite),
      helistation: sansValeursVides(aerodrome.helistation),
      horaires: aerodrome.horaires || undefined, aides_visuelles: aerodrome.aides_visuelles || [],
      // Le formulaire travaille en N1-N5, le store en 0-100 (canonique) :
      // convertir au chargement (gère aussi le legacy 1-5 déjà stocké).
      maturite_sgs: sgsScoreVersNiveau(normaliserScoreSgs(aerodrome.maturite_sgs, 50)), statut_sgs: aerodrome.statut_sgs || 'complet', statut: aerodrome.statut,
      contacts: (aerodrome.contacts || []).map(c => ({ nom: c.nom || '', poste: c.poste || '', email: c.email || '', telephone: c.telephone || '' })),
      statut_certification: aerodrome.statut_certification || undefined,
      certifie_le: aerodrome.certifie_le || '', numero_certificat: aerodrome.numero_certificat || '',
      homologue_le: aerodrome.homologue_le || '', numero_homologation: aerodrome.numero_homologation || '',
    } : {
      nom:'', code_oaci:'', type:'national', type_entite:'aerodrome',
      categorie_sslia:'', region:'', exploitant_nom:'', exploitant_adresse:'', exploitant_telephone:'',
      latitude:14.7168, longitude:-17.4675, altitude:0,
      piste_principale: undefined,
      infrastructure_complexite: undefined,
      helistation: undefined,
      aides_visuelles:[], maturite_sgs:1, statut_sgs:'complet', statut:'brouillon', contacts:[],
      statut_certification:'non_certifie', certifie_le:'', numero_certificat:'',
      homologue_le:'', numero_homologation:'',
    },
  });

  const { fields: contactFields, append: appendContact, remove: removeContact } = useFieldArray({ control: form.control, name: 'contacts' });

  // ── Watches groupés — 4 subscriptions au lieu de 12 ──────────────────────
  const watchPosition = useWatch({ control: form.control, name: 'latitude' }) as number;
  const watchCoords = useWatch({ control: form.control, name: 'longitude' }) as number;
  const currentLatitude = watchPosition;
  const currentLongitude = watchCoords;

// Watches individuels pour éviter les re-renders inutiles
const watchTypeEntite = useWatch({ control: form.control, name: 'type_entite' });
const watchType = useWatch({ control: form.control, name: 'type' });
const watchRegion = useWatch({ control: form.control, name: 'region' });
const watchNom = useWatch({ control: form.control, name: 'nom' });
const watchCodeOaci = useWatch({ control: form.control, name: 'code_oaci' });

  const watchMaturite = useWatch({ control: form.control, name: 'maturite_sgs' }) as number;
const watchStatutSgs = useWatch({ control: form.control, name: 'statut_sgs' }) as string | undefined;
const watchStatut = useWatch({ control: form.control, name: 'statut' }) as string;
const watchStatutCertification = useWatch({ control: form.control, name: 'statut_certification' }) as string;

const watchAvitaillement = useWatch({ control: form.control, name: 'helistation.avitaillement' }) as boolean;
const watchGpu = useWatch({ control: form.control, name: 'helistation.gpu' }) as boolean;
const watchAides = useWatch({ control: form.control, name: 'aides_visuelles' }) as string[];

// Pas de code OACI pour une hélistation : nettoyer dès le basculement de nature
// (y compris fiches existantes chargées avec un code) pour ne jamais bloquer
// la soumission sur un champ masqué.
useEffect(() => {
  if (watchTypeEntite === 'helistation' && (form.getValues('code_oaci') || '').trim()) {
    form.setValue('code_oaci', undefined as any, { shouldDirty: true, shouldValidate: false });
  }
}, [watchTypeEntite, form]);

  // ── Logique métier ───────────────────────────────────────────────────────
  const aerodromesSimilaires = useMemo(() => {
  const type   = aerodrome?.type   ?? watchType;
  const region = aerodrome?.region ?? watchRegion;
  const entite = aerodrome?.type_entite ?? watchTypeEntite;
  if (!type || !region) return [];
  return aerodromes.filter(a => !a.deleted_at && a.type===type && a.region===region && a.id!==aerodrome?.id).slice(0,3);
}, [aerodromes, aerodrome, watchType, watchRegion, watchTypeEntite]);

  // Moyenne en N1-N5 pour l'affichage (« N{…} ») : chaque valeur est
  // d'abord normalisée en 0-100 (le store mélange legacy 1-5 et 0-100).
  const maturiteMoyenne = useMemo(() => {
    if (!aerodromesSimilaires.length) return null;
    const moyenneScore = aerodromesSimilaires.reduce((acc, a) => acc + normaliserScoreSgs(a.maturite_sgs, 50), 0) / aerodromesSimilaires.length;
    return sgsScoreVersNiveau(Math.round(moyenneScore));
  }, [aerodromesSimilaires]);

  // ── Progression ─────────────────────────────────────────────────────────
  // CORRECTION : on n'inclut pas les champs pré-remplis automatiquement (type,
  // statut, latitude, longitude) dans la progression — ils ne représentent pas
  // un travail de saisie de l'utilisateur. Seuls les champs que l'utilisateur
  // doit saisir explicitement (nom, code_oaci, region, categorie_sslia) comptent.
  const watchCategorieSslia = useWatch({ control: form.control, name: 'categorie_sslia' });
  const progressValues = {
    nom:             watchNom,
    code_oaci:       watchCodeOaci,
    region:          watchRegion,
    categorie_sslia: watchCategorieSslia,
  };
  const PROGRESS_FIELDS = ['nom', 'code_oaci', 'region', 'categorie_sslia'];
  const progress = useFormProgress(progressValues as Record<string, unknown>, PROGRESS_FIELDS);

  // Récupérer le contexte pour la barre de progression dans FormShell
  const setProgress = React.useContext(FormProgressContext);

  // Mettre à jour la progression dans FormShell
  useEffect(() => {
    if (setProgress && progress !== undefined) {
      setProgress(progress);
    }
  }, [progress, setProgress]);

  // Debounce : évite de re-render AerodromesModule à chaque caractère tapé.
  const progressDebounce = useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  useEffect(() => {
    clearTimeout(progressDebounce.current);
    progressDebounce.current = setTimeout(() => onProgressChange?.(progress), 300);
    return () => clearTimeout(progressDebounce.current);
  }, [progress, onProgressChange]);

  // ── Enrichissement IA (explicite — déclenché au passage étape 1→2) ──────
  const enrichedKey = useRef<string>('')
  const requestSeq = useRef(0)
  const handleRunAnalysis = useCallback(async (lat: number, lon: number) => {
    // Garde typée (saisie manuelle = string possible) + clé incluant le NOM :
    // corriger le nom relance l'analyse (l'ancien garde coords-seules l'ignorait).
    const la = Number(lat)
    const lo = Number(lon)
    if (!Number.isFinite(la) || !Number.isFinite(lo)) return;
    const key = `${la.toFixed(4)},${lo.toFixed(4)}|${(form.getValues('nom') || '').trim().toLowerCase()}`
    if (enrichedKey.current === key) return;
    if (assistantAgent.isLLMAvailable() === false) {
      setLlmError('L\'assistant AERORISQ n\'est pas disponible — démarrez Ollama (ollama serve) ou configurez une clé cloud dans .env.local')
      return
    }
    setLlmError(null)
    setDiagnosticEchec(null)
    setIsEnriching(true);
    const mySeq = ++requestSeq.current
    try {
      // Nominatim isolé : timeout + try/catch dédiés — un reverse qui échoue
      // (quota 1 req/s, 403/429) continue avec le nom saisi seul au lieu de
      // tuer toute l'analyse (suggestAerodrome le priorise déjà).
      let name = ''
      let regionHint = ''
      try {
        const geoRes = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${la}&lon=${lo}&accept-language=fr&namedetails=1&zoom=14`, { signal: AbortSignal.timeout(8000) });
        if (!geoRes.ok) throw new Error(`Nominatim HTTP ${geoRes.status}`);
        const geoData = await geoRes.json();
        const address = geoData.address || {};
        name = geoData.namedetails?.name || address.aerodrome || address.airport || geoData.display_name?.split(',')[0]?.trim() || '';
        regionHint = address.state ? mapNominatimToRegion(String(address.state)) : '';
      } catch (errGeo) {
        console.warn('[AerodromeForm] Reverse geocoding indisponible, suite avec le nom saisi :', (errGeo as Error)?.message);
      }
      if (mySeq !== requestSeq.current) return;
      const result = await suggestAerodrome(
        name, la, lo,
        aerodrome ? {
          nom: aerodrome.nom, code_oaci: aerodrome.code_oaci, region: aerodrome.region,
          type: aerodrome.type, type_entite: aerodrome.type_entite,
          categorie_sslia: aerodrome.categorie_sslia,
          piste_principale: aerodrome.piste_principale, helistation: aerodrome.helistation,
          altitude: aerodrome.altitude, horaires: aerodrome.horaires,
          maturite_sgs: aerodrome.maturite_sgs, statut_sgs: aerodrome.statut_sgs,
          statut_certification: aerodrome.statut_certification,
        } : undefined,
        (form.getValues('nom') || '').trim(),
        regionHint,
      )
      if (mySeq !== requestSeq.current) return;
      if (result.statut === 'llm_indisponible') {
        setLlmError('L\'assistant AERORISQ n\'est pas disponible — démarrez Ollama (ollama serve) ou configurez une clé cloud dans .env.local')
        setAiSuggestion(null)
        setDiagnosticEchec(null)
      } else if (result.statut === 'vide') {
        // Échec diagnostiqué (et non muet) : le panneau affiche quelle jambe
        // a échoué + Réessayer ; enrichedKey non marqué pour ne pas bloquer.
        setAiSuggestion(null)
        setDiagnosticEchec(result.diagnostic)
      } else {
        setDiagnosticEchec(null)
        const suggestion = result.suggestion
        // Pas de code OACI pour une hélistation : l'IA n'en propose jamais
        // (ni détection, ni suggestion, ni fusion vers le formulaire).
        if ((form.getValues('type_entite') as string) === 'helistation' && suggestion.code_oaci) {
          suggestion.code_oaci = emptyField();
        }
        // 1) Les valeurs déjà saisies (ex. altitude à l'étape Localisation)
        //    priment sur l'IA : recopie déterministe, jamais écrasées.
        const proteges = fusionnerValeursSaisies(suggestion, (c) => form.getValues(c as any));
        // 2) L'IA apprend : les retours passés sur ce site ajustent le reste.
        const coords = `${la.toFixed(4)},${lo.toFixed(4)}`;
        const { appliques, ajustes } = appliquerRetoursEnrichissement(suggestion, coords, proteges);
        if (appliques > 0 || ajustes > 0 || proteges.size > 0) {
          suggestion.notes = [
            suggestion.notes,
            `${proteges.size > 0 ? `${proteges.size} valeur(s) déjà saisie(s) conservée(s) telle(s) quelle(s)` : ''}${proteges.size > 0 && (appliques > 0 || ajustes > 0) ? ' · ' : ''}${appliques > 0 ? `${appliques} valeur(s) reprise(s) de vos corrections précédentes` : ''}${appliques > 0 && ajustes > 0 ? ' · ' : ''}${ajustes > 0 ? `${ajustes} suggestion(s) déjà rejetée(s) ici — vigilance` : ''} — vérifiez avant d'accepter.`,
          ].filter(Boolean).join(' ');
        }
        // Nouvelles suggestions → décisions repartent de zéro.
        setAcceptedFields(new Set());
        setRejectedFields(new Set());
        setAiSuggestion(suggestion)
        // Ne marquer les coordonnées comme traitées qu'en cas de succès :
        // sinon le guard enrichedKey bloque « Réessayer » après un échec.
        enrichedKey.current = key
      }
    } catch {
      // Échec visible (plus jamais silencieux) : le panneau affiche la cause.
      if (mySeq === requestSeq.current) {
        setAiSuggestion(null);
        setLlmError('Enrichissement impossible (réseau ou IA indisponible) — renseignez les champs manuellement ou réessayez.');
      }
    }
    if (mySeq === requestSeq.current) setIsEnriching(false);
  }, [aerodrome, form]);

  // Reset statut_certification quand le type change
  useEffect(() => {
    if (watchType === 'international') {
      if (watchStatutCertification === 'homologue' || watchStatutCertification === 'non_homologue') {
        form.setValue('statut_certification', 'non_certifie');
      }
    } else if (watchType === 'national') {
      if (watchStatutCertification === 'certifie' || watchStatutCertification === 'non_certifie') {
        form.setValue('statut_certification', 'non_homologue');
      }
    }
  }, [watchType, form, watchStatutCertification]);

  // ── Handlers IA ──────────────────────────────────────────────────────────
  const handleAcceptField = useCallback((field: string, value: string | number | boolean) => {
    const formField = CARTE_SUGGESTION_FORMULAIRE[field];
    if (formField) {
      if (formField === 'aides_visuelles' && typeof value === 'string') {
        const arr = value.split(',').map(s => s.trim()).filter(Boolean);
        form.setValue(formField as any, arr as any, { shouldValidate: false, shouldDirty: true });
      } else if (formField === 'code_oaci' && typeof value === 'string') {
        // Le schéma exige 4 majuscules : normaliser dès l'acceptation IA.
        form.setValue(formField as any, value.trim().toUpperCase() as any, { shouldValidate: false, shouldDirty: true });
      } else {
        form.setValue(formField as any, value as any, { shouldValidate: false, shouldDirty: true });
      }
    }
  }, [form]);

  const handleToggle = useCallback((f: string) => {
    setAcceptedFields(prev => { const n = new Set(prev); n.has(f)?n.delete(f):n.add(f); return n; });
  }, []);

  // ── Feedback d'apprentissage AERORISQ (étape Validation AERORISQ) ───────
  const coordonneesCourantes = `${currentLatitude != null ? currentLatitude.toFixed(4) : ''},${currentLongitude != null ? currentLongitude.toFixed(4) : ''}`;
  const handleSuggestionFeedback = useCallback((fb: SuggestionFeedback) => {
    enregistrerFeedbackEnrichissement({
      aerodromeId: aerodrome?.id,
      coordonnees: coordonneesCourantes,
      field: fb.field,
      predicted: fb.predicted,
      actual: fb.actual,
      action: fb.action,
    });
  }, [aerodrome, coordonneesCourantes]);

  const handleAcceptAll = useCallback(() => {
    if (!aiSuggestion) return;
    const accepted: string[] = [];
    Object.entries(aiSuggestion).forEach(([key, val]) => {
      if (rejectedFields.has(key)) return; // Rejet explicite : jamais ré-accepté en masse
      if (val && typeof val === 'object' && 'value' in val) {
        const v = val as AiSuggestionField;
        if (v.value !== '' && v.value !== undefined && v.value !== null) {
          handleAcceptField(key, v.value);
          accepted.push(key);
          enregistrerFeedbackEnrichissement({
            aerodromeId: aerodrome?.id,
            coordonnees: coordonneesCourantes,
            field: key,
            predicted: v.value,
            actual: v.value,
            action: 'accept',
          });
        }
      }
    });
    setAcceptedFields(new Set(accepted));
    setIaValidated(true);
    setCompletedSteps(prev => new Set([...prev, 2]));
    setCurrentStep(3);
    scrollToTop();
  }, [aiSuggestion, handleAcceptField, aerodrome, coordonneesCourantes, rejectedFields]);

  const handleRejectField = useCallback((field: string, predicted: string | number | boolean) => {
    enregistrerFeedbackEnrichissement({
      aerodromeId: aerodrome?.id,
      coordonnees: coordonneesCourantes,
      field,
      predicted,
      actual: null,
      action: 'reject',
    });
    setRejectedFields(prev => new Set([...prev, field]));
    setAcceptedFields(prev => { const n = new Set(prev); n.delete(field); return n; });
  }, [aerodrome, coordonneesCourantes]);

  const handleUnrejectField = useCallback((field: string) => {
    // Annulation locale uniquement : l'historique garde la trace du rejet initial.
    setRejectedFields(prev => { const n = new Set(prev); n.delete(field); return n; });
  }, []);

  const avancerApresValidation = useCallback(() => {
    setIaValidated(true);
    setCompletedSteps(prev => new Set([...prev, 2]));
    setCurrentStep(3);
    scrollToTop();
  }, []);

  const enregistrerRejetsRestants = useCallback(() => {
    // Rejets implicites : uniquement les champs non encore tranchés
    // (ni acceptés/modifiés, ni explicitement rejetés) — jamais de signal
    // contradictoire sur un champ déjà décidé.
    if (!aiSuggestion) return;
    Object.entries(aiSuggestion).forEach(([key, val]) => {
      if (acceptedFields.has(key) || rejectedFields.has(key)) return;
      if (val && typeof val === 'object' && 'value' in val) {
        const v = val as AiSuggestionField;
        if (v.value !== '' && v.value !== undefined && v.value !== null) {
          enregistrerFeedbackEnrichissement({
            aerodromeId: aerodrome?.id,
            coordonnees: coordonneesCourantes,
            field: key,
            predicted: v.value,
            actual: null,
            action: 'reject',
          });
        }
      }
    });
  }, [aiSuggestion, acceptedFields, rejectedFields, aerodrome, coordonneesCourantes]);

  const handleRejectAll = useCallback(() => {
    enregistrerRejetsRestants();
    setRejectedFields(prev => {
      const n = new Set(prev);
      if (aiSuggestion) {
        Object.entries(aiSuggestion).forEach(([key, val]) => {
          if (val && typeof val === 'object' && 'value' in val) {
            const v = val as AiSuggestionField;
            if (v.value !== '' && v.value !== undefined && v.value !== null) n.add(key);
          }
        });
      }
      return n;
    });
    avancerApresValidation();
  }, [enregistrerRejetsRestants, aiSuggestion, avancerApresValidation]);

  // ── Navigation ───────────────────────────────────────────────────────────
  const handleNext = async () => {
    if (isSubmitting) return;
    // Étape 1 → 2 : déclencher l'analyse IA
    if (currentStep === 1) {
      if (!Number.isFinite(Number(currentLatitude)) || !Number.isFinite(Number(currentLongitude))) {
        setLlmError('Coordonnées invalides — renseignez une latitude et une longitude valides avant de continuer.');
        return;
      }
      setCompletedSteps(prev => new Set([...prev, 1]));
      setCurrentStep(2);
      handleRunAnalysis(currentLatitude, currentLongitude);
      scrollToTop();
      return;
    }
    // Étape 2 (IA) — passage direct sans validation
    if (currentStep === 2) {
      setCompletedSteps(prev => new Set([...prev, 2]));
      setCurrentStep(3);
      scrollToTop();
      // Feedback AERORISQ : les suggestions non tranchées sont marquées rejetées
      enregistrerRejetsRestants();
      return;
    }

    const fields = COMMON_STEP_FIELDS[currentStep] || [];
    if (fields.length > 0 && !(await form.trigger(fields as any))) return;
    setError(null);
    setCompletedSteps(prev => new Set([...prev, currentStep]));
    setCurrentStep(prev => Math.min(prev + 1, 6));
    scrollToTop();
  };

  const handlePrev = () => { if (isSubmitting) return; setError(null); setCurrentStep(prev => Math.max(prev-1, 1)); scrollToTop(); };
  const handleStepClick = (id: number) => { if (isSubmitting) return; setError(null); setCurrentStep(id); scrollToTop(); };

  // ── Soumission ───────────────────────────────────────────────────────────
  const onSubmit = async (data: AerodromeFormData) => {
    if (isSubmitting) return;
    try {
      setIsSubmitting(true);
      setLoading('aerodromeForm', true); setError(null);

      const now = new Date().toISOString();

      // Nettoyage des données avant envoi à Supabase
      const cleanData: Record<string, unknown> = { ...data };
      // Échelle canonique 0-100 (migration SQL 2026-05-21) : le formulaire
      // travaille en N1-N5, convertir avant stockage.
      cleanData.maturite_sgs = sgsNiveauVersScore(Number(data.maturite_sgs));
      if (typeof cleanData.code_oaci === 'string') cleanData.code_oaci = cleanData.code_oaci.trim().toUpperCase();
      // Pas de code OACI pour une hélistation (y compris fiches existantes) :
      // le champ est masqué, le schéma l'interdit, la soumission le supprime.
      if (data.type_entite === 'helistation') delete cleanData.code_oaci;
      if (data.type_entite === 'helistation') delete cleanData.piste_principale;
      if (data.type_entite === 'helistation') delete cleanData.infrastructure_complexite;
      if (data.type_entite === 'aerodrome') delete cleanData.helistation;
      Object.keys(cleanData).forEach(key => {
        if (cleanData[key] === undefined || cleanData[key] === '') delete cleanData[key];
      });
      delete cleanData.latitude;
      delete cleanData.longitude;
      if (cleanData.piste_principale && typeof cleanData.piste_principale === 'object') {
        const pp = cleanData.piste_principale as Record<string, unknown>;
        Object.keys(pp).forEach(k => { if (pp[k] === undefined || pp[k] === '') delete pp[k]; });
        if (Object.keys(pp).length === 0) delete cleanData.piste_principale;
      }
      if (cleanData.helistation && typeof cleanData.helistation === 'object') {
        const h = cleanData.helistation as Record<string, unknown>;
        Object.keys(h).forEach(k => { if (h[k] === undefined) delete h[k]; });
        if (Object.keys(h).length === 0) delete cleanData.helistation;
      }
      if (cleanData.infrastructure_complexite && typeof cleanData.infrastructure_complexite === 'object') {
        const ic = cleanData.infrastructure_complexite as Record<string, unknown>;
        Object.keys(ic).forEach(k => { if (ic[k] === undefined || ic[k] === '') delete ic[k]; });
        if (Object.keys(ic).length === 0) delete cleanData.infrastructure_complexite;
      }

      if (aerodrome) {
        await updateAerodrome(aerodrome.id, { ...cleanData, type_entite:data.type_entite as TypeEntiteAerodrome, statut_sgs:data.statut_sgs as 'complet'|'simplifie'|'non_applicable', lat:data.latitude, lon:data.longitude, updated_at:now } as any);
        addNotification({ user_id:user?.id||'', type:'success', title:'Mis à jour', message:`${data.code_oaci || data.nom} — ${data.nom}`, canal:'in_app' });
      } else {
        const newId = crypto.randomUUID();
        const newAero = { id:newId, ...cleanData, lat:data.latitude, lon:data.longitude, created_at:now, updated_at:now } as unknown as Aerodrome;
        await addAerodrome(newAero);
        const { calculerProfilInitial, resumeRisqueInitial, construireRefsFlotte } = await import('@/lib/risque/initialProfile');
        const etat = useAppStore.getState();
        const ri = calculerProfilInitial(newAero, construireRefsFlotte(etat.aerodromes || [], (etat.profilsRisque || {}) as Record<string, { c3?: number | null }>));
        await setProfilRisque(newId, ri.profil);
        const entityLabel = data.type_entite==='helistation' ? 'Hélistation' : data.type_entite==='mixte' ? 'Site mixte' : 'Aérodrome';
        addNotification({ user_id:user?.id||'', type:ri.profil.niveau==='critique'||ri.profil.niveau==='eleve'?'warning':'success', title:`${entityLabel} créé — Profil initialisé`, message:`${data.code_oaci || data.nom} — ${data.nom} · ${resumeRisqueInitial(ri)}`, canal:'in_app' });
      }
      const sc = data.statut_certification;
      if (sc === 'certifie' || sc === 'homologue') {
        setRedirectTarget(sc === 'certifie' ? 'certification' : 'homologation');
        setShowRedirectModal(true);
        return;
      }
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Une erreur est survenue');
    } finally {
      setLoading('aerodromeForm', false);
      setIsSubmitting(false);
    }
  };

  const onValidationError = (errors: Record<string,unknown>) => {
    const tabs: string[] = [];
    if (errors.latitude||errors.longitude||errors.altitude) tabs.push('Localisation');
    if (errors.nom||errors.code_oaci||errors.type||errors.type_entite||errors.categorie_sslia||errors.region) tabs.push('Général');
    if (errors.exploitant_id||errors.exploitant_nom||errors.exploitant_adresse||errors.exploitant_telephone||errors.contacts) tabs.push('Exploitant');
    if (errors.piste_principale||errors.helistation||errors.infrastructure_complexite||errors.horaires||errors.aides_visuelles) tabs.push('Infrastructure');
    if (errors.maturite_sgs||errors.statut||errors.statut_sgs||errors.statut_certification
      ||errors.certifie_le||errors.numero_certificat||errors.homologue_le||errors.numero_homologation) tabs.push('SGS & Statut');
    const premier = premierMessageErreur(errors);
    if (tabs.length === 0) {
      // Cas anormal : aucune clé connue. On journalise pour diagnostic au lieu
      // d'afficher un message inutile « le formulaire ».
      console.error('[AerodromeForm] Validation échouée sans champ identifiable', errors);
    }
    const cles = Object.keys(errors);
    setError(
      tabs.length > 0
        ? `Champs requis manquants dans : ${tabs.join(', ')}${premier ? ` — ${premier}` : ''}`
        : `Formulaire invalide${premier ? ` — ${premier}` : ''}${cles.length ? ` (${cles.join(', ')})` : ''}`,
    );
  };

  const showPiste = watchTypeEntite==='aerodrome' || watchTypeEntite==='mixte';
  const showHeli  = watchTypeEntite==='helistation' || watchTypeEntite==='mixte';
  const showCodeOaci = watchTypeEntite !== 'helistation';

  // ── Render ───────────────────────────────────────────────────────────────
  return (
    <div data-role={userRole} ref={scrollRef} className="overflow-y-auto">
      <StepIndicator currentStep={currentStep} completedSteps={completedSteps} typeEntite={watchTypeEntite as TypeEntiteAerodrome} onStepClick={handleStepClick}/>

      <form onSubmit={(e) => {
  if (isSubmitting) return;
  e.preventDefault();
  if (currentStep === 6) {
    form.handleSubmit(onSubmit, onValidationError)(e);
  }
}} className="space-y-6">

        {error && (
          <div role="alert" className="alert alert-error animate-fade-in border-l-4 border-l-danger">
            <AlertCircle className="alert-icon w-4 h-4"/>
            <div className="alert-content"><div className="alert-title">Erreur</div><div className="alert-description">{error}</div></div>
            <button type="button" onClick={()=>setError(null)} className="action-button"><X className="w-3 h-3"/></button>
          </div>
        )}

        {/* ═══ ÉTAPE 1 : LOCALISATION ══════════════════════════════════ */}
        {currentStep===1 && (
          <div className="space-y-6 animate-fade-up">
            <SectionTitle icon={MapPin}>Localisation géographique</SectionTitle>
            <SmartCoordinateInput latitude={currentLatitude} longitude={currentLongitude}
              onCoordinatesChange={(lat,lon)=>{ form.setValue('latitude',lat); form.setValue('longitude',lon); }}
              error={form.formState.errors.latitude?.message||form.formState.errors.longitude?.message}/>
            <div className="form-field">
              <Label icon={ArrowUp} required>Altitude (mètres)</Label>
              <input aria-label="0" type="number" className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`}
                aria-invalid={form.formState.errors.altitude ? true : undefined}
                aria-describedby={form.formState.errors.altitude ? 'aerodrome-altitude-error' : undefined}
                {...form.register('altitude',{valueAsNumber:true})} placeholder="0"/>
              {form.formState.errors.altitude && <span id="aerodrome-altitude-error" className="field-error">{form.formState.errors.altitude.message}</span>}
            </div>
            <div className="rounded-xl overflow-hidden border border-border h-[400px]">
  <LocationPicker latitude={currentLatitude} longitude={currentLongitude}
    onPositionChange={(lat:number,lon:number)=>{ form.setValue('latitude',lat); form.setValue('longitude',lon); }}/>
</div>
            <p className="text-xs text-muted-foreground text-center flex items-center justify-center gap-1"><Info className="w-3 h-3" />Cliquez sur la carte ou saisissez les coordonnées, puis cliquez « Suivant » pour lancer l'analyse AERORISQ</p>
          </div>
        )}

        {/* ═══ ÉTAPE 2 : VALIDATION IA ══════════════════════════════════ */}
        {currentStep===2 && (
          <div className="animate-fade-up">
            <SectionTitle icon={Sparkles}>Validation des suggestions AERORISQ</SectionTitle>
            <AiSuggestionPanel suggestion={aiSuggestion} isLoading={isEnriching} llmError={llmError} diagnosticEchec={diagnosticEchec} acceptedFields={acceptedFields} rejectedFields={rejectedFields}
              onAcceptField={handleAcceptField} onAcceptAll={handleAcceptAll} onRejectAll={handleRejectAll}
              onRejectField={handleRejectField} onUnrejectField={handleUnrejectField}
              onFeedback={handleSuggestionFeedback}
              onSkip={()=>{
                setIaValidated(true); setCompletedSteps(prev=>new Set([...prev,2])); setCurrentStep(3);
                enregistrerRejetsRestants();
              }}
              onToggle={handleToggle}
              onRetry={()=> handleRunAnalysis(currentLatitude, currentLongitude)}/>
          </div>
        )}

        {/* ═══ ÉTAPE 3 : INFORMATIONS GÉNÉRALES ════════════════════════ */}
        {currentStep===3 && (
          <div className="animate-fade-up space-y-6">
            <SectionTitle icon={Plane}>Informations générales</SectionTitle>
            <div className="grid grid-cols-2 gap-5">
              <div className="form-field col-span-2">
                <Label icon={Plane} required>Nom complet</Label>
                <input aria-label="Aéroport International Blaise Diagne" type="text" className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`}
                  aria-invalid={form.formState.errors.nom ? true : undefined}
                  aria-describedby={form.formState.errors.nom ? 'aerodrome-nom-error' : undefined}
                  {...form.register('nom')} placeholder="Aéroport International Blaise Diagne"/>
                {form.formState.errors.nom && <span id="aerodrome-nom-error" className="field-error">{form.formState.errors.nom.message}</span>}
              </div>
              {showCodeOaci && <div className="form-field">
                <Label icon={Globe} required>Code OACI</Label>
                <input aria-label="GOBD" type="text" className={`form-input w-full font-mono bg-background border-border text-foreground py-3 px-4 rounded-xl uppercase ${focusClass}`}
                  aria-invalid={form.formState.errors.code_oaci ? true : undefined}
                  aria-describedby={form.formState.errors.code_oaci ? 'aerodrome-code-oaci-error' : undefined}
                  {...form.register('code_oaci',{setValueAs:(v:string)=>v.toUpperCase()})} placeholder="GOBD" maxLength={4}/>
                {form.formState.errors.code_oaci && <span id="aerodrome-code-oaci-error" className="field-error">{form.formState.errors.code_oaci.message}</span>}
              </div>}
              <div className="form-field">
                <Label icon={Plane} required>Type</Label>
                <select aria-label="Type" className={`form-select w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`}
                  style={selectStyle} {...form.register('type')} disabled={!!aerodrome}>
                  <option value="international">International</option>
                  <option value="national">National</option>
                </select>
              </div>

              {/* Nature de l'infrastructure — cartes visuelles */}
              <div className="form-field col-span-2">
                <Label icon={Target} required>Nature de l'infrastructure</Label>
                <div className="grid grid-cols-3 gap-3 mt-1">
                  {TYPE_ENTITE_OPTIONS.map(opt => {
                    const selected = watchTypeEntite===opt.value;
                    return (
                      <label key={opt.value} className={`flex flex-col gap-2 p-4 rounded-xl border-2 cursor-pointer transition-all duration-200 ${selected?'border-brand bg-brand-soft/20 shadow-md':'border-border hover:border-brand/30'}`}>
                        <input type="radio" value={opt.value} {...form.register('type_entite')}
                          aria-invalid={form.formState.errors.type_entite ? true : undefined}
                          aria-describedby={form.formState.errors.type_entite ? 'aerodrome-type-entite-error' : undefined}
                          className="sr-only"/>
                        <div className="flex items-center justify-between">
                          <span className="text-2xl">{opt.icon}</span>
                          {selected && <Check className="w-4 h-4 text-brand"/>}
                        </div>
                        <div>
                          <p className={`text-sm font-semibold ${selected?'text-brand':'text-foreground'}`}>{opt.label}</p>
                          <p className="text-[11px] text-muted-foreground mt-0.5">{opt.description}</p>
                        </div>
                      </label>
                    );
                  })}
                </div>
                {form.formState.errors.type_entite && <span id="aerodrome-type-entite-error" className="field-error mt-2">{form.formState.errors.type_entite.message}</span>}
              </div>

              <div className="form-field">
                <Label icon={Gauge} required>Catégorie SSLIA</Label>
                <select aria-label="Catégorie SSLIA" className={`form-select w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} style={selectStyle}
                  aria-invalid={form.formState.errors.categorie_sslia ? true : undefined}
                  aria-describedby={form.formState.errors.categorie_sslia ? 'aerodrome-categorie-sslia-error' : undefined}
                  {...form.register('categorie_sslia')}>
                  <option value="">Sélectionner</option>
                  {CATEGORIES_SSLIA.map(c=><option key={c} value={c}>Catégorie {c}</option>)}
                </select>
                {form.formState.errors.categorie_sslia && <span id="aerodrome-categorie-sslia-error" className="field-error">{form.formState.errors.categorie_sslia.message}</span>}
              </div>
              <div className="form-field">
                <Label icon={Flag} required>Région</Label>
                <select aria-label="Région" className={`form-select w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} style={selectStyle}
                  aria-invalid={form.formState.errors.region ? true : undefined}
                  aria-describedby={form.formState.errors.region ? 'aerodrome-region-error' : undefined}
                  {...form.register('region')}>
                  <option value="">Sélectionner</option>
                  {Array.from(new Set([...lireRegions(), ...(watchRegion ? [watchRegion] : [])])).map(r=><option key={r} value={r}>{r}</option>)}
                </select>
                {form.formState.errors.region && <span id="aerodrome-region-error" className="field-error">{form.formState.errors.region.message}</span>}
              </div>
            </div>
          </div>
        )}

        {/* ═══ ÉTAPE 4 : EXPLOITANT ════════════════════════════════════ */}
        {currentStep===4 && (
          <div className="animate-fade-up space-y-6">
            <SectionTitle icon={Building2}>Exploitant</SectionTitle>
            <div className="grid grid-cols-1 gap-5">
              <div className="form-field"><Label icon={Building2}>Nom de l'exploitant</Label>
                <input aria-label="Nom de la société" type="text" className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} {...form.register('exploitant_nom')} placeholder="Nom de la société"/></div>
              <div className="form-field"><Label icon={MapPin}>Adresse</Label>
                <input aria-label="Adresse" type="text" className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} {...form.register('exploitant_adresse')}/></div>
              <div className="form-field"><Label icon={Phone}>Téléphone</Label>
                <input aria-label="+221 33 XXX XX XX" type="tel" className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} {...form.register('exploitant_telephone')} placeholder="+221 33 XXX XX XX"/></div>
            </div>
          </div>
        )}

        {/* ═══ ÉTAPE 5 : INFRASTRUCTURE (CONDITIONNELLE) ════════════════ */}
        {currentStep===5 && (
          <div className="animate-fade-up space-y-6">

            {/* ── Piste principale (aerodrome & mixte) ── */}
            {showPiste && (
              <div>
                <SectionTitle icon={Ruler}>Piste principale</SectionTitle>
                <div className="grid grid-cols-2 gap-5">
                  <div className="form-field"><Label icon={Ruler} required>Longueur (m)</Label>
                    <input aria-label="3000" type="number" className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`}
                      aria-invalid={form.formState.errors.piste_principale?.longueur ? true : undefined}
                      aria-describedby={form.formState.errors.piste_principale?.longueur ? 'aerodrome-piste-longueur-error' : undefined}
                      {...form.register('piste_principale.longueur',{valueAsNumber:true})} placeholder="3000"/>
                    {form.formState.errors.piste_principale?.longueur && <span id="aerodrome-piste-longueur-error" className="field-error">{form.formState.errors.piste_principale.longueur.message}</span>}</div>
                  <div className="form-field"><Label icon={Ruler} required>Largeur (m)</Label>
                    <input aria-label="45" type="number" className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`}
                      aria-invalid={form.formState.errors.piste_principale?.largeur ? true : undefined}
                      aria-describedby={form.formState.errors.piste_principale?.largeur ? 'aerodrome-piste-largeur-error' : undefined}
                      {...form.register('piste_principale.largeur',{valueAsNumber:true})} placeholder="45"/>
                    {form.formState.errors.piste_principale?.largeur && <span id="aerodrome-piste-largeur-error" className="field-error">{form.formState.errors.piste_principale.largeur.message}</span>}</div>
                  <div className="form-field"><Label icon={Compass} required>Orientation</Label>
                    <input aria-label="18/36" type="text" placeholder="18/36" className={`form-input w-full font-mono bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`}
                      aria-invalid={form.formState.errors.piste_principale?.orientation ? true : undefined}
                      aria-describedby={form.formState.errors.piste_principale?.orientation ? 'aerodrome-piste-orientation-error' : undefined}
                      {...form.register('piste_principale.orientation')}/>
                    {form.formState.errors.piste_principale?.orientation && <span id="aerodrome-piste-orientation-error" className="field-error">{form.formState.errors.piste_principale.orientation.message}</span>}</div>
                  <div className="form-field"><Label icon={Gauge} required>Revêtement</Label>
                    <select aria-label="Revêtement" className={`form-select w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} style={selectStyle}
                      aria-invalid={form.formState.errors.piste_principale?.revetement ? true : undefined}
                      aria-describedby={form.formState.errors.piste_principale?.revetement ? 'aerodrome-piste-revetement-error' : undefined}
                      {...form.register('piste_principale.revetement')}>
                      <option value="">Sélectionner</option>
                      {REVETEMENTS.map(r=><option key={r} value={r}>{r}</option>)}
                    </select>
                    {form.formState.errors.piste_principale?.revetement && <span id="aerodrome-piste-revetement-error" className="field-error">{form.formState.errors.piste_principale.revetement.message}</span>}</div>
                  <div className="form-field"><Label icon={Gauge} required>PCR</Label>
                    <input aria-label="80" type="number" className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} {...form.register('piste_principale.pcr',{valueAsNumber:true})} placeholder="80"/></div>
                  <div className="form-field"><Label icon={Plane} required>Code référence</Label>
                    <input aria-label="4E" type="text" placeholder="4E" className={`form-input w-full font-mono bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`}
                      aria-invalid={form.formState.errors.piste_principale?.code_reference ? true : undefined}
                      aria-describedby={form.formState.errors.piste_principale?.code_reference ? 'aerodrome-piste-code-reference-error' : undefined}
                      {...form.register('piste_principale.code_reference')}/>
                    {form.formState.errors.piste_principale?.code_reference && <span id="aerodrome-piste-code-reference-error" className="field-error">{form.formState.errors.piste_principale.code_reference.message}</span>}</div>
                  <div className="form-field"><Label icon={Plane}>Avion de référence</Label>
                    <input aria-label="Boeing 737-800…" type="text" placeholder="Boeing 737-800…" className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} {...form.register('piste_principale.avion_reference')}/></div>
                  <div className="form-field"><Label icon={Compass}>Type d'approche</Label>
                    <select aria-label="Type d'approche" className={`form-select w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} style={selectStyle} {...form.register('piste_principale.type_approche')}>
                      <option value="">Sélectionner</option>
                      <option value="a_vue">À vue</option><option value="classique">Classique</option>
                      <option value="cat1">CAT I</option><option value="cat2">CAT II</option>
                    </select></div>
                </div>
              </div>
            )}

            {/* ── Complexité de l'infrastructure (aerodrome & mixte) ── */}
            {showPiste && (
              <div>
                <SectionTitle icon={Navigation}>Complexité de l'infrastructure</SectionTitle>
                <p className="field-description -mt-2 mb-1">
                  Configuration de l&apos;aire de mouvement — influence le profil de risque (C3). Laissez vide si inconnu.
                </p>
                <div className="grid grid-cols-2 gap-5">
                  <div className="form-field"><Label icon={Hash}>Nombre de pistes</Label>
                    <input aria-label="1" type="number" min={1} className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} {...form.register('infrastructure_complexite.nombre_pistes',{ setValueAs: nombreOuVide })} placeholder="1"/></div>
                  <div className="form-field"><Label icon={Compass}>Configuration des pistes</Label>
                    <select aria-label="Configuration des pistes" className={`form-select w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} style={selectStyle} {...form.register('infrastructure_complexite.configuration_pistes',{ setValueAs: texteOuVide })}>
                      <option value="">Sélectionner</option>
                      <option value="unique">Piste unique</option>
                      <option value="paralleles">Pistes parallèles</option>
                      <option value="croisees">Pistes croisées</option>
                      <option value="mixte">Configuration mixte</option>
                    </select></div>
                  <div className="form-field"><Label icon={Navigation}>Voies de circulation</Label>
                    <input aria-label="0" type="number" min={0} className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} {...form.register('infrastructure_complexite.nombre_voies_circulation',{ setValueAs: nombreOuVide })} placeholder="0"/></div>
                  <div className="form-field"><Label icon={Navigation}>Accès de piste</Label>
                    <input aria-label="0" type="number" min={0} className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} {...form.register('infrastructure_complexite.nombre_acces_piste',{ setValueAs: nombreOuVide })} placeholder="0"/></div>
                  <div className="form-field"><Label icon={Plane}>Postes de stationnement</Label>
                    <input aria-label="0" type="number" min={0} className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} {...form.register('infrastructure_complexite.nombre_postes_stationnement',{ setValueAs: nombreOuVide })} placeholder="0"/></div>
                  <div className="form-field"><Label icon={AlertCircle}>Points chauds</Label>
                    <input aria-label="0" type="number" min={0} className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} {...form.register('infrastructure_complexite.points_chauds',{ setValueAs: nombreOuVide })} placeholder="0"/></div>
                </div>
              </div>
            )}

            {/* Séparateur pour mixte */}
            {watchTypeEntite==='mixte' && (
              <div className="flex items-center gap-3 my-2">
                <div className="flex-1 h-px bg-border"/>
                <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide px-2 flex items-center gap-1.5"><Navigation className="w-3 h-3"/>FATO & TLOF</span>
                <div className="flex-1 h-px bg-border"/>
              </div>
            )}

            {/* ── Hélistation (helistation & mixte) ── */}
            {showHeli && (
              <div>
                {watchTypeEntite!=='mixte' && <SectionTitle icon={Navigation}>FATO, TLOF & Équipements</SectionTitle>}

                <SubSectionTitle icon={Flag}>Identification</SubSectionTitle>
                <div className="grid grid-cols-2 gap-5">
                  <div className="form-field"><Label icon={Radio}>Indicatif d'appel R/T</Label>
                    <input aria-label="HUB RADIO" type="text" placeholder="HUB RADIO" className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} {...form.register('helistation.indicatif_rt')}/>
                    <p className="field-description mt-1">Indicatif radiotelephonique (ex: GOLF HOTEL UNIFORM)</p></div>
                  <div className="form-field"><Label icon={Flag}>Identification officielle</Label>
                    <input aria-label="GTA HUB" type="text" placeholder="GTA HUB" className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} {...form.register('helistation.identification')}/></div>
                  <div className="form-field"><Label icon={Flag}>Marque distinctive latérale</Label>
                    <input aria-label="GTA HUB" type="text" placeholder="GTA HUB" className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} {...form.register('helistation.marque_distinctive')}/>
                    <p className="field-description mt-1">Marque visible depuis l'air</p></div>
                  <div className="form-field"><Label icon={Building2}>Type d'installation</Label>
                    <select aria-label="Type d'installation" className={`form-select w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} style={selectStyle} {...form.register('helistation.type_installation')}>
                      <option value="">Sélectionner</option>
                      {(Object.entries(TYPE_INSTALLATION_LABELS) as [TypeInstallation,string][]).map(([v,l])=>(
                        <option key={v} value={v}>{l}</option>
                      ))}
                    </select></div>
                </div>

                <SubSectionTitle icon={Ruler}>Caractéristiques physiques</SubSectionTitle>
                <div className="grid grid-cols-2 gap-5">
                  <div className="form-field"><Label icon={Ruler} required>Valeur D — Diamètre FATO (m)</Label>
                    <input aria-label="21" type="number" step="0.1" placeholder="21" className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`}
                      aria-invalid={form.formState.errors.helistation?.valeur_d ? true : undefined}
                      aria-describedby={form.formState.errors.helistation?.valeur_d ? 'aerodrome-heli-valeur-d-error' : undefined}
                      {...form.register('helistation.valeur_d',{valueAsNumber:true})}/>
                    <p className="field-description mt-1">Diamètre de l'aéronef le plus grand admis (m)</p>
                    {form.formState.errors.helistation?.valeur_d && <span id="aerodrome-heli-valeur-d-error" className="field-error">{form.formState.errors.helistation.valeur_d.message}</span>}</div>
                  <div className="form-field"><Label icon={Navigation} required>Cap de l'hélistation (°)</Label>
                    <input aria-label="100" type="number" step="1" min="0" max="360" placeholder="100" className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`}
                      aria-invalid={form.formState.errors.helistation?.cap ? true : undefined}
                      aria-describedby={form.formState.errors.helistation?.cap ? 'aerodrome-heli-cap-error' : undefined}
                      {...form.register('helistation.cap',{valueAsNumber:true})}/>
                    <p className="field-description mt-1">Cap magnétique 0°–360°</p>
                    {form.formState.errors.helistation?.cap && <span id="aerodrome-heli-cap-error" className="field-error">{form.formState.errors.helistation.cap.message}</span>}</div>
                  <div className="form-field"><Label icon={ArrowUp}>Altitude (pieds)</Label>
                    <input aria-label="104" type="number" placeholder="104" className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} {...form.register('helistation.altitude_ft',{valueAsNumber:true})}/>
                    <p className="field-description mt-1">Au-dessus du niveau de la mer (ft)</p></div>
                  <div className="form-field"><Label icon={ArrowUp}>Hauteur maximale (pieds)</Label>
                    <input aria-label="216" type="number" placeholder="216" className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} {...form.register('helistation.hauteur_maximale_ft',{valueAsNumber:true})}/>
                    <p className="field-description mt-1">Hauteur maximale de la structure (ft)</p></div>
                  <div className="form-field"><Label icon={Waves}>Hauteur obstacle le plus élevé (ft)</Label>
                    <input aria-label="132" type="number" placeholder="132" className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} {...form.register('helistation.hauteur_obstacle_ft',{valueAsNumber:true})}/>
                    <p className="field-description mt-1">Obstacle le plus élevé sur la plate-forme (ft)</p></div>
                  <div className="form-field"><Label icon={Weight}>MTOM (tonnes)</Label>
                    <input aria-label="12.6" type="number" step="0.1" placeholder="12.6" className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} {...form.register('helistation.mtom',{valueAsNumber:true})}/>
                    <p className="field-description mt-1">Masse maximale au décollage admise (t)</p></div>
                </div>

                <SubSectionTitle icon={Radio}>Communications</SubSectionTitle>
                <div className="grid grid-cols-2 gap-5">
                  <div className="form-field"><Label icon={Radio}>Moyen de communication</Label>
                    <select aria-label="Moyen de communication" className={`form-select w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} style={selectStyle} {...form.register('helistation.moyen_com')}>
                      <option value="">Sélectionner</option>
                      {(Object.entries(MOYEN_COM_LABELS) as [MoyenCom,string][]).map(([v,l])=>(
                        <option key={v} value={v}>{l}</option>
                      ))}
                    </select></div>
                  <div className="form-field"><Label icon={Radio}>Fréquence COM (MHz)</Label>
                    <input aria-label="133.4" type="text" placeholder="133.4" className={`form-input w-full font-mono bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} {...form.register('helistation.frequence_com')}/></div>
                </div>

                <SubSectionTitle icon={Zap}>Équipements & Services</SubSectionTitle>
                <div className="grid grid-cols-2 gap-4 mb-5">
                  <BooleanToggle label="Avitaillement disponible" icon={Fuel} description="Carburant disponible sur la plate-forme"
                    value={!!watchAvitaillement} onChange={v=>form.setValue('helistation.avitaillement',v,{shouldDirty:true})}/>
                  <BooleanToggle label="GPU disponible" icon={Zap} description="Groupe de Puissance au Sol"
                    value={!!watchGpu} onChange={v=>form.setValue('helistation.gpu',v,{shouldDirty:true})}/>
                </div>
                <div className="form-field"><Label icon={Flame}>Équipement de lutte contre l'incendie</Label>
                  <input aria-label="3% AFFF et DIFFS Émulseur de performance B…" type="text" placeholder="3% AFFF et DIFFS Émulseur de performance B…"
                    className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`}
                    {...form.register('helistation.equipement_incendie')}/>
                  <p className="field-description mt-1">Description complète des agents et systèmes</p></div>

                <SubSectionTitle icon={CalendarDays}>Suivi documentaire</SubSectionTitle>
                <div className="form-field max-w-xs"><Label icon={CalendarDays}>Date de révision</Label>
                  <input aria-label="Date de révision" type="date" className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} {...form.register('helistation.date_revision')}/>
                  <p className="field-description mt-1">Dernière révision de la fiche technique</p></div>
              </div>
            )}

            {/* ── Horaires & Aides visuelles (communs) ── */}
            <div className="pt-4 border-t border-border space-y-4">
              <SubSectionTitle icon={Clock}>Horaires & Aides visuelles</SubSectionTitle>
              <div className="form-field max-w-xs"><Label icon={Clock}>Horaires d'exploitation</Label>
                <select aria-label="Horaires d'exploitation" className={`form-select w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} style={selectStyle} {...form.register('horaires')}>
                  <option value="">Sélectionner</option>
                  <option value="jour">Jour (08h – 19h)</option>
                  <option value="h24">H24</option>
                </select></div>
              <div className="form-field"><Label icon={Flag}>Aides visuelles</Label>
                <div className="grid grid-cols-3 gap-2 p-3 border border-border rounded-lg mt-2">
                  {[{value:'marques',label:'Marques',icon:Flag},{value:'balise',label:'Balises',icon:Radio},{value:'feux',label:'Feux',icon:Zap},{value:'panneaux',label:'Panneaux',icon:Flag},{value:'papi',label:'PAPI',icon:Navigation},{value:'indicateurs',label:'Indicateurs',icon:Compass}].map(aide=>{
                    const checked=(watchAides??[]).includes(aide.value);
                    const IconComp=aide.icon;
                    return (
                      <label key={aide.value} className="form-checkbox cursor-pointer">
                        <input type="checkbox" checked={checked} onChange={()=>{
                          const cur=form.getValues('aides_visuelles')||[];
                          form.setValue('aides_visuelles',checked?cur.filter(v=>v!==aide.value):[...cur,aide.value],{shouldDirty:true});
                        }}/>
                        <IconComp className={`w-4 h-4 ${checked?'text-brand':'text-muted-foreground'}`} />
                        <span className="text-xs">{aide.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ═══ ÉTAPE 6 : SGS & STATUT ══════════════════════════════════ */}
        {currentStep===6 && (
          <div className="animate-fade-up space-y-6">
            <SectionTitle icon={Gauge}>SGS & Statut</SectionTitle>
            {!aerodrome && (maturiteMoyenne || aiSuggestion?.maturite_sgs_suggered?.value) && (
              <div className="alert alert-info border-l-4 border-l-brand">
                <Sparkles className="alert-icon"/>
                <div className="alert-content flex-1">
                  <div className="alert-title">Suggestion AERORISQ</div>
                  <div className="alert-description">
                    {maturiteMoyenne && <span>SGS moyen des infrastructures similaires: <strong>N{maturiteMoyenne}</strong></span>}
                    {aiSuggestion?.maturite_sgs_suggered?.value && maturiteMoyenne && <span> · </span>}
                    {aiSuggestion?.maturite_sgs_suggered?.value && (
                      <span>Suggestion AERORISQ: <strong>N{aiSuggestion.maturite_sgs_suggered.value}</strong>
                      {aiSuggestion.maturite_sgs_suggered.confidence > 0 && (
                        <span className={`badge text-[11px] ml-1.5 ${aiSuggestion.maturite_sgs_suggered.confidence >= 80 ? 'success' : aiSuggestion.maturite_sgs_suggered.confidence >= 50 ? 'warning' : 'danger'}`}>
                          {aiSuggestion.maturite_sgs_suggered.confidence}%
                        </span>
                      )}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 gap-5">
              <div className="form-field"><Label icon={Gauge} required={watchStatutSgs !== 'non_applicable'}>Maturité SGS</Label>
                <select aria-label="Maturité SGS" disabled={watchStatutSgs === 'non_applicable'} className={`form-select w-full bg-background border-border text-foreground py-3 px-4 rounded-xl disabled:opacity-50 disabled:cursor-not-allowed ${focusClass}`} style={selectStyle}
                  aria-invalid={form.formState.errors.maturite_sgs ? true : undefined}
                  aria-describedby={form.formState.errors.maturite_sgs ? 'aerodrome-maturite-sgs-error' : undefined}
                  {...form.register('maturite_sgs',{valueAsNumber:true})}>
                  <option value="">Sélectionner</option>
                  {MATURITE_SGS.map(n=><option key={n.value} value={n.value}>{n.label}</option>)}
                </select>
                <p className="field-description mt-1">
                  {watchStatutSgs === 'non_applicable'
                    ? 'Non applicable : aucune maturité SGS à renseigner ni évaluation PAOE à planifier.'
                    : MATURITE_SGS.find(n=>n.value===watchMaturite)?.description}
                </p>
                {aiSuggestion?.maturite_sgs_suggered?.value && !aerodrome && (
                  <div className="mt-2 p-2 bg-brand-soft/20 rounded-lg text-xs flex items-center justify-between border-l-4 border-l-brand">
                    <span className="flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-brand"/>
Suggestion AERORISQ: <strong>N{aiSuggestion.maturite_sgs_suggered.value}</strong>
                      <span className={`badge text-[11px] ${aiSuggestion.maturite_sgs_suggered.confidence >= 80 ? 'success' : aiSuggestion.maturite_sgs_suggered.confidence >= 50 ? 'warning' : 'danger'}`}>
                        {aiSuggestion.maturite_sgs_suggered.confidence}%
                      </span>
                    </span>
                    <button type="button" onClick={()=>form.setValue('maturite_sgs',Number(aiSuggestion.maturite_sgs_suggered.value))} className="action-button hover:text-brand gap-1"><Check className="w-3.5 h-3.5" />Appliquer</button>
                  </div>
                )}
                {form.formState.errors.maturite_sgs && <span id="aerodrome-maturite-sgs-error" className="field-error">{form.formState.errors.maturite_sgs.message}</span>}</div>
              <div className="form-field"><Label icon={Shield}>Type de SGS</Label>
                <select aria-label="Type de SGS" className={`form-select w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} style={selectStyle} {...form.register('statut_sgs')}>
                  <option value="complet">SGS complet (personnel sur site)</option>
                  <option value="simplifie">SGS simplifié</option>
                  <option value="non_applicable">Non applicable (piste isolée, pas de personnel)</option>
                </select>
                <p className="field-description mt-1">
                  {watchStatutSgs==='complet'&&'SGS standard OACI — évaluation PAOE complète et surveillance continue SGS ciblée'}
                  {watchStatutSgs==='simplifie'&&'SGS allégé — évaluation réduite adaptée à la taille du site'}
                  {watchStatutSgs==='non_applicable'&&'Pas d\'évaluation SGS requise (infrastructure sans personnel) : surveillance simplifiée par les autres domaines.'}
                </p></div>
              <div className="form-field"><Label icon={Plane} required>État</Label>
                <select aria-label="État" className={`form-select w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} style={selectStyle} {...form.register('statut')}>
                  <option value="brouillon">Brouillon</option><option value="actif">En service</option>
                  <option value="suspendu">Suspendu</option><option value="ferme">Fermé</option>
                </select>
                <p className="field-description mt-1">
                  {watchStatut==='brouillon'&&'Non visible publiquement'}{watchStatut==='actif'&&'Officiellement en service'}
                  {watchStatut==='suspendu'&&'Exploitation suspendue'}{watchStatut==='ferme'&&'Fermé définitivement'}
                </p></div>
            </div>

            {watchStatutSgs !== 'non_applicable' && (
              <div className="alert alert-info border-l-4 border-l-brand">
                <AerorisqMark className="alert-icon" />
                <div className="alert-content">
                  <div className="alert-title">SGS multi-exploitants — composante 5 « Gestion des interfaces »</div>
                  <div className="alert-description">
                    Lorsque plusieurs exploitants ou services disposent chacun de leur SGS, la coordination est évaluée aux éléments <strong>5.1 Documentation des interfaces</strong> et <strong>5.2 Coordinations</strong> : gestion des risques d’interface, partage des données et renseignements de sécurité, promotion de la sécurité et revue des changements.
                  </div>
                </div>
              </div>
            )}

            {(watchType === 'international' || watchType === 'national') && (
              <div className="pt-4 border-t border-border space-y-4">
                <SubSectionTitle icon={Shield}>
                  {watchType === 'international' ? 'Certification OACI' : 'Homologation nationale'}
                </SubSectionTitle>
                <div className="grid grid-cols-2 gap-5">
                  <div className="form-field col-span-2">
                    <Label icon={Shield} required>
                      {watchType === 'international' ? 'Statut certification' : 'Statut homologation'}
                    </Label>
                    <select aria-label="Statut de certification ou d'homologation" className={`form-select w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} style={selectStyle} {...form.register('statut_certification')}>
                      {watchType === 'international' ? (
                        <>
                          <option value="non_certifie">Non certifié</option>
                          <option value="certifie">Certifié</option>
                        </>
                      ) : (
                        <>
                          <option value="non_homologue">Non homologué</option>
                          <option value="homologue">Homologué</option>
                        </>
                      )}
                    </select>
                  </div>
                  {watchStatutCertification === 'certifie' && (
                    <>
                      <div className="form-field">
                        <Label icon={CalendarDays}>Certifié le</Label>
                        <input aria-label="Certifié le" type="date" className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} {...form.register('certifie_le')}/>
                      </div>
                      <div className="form-field">
                        <Label icon={Hash}>N° certificat</Label>
                        <input aria-label="Ex: ANACIM/2024/001" type="text" className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} {...form.register('numero_certificat')} placeholder="Ex: ANACIM/2024/001"/>
                      </div>
                    </>
                  )}
                  {watchStatutCertification === 'homologue' && (
                    <>
                      <div className="form-field">
                        <Label icon={CalendarDays}>Homologué le</Label>
                        <input aria-label="Homologué le" type="date" className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} {...form.register('homologue_le')}/>
                      </div>
                      <div className="form-field">
                        <Label icon={Hash}>N° homologation</Label>
                        <input aria-label="Ex: HOM/ANACIM/2024/001" type="text" className={`form-input w-full bg-background border-border text-foreground py-3 px-4 rounded-xl ${focusClass}`} {...form.register('numero_homologation')} placeholder="Ex: HOM/ANACIM/2024/001"/>
                      </div>
                    </>
                  )}
                </div>
                {watchStatutCertification === 'certifie' && (
                  <p className="text-xs text-muted-foreground flex items-center gap-1.5 mt-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-success"/> Après création, vous serez redirigé vers le module de certification.
                  </p>
                )}
                {watchStatutCertification === 'homologue' && (
                  <p className="text-xs text-muted-foreground flex items-center gap-1.5 mt-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-success"/> Après création, vous serez redirigé vers le module d'homologation.
                  </p>
                )}
              </div>
            )}

            <div className="pt-4 border-t border-border">
              <SubSectionTitle icon={Phone}>Contacts</SubSectionTitle>
              <button type="button" className="btn btn-secondary gap-1.5 mb-4" onClick={()=>appendContact({nom:'',poste:'',email:'',telephone:''})}>
                <Plus className="h-3.5 w-3.5"/>Ajouter un contact
              </button>
              {contactFields.map((field,index)=>(
                <div key={field.id} className="relative p-4 mb-3 bg-brand-soft/30 rounded-xl border border-brand/10">
                  <button type="button" className="absolute top-2 right-2 p-1 rounded-full hover:bg-brand-soft/50 transition-all" onClick={()=>removeContact(index)}><X className="h-4 w-4 text-muted-foreground"/></button>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="form-field"><Label icon={User}>Nom</Label><input aria-label="Nom" type="text" className={`form-input w-full bg-background border-border py-2 px-3 rounded-lg ${focusClass}`} {...form.register(`contacts.${index}.nom`)}/></div>
                    <div className="form-field"><Label icon={Building2}>Poste</Label><input aria-label="Poste" type="text" className={`form-input w-full bg-background border-border py-2 px-3 rounded-lg ${focusClass}`} {...form.register(`contacts.${index}.poste`)}/></div>
                    <div className="form-field"><Label icon={Mail}>Email</Label><input aria-label="Email" type="email" className={`form-input w-full bg-background border-border py-2 px-3 rounded-lg ${focusClass}`}
                      aria-invalid={form.formState.errors.contacts?.[index]?.email ? true : undefined}
                      aria-describedby={form.formState.errors.contacts?.[index]?.email ? `aerodrome-contact-${index}-email-error` : undefined}
                      {...form.register(`contacts.${index}.email`)}/>
                      {form.formState.errors.contacts?.[index]?.email && <span id={`aerodrome-contact-${index}-email-error`} className="field-error">{form.formState.errors.contacts[index]?.email?.message}</span>}</div>
                    <div className="form-field"><Label icon={Phone}>Téléphone</Label><input aria-label="Téléphone" type="tel" className={`form-input w-full bg-background border-border py-2 px-3 rounded-lg ${focusClass}`} {...form.register(`contacts.${index}.telephone`)}/></div>
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-4 border-t border-border">
              <SubSectionTitle icon={CheckCircle2}>Récapitulatif</SubSectionTitle>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                {[
                  {label:'Code OACI',  value:watchCodeOaci||'—'},
                  {label:'Nom',        value:watchNom||'—'},
                  {label:'Nature',     value:TYPE_ENTITE_OPTIONS.find(o=>o.value===watchTypeEntite)?.label||'—'},
                  {label:'Type',       value:watchType||'—'},
                  {label:'Région',     value:watchRegion||'—'},
                  {label:'Coordonnées',value:`${currentLatitude?.toFixed(4)}, ${currentLongitude?.toFixed(4)}`},
                ].map(({label,value})=>(
                  <div key={label} className="p-3 bg-brand-soft/30 rounded-xl">
                    <p className="text-[11px] text-muted-foreground uppercase tracking-wide">{label}</p>
                    <p className="text-sm font-semibold text-foreground truncate">{value}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ── Navigation ─────────────────────────────────────────────────── */}
        <div className="flex items-center justify-between pt-4 border-t border-border mt-4">
          <div className="flex gap-2">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={isSubmitting}><X className="w-4 h-4" />Annuler</button>
            {currentStep>1 && <button type="button" onClick={handlePrev} className="btn btn-secondary gap-2"><ChevronLeft className="w-4 h-4"/>Précédent</button>}
          </div>
          <div className="flex items-center gap-3">
  <span className="text-xs text-muted-foreground">Étape {currentStep} / {BASE_STEPS.length}</span>
  {currentStep < 6 ? (
    <button type="button" onClick={handleNext} disabled={isSubmitting} className="btn btn-primary gap-2">
      Suivant <ChevronRight className="w-4 h-4"/>
    </button>
  ) : (
    <button type="button" onClick={() => form.handleSubmit(onSubmit, onValidationError)()} className="btn btn-primary gap-2" disabled={aerodromeFormLoading || isSubmitting}>
      {aerodromeFormLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4"/>}
      {aerodromeFormLoading ? 'Enregistrement...' : (aerodrome ? 'Mettre à jour' : 'Créer')}
    </button>
  )}
</div>
        </div>
      </form>

      {/* ── Modale de redirection certification/homologation ─────────────── */}
      {showRedirectModal && redirectTarget && createPortal(
        <div className="modal-overlay">
          <div role="dialog" aria-modal="true" aria-label="Fenêtre de dialogue" className="modal-content max-w-md" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-brand-soft flex items-center justify-center">
                  <Shield className="w-5 h-5 text-brand" />
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-foreground">
                    {aerodrome ? 'Mis à jour' : 'Créé avec succès'}
                  </h3>
                </div>
              </div>
              <button className="modal-close" onClick={() => { setShowRedirectModal(false); setIsSubmitting(false); onSuccess(); }}><X className="w-4 h-4" /></button>
            </div>
            <div className="modal-body space-y-4">
              <p className="text-sm text-muted-foreground">
                {redirectTarget === 'certification'
                  ? "L'aérodrome est marqué comme certifié. Voulez-vous accéder au module de certification pour gérer les phases et les preuves ?"
                  : "L'aérodrome est marqué comme homologué. Voulez-vous accéder au module d'homologation pour gérer les phases et les preuves ?"}
              </p>
            </div>
            <div className="modal-footer flex justify-end gap-3">
              <button type="button" className="btn btn-secondary" onClick={() => { setShowRedirectModal(false); setIsSubmitting(false); onSuccess(); }}>
                <X className="w-4 h-4" />
                Rester ici
              </button>
              <button type="button" className="btn btn-primary gap-2" onClick={() => { setActiveModule(redirectTarget); onSuccess(); }}>
                <Shield className="w-4 h-4" />
                Aller à {redirectTarget === 'certification' ? 'la certification' : "l'homologation"}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
