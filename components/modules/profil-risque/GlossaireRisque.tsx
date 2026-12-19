// components/modules/profil-risque/GlossaireRisque.tsx
// Glossaire repliable des principaux indicateurs du Profil de Risque.
// Objectif : rendre le module lisible par un inspecteur ou un admin non data-scientist.

import { BookOpen } from 'lucide-react'

interface Terme {
  sigle: string
  definition: string
}

const TERMES: Terme[] = [
  {
    sigle: 'Score global /100',
    definition: 'Note de synthèse du profil de risque. Plus le score est élevé (≥ 80), plus la situation est saine. Pondération par défaut : C1 20 %, C2 25 %, C3 20 %, C4 20 %, C5 15 %.',
  },
  {
    sigle: 'C1 — Maturité SGS',
    definition: 'Solidité du Système de Gestion de la Sécurité : politiques, documentation, formation et culture sécurité.',
  },
  {
    sigle: 'C2 — Efficacité PAC',
    definition: 'Taux de mise en œuvre et efficacité des Plans d’Actions Correctives issus des surveillances et audits.',
  },
  {
    sigle: 'C3 — Conformité technique',
    definition: 'Respect des exigences réglementaires : infrastructures, équipements et aides visuelles.',
  },
  {
    sigle: 'C4 — Charge critique',
    definition: 'Volume d’écarts critiques et majeurs non résolus qui pèsent sur le risque opérationnel.',
  },
  {
    sigle: 'C5 — Résilience',
    definition: 'Historique d’incidents, capacité de rebond et récurrence des événements de sécurité.',
  },
  {
    sigle: 'Tendance',
    definition: 'Évolution du score dans le temps : « hausse » signifie une amélioration, « baisse » une dégradation.',
  },
  {
    sigle: 'Prédictions 3 / 6 / 12 mois',
    definition: 'Score projeté à partir de l’historique. L’intervalle IC95 indique la fourchette probable autour de la projection.',
  },
  {
    sigle: 'Confiance',
    definition: 'Niveau de fiabilité de la synthèse : dépend du nombre de modèles actifs et de la qualité des données disponibles.',
  },
  {
    sigle: 'HMM (Markov caché)',
    definition: 'Détecte les changements d’état du profil (stable → dégradation) et le risque de transition proche.',
  },
  {
    sigle: 'EVT / Queue lourde',
    definition: 'Modélise le risque d’événements extrêmes rares. Une queue lourde signale une probabilité plus forte d’incident grave.',
  },
  {
    sigle: 'Analyse de survie / Hazard 90j',
    definition: 'Probabilité qu’un incident survienne dans les 90 jours (et 180 jours) compte tenu de l’historique.',
  },
  {
    sigle: 'SHAP',
    definition: 'Décompose le score pour montrer la contribution positive ou négative de chaque critère.',
  },
  {
    sigle: 'Dérive (drift)',
    definition: 'Écart d’un indicateur par rapport à son comportement historique habituel.',
  },
  {
    sigle: 'Hawkes',
    definition: 'Mesure l’intensité des rafales d’événements : une valeur élevée indique des événements qui s’enchaînent.',
  },
  {
    sigle: 'Thompson Sampling',
    definition: 'Méthode de sélection d’action qui équilibre les actions déjà fiables et l’exploration de nouvelles pistes.',
  },
  {
    sigle: 'R² / MAE',
    definition: 'R² mesure la qualité d’un ajustement de tendance (1 = parfait). MAE mesure l’erreur moyenne absolue des prédictions passées.',
  },
  {
    sigle: 'AMDEC / Bow-Tie / FTA',
    definition: 'AMDEC : modes de défaillance ; Bow-Tie : causes → événement redouté → conséquences ; FTA : arbre de défaillances.',
  },
]

export function GlossaireRisque({ className = '' }: { className?: string }) {
  return (
    <details className={`group rounded-xl border border-border bg-card ${className}`}>
      <summary className="flex cursor-pointer list-none items-center gap-2.5 px-4 py-3 text-sm font-semibold text-foreground hover:bg-muted/20 transition-colors">
        <BookOpen className="w-4 h-4 text-brand shrink-0" aria-hidden="true" />
        Glossaire des indicateurs — comprendre les sigles du profil de risque
        <span className="ml-auto text-[11px] font-medium text-foreground/70 group-open:hidden">Afficher</span>
        <span className="ml-auto text-[11px] font-medium text-foreground/70 hidden group-open:inline">Masquer</span>
      </summary>
      <dl className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3 border-t border-border px-4 py-4">
        {TERMES.map((t) => (
          <div key={t.sigle}>
            <dt className="text-xs font-semibold text-foreground">{t.sigle}</dt>
            <dd className="text-xs text-foreground/75 leading-relaxed mt-0.5">{t.definition}</dd>
          </div>
        ))}
      </dl>
    </details>
  )
}

export default GlossaireRisque
