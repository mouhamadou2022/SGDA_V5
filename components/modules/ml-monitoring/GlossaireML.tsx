// components/modules/ml-monitoring/GlossaireML.tsx
// Glossaire repliable du Monitoring ML : rendre les métriques compréhensibles
// par un inspecteur ou un admin non data-scientist.

import { BookOpen } from 'lucide-react'

const TERMES: Array<{ sigle: string; definition: string }> = [
  { sigle: 'Accuracy', definition: 'Part de prédictions correctes sur l’ensemble des prédictions testées.' },
  { sigle: 'Precision', definition: 'Parmi les cas annoncés à risque, part de ceux qui le sont réellement.' },
  { sigle: 'Recall', definition: 'Parmi les cas réellement à risque, part correctement détectée par le modèle.' },
  { sigle: 'F1', definition: 'Moyenne harmonique de la précision et du rappel : utile quand les classes sont déséquilibrées.' },
  { sigle: 'ROC-AUC', definition: 'Capacité du modèle à classer les cas à risque avant les cas sûrs (0,5 = hasard, 1 = parfait).' },
  { sigle: 'Brier / ECE', definition: 'Qualité des probabilités annoncées (plus bas = mieux). ECE proche de 0 = modèle bien calibré.' },
  { sigle: 'Random Forest (RF)', definition: 'Ensemble d’arbres de décision; robuste aux données bruitées.' },
  { sigle: 'XGBoost / LightGBM / CatBoost', definition: 'Algorithmes de boosting d’arbres, souvent performants sur données tabulaires.' },
  { sigle: 'MLP', definition: 'Perceptron multicouche — petit réseau de neurones.' },
  { sigle: 'MAE', definition: 'Erreur moyenne absolue entre le score prédit et le score réellement observé (plus bas = mieux).' },
  { sigle: 'Biais', definition: 'Écart moyen signé : positif = modèle optimiste, négatif = modèle pessimiste.' },
  { sigle: 'Overfitting (surapprentissage)', definition: 'Le modèle apprend par cœur les données d’entraînement et généralise mal sur de nouveaux cas.' },
  { sigle: 'Dataset / échantillon', definition: 'Ensemble des cas d’apprentissage (checklists signées, décisions, feedbacks). Il faut au moins 50 échantillons pour activer l’apprentissage des poids C1-C5.' },
  { sigle: 'A/B testing', definition: 'Compare deux moteurs (réseau de neurones vs formules) sur les mêmes décisions pour voir lequel gagne le plus souvent.' },
  { sigle: 'PAC Learning', definition: 'Boucle d’apprentissage à partir des Plans d’Actions Correctives validés ou rejetés.' },
  { sigle: 'Thompson Sampling', definition: 'Stratégie qui équilibre les choix déjà fiables et l’exploration de nouvelles options.' },
  { sigle: 'Ollama', definition: 'Service local exécutant le modèle de langage sur le poste ; injoignable hors du poste dédié.' },
  { sigle: 'Boucle d’apprentissage', definition: 'Tâche planifiée qui réentraîne ou recalibre périodiquement un modèle à partir des nouvelles données.' },
]

export function GlossaireML({ className = '' }: { className?: string }) {
  return (
    <details className={`group rounded-xl border border-border bg-card ${className}`}>
      <summary className="flex cursor-pointer list-none items-center gap-2.5 px-4 py-3 text-sm font-semibold text-foreground hover:bg-muted/20 transition-colors">
        <BookOpen className="w-4 h-4 text-brand shrink-0" aria-hidden="true" />
        Glossaire du Monitoring ML — comprendre les métriques et les modèles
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

export default GlossaireML
