// components/modules/surveillance/GuideEvaluationModal.tsx
// Petit guide d'évaluation accessible depuis les checklists PAC et Suivi des écarts.
'use client';

import React from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, X } from 'lucide-react';

export function GuideEvaluationModal({
  open,
  onClose,
  type,
}: {
  open: boolean;
  onClose: () => void;
  type: 'pac' | 'ecarts';
}) {
  if (!open) return null;
  const estPac = type === 'pac';

  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={estPac ? 'Guide d’évaluation — Mise en œuvre PAC' : 'Guide d’évaluation — Suivi des écarts'}
        className="modal-content max-w-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="border-t-4 border-t-brand rounded-2xl overflow-hidden">
          <div className="modal-header bg-gradient-to-r from-brand/10 to-transparent">
            <div className="modal-title flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-brand" />
              {estPac ? 'Guide d’évaluation — Mise en œuvre PAC' : 'Guide d’évaluation — Suivi des écarts'}
            </div>
            <button aria-label="Fermer" className="modal-close" onClick={onClose}>
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="modal-body p-5 space-y-4 text-sm text-foreground">
            {estPac ? (
              <>
                <div>
                  <p className="font-semibold mb-1">1. Preuve et observation</p>
                  <ul className="list-disc pl-5 space-y-1 text-xs">
                    <li><strong>Observation obligatoire</strong> pour toutes les actions et mesures évaluées (Réalisé, En cours ou Non réalisé).</li>
                    <li><strong>Preuve obligatoire</strong> dès que l’état est <strong>Réalisé</strong> ou <strong>En cours</strong>.</li>
                    <li>Si l’état est <strong>Non réalisé</strong>, la preuve n’est pas exigée, mais l’observation reste obligatoire pour expliquer le motif.</li>
                  </ul>
                </div>
                <div>
                  <p className="font-semibold mb-1">2. Critères d’évaluation</p>
                  <p className="text-xs">
                    Dès que l’état est <strong>Réalisé</strong> ou <strong>En cours</strong>, les <strong>6 critères</strong> doivent être renseignés (Oui/Non) :
                    réalisation, conformité au PAC, efficacité, pérennité, preuves, absence d’effets secondaires.
                  </p>
                </div>
                <div>
                  <p className="font-semibold mb-1">3. Risque résiduel et indice OACI</p>
                  <p className="text-xs">
                    Le risque résiduel tient compte de l’état de l’action (réalisé / en cours / non réalisé) et du score des critères.
                    Le système propose un niveau et un indice OACI cohérent (ex. Faible = 2D, Moyen = 3C, Élevé = 4C, Critique = 5A) ;
                    l’inspecteur peut ajuster l’indice.
                  </p>
                </div>
                <div>
                  <p className="font-semibold mb-1">4. Conclusion et suite</p>
                  <p className="text-xs">
                    À la fin de chaque écart : <strong>Conclusion SA/NS obligatoire</strong> et <strong>Suite donnée au PAC obligatoire</strong>
                    (Clôturer / Maintenir ouvert / Suivi renforcé). Une conclusion <strong>SA</strong> clôture l’écart lors de la signature.
                  </p>
                </div>
                <div className="rounded-lg border border-brand/20 bg-brand-soft/40 p-3">
                  <p className="font-semibold text-xs mb-1">Exemple</p>
                  <p className="text-xs">
                    PAC de 4 actions : 2 réalisées, 1 en cours, 1 non réalisée = <strong>62,5 %</strong>
                    {' '}((2 × 1 + 1 × 0,5 + 1 × 0) / 4). Les mesures d’atténuation sont calculées à part et ne sont pas incluses dans ce taux.
                  </p>
                </div>
              </>
            ) : (
              <>
                <div>
                  <p className="font-semibold mb-1">1. Preuve et observation</p>
                  <ul className="list-disc pl-5 space-y-1 text-xs">
                    <li><strong>Observation (commentaire) obligatoire</strong> pour chaque écart évalué.</li>
                    <li><strong>Preuve obligatoire</strong> lorsque la mesure de réduction des risques est <strong>En cours</strong> ou <strong>Réalisée</strong>, ou lorsque la conclusion est <strong>SA</strong>.</li>
                  </ul>
                </div>
                <div>
                  <p className="font-semibold mb-1">2. Critères de criticité</p>
                  <p className="text-xs">
                    Dès que l’évaluation est engagée (mesure en cours/réalisée ou conclusion choisie), les <strong>5 critères</strong>
                    doivent être renseignés (Oui/Non) : défenses existantes, facteurs aggravants, récurrence, impact opérationnel, délai de correction.
                  </p>
                </div>
                <div>
                  <p className="font-semibold mb-1">3. Risque résiduel et indice OACI</p>
                  <p className="text-xs">
                    Lorsque vous choisissez le niveau de risque résiduel, le système propose un indice OACI cohérent
                    (Faible = 2D, Moyen = 3C, Élevé = 4C, Critique = 5A). Vous pouvez ajuster cet indice.
                  </p>
                </div>
                <div>
                  <p className="font-semibold mb-1">4. Conclusion</p>
                  <p className="text-xs">
                    La conclusion SA/NS/NV est obligatoire pour signer. Une conclusion <strong>SA</strong> clôture l’écart lors de la signature.
                  </p>
                </div>
                <div className="rounded-lg border border-warning/20 bg-warning-soft/40 p-3">
                  <p className="font-semibold text-xs mb-1">Exemple</p>
                  <p className="text-xs">
                    Un écart Critique (4B) dont la mesure est réalisée avec preuves et critères satisfaisants peut être proposé en risque résiduel Faible (2D) avec conclusion SA : l’écart sera clôturé après signature.
                  </p>
                </div>
              </>
            )}
            <p className="text-[11px] text-muted-foreground">
              AERORISQ vérifie la cohérence de la saisie et signale les éléments manquants ou contradictoires. L’inspecteur reste décideur.
            </p>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
